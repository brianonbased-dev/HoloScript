/**
 * The codebase tools' online parts: the operator's shared server, used only when
 * MCP_ORCHESTRATOR_URL names one. Importing this file connects them and the engine's.
 */
import { createHash } from 'crypto';
import { mcpAuthHeadersAsync } from '@holoscript/config';
import '../engine/online';
import '../ingest/online';
import { connectOnlineParts } from '../engine/online-port';
import { resolveOrchestratorUrl } from './orchestrator-endpoint';
import { isPremiumRow, premiumTeaser } from './premium-view';

const configuredTimeout = Number(process.env.ABSORB_MESH_SYNC_TIMEOUT_MS);
const MESH_SYNC_TIMEOUT_MS = configuredTimeout > 0 ? configuredTimeout : 10_000;

async function resolveMeshAuthHeaders(): Promise<Record<string, string>> {
  const headers = await mcpAuthHeadersAsync();
  return Object.fromEntries(
    Object.entries(headers).filter((entry): entry is [string, string] => {
      const value = entry[1];
      return typeof value === 'string' && value.trim().length > 0;
    })
  );
}

function hasMeshAuthHeaders(headers: Record<string, string>): boolean {
  return Boolean(
    headers.Authorization || headers['x-mcp-api-key'] || headers['x-holoscript-api-key']
  );
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  phase: string,
  signal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const abortFromParent = (): void => controller.abort(signal?.reason);
  if (signal?.aborted) abortFromParent();
  else signal?.addEventListener('abort', abortFromParent, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref();

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (signal?.aborted) {
      if (signal.reason instanceof Error) throw signal.reason;
      throw new Error(typeof signal.reason === 'string' ? signal.reason : `${phase} cancelled`);
    }
    if (controller.signal.aborted) {
      throw new Error(`${phase} timed out after ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abortFromParent);
  }
}

async function findSymbolElsewhere(
  symbolName: string,
  limit: number
): Promise<Array<Record<string, unknown>>> {
  const orchestratorUrl = resolveOrchestratorUrl();
  if (!orchestratorUrl) {
    throw new Error('Federated lookup is off; set MCP_ORCHESTRATOR_URL to turn it on');
  }
  const authHeaders = await resolveMeshAuthHeaders();
  if (!hasMeshAuthHeaders(authHeaders)) throw new Error('HoloKey MCP auth unavailable');
  const response = await fetchWithTimeout(
    `${orchestratorUrl}/knowledge/query`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({ search: symbolName, type: 'pattern', limit }),
    },
    MESH_SYNC_TIMEOUT_MS,
    'federated symbol lookup'
  );
  if (!response.ok) throw new Error(`Orchestrator error: ${response.status}`);
  const data = (await response.json()) as { results?: any[] };
  return (data.results ?? []).map((r) => ({
    repo: r.workspace_id,
    filePath: r.metadata?.filePath,
    type: r.metadata?.symbolType,
    // Doors audit 2026-09-15: a federated row can be a priced knowledge
    // entry. The caller is authenticated, not entitled: teaser only.
    content: isPremiumRow(r) ? premiumTeaser(r.content) : r.content,
    relevance: r.relevance,
    source: 'federated',
  }));
}

/**
 * Sync codebase symbols with the MCP Orchestrator for federated discovery.
 */
export async function syncWithMesh(
  graph: any,
  rootDir: string,
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) {
    if (signal.reason instanceof Error) throw signal.reason;
    throw new Error('Mesh sync cancelled');
  }
  const orchestratorUrl = resolveOrchestratorUrl();
  if (!orchestratorUrl) return;
  const workspaceId = rootDir.split(/[/\\]/).pop() || 'unknown';

  const symbols = graph.getAllSymbols().filter((s: any) => s.visibility === 'public');
  const entries = symbols.slice(0, 1000).map((s: any) => {
    const sourceKey = `${workspaceId}:${s.filePath ?? ''}:${s.line ?? ''}:${s.type ?? ''}:${s.name}`;
    const sourceHash = createHash('sha256').update(sourceKey).digest('hex').slice(0, 16);
    const signature = s.signature || '(no signature recorded)';
    const docComment = s.docComment || 'No doc comment recorded.';

    return {
      id: `symbol-${workspaceId}-${sourceHash}`,
      workspace_id: workspaceId,
      type: 'pattern',
      content: [
        `HoloScript code symbol ${s.name} is exported from ${s.filePath}.`,
        `Symbol kind: ${s.type}. Language: ${s.language || 'unknown'}. Signature: ${signature}.`,
        'This entry preserves codebase-intelligence symbol discovery in the mesh knowledge store.',
        'The orchestrator stores code symbols as pattern knowledge entries; filter metadata.entryClass=symbol for symbol-specific use.',
        `Documentation: ${docComment}`,
      ].join('\n'),
      metadata: {
        entryClass: 'symbol',
        symbolName: s.name,
        symbolType: s.type,
        filePath: s.filePath,
        line: s.line,
        language: s.language,
        repo: workspaceId,
      },
    };
  });

  if (entries.length === 0) return;

  try {
    const authHeaders = await resolveMeshAuthHeaders();
    if (!hasMeshAuthHeaders(authHeaders)) {
      console.warn('[MeshSync] HoloKey MCP auth unavailable; skipping orchestrator sync');
      return;
    }
    const response = await fetchWithTimeout(
      `${orchestratorUrl}/knowledge/sync`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          workspace_id: workspaceId,
          entries,
        }),
      },
      MESH_SYNC_TIMEOUT_MS,
      'mesh knowledge sync',
      signal
    );

    if (response.ok) {
    } else {
      console.warn(`[MeshSync] Orchestrator sync failed: ${response.status}`);
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    console.warn(`[MeshSync] Could not reach orchestrator: ${err}`);
  }
}

connectOnlineParts({ shareSymbols: syncWithMesh, findSymbolElsewhere });
