/**
 * TypeScript -> .holo, one way.
 *
 * Express/Fastify routes, plain interfaces, Prisma models and BullMQ queues become HoloScript.
 * Everything else, a class with its rules included, is carried over word for word in
 * `@imperative` and named in the reply: a rule that is left out in silence is worse than one
 * that is not converted. The result is read back before it is called a success.
 */

import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import * as fs from 'fs';
import * as path from 'path';
import type * as TypeScript from 'typescript';
import { absorbRootRefusal } from '../engine/absorb-root-policy';
import { holoFactory, generateHoloSource, parseHolo } from '@holoscript/core';
import type { HoloObjectDecl } from '@holoscript/core';

// =============================================================================
// TYPES
// =============================================================================

interface DetectedEndpoint {
  method: string;
  path: string;
  /** The last handler, when it is given by name. */
  handlerName?: string;
  /** The whole statement: checks that run before the handler are part of what the route does. */
  code: string;
}

interface DetectedModel {
  name: string;
  /** One line per field, and per rule of the whole model. */
  definition: string;
}

/** A piece of the source that has no HoloScript form here. */
interface KeptPiece {
  from: number;
  to: number;
  code: string;
}

interface Detected {
  endpoints: DetectedEndpoint[];
  models: DetectedModel[];
  queues: string[];
  resiliencePatterns: string[];
  containerPatterns: string[];
  kept: KeptPiece[];
  /** Why the source could not be read. It is then kept whole. */
  unreadable?: string;
}

interface AbsorbResult {
  success: boolean;
  holo: string;
  /** False when any of the source is carried over as text. */
  fullyConverted: boolean;
  /** The pieces carried over as text, routes left out: each line range with its first line. */
  keptAsCode: { lines: string; starts: string }[];
  note?: string;
  detections: {
    endpoints: number;
    models: number;
    queues: number;
    resiliencePatterns: string[];
    containerPatterns: string[];
  };
  error?: string;
}

// =============================================================================
// PATTERN DETECTORS
// =============================================================================

const VERBS = new Set(['get', 'post', 'put', 'delete', 'patch']);

/** Finds what is known in the source, and keeps each top-level piece that is not fully that. */
async function detect(code: string): Promise<Detected> {
  const loaded = await import('typescript');
  const ts = (loaded as { default?: typeof TypeScript }).default ?? loaded;
  const read = (kind: TypeScript.ScriptKind) => {
    const file = ts.createSourceFile('source.tsx', code, ts.ScriptTarget.Latest, true, kind);
    const { parseDiagnostics = [] } = file as { parseDiagnostics?: TypeScript.Diagnostic[] };
    return { file, problem: parseDiagnostics[0] };
  };
  let { file, problem } = read(ts.ScriptKind.TS);
  if (problem) {
    if (/^[ \t]*model\s+\w+\s*\{/m.test(code)) return detectPrisma(code);
    const tsx = read(ts.ScriptKind.TSX);
    if (!tsx.problem) ({ file, problem } = tsx);
  }
  if (problem) {
    const line = file.getLineAndCharacterOfPosition(problem.start ?? 0).line + 1;
    const why = ts.flattenDiagnosticMessageText(problem.messageText, ' ');
    return {
      ...{ endpoints: [], models: [], queues: [], resiliencePatterns: [], containerPatterns: [] },
      kept: [pieceOf(code, 0, code.length)],
      unreadable: `This is not valid TypeScript (line ${line}: ${why})`,
    };
  }

  const endpoints: DetectedEndpoint[] = [];
  const models: DetectedModel[] = [];
  const queues: string[] = [];
  const kept: KeptPiece[] = [];

  /** The route a call sets up: `app.get('/path', check, handler)`. */
  const routeOf = (node: TypeScript.Node, statement: string): DetectedEndpoint | undefined => {
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
    const { expression: on, name } = node.expression;
    const [where, ...handlers] = node.arguments;
    if (!ts.isIdentifier(on) || !/^(?:app|router)$/.test(on.text) || !VERBS.has(name.text)) return;
    if (!where || !ts.isStringLiteralLike(where) || handlers.length === 0) return;
    const last = handlers[handlers.length - 1];
    return {
      method: name.text.toUpperCase(),
      path: where.text,
      ...(ts.isIdentifier(last) && { handlerName: last.text }),
      code: statement,
    };
  };

  const visit = (node: TypeScript.Node): void => {
    const route = routeOf(node, node.getText(file));
    if (route) endpoints.push(route);
    if (ts.isInterfaceDeclaration(node) || ts.isClassDeclaration(node)) {
      const model = modelOf(ts, file, node);
      if (model) models.push(model);
    }
    if (ts.isNewExpression(node) && /^(?:Queue|Worker)$/.test(node.expression.getText(file))) {
      const name = node.arguments?.[0];
      if (name && ts.isStringLiteralLike(name)) queues.push(name.text);
    }
    ts.forEachChild(node, visit);
  };

  for (const statement of file.statements) {
    // From the end of the one before, so that no comment falls between two pieces.
    const piece = pieceOf(code, statement.getFullStart(), statement.end);
    const route = ts.isExpressionStatement(statement)
      ? routeOf(statement.expression, piece.code)
      : undefined;
    if (route) {
      endpoints.push(route);
      ts.forEachChild(statement, (call) => ts.forEachChild(call, visit));
      continue;
    }
    visit(statement);
    const model = ts.isInterfaceDeclaration(statement) && modelOf(ts, file, statement);
    if (!model || !saysAll(model, piece.code)) kept.push(piece);
  }
  const rest = pieceOf(code, file.endOfFileToken.getFullStart(), code.length);
  if (rest.code) kept.push(rest);

  const bare = ts.createPrinter({ removeComments: true }).printFile(file);
  return { endpoints, models, queues, kept, ...detectPatterns(bare) };
}

function pieceOf(code: string, start: number, end: number): KeptPiece {
  const text = code.slice(start, end);
  const from = start + text.length - text.trimStart().length;
  const lineAt = (at: number): number => code.slice(0, at).split('\n').length;
  const trimmed = text.trim();
  return { from: lineAt(from), to: lineAt(from + trimmed.length), code: trimmed };
}

function modelOf(
  ts: typeof TypeScript,
  file: TypeScript.SourceFile,
  node: TypeScript.InterfaceDeclaration | TypeScript.ClassDeclaration
): DetectedModel | undefined {
  const members: readonly TypeScript.Node[] = node.members;
  const fields = members.flatMap((one) => {
    if (!ts.isPropertySignature(one) && !ts.isPropertyDeclaration(one)) return [];
    if (!one.type) return [];
    const optional = one.questionToken ? '?' : '';
    return [`${one.name.getText(file)}${optional}: ${one.type.getText(file)}`];
  });
  if (!node.name || fields.length === 0) return undefined;
  return { name: node.name.text, definition: fields.join('\n') };
}

/** Whether the model holds the whole interface: no parent, method, comment or `readonly` is lost. */
function saysAll({ name, definition }: DetectedModel, code: string): boolean {
  const bare = (text: string): string => text.replace(/[\s;,]/g, '');
  return bare(code).replace(/^export/, '') === bare(`interface ${name} { ${definition} }`);
}

/** A Prisma schema is not TypeScript: blocks of lines, each closed by a line with `}`. */
function detectPrisma(code: string): Detected {
  const models: DetectedModel[] = [];
  const kept: KeptPiece[] = [];
  let at = 0;
  const keepUntil = (end: number): void => {
    const piece = pieceOf(code, at, end);
    if (piece.code) kept.push(piece);
  };
  for (const block of code.matchAll(/^[ \t]*model\s+(\w+)\s*\{([^]*?)^[ \t]*\}/gm)) {
    keepUntil(block.index);
    at = block.index + block[0].length;
    const lines = block[2].split('\n').map((line) => line.trim());
    const definition = lines
      .filter(Boolean)
      .map((line) => {
        const [, name, type, optional, rules] =
          /^(\w+)\s+(\w+(?:\([^)]*\))?(?:\[\])?)(\?)?(.*)$/.exec(line) ?? [];
        // `@@unique([a, b])` and comments are about the whole model.
        return name ? `${name}${optional ?? ''}: ${type}${rules.replace(/\s+/g, ' ')}` : line;
      })
      .join('\n');
    models.push({ name: block[1], definition });
  }
  keepUntil(code.length);
  return { endpoints: [], models, queues: [], kept, ...detectPatterns(code) };
}

/** Resilience and deployment words. Give it code without comments. */
function detectPatterns(code: string): Pick<Detected, 'resiliencePatterns' | 'containerPatterns'> {
  const found = (patterns: [RegExp, string][]): string[] =>
    patterns.filter(([pattern]) => pattern.test(code)).map(([, name]) => name);
  return {
    resiliencePatterns: found([
      [/circuit[_-]?breaker|CircuitBreaker/i, 'circuit_breaker'],
      [/\.retry\(|retryable|@Retry|withRetry/i, 'retry'],
      [/timeout\s*\(|@Timeout|withTimeout/i, 'timeout'],
      [/fallback|@Fallback/i, 'fallback'],
      [/bulkhead|@Bulkhead/i, 'bulkhead'],
    ]),
    containerPatterns: found([
      [/FROM\s+node|dockerfile/i, 'dockerfile'],
      [/kubernetes|k8s|apiVersion.*Kind/i, 'kubernetes_pod'],
      [/docker-compose|services:/i, 'container'],
    ]),
  };
}

// =============================================================================
// HOLO GENERATION
// =============================================================================

function generateHolo(serviceName: string, found: Detected): string {
  const { endpoints, models, queues, resiliencePatterns, containerPatterns, kept } = found;
  const { node, trait } = holoFactory;
  const groups: HoloObjectDecl[] = [];

  if (endpoints.length > 0) {
    const children = endpoints.map((one) => {
      const traits = [trait('endpoint', {}, [`${one.method} ${one.path}`])];
      if (one.handlerName) traits.push(trait('handler', {}, [one.handlerName]));
      traits.push(trait('imperative', { code: one.code }));
      return node(`endpoint_${one.method}_${one.path.replace(/[^a-zA-Z0-9]/g, '_')}`, traits);
    });
    const traits = [trait('service'), ...resiliencePatterns.map((name) => trait(name))];
    groups.push(node('service', traits, { children }));
  }

  if (models.length > 0) {
    const children = models.map(({ name, definition }) =>
      node(name, [trait('model', {}, [name]), trait('fields', { definition })])
    );
    groups.push(node('data', [trait('db')], { children }));
  }

  if (queues.length > 0) {
    const children = queues.map((name) =>
      node(name, [trait('queue', {}, [name]), trait('worker')])
    );
    groups.push(node('pipeline', [trait('pipeline')], { children }));
  }

  if (containerPatterns.length > 0)
    groups.push(
      node(
        'container',
        containerPatterns.map((name) => trait(name))
      )
    );

  if (groups.length === 0) groups.push(node('service', [trait('service')]));

  if (kept.length > 0) {
    const children = kept.map(({ from, to, code }) =>
      node(`lines_${from}_${to}`, [trait('imperative', { code })])
    );
    groups.push(node('original', [], { children }));
  }

  return generateHoloSource(
    holoFactory.composition(serviceName, [], [holoFactory.spatialGroup('root', groups)])
  );
}

/** Reads the result back: what is missing or changed in it, or nothing when all came through. */
function whatWasLost(holo: string, { endpoints, models, kept }: Detected): string | undefined {
  const parsed = parseHolo(holo);
  if (!parsed.success || !parsed.ast)
    return `the result cannot be read back (${parsed.errors[0]?.message ?? 'no reason given'})`;
  const held = new Map<string, number>();
  const visit = (one: HoloObjectDecl): void => {
    for (const { config } of one.traits)
      for (const text of [config.code, config.definition])
        if (typeof text === 'string') held.set(text, (held.get(text) ?? 0) + 1);
    one.children?.forEach(visit);
  };
  for (const group of parsed.ast.spatialGroups) group.objects.forEach(visit);
  for (const text of [
    ...endpoints.map((one) => one.code),
    ...models.map((one) => one.definition),
    ...kept.map((one) => one.code),
  ]) {
    const left = held.get(text) ?? 0;
    if (left === 0) return `the part that starts with "${firstLine(text)}" did not come through`;
    held.set(text, left - 1);
  }
  return undefined;
}

const firstLine = (code: string): string => code.split('\n', 1)[0].trim().slice(0, 80);

/**
 * Infer a service name from the source code.
 */
function inferServiceName(code: string): string {
  // Look for app = express() or export class SomeService
  const expressMatch = code.match(/const\s+(\w+)\s*=\s*express\s*\(/);
  if (expressMatch) return expressMatch[1] + 'Service';

  const classMatch = code.match(/^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+(\w+)/m);
  if (classMatch) return classMatch[1];

  return 'AbsorbedService';
}

// =============================================================================
// MAIN HANDLER
// =============================================================================

async function absorbTypeScript(code: string, name?: string): Promise<AbsorbResult> {
  const found = await detect(code);
  const { endpoints, models, queues, resiliencePatterns, containerPatterns, kept } = found;
  const holo = generateHolo(name || inferServiceName(code), found);
  const lost = whatWasLost(holo, found);
  const problem = lost ? `Do not use this result: ${lost}.` : found.unreadable;
  const asText = [
    ...(endpoints.length > 0 ? [`the code of ${endpoints.length} route(s)`] : []),
    ...(kept.length > 0 ? [`${kept.length} other piece(s), listed in keptAsCode`] : []),
  ];

  return {
    success: problem === undefined,
    holo,
    fullyConverted: problem === undefined && asText.length === 0,
    keptAsCode: kept.map((one) => ({
      lines: one.from === one.to ? `${one.from}` : `${one.from}-${one.to}`,
      starts: firstLine(one.code),
    })),
    ...(asText.length > 0 && {
      note: `Carried over word for word as text in @imperative, not turned into HoloScript: ${asText.join(' and ')}. HoloScript does not check or run it, so any rule in it still has to be written.`,
    }),
    detections: {
      endpoints: endpoints.length,
      models: models.length,
      queues: queues.length,
      resiliencePatterns,
      containerPatterns,
    },
    ...(problem && { error: problem }),
  };
}

/**
 * Scan a directory to suggest which files would yield "fruitful" HoloScript architectures.
 */
async function suggestHoloTransforms(rootDir: string, maxFiles: number = 2000): Promise<unknown> {
  const suggestions: Array<{
    file: string;
    score: number;
    endpoints: number;
    models: number;
    queues: number;
    resiliencePatterns: string[];
    containerPatterns: string[];
  }> = [];

  const excludeDirs = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'target', '.next']);
  let filesProcessed = 0;

  async function walk(dir: string) {
    if (filesProcessed >= maxFiles) return;

    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (filesProcessed >= maxFiles) break;
      if (excludeDirs.has(entry.name)) continue;
      if (entry.name.startsWith('.') && entry.name !== '.') continue;

      const fullPath = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile()) {
        if (!entry.name.endsWith('.ts') && !entry.name.endsWith('.js')) continue;

        filesProcessed++;
        try {
          const code = await fs.promises.readFile(fullPath, 'utf8');
          const { endpoints, models, queues, resiliencePatterns, containerPatterns } =
            await detect(code);

          const score =
            endpoints.length * 2 +
            models.length * 3 +
            queues.length * 2 +
            resiliencePatterns.length +
            containerPatterns.length;

          if (score > 0) {
            suggestions.push({
              file: path.relative(rootDir, fullPath),
              score,
              endpoints: endpoints.length,
              models: models.length,
              queues: queues.length,
              resiliencePatterns,
              containerPatterns,
            });
          }
        } catch {
          // graceful degradation on unreachable files
        }
      }
    }
  }

  await walk(rootDir);

  suggestions.sort((a, b) => b.score - a.score);

  return {
    success: true,
    scannedFiles: filesProcessed,
    suggestionsFound: suggestions.length,
    suggestions: suggestions.slice(0, 50), // Return Top 50 prime transformation candidates
  };
}

export async function handleAbsorbTypescriptTool(
  name: string,
  args: Record<string, unknown>
): Promise<unknown | null> {
  if (name === 'absorb_typescript') {
    const code = args.code as string;
    if (!code) {
      return {
        success: false,
        error: 'The "code" parameter is required: provide TypeScript source code to absorb',
      };
    }

    const serviceName = args.name as string | undefined;
    return absorbTypeScript(code, serviceName);
  }

  if (name === 'absorb_suggest_holoscript_transform') {
    const rootDir = args.rootDir as string;
    if (!rootDir) {
      return {
        success: false,
        error: 'The "rootDir" parameter is required to analyze codebase files.',
      };
    }
    const rootRefusal = absorbRootRefusal(rootDir);
    if (rootRefusal) return { success: false, error: 'rootDir_not_allowed', message: rootRefusal };
    const maxFiles = args.maxFiles as number | undefined;
    return await suggestHoloTransforms(rootDir, maxFiles);
  }

  return null;
}

// =============================================================================
// MCP TOOL DEFINITION
// =============================================================================

export const absorbTypescriptTools: Tool[] = [
  {
    name: 'absorb_typescript',
    description:
      'Convert TypeScript source code into a .holo composition. Detects Express/Fastify ' +
      'routes, interfaces, Prisma models, BullMQ queues, and resilience patterns. All other code, ' +
      'such as the rules in a class, is carried over word for word as text in @imperative and ' +
      'listed in keptAsCode: it is not converted, and HoloScript does not run it.',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'TypeScript source code to convert to .holo',
        },
        name: {
          type: 'string',
          description: 'Optional service name (auto-detected if omitted)',
        },
      },
      required: ['code'],
    },
  },
  {
    name: 'absorb_suggest_holoscript_transform',
    description:
      'Scans a directory for codebase files that are excellent candidates for HoloScript transformation ' +
      '(e.g. Express routes, TypeORM models, queues). Returns a ranked list of file paths to feed into ' +
      'absorb_typescript to bring them fully into the native semantic framework.',
    inputSchema: {
      type: 'object',
      properties: {
        rootDir: {
          type: 'string',
          description: 'Absolute path to the root directory to scan.',
        },
        maxFiles: {
          type: 'number',
          description: 'Maximum number of files to process (default 2000).',
        },
      },
      required: ['rootDir'],
    },
  },
];
