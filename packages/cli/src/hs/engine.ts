/**
 * Runs typed `.hs` policy on the portable engine: the `.hs` compiler in `@holoscript/wasm`, the
 * uAAL VM, and the standard host adapters. Nothing else has to be installed.
 */

import * as fs from 'fs';
import * as path from 'path';

/** Steps one run may take before it is stopped. Ordinary policy uses a few hundred. */
export const DEFAULT_MAX_STEPS = 5_000_000;

export interface HsFunction {
  name: string;
  exported: boolean;
  params: number;
  returnType?: string;
  line?: number;
}

/** A part of a file that is accepted but never run, such as a scene or a state machine. */
export interface HsSkippedPart {
  path: string;
  kind: string;
  name?: string;
  line?: number;
}

export interface HsBytecode {
  version: number;
  instructions: Array<{ opCode: number; operands?: unknown[] }>;
}

export type HsProgram =
  | { function: string; bytecode: HsBytecode; error?: undefined }
  | { function: string; bytecode?: undefined; error: { message: string } };

export type HsRunOutcome =
  { status: 'returned'; value: unknown } | { status: 'stopped'; reason: string };

/** The file as a whole cannot run: it is missing, refused by the reader, or cannot be linked. */
export class HsFileError extends Error {
  constructor(
    message: string,
    readonly file: string,
    readonly line?: number,
    readonly column?: number
  ) {
    super(message);
    this.name = 'HsFileError';
  }

  /** `file.hs:3:1: what is wrong`, with only the parts that are known. */
  describe(): string {
    const position = this.line ? `:${this.line}${this.column ? `:${this.column}` : ''}` : '';
    return `${this.file}${position}: ${this.message}`;
  }
}

interface ProjectReply {
  needs?: { path: string; importer: string };
  error?: { message: string; path?: string; line?: number | null; column?: number | null };
  functions?: HsFunction[];
  skipped?: HsSkippedPart[];
  programs?: HsProgram[];
}

export interface HsFile {
  functions: HsFunction[];
  skipped: HsSkippedPart[];
  /** Compile functions of the file, each with only the code it reaches. */
  compile(functions: string[]): HsProgram[];
}

/** Read `file` and everything it imports. Throws {@link HsFileError} when it cannot run. */
export async function openHsFile(file: string): Promise<HsFile> {
  const { compile_hs_project: compileProject } = await import('@holoscript/wasm/node');
  if (typeof compileProject !== 'function') {
    throw new HsFileError(
      'the installed @holoscript/wasm is too old to run .hs files; update it to match this CLI',
      file
    );
  }

  const root = fs.realpathSync(path.dirname(path.resolve(file)));
  const entry = path.basename(file);
  const sources: Record<string, string> = { [entry]: readModule(root, entry, entry) };

  const ask = (functions: string[]): ProjectReply => {
    // Each round either answers or names one more module to read, so this ends.
    for (;;) {
      const reply = JSON.parse(
        compileProject(JSON.stringify({ entry, sources, functions }))
      ) as ProjectReply;
      if (reply.error) {
        throw new HsFileError(
          reply.error.message,
          reply.error.path ?? entry,
          reply.error.line ?? undefined,
          reply.error.column ?? undefined
        );
      }
      if (!reply.needs) return reply;
      sources[reply.needs.path] = readModule(root, reply.needs.path, reply.needs.importer);
    }
  };

  const described = ask([]);
  return {
    functions: described.functions ?? [],
    skipped: described.skipped ?? [],
    compile: (functions) => ask(functions).programs ?? [],
  };
}

/** Read one module, keeping links from reaching outside the entry file's folder. */
function readModule(root: string, modulePath: string, importer: string): string {
  const target = path.join(root, ...modulePath.split('/'));
  let resolved: string;
  try {
    resolved = fs.realpathSync(target);
  } catch {
    throw new HsFileError(
      modulePath === importer ? 'file not found' : `imports \`${modulePath}\`, which was not found`,
      importer
    );
  }
  const relative = path.relative(root, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new HsFileError(
      `imports \`${modulePath}\`, which points outside the folder of the file you run`,
      importer
    );
  }
  return fs.readFileSync(resolved, 'utf-8');
}

/** Run one compiled program on a fresh VM, so no run can see what another left behind. */
export async function runHsProgram(
  bytecode: HsBytecode,
  maxSteps: number = DEFAULT_MAX_STEPS
): Promise<HsRunOutcome> {
  const { UAALOpCode, UAALVirtualMachine } = await import('@holoscript/uaal');
  const {
    registerHoloScriptStdUaalAggregateReferenceHandlers,
    registerHoloScriptStdUaalExecHandler,
    registerHoloScriptStdUaalOwnedBufferHandlers,
  } = await import('@holoscript/std/uaal-abi');

  const vm = new UAALVirtualMachine({ maxInstructions: maxSteps });
  const host = vm as unknown as Parameters<typeof registerHoloScriptStdUaalExecHandler>[0];
  registerHoloScriptStdUaalExecHandler(host, UAALOpCode.EXEC);
  registerHoloScriptStdUaalOwnedBufferHandlers(host, {
    allocate: UAALOpCode.OP_HS_BUFFER_ALLOC,
    move: UAALOpCode.OP_HS_BUFFER_MOVE,
    load: UAALOpCode.OP_HS_BUFFER_LOAD,
    store: UAALOpCode.OP_HS_BUFFER_STORE,
    drop: UAALOpCode.OP_HS_BUFFER_DROP,
    length: UAALOpCode.OP_HS_BUFFER_LENGTH,
  });
  registerHoloScriptStdUaalAggregateReferenceHandlers(host, {
    borrow: UAALOpCode.OP_HS_AGGREGATE_BORROW,
    load: UAALOpCode.OP_HS_AGGREGATE_LOAD,
    store: UAALOpCode.OP_HS_AGGREGATE_STORE,
  });

  const result = await vm.execute(bytecode as Parameters<typeof vm.execute>[0]);
  if (result.taskStatus !== 'HALTED') {
    return {
      status: 'stopped',
      reason: result.error ?? `the engine ended as ${result.taskStatus}`,
    };
  }
  return { status: 'returned', value: result.stackTop };
}

/** `state machine "Thermostat" (line 84)`, for the note that this part is not run. */
export function describeSkipped(part: HsSkippedPart): string {
  const kind = part.kind.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  const name = part.name ? ` "${part.name}"` : '';
  const line = part.line ? ` (line ${part.line})` : '';
  return `${kind}${name}${line}`;
}
