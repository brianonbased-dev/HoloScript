/**
 * The mesh orchestrator address. There is no default: symbol names, signatures,
 * doc comments, questions and login headers go to this server, so it is used
 * only when the operator names it in MCP_ORCHESTRATOR_URL.
 */
export function resolveOrchestratorUrl(
  env: Record<string, string | undefined> = process.env
): string | undefined {
  return (env.MCP_ORCHESTRATOR_URL ?? '').trim().replace(/\/+$/, '') || undefined;
}
