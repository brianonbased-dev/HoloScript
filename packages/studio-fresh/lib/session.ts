/**
 * The new Studio's sign-in session settings: the fence, part 3.
 *
 * Joseph's ruling of 2026-12-20 opens GitHub sign-in to everyone, fence first.
 * A session the new Studio hands out must never open old Studio, which holds
 * the workspace tools. So the new Studio signs its sessions with its own secret
 * and keeps them under its own cookie name, and old Studio, which trusts only
 * sessions signed with its own NEXTAUTH_SECRET under its own cookie names,
 * refuses them (test/session-separation.test.ts).
 *
 * Sign-in itself is not built yet. Whatever builds it must take its secret from
 * sessionSecret() and its cookie name from SESSION_COOKIE.
 */

/** The new Studio's session cookie. Old Studio never reads this name. */
export const SESSION_COOKIE = 'studio-fresh.session';

/** Where the new Studio's own signing secret comes from. */
export const SECRET_ENV = 'STUDIO_FRESH_AUTH_SECRET';

export const MIN_SECRET_LENGTH = 32;

type Env = Record<string, string | undefined>;

/**
 * The secret the new Studio signs sessions with. Refuses, so sign-in stays off,
 * when the secret is missing, short, or the same as old Studio's on this server.
 * (A copy of old Studio's secret on another server can't be seen from here;
 * keeping the two values apart there is a deploy rule.)
 */
export function sessionSecret(env: Env = process.env): string {
  // Setting names are spelled out: the fence scan refuses property names built at run time.
  const secret = env.STUDIO_FRESH_AUTH_SECRET?.trim() ?? '';
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`Sign-in is off: ${SECRET_ENV} must be set, at least ${MIN_SECRET_LENGTH} characters.`);
  }
  // The secrets old Studio signs its sessions with (packages/studio/src/proxy.ts).
  const oldStudioSecrets: Array<[string, string | undefined]> = [
    ['NEXTAUTH_SECRET', env.NEXTAUTH_SECRET],
    ['AUTH_SECRET', env.AUTH_SECRET],
  ];
  for (const [name, value] of oldStudioSecrets) {
    if (value?.trim() === secret) {
      throw new Error(`Sign-in is off: ${SECRET_ENV} must not be the same as old Studio's ${name}.`);
    }
  }
  return secret;
}
