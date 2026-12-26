/** Address of the HoloMesh API this process talks to. */
export function resolveHolomeshApiBase(): string {
  const explicit = process.env.HOLOMESH_API_BASE_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, '');
  const server = (
    process.env.HOLOSCRIPT_SERVER_URL ||
    process.env.MCP_LOCAL_URL ||
    'https://mcp.holoscript.net'
  ).replace(/\/$/, '');
  return `${server}/api/holomesh`;
}
