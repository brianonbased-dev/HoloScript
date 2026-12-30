/**
 * Shared copy for MCP / Graph RAG prerequisites so agents see consistent next steps.
 */

export const ABSORB_HOLO_ABSORB_REPO_HINT =
  'Run holo_absorb_repo with rootDir set to the repository root (or sourceFiles for inline upload), then retry this tool.';

/** Codebase graph is not loaded from memory or disk cache. */
export const ABSORB_CODEBASE_LOAD_ERROR =
  'No codebase graph loaded in memory or disk cache. Call holo_absorb_repo first.';

/** Files that no longer match what was read: what happened, how many, and some of their paths. */
export type ChangesSinceRead = Array<{ what: string; count: number; files: string[] }>;

const NAMED = 5;

/**
 * Says why a project that was read is not answered from: "nothing was read" would send
 * the reader looking for a fault that is not there. Same name and inputs as in #672,
 * which first reported this, plus the files that changed.
 */
export function describeGraphUnavailable(
  receipt?: { reason?: string; requestedPath?: string | null; staleByMs?: number | null },
  changes?: ChangesSinceRead
): string {
  const again = 'Call holo_absorb_repo to read it again, then retry.';
  const listed = (changes ?? [])
    .filter(({ count }) => count > 0)
    .map(({ what, count, files }) => {
      const named = files.slice(0, NAMED);
      const more = count > named.length ? ` and ${count - named.length} more` : '';
      return `${count} ${what} (${named.join(', ')}${more})`;
    });
  switch (receipt?.reason) {
    case 'cache_stale':
    case 'cache_incomplete':
      if (listed.length > 0)
        return `What was read no longer matches the project, so it was not answered from: ${listed.join('; ')}. ${again}`;
      if (receipt.staleByMs != null)
        return `The project was last read too long ago to answer from. ${again}`;
      return receipt.reason === 'cache_incomplete'
        ? `Only part of the project was read, so it was not answered from. ${again}`
        : `What was read can no longer be shown to match the project, so it was not answered from. ${again}`;
    case 'cache_root_mismatch':
      return `What was read is another folder than ${receipt.requestedPath ?? 'the one asked about'}, so it was not answered from. Call holo_absorb_repo with rootDir set to the project you mean.`;
    default:
      return ABSORB_CODEBASE_LOAD_ERROR;
  }
}

/** GraphRAG engine + embedding index not initialized (after holo_absorb_repo). */
export const ABSORB_GRAPH_RAG_ENGINE_ERROR =
  'No Graph RAG engine initialized. Call holo_absorb_repo first with rootDir pointing to the project root (or sourceFiles for inline upload).';

/** Embedding index is missing even though GraphRAG tooling was requested. */
export const ABSORB_EMBEDDING_INDEX_ERROR =
  'No embedding index initialized. Call holo_absorb_repo first and allow embedding index creation to complete.';
