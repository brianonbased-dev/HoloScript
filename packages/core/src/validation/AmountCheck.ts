/**
 * Amounts in a scene: the codes of what is refused, and the two checks that need the whole scene.
 * The rules are in docs of the amounts design; what reads an amount is `parser/HoloCompositionParser.ts`.
 */
import type { Amount, AmountRefusalKind } from '@holoscript/meaning/amounts';
import type {
  AmountNote,
  AmountReader,
  HoloComposition,
  HoloValue,
} from '../parser/HoloCompositionTypes';

/** Something stands after a number and would be lost. */
export const AFTER_NUMBER_CODE = 'HS1040' as const;
/** The word after a number is not a unit sign: `520 pounds`. */
export const NOT_A_UNIT_CODE = 'HS1041' as const;
/** A unit of another kind than the setting's: `mass: 5 m`. */
export const WRONG_KIND_CODE = 'HS1042' as const;
/** A range where one number is needed: `mass: 4 to 6 kg`. */
export const RANGE_CODE = 'HS1043' as const;
/** How far off it may be, or a range, that is not written right: `45 in ± 1 cm`. */
export const ILL_FORMED_CODE = 'HS1044' as const;
/** A number, or one of its limits, that no real thing could have: `temperature: -500 °F`. */
export const IMPOSSIBLE_AMOUNT_CODE = 'HS1045' as const;
/** A number too large, too small or too long to hold. */
export const SIZE_CODE = 'HS1046' as const;
/** A setting, a line of `amounts`, or the group itself, written twice. */
export const TWICE_CODE = 'HS1047' as const;
/** `amounts` that is not a group, or a line in it that is not a name and a number. */
export const GROUP_CODE = 'HS1048' as const;
/** An amount of another kind than the same line in the template. */
export const OTHER_KIND_CODE = 'HS1049' as const;
/** An amount after the end of the composition, where nothing is read. */
export const NOT_READ_CODE = 'HS1050' as const;
/** The words after an amount that say where it came from, written wrong, or written as a `source:` line. */
export const SOURCE_CODE = 'HS1051' as const;

export const REFUSAL_CODES: Record<AmountRefusalKind, string> = {
  'not-a-number': AFTER_NUMBER_CODE,
  'not-a-unit': NOT_A_UNIT_CODE,
  'wrong-kind': WRONG_KIND_CODE,
  'range-not-allowed': RANGE_CODE,
  'ill-formed': ILL_FORMED_CODE,
  impossible: IMPOSSIBLE_AMOUNT_CODE,
  'too-large-or-small': SIZE_CODE,
};

export interface AmountFinding {
  code: string;
  message: string;
  suggestion: string;
  loc: { line: number; column: number };
}

export const isAmount = (value: unknown): value is Amount =>
  typeof value === 'object' &&
  value !== null &&
  (value as Amount).type === 'Amount' &&
  typeof (value as Amount).written === 'string';

interface Said {
  key: string;
  value?: unknown;
  amounts?: Record<string, AmountNote>;
}
/** A thing, a template or a part, as far as this looks. */
interface Holder {
  name: string;
  template?: string;
  properties?: Said[];
  traits?: { config?: Record<string, HoloValue>; amounts?: Record<string, AmountNote> }[];
  children?: Holder[];
}

const groupOf = (holder: Holder): Said | undefined =>
  holder.properties?.find(({ key, amounts }) => key === 'amounts' && amounts);

type UnitOfSign = AmountReader['unitOfSign'];

/** What a line of `amounts` is a number of: `mass`, `time`, or a plain count. */
const kindIn =
  (unitOfSign: UnitOfSign) =>
  (value: unknown): string =>
    isAmount(value) && value.unit ? unitOfSign(value.unit)!.kind : 'plain';
const inWords = (kind: string): string => (kind === 'plain' ? 'a plain number' : `a ${kind}`);

/** Each thing in the scene, with what it is made from: its template, and the part it changes. */
function eachThing(
  scene: HoloComposition,
  visit: (thing: Holder, madeFrom: { of: Holder; name: string }[]) => void
): void {
  const templates = new Map((scene.templates ?? []).map((one) => [one.name, one as Holder]));
  /** `holder` and all it is made from, the nearest first. */
  const line = (holder: Holder, seen: Holder[] = []): Holder[] => {
    const from = holder.template === undefined ? undefined : templates.get(holder.template);
    return !from || seen.includes(from) ? [holder] : [holder, ...line(from, [...seen, from])];
  };
  const walk = (thing: Holder, changed: { of: Holder; name: string }[]): void => {
    const own = line(thing)
      .slice(1)
      .map((of) => ({ of, name: of.name }));
    const madeFrom = [...changed, ...own];
    visit(thing, madeFrom);
    for (const part of thing.children ?? []) {
      const same = madeFrom.flatMap(({ of, name }) =>
        (of.children ?? [])
          .filter((one) => one.name === part.name)
          .flatMap((one) => line(one).map((each) => ({ of: each, name })))
      );
      walk(part, same);
    }
  };
  for (const template of templates.values())
    for (const part of template.children ?? []) walk(part, []);
  const groups = (scene.spatialGroups ?? []) as { objects?: Holder[]; groups?: unknown[] }[];
  const inGroup = (group: { objects?: Holder[]; groups?: unknown[] }): void => {
    for (const thing of group.objects ?? []) walk(thing, []);
    for (const inner of group.groups ?? []) inGroup(inner as { objects?: Holder[] });
  };
  for (const thing of (scene.objects ?? []) as Holder[]) walk(thing, []);
  groups.forEach(inGroup);
}

/** `.glb`, `.gltf?v=2`: a text that ends like the name of a file. */
const LIKE_A_FILE = /\.[a-z][a-z0-9]{1,4}(?:[?#].*)?$|^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * A line of `amounts` that is another kind of number than the same line in the template, and a
 * `source:` line that was meant for an amount: on a thing that names the file of its 3D model.
 */
export function checkAmounts(scene: HoloComposition, unitOfSign: UnitOfSign): AmountFinding[] {
  const kindOf = kindIn(unitOfSign);
  const found = new Map<string, AmountFinding>();
  const add = (finding: AmountFinding): void => {
    const { code, loc } = finding;
    found.set(`${code}:${loc.line}:${loc.column}`, finding);
  };

  const sourceLine = (holder: Holder): void => {
    const text = holder.properties?.find(({ key }) => key === 'source')?.value;
    if (typeof text !== 'string' || LIKE_A_FILE.test(text.trim())) return;
    const group = groupOf(holder);
    const notes = [
      ...[...(holder.properties ?? []), ...(holder.traits ?? [])]
        .flatMap(({ amounts }) => Object.values(amounts ?? {}))
        .filter(({ amount }) => amount),
      ...Object.entries(group?.amounts ?? {})
        .filter(([name]) => isAmount((group!.value as Record<string, unknown>)[name]))
        .map(([, note]) => note),
    ];
    if (!notes.length) return;
    add({
      code: SOURCE_CODE,
      message: `\`source: "${text}"\` on "${holder.name}" names the file of its 3D model, and this is not one`,
      suggestion: `To say where an amount came from, write source "${text}" after it, with no colon.`,
      loc: notes[0].loc,
    });
  };
  for (const template of (scene.templates ?? []) as Holder[]) sourceLine(template);

  eachThing(scene, (thing, madeFrom) => {
    sourceLine(thing);
    const group = groupOf(thing);
    for (const [name, note] of Object.entries(group?.amounts ?? {})) {
      const from = madeFrom.find(({ of }) => groupOf(of)?.amounts?.[name]);
      if (!from) continue;
      const kind = kindOf((group!.value as Record<string, unknown>)[name]);
      const given = (groupOf(from.of)!.value as Record<string, unknown>)[name];
      if (kind === kindOf(given)) continue;
      const written = isAmount(given) ? given.written : String(given);
      add({
        code: OTHER_KIND_CODE,
        message: `"${name}" is ${inWords(kind)} here and ${inWords(kindOf(given))} in the template "${from.name}", which says ${written}`,
        suggestion: `Write it in the same kind of unit, or give it a name of its own.`,
        loc: note.loc,
      });
    }
  });
  return [...found.values()].sort((a, b) => a.loc.line - b.loc.line || a.loc.column - b.loc.column);
}
