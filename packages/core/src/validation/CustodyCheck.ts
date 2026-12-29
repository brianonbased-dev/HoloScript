/**
 * HS1015, the custody check: a `@needs_key` declaration names a key and never holds one. Step 1 of
 * docs/HOLOKEY-LANGUAGE-DESIGN.md, over the trait the runtime already has
 * (packages/secrets-broker/src/needs-key-trait.ts). It adds no word to the language.
 *
 * The runtime reads two settings, `ref` and `purpose`, and takes the owner from the signed-in
 * session. So a declaration passes only when:
 *   - `ref` is a pointer written out in full: `vault:NAME`, `infra://NAME` or `infra://group/NAME`,
 *     with the UPPER_SNAKE name that secrets-manifest.ts and service-identity.ts require. Anything
 *     else is refused for what it is, not for how it looks: a pasted value, an encoded one, one
 *     joined from pieces, and an environment lookup with a value to fall back on all fail alike.
 *   - it has no other setting. A setting nothing reads is a place to leave a value, and an owner
 *     written in the source is a claim nobody checked.
 *   - no setting is written twice. The parsers keep the last one, so an earlier `ref` would sit in
 *     the file unseen. This is read from the source, because the AST no longer has it.
 *
 * No message repeats what was written, a setting's name included: it may be the key itself.
 *
 * What it cannot see: a value that is itself UPPER_SNAKE and written after `vault:`, and what a
 * `purpose` says in a `.holo` file, where a lookup and a sentence are read as the same text.
 */
import { collectTraitUses } from './KnownTraits';
import { normalizeTraitName } from './TraitName';

export const CUSTODY_CODE = 'HS1015' as const;

const NAME = '[A-Z][A-Z0-9_]*';
/** A pointer to a key, written out in full. */
export const POINTER = new RegExp(`^(?:vault:${NAME}|infra://(?:[a-z0-9][a-z0-9_-]*/)*${NAME})$`);
const OWNER_SETTINGS = new Set(['owner', 'ownerid', 'authenticatedownerid']);
const HINT =
  'Write @needs_key { ref: "vault:KEY_NAME", purpose: "why" } and keep the key in HoloKey.';

export interface CustodyFinding {
  /** The setting at fault, or undefined when the declaration has no `ref`. */
  property?: string;
  /** This is the k-th `@needs_key` in the AST, in source order. */
  useIndex: number;
  /** The nearest AST node with a location (the object), for positions. */
  owner: Record<string, unknown> | null;
  message: string;
  hint: string;
}

/** Every `@needs_key` setting in `ast`, read from `source`, that is not a pointer or a purpose. */
export function checkCustody(ast: unknown, source: string): CustodyFinding[] {
  const findings: CustodyFinding[] = [];
  let code: string | undefined;
  let useIndex = -1;
  for (const use of collectTraitUses(ast)) {
    if (normalizeTraitName(use.name) !== 'needs_key') continue;
    useIndex++;
    const report = (message: string, property?: string) =>
      findings.push({ property, useIndex, owner: use.owner, message, hint: HINT });
    const config = use.trait.config ?? {};

    if (config.ref === undefined) {
      report('@needs_key does not say which key it needs: `ref` is missing.');
    } else if (typeof config.ref !== 'string' || !POINTER.test(config.ref)) {
      report(
        '@needs_key `ref` must be a pointer to a key, written out in full. It is not one, and what is there is not repeated here in case it is the key itself.',
        'ref'
      );
    }
    if (config.purpose !== undefined && typeof config.purpose !== 'string') {
      report(
        '@needs_key `purpose` must be plain text: it is written to the audit record.',
        'purpose'
      );
    }
    for (const property of Object.keys(config)) {
      if (property === 'ref' || property === 'purpose') continue;
      const claimsOwner = OWNER_SETTINGS.has(property.toLowerCase().replace(/_/g, ''));
      report(
        claimsOwner
          ? '@needs_key cannot say who owns the key: the owner is whoever is signed in when it is used.'
          : '@needs_key has a setting nothing reads. Only `ref` and `purpose` are allowed, so a key cannot be left in another.',
        property
      );
    }
    code ??= codeOnly(source);
    const names = writtenSettings(code, writtenUses(code)[useIndex]?.index);
    if (new Set(names).size < names.length) {
      report(
        '@needs_key has a setting written twice. Only the last one is read, so the first could hide a key.'
      );
    }
  }
  return findings;
}

/** `source` with comments and quoted values blanked out, every offset and line kept. */
export function codeOnly(source: string): string {
  return source.replace(
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\\n])*'/g,
    (text, at: number) => {
      // A quoted setting name (`"ref": ...`) is a name, not a value: only its quotes go.
      const isName = /^["']\w+["']$/.test(text) && /^\s*:/.test(source.slice(at + text.length));
      return isName ? ` ${text.slice(1, -1)} ` : text.replace(/[^\n]/g, ' ');
    }
  );
}

/** Every `@needs_key` written in `code`, in order. */
function writtenUses(code: string): RegExpMatchArray[] {
  return [...code.matchAll(/@needs_?key(?![A-Za-z0-9_])/gi)];
}

/** The setting names written directly inside the `@needs_key` at `at`, repeats included. */
function writtenSettings(code: string, at: number | undefined): string[] {
  const open = at === undefined ? null : /^@\w+\s*[({]/.exec(code.slice(at));
  return at === undefined || !open ? [] : settingsInBlock(code, at + open[0].length);
}

/** The setting names written directly inside the block whose bracket ends at `start`, repeats included. */
export function settingsInBlock(code: string, start: number): string[] {
  let depth = 1;
  let own = '';
  for (let i = start; i < code.length && depth > 0; i++) {
    if ('({['.includes(code[i])) depth++;
    else if (')}]'.includes(code[i])) depth--;
    else if (depth === 1) own += code[i];
  }
  return [...own.matchAll(/(\w+)\s*:/g)].map((m) => m[1]);
}

/** 1-based place of a finding: its setting inside the k-th written `@needs_key`, else that `@`. */
export function custodyPosition(
  source: string,
  finding: CustodyFinding
): { line: number; column: number } {
  const code = codeOnly(source);
  const written = writtenUses(code)[finding.useIndex];
  if (!written) {
    const start = (finding.owner as { loc?: { start?: { line: number; column: number } } } | null)
      ?.loc?.start;
    return { line: start?.line ?? 1, column: start?.column ?? 1 };
  }
  let at = written.index ?? 0;
  if (finding.property && /^\w+$/.test(finding.property)) {
    const setting = new RegExp(`\\b${finding.property}\\s*:`).exec(code.slice(at));
    if (setting) at += setting.index;
  }
  const before = code.slice(0, at).split('\n');
  return { line: before.length, column: before[before.length - 1].length + 1 };
}
