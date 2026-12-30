/**
 * HS1017, the check of a `vault` block (docs/proposals/vault.md): it says which HoloKey vault holds
 * which keys, and holds none itself. Step 2 of docs/HOLOKEY-LANGUAGE-DESIGN.md.
 *
 *   vault "House" {
 *     tier: "device"
 *     owner: "infra"
 *     serves: ["vault:OPENAI_API_KEY", "infra://mcp/GITHUB_TOKEN"]
 *   }
 *
 * The parsers read the block as they read any named block. This says what it has to mean:
 *   - `tier`, `owner` and `serves` are all there, once each, and nothing else is;
 *   - `serves` is a list of pointers, by the same rule as `@needs_key { ref }` (HS1015);
 *   - a key has one home, so no two entries lead to the same key;
 *   - once a program declares a vault, each `@needs_key` in it is for a key some vault serves;
 *   - it stands at the top of the file or directly in a composition. Anywhere else the parsers drop
 *     it or keep it as something else, and a vault nobody reads must not look like one.
 *
 * `owner` is what the program expects. It proves nothing: the owner is still whoever is signed in
 * when the key is used. No message repeats what was written, which may be a key.
 */
import {
  POINTER,
  codeOnly,
  custodyPosition,
  settingsInBlock,
  type CustodyFinding,
} from './CustodyCheck';
import { collectTraitUses } from './KnownTraits';
import { normalizeTraitName } from './TraitName';

export const VAULT_CODE = 'HS1017' as const;

/** Where the key material is: sealed in the device's own chip, or encrypted in the house store. */
export const VAULT_TIERS = ['device', 'store'] as const;
/** The runtime's owner ids (secrets-broker's service-identity.ts), without room for a key or an address. */
const OWNER = /^(?:infra:\/\/(?:agent|fleet-seat|service)\/)?[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const SETTINGS = new Set(['tier', 'owner', 'serves']);
const EXAMPLE = 'vault "House" { tier: "device", owner: "infra", serves: ["vault:KEY_NAME"] }';

export interface VaultFinding {
  line: number;
  column: number;
  message: string;
  hint: string;
}

interface VaultNode {
  type?: unknown;
  keyword?: unknown;
  name?: unknown;
  properties?: Record<string, unknown>;
  children?: unknown[];
  traits?: unknown;
  directives?: unknown[];
  eventHandlers?: unknown[];
  domainBlocks?: VaultNode[];
  loc?: { start?: { line: number; column: number } };
}

/** The `vault` blocks the parser kept as declarations: at the top, or directly in a composition. */
function declaredVaults(ast: unknown): VaultNode[] {
  const root = (ast ?? {}) as VaultNode;
  const isVault = (node: VaultNode) => node?.type === 'vault' || node?.keyword === 'vault';
  const top = (root.children ?? []) as VaultNode[];
  const inside = top.filter((node) => node?.type === 'composition');
  return [
    ...(root.domainBlocks ?? []),
    ...top,
    ...inside.flatMap((node) => (node.children ?? []) as VaultNode[]),
  ].filter(isVault);
}

/** Each `vault ... {` written at the start of a statement: where it is, and where its brace is. */
function writtenVaults(code: string): { at: number; open: number }[] {
  const block = /(^|[{};])([ \t]*)vault(?![\w-])[^\n{}:=();]*\s*\{/gm;
  return [...code.matchAll(block)].map((match) => {
    const start = match.index ?? 0;
    return { at: start + match[1].length + match[2].length, open: start + match[0].length };
  });
}

/** A word written with or without quotes: `.hsplus` keeps a bare one as `{ __ref }`. */
function word(value: unknown): unknown {
  return (value as { __ref?: unknown } | null | undefined)?.__ref ?? value;
}

/** The key a pointer leads to. `vault:X`, `infra://X` and `infra://mcp/X` are all key X. */
export function keyOf(pointer: string): string {
  return pointer.split(/[:/]/).pop() ?? '';
}

export function checkVaults(ast: unknown, source: string): VaultFinding[] {
  if (!/\bvault\b/.test(source)) return [];
  const code = codeOnly(source);
  const place = (at: number) => {
    const before = code.slice(0, at).split('\n');
    return { line: before.length, column: before[before.length - 1].length + 1 };
  };
  const findings: VaultFinding[] = [];
  const written = writtenVaults(code);
  const nodes = declaredVaults(ast);
  const taken = new Set<VaultNode>();
  const names = new Set<string>();
  const served = new Set<string>();

  for (const { at, open } of written) {
    const report = (message: string, hint = `Write ${EXAMPLE}.`) =>
      findings.push({ ...place(at), message, hint });
    const node = nodes.find((one) => !taken.has(one) && one.loc?.start?.line === place(at).line);
    if (!node && /^vault\s*\{/.test(source.slice(at))) {
      report('This vault has no name.');
      continue;
    }
    if (!node) {
      report(
        'This vault is where nothing reads it.',
        'Put it at the top of the file, or directly inside the composition.'
      );
      continue;
    }
    taken.add(node);

    const name = typeof node.name === 'string' ? node.name.trim().toLowerCase() : '';
    if (!name || /^vault\s*\{/.test(source.slice(at))) report('This vault has no name.');
    else if (names.has(name)) report('There are two vaults of this name.', 'Give each its own.');
    names.add(name);

    const properties = node.properties ?? {};
    if (!(VAULT_TIERS as readonly unknown[]).includes(word(properties.tier))) {
      report(
        'This vault does not say what kind it is: `tier` must be "device" or "store".',
        'Write tier: "device" for keys sealed in the machine, or tier: "store" for the house store.'
      );
    }
    const owner = word(properties.owner);
    if (typeof owner !== 'string' || !OWNER.test(owner)) {
      report(
        'This vault does not say whose it is: `owner` must be a plain owner name.',
        'Write owner: "infra", or the owner name HoloKey uses.'
      );
    }

    const serves = properties.serves;
    if (!Array.isArray(serves) || serves.length === 0) {
      report('This vault does not say which keys it holds: `serves` must be a list of pointers.');
    } else {
      if (!serves.every((one) => typeof one === 'string' && POINTER.test(one))) {
        report(
          'This vault has something in `serves` that is not a pointer to a key. It is not repeated here in case it is the key itself.',
          'List pointers written out in full, such as "vault:KEY_NAME". The keys stay in HoloKey.'
        );
      }
      const keys = serves.filter((one) => typeof one === 'string' && POINTER.test(one)).map(keyOf);
      if (new Set(keys).size < keys.length || keys.some((key) => served.has(key))) {
        report(
          'This vault lists a key that is already listed.',
          'A key has one home. List it once.'
        );
      }
      for (const key of keys) served.add(key);
    }

    const settings = settingsInBlock(code, open);
    const traits = Array.isArray(node.traits) ? node.traits : [];
    const more = [node.children, node.directives, node.eventHandlers, traits];
    if (
      [...Object.keys(properties), ...settings].some((key) => !SETTINGS.has(key)) ||
      more.some((list) => list && list.length > 0)
    ) {
      report(
        'This vault has something in it that nothing reads.',
        'A vault has a tier, an owner and what it serves. Take the rest out.'
      );
    }
    if (new Set(settings).size < settings.length) {
      report(
        'This vault has a setting written twice. Only the last one is read, so the first could hide a key.',
        'Write each setting once.'
      );
    }
  }

  // With a vault at fault the list of keys cannot be trusted, so its own message comes first.
  if (taken.size === 0 || findings.length > 0) return findings;
  let useIndex = -1;
  for (const use of collectTraitUses(ast)) {
    if (normalizeTraitName(use.name) !== 'needs_key') continue;
    useIndex++;
    const ref = use.trait.config?.ref;
    // A `ref` that is not a pointer is HS1015's to report.
    if (typeof ref !== 'string' || !POINTER.test(ref) || served.has(keyOf(ref))) continue;
    const at: CustodyFinding = {
      property: 'ref',
      useIndex,
      owner: use.owner,
      message: '',
      hint: '',
    };
    findings.push({
      ...custodyPosition(source, at),
      message: 'This needs a key that no vault in the program serves.',
      hint: 'Add its pointer to the `serves` list of the vault that holds it, or correct the name.',
    });
  }
  return findings;
}
