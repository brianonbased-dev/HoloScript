/**
 * HS1013: a trait under an older name. The parsers load it as the trait it is now, with its settings
 * under their new names, and say so in a warning, so a scene written before still opens and nothing
 * downstream has to know two names for one job.
 * `@input_mapper` is `@input_map`: both said which key does what.
 */
import { collectTraitUses } from './KnownTraits';
import { normalizeTraitName } from './TraitName';

export const TRAIT_ALIAS_CODE = 'HS1013';

type Settings = Record<string, unknown>;
interface Alias {
  now: string;
  settings: (old: Settings) => Settings;
}

const has = (list: object, word: string) => Object.prototype.hasOwnProperty.call(list, word);
const DEVICES: Readonly<Record<string, string>> = { xr_hands: 'xr', holoscript: 'any' };

/** [{ action, key, modifier }] is how input_mapper listed keys; input_map has { action: [keys] }. */
function byAction(list: unknown): unknown {
  if (!Array.isArray(list)) return list;
  const keys: Record<string, string[]> = {};
  for (const one of list as { action?: unknown; key?: unknown; modifier?: unknown }[]) {
    if (typeof one?.action !== 'string' || typeof one.key !== 'string') continue;
    const key = typeof one.modifier === 'string' && one.modifier ? `${one.modifier}+${one.key}` : one.key;
    keys[one.action] = [...(has(keys, one.action) ? keys[one.action] : []), key];
  }
  return keys;
}

export const TRAIT_ALIASES: Readonly<Record<string, Alias>> = {
  input_mapper: {
    now: 'input_map',
    settings: ({ profile, dead_zone, bindings, ...rest }) => ({
      ...rest,
      ...(profile !== undefined && { device: DEVICES[String(profile)] ?? profile }),
      ...(dead_zone !== undefined && { deadzone: dead_zone }),
      ...(bindings !== undefined && { bindings: byAction(bindings) }),
    }),
  },
};

export interface TraitAliasFound {
  was: string;
  now: string;
  message: string;
  hint: string;
  loc?: { line: number; column: number };
}

/** A `.holo` domain block also lists its traits by name, and keeps settings from its body by name. */
function renameOnDomainBlock(block: Settings, name: string, { now, settings }: Alias): void {
  block.traits = (block.traits as string[]).map((one) => (one === name ? now : one));
  const { [`@${name}`]: old, ...others } = block.properties as Settings;
  if (old) block.properties = { [`@${now}`]: settings(old as Settings), ...others };
}

/** Rename them in `ast`, in place, and say which. */
export function settleTraitAliases(ast: unknown): TraitAliasFound[] {
  const found: TraitAliasFound[] = [];
  for (const { trait, owner, name } of collectTraitUses(ast)) {
    const was = normalizeTraitName(name);
    if (!has(TRAIT_ALIASES, was)) continue;
    const { now, settings } = TRAIT_ALIASES[was];
    trait.name = now;
    trait.config = settings((trait.config ?? {}) as Settings);
    // `.hsplus` keeps the settings a second time, by name, on the thing that holds the trait.
    if (owner?.traits instanceof Map && owner.traits.has(name)) {
      owner.traits.delete(name);
      owner.traits.set(now, trait.config);
    }
    if (owner?.type === 'DomainBlock') renameOnDomainBlock(owner, name, TRAIT_ALIASES[was]);
    found.push({
      was,
      now,
      message: `"@${was}" is an older name for "@${now}", and was read as that.`,
      hint: `Write @${now}.`,
      loc: (owner?.loc as { start?: { line: number; column: number } } | undefined)?.start,
    });
  }
  return found;
}
