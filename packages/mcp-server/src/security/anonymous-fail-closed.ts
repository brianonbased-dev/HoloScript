/**
 * Fail-closed anonymous surface for the public MCP HTTP server.
 *
 * A request with no real credential may only reach:
 * - GET /health (rate-limited for anonymous callers)
 * - the six read-only public tools, via POST /mcp tools/call or POST /api/public/tool
 *
 * Open-dev-mode (`agentId: 'open-dev-mode'`) is not a credential. It is minted
 * when HOLOSCRIPT_API_KEY is unset outside production; production already
 * refuses it, and this check refuses it everywhere else too.
 *
 * Paths classified as `oauth-ceremony` or `webhook` are not anonymous tools.
 * They carry their own proof (client secret, auth code, Studio assertion, or
 * a webhook signature) and are enforced by those handlers. See the PR notes
 * for what that leaves open.
 */

export const PUBLIC_ANON_TOOL_NAMES = [
  'parse_holo',
  'validate_holoscript',
  'explain_trait',
  'get_syntax_reference',
  'get_examples',
  'list_export_targets',
] as const;

export type PublicAnonToolName = (typeof PUBLIC_ANON_TOOL_NAMES)[number];

export type AnonymousSurface =
  | 'health'
  | 'public-tool'
  | 'mcp'
  | 'oauth-ceremony'
  | 'webhook'
  | 'closed';

const OAUTH_POST = new Set([
  '/oauth/register',
  '/oauth/token',
  '/oauth/revoke',
  '/oauth/introspect',
  '/oauth/github/device',
]);

const WEBHOOK_POST = new Set([
  '/webhook/railway',
  '/webhook/github',
  '/api/holomesh/tokens/stripe-webhook',
]);

/**
 * Classify a request before any route handler runs.
 * `pathname` is the path with the query string already removed.
 */
export function classifyAnonymousSurface(method: string, pathname: string): AnonymousSurface {
  const verb = method.toUpperCase();
  if (verb === 'GET' && pathname === '/health') return 'health';
  if (verb === 'POST' && pathname === '/api/public/tool') return 'public-tool';
  if (verb === 'POST' && pathname === '/mcp') return 'mcp';
  if (verb === 'GET' && pathname === '/.well-known/openid-configuration') return 'oauth-ceremony';
  if (verb === 'GET' && pathname === '/.well-known/oauth-authorization-server') return 'oauth-ceremony';
  if (verb === 'POST' && OAUTH_POST.has(pathname)) return 'oauth-ceremony';
  if ((verb === 'GET' || verb === 'POST') && pathname === '/oauth/authorize') return 'oauth-ceremony';
  if (verb === 'GET' && pathname === '/oauth/grants') return 'oauth-ceremony';
  if (verb === 'DELETE' && /^\/oauth\/grants\/[A-Za-z0-9_-]{1,128}$/.test(pathname)) {
    return 'oauth-ceremony';
  }
  if (verb === 'POST' && WEBHOOK_POST.has(pathname)) return 'webhook';
  return 'closed';
}

/** Active token whose identity was not invented by open dev mode. */
export function isRealCredential(
  auth: { active?: boolean; agentId?: string } | null | undefined
): boolean {
  return auth?.active === true && auth.agentId !== 'open-dev-mode';
}

/**
 * Routes that mint keys, store scenes, or spend on generation.
 * A real credential is not enough: the caller needs `tools:write`
 * (`tools:execute` expands to that) or `admin:*`.
 */
const WRITE_SCOPED_POST = new Set([
  '/api/holomesh/quickstart',
  '/api/holomesh/register',
  '/api/holomesh/register/challenge',
  '/api/deploy',
  '/api/publish',
  '/api/share',
  '/api/scene',
  '/api/public/generate',
  '/sovereign/api/generate',
]);

export function writeScopesForRoute(method: string, pathname: string): readonly string[] | null {
  if (method.toUpperCase() === 'POST' && WRITE_SCOPED_POST.has(pathname)) {
    return ['tools:write'];
  }
  return null;
}

export type CanonicalTarget =
  | { ok: true; pathname: string; fullUrl: string }
  | { ok: false };

/**
 * One path for the gate and every router.
 *
 * A path is rejected (not rewritten) when it is not already canonical:
 * a dot segment (`.` or `..`), an encoded dot segment (`%2e` / `%2e%2e` in
 * any case mix — any `%` in the path), a double slash, a backslash, or an
 * encoded slash (`%2f`, `%5c`). `new URL` would decode and resolve those,
 * so the gate and the router would otherwise see different paths.
 * The query string is kept as sent. It is not part of the path.
 */
export function canonicalizeRequestTarget(rawUrl: string | undefined): CanonicalTarget {
  const raw = rawUrl && rawUrl.length > 0 ? rawUrl : '';
  if (!raw.startsWith('/')) return { ok: false };
  const q = raw.indexOf('?');
  const path = q >= 0 ? raw.slice(0, q) : raw;
  const query = q >= 0 ? raw.slice(q) : '';
  if (path.includes('%') || path.includes('\\') || path.includes('//')) return { ok: false };
  const segments = path.split('/');
  if (segments.some((segment) => segment === '.' || segment === '..')) return { ok: false };
  return { ok: true, pathname: path, fullUrl: path + query };
}
