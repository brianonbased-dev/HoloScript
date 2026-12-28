/**
 * HS1016, the pasted-key check: a program that holds a real key is refused, wherever the key is. A
 * program is shared, remixed and saved in history, so a key in one is a key given away. HS1015
 * (CustodyCheck.ts) guards the one setting made for keys; this reads the whole text, comments too.
 *
 * It knows keys by the shape their maker gives them: the shapes the scanner masks in
 * packages/absorb-service/src/engine/secret-guard.ts, a few more, and the house's own. It does not guess from a
 * setting's name or a value's length: over the tracked programs those guesses are wrong every time
 * (`tokenizer`, `on_token`, 64-digit file hashes).
 *
 * No message repeats what was found.
 *
 * What it cannot see: a key with no known shape (a plain password, a Twilio auth
 * token), one split into pieces, one that
 * is encoded, and one with a name in place of its text (`process.env.K`), which is not a key.
 */

export const PASTED_KEY_CODE = 'HS1016' as const;

interface KeyShape {
  /** What the person would call it. */
  name: string;
  pattern: RegExp;
  /** What the pattern alone cannot tell. */
  accept?: (text: string) => boolean;
}

/**
 * `sk-` starts other names too, such as `sk-item-` and a hash. A key has a prefix its maker uses, or
 * an unbroken run right after `sk-`, or a long run that mixes capitals, small letters and digits.
 */
function isServiceKey(text: string): boolean {
  if (/^sk-(?:(?:proj|svcacct|admin|ant|or|lf)-|[A-Za-z0-9]{32})/.test(text)) return true;
  return text
    .split(/[_-]/)
    .some((run) => run.length >= 24 && [/[A-Z]/, /[a-z]/, /\d/].every((kind) => kind.test(run)));
}

const SHAPES: KeyShape[] = [
  {
    // The header alone is only a mention. A key has key text soon after it.
    name: 'a private key',
    pattern:
      /-----BEGIN (?:[A-Z]{2,10} ){0,2}PRIVATE KEY(?: BLOCK)?-----[\s\S]{0,200}?[A-Za-z0-9+/=]{32}/g,
  },
  {
    name: 'a GitHub token',
    pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}|\bgithub_pat_[A-Za-z0-9_]{22,}/g,
  },
  { name: 'a GitLab token', pattern: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { name: 'an npm token', pattern: /\bnpm_[A-Za-z0-9]{36,}/g },
  { name: 'a Hugging Face token', pattern: /\bhf_[A-Za-z0-9]{30,}/g },
  { name: 'an AWS access key', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  {
    name: 'a Stripe key',
    pattern: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}|\bwhsec_[A-Za-z0-9]{16,}/g,
  },
  { name: 'an AI service key', pattern: /\bsk-[A-Za-z0-9_-]{32,}/g, accept: isServiceKey },
  { name: 'a Telegram bot token', pattern: /(?<!\d)\d{8,12}:[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])/g },
  { name: 'a Twilio key', pattern: /\bSK[0-9a-f]{32}\b/g },
  { name: 'a SendGrid key', pattern: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}/g },
  { name: 'a Slack token', pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g },
  { name: 'a Google key', pattern: /\bAIza[0-9A-Za-z_-]{35}/g },
  { name: 'a HoloScript key', pattern: /\bholo(?:mesh|script)_sk_[A-Za-z0-9_-]{16,}/g },
  {
    name: 'a sign-in token',
    pattern: /\beyJ[A-Za-z0-9_-]{10,4096}\.eyJ[A-Za-z0-9_-]{10,8192}\.[A-Za-z0-9_-]{10,2048}/g,
  },
];

/** `sk-your-key-goes-here-...` and `ghp_xxxxxxxx...` show where a key goes. They are not keys. */
function isStandIn(text: string): boolean {
  if (/example|placeholder|your[_-]|redacted|x{6}/i.test(text)) return true;
  return !/\d/.test(text) || new Set(text).size < 10;
}

export interface PastedKeyFinding {
  line: number;
  column: number;
  message: string;
  hint: string;
}

/** Every key written in `source`, in order, named by kind and place and never by its text. */
export function findPastedKeys(source: string): PastedKeyFinding[] {
  const found = SHAPES.flatMap(({ name, pattern, accept }) =>
    [...source.matchAll(pattern)]
      .filter((match) => !isStandIn(match[0]) && (accept?.(match[0]) ?? true))
      .map((match) => ({ name, at: match.index ?? 0 }))
  );
  return found
    .sort((a, b) => a.at - b.at)
    .map(({ name, at }) => {
      const before = source.slice(0, at).split('\n');
      return {
        line: before.length,
        column: before[before.length - 1].length + 1,
        message: `This looks like ${name}, written in the program. Anyone who gets the program gets the key.`,
        hint: 'Take it out, replace the key where it was made, keep the new one in HoloKey, and name it with @needs_key { ref: "vault:KEY_NAME" }.',
      };
    });
}
