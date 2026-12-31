/**
 * Whose sent-in files are whose.
 *
 * `holo_absorb_repo` accepts files inline (`sourceFiles`). The index built from
 * them lives in the one in-memory slot this process has, so on a server with
 * several callers it must answer only the caller who sent them. A host that
 * serves more than one caller runs each tool call inside `runAsCaller`.
 *
 * Ported from claudecode/absorb-agent-brief (7b42c3b4, 7d2b8337, 4140e07e by
 * claude3-x402; ff7c70f1, 964a6803 by claude11-x402; reviews by claude4),
 * without that branch's code-reading feature. One rule is stricter here: a call
 * whose host could not name the caller owns nothing, not even its own upload,
 * because every other unnamed caller would share it.
 *
 * The store lives on globalThis under a registered Symbol, so the ESM and CJS
 * builds of this package, which one host can load together, share it.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export interface Caller {
  /** Who is calling; leave out when the host does not know. */
  principal?: string;
  /** May this caller name folders on this server's disk? */
  mayNameFolders: boolean;
}

/** The process's own user: the CLI, a library caller, a worker thread. */
export const LOCAL_PRINCIPAL = 'holoscript-absorb:local-process';
const NOBODY = 'holoscript-absorb:nobody';
const STORE_KEY = Symbol.for('holoscript.absorb-service.caller.v1');

function store(): AsyncLocalStorage<Caller> {
  const holder = globalThis as unknown as Record<symbol, AsyncLocalStorage<Caller> | undefined>;
  return (holder[STORE_KEY] ??= new AsyncLocalStorage<Caller>());
}

/** Run `fn`, and everything it awaits or schedules, as this caller. */
export function runAsCaller<T>(caller: Caller, fn: () => T): T {
  return store().run(caller, fn);
}

/** Who is calling, or undefined when a host could not say. */
export function currentCallerPrincipal(): string | undefined {
  const caller = store().getStore();
  return caller ? caller.principal || undefined : LOCAL_PRINCIPAL;
}

/**
 * May the caller tie an upload to a folder on this server? Such an upload is
 * saved as that folder's index, which every later caller is answered from.
 */
export function callerMayNameUploadRoots(): boolean {
  return store().getStore()?.mayNameFolders ?? true;
}

/** Mark a graph as built from the current caller's upload. The mark is never written to disk. */
export function markAsUpload(graph: object): void {
  Object.assign(graph, { inlineUploadPrincipal: currentCallerPrincipal() ?? NOBODY });
}

/** Is this graph an upload, whoever sent it? */
export function isUpload(graph: unknown): boolean {
  return (
    (graph as { inlineUploadPrincipal?: string } | null | undefined)?.inlineUploadPrincipal !==
    undefined
  );
}

/** Is this graph an upload the current caller sent? */
export function isOwnUpload(graph: unknown): boolean {
  const caller = currentCallerPrincipal();
  return (
    caller !== undefined &&
    caller !== NOBODY &&
    (graph as { inlineUploadPrincipal?: string } | null | undefined)?.inlineUploadPrincipal ===
      caller
  );
}

/** May the current caller be answered from this graph? */
export function uploadBelongsToCaller(graph: unknown): boolean {
  return !isUpload(graph) || isOwnUpload(graph);
}
