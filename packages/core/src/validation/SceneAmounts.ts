/**
 * What `validate` says of the amounts in a scene: the list of them, as written and as read, and a
 * warning where the picture can not use a number as large or as small as the one that was read.
 */
import { showAmount, showAmountFor, type AmountSetting } from '@holoscript/meaning/amounts';
import type { AmountNote, HoloComposition, SourceLocation } from '../parser/HoloCompositionTypes';
import { isAmount } from './AmountCheck';

/** The picture draws with the nearest number it can use instead of the one that was read. */
export const PICTURE_LIMIT_CODE = 'HS1032' as const;

/**
 * The least and the most the 3D window can use. `bodyOf` and `heatOf` in `@holoscript/r3f-renderer` hold
 * every number to these, and `picture-limits.test.ts` in studio-fresh fails when the two differ.
 */
export const PICTURE_LIMITS = {
  mass: { least: 0.001, most: 100_000, unit: 'kg' },
  temperature: { least: -273.15, most: 5000, unit: '°C' },
} as const;

interface Said {
  key: string;
  value?: unknown;
  amounts?: Record<string, AmountNote>;
  loc?: { start?: SourceLocation };
}
interface Trait {
  name: string;
  config?: Record<string, unknown>;
  amounts?: Record<string, AmountNote>;
  loc?: { start?: SourceLocation };
}
interface Holder {
  type: 'Object' | 'ObjectDecl' | 'Template' | 'Environment';
  name?: string;
  properties?: Said[];
  traits?: Trait[];
  loc?: { start?: SourceLocation };
}

/** Everything that can have an amount, wherever it stands: in a group, a part, an `if`. */
function holders(scene: HoloComposition): Holder[] {
  const found: Holder[] = [];
  const seen = new Set<object>();
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (/^(?:Object|ObjectDecl|Template|Environment)$/.test(String((node as Holder).type)))
      found.push(node as Holder);
    for (const [key, value] of Object.entries(node)) {
      // `directives` and `instanceMetadata` hold what `traits` holds, a second time.
      if (!/^(?:properties|traits|directives|instanceMetadata|loc)$/.test(key)) walk(value);
    }
  };
  walk(scene);
  return found;
}

/** A name or a source on one line of a terminal, whatever is in it. */
const plainly = (text: string): string => text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ');

const nameOf = ({ type, name = '' }: Holder): string =>
  type === 'Environment' ? 'air' : plainly(type === 'Template' ? `template ${name}` : name);

const isBefore = (a: SourceLocation, b: SourceLocation): number =>
  a.line - b.line || a.column - b.column;

/**
 * The amounts in a scene, a line or two for each, in the order they are written. Empty when there are
 * none, so that a scene without units is told nothing new.
 *
 * An amount that a thing has from its template, and that of each copy made by `repeat`, is listed once.
 */
export function listAmounts(scene: HoloComposition): string[] {
  const rows = new Map<AmountNote | string, { at: SourceLocation; lines: string[] }>();
  const plain: { at: SourceLocation; text: string }[] = [];
  const seen = new Set<string>();

  const put = (holder: Holder, place: string, key: string, note: AmountNote, value: unknown): void => {
    const at = note.loc;
    if (seen.has(`${at.line}:${at.column}`)) return;
    seen.add(`${at.line}:${at.column}`);
    const amount = note.amount ?? (isAmount(value) ? value : undefined);
    const name = `${nameOf(holder)} ${key}${place}`;
    const { written, source } = amount ?? { written: String(value), source: undefined };
    if (!amount || (!amount.unit && !amount.how)) {
      plain.push({ at, text: `${name} ${written}${source === undefined ? '' : ` (source: ${plainly(source)})`}` });
      return;
    }
    let read: string;
    if (note.readAs) {
      const { value: number, lo, hi, unit } = showAmountFor(key as AmountSetting, written);
      read = `read as ${number} ${unit}${lo === undefined ? '' : `, between ${lo} and ${hi} ${unit}`}`;
      if (key === 'mass' && !place) read += '; used by exports, not by the picture';
    } else {
      const { lo, hi, unit } = showAmount(written);
      if (amount.how === 'range') read = 'kept as written; no middle is claimed';
      else read = `${lo === undefined ? '' : `${lo} to ${hi}${unit ? ` ${unit}` : ''}; `}kept as written`;
    }
    rows.set(note, {
      at,
      lines: [
        `  ${name}  ${written}  ${read}`,
        `    ${amount.how ? '' : 'how far off: not stated   '}source: ${source === undefined ? 'not given' : plainly(source)}`,
      ],
    });
  };

  for (const holder of holders(scene)) {
    for (const { key, value, amounts = {} } of holder.properties ?? [])
      for (const [name, note] of Object.entries(amounts))
        put(holder, '', name, note, key === 'amounts' ? (value as Record<string, unknown>)[name] : value);
    for (const { name: trait, config = {}, amounts = {} } of holder.traits ?? [])
      for (const [name, note] of Object.entries(amounts))
        put(holder, ` in @${trait}`, name, note, config[name]);
  }

  const inOrder = [...rows.values()].sort((a, b) => isBefore(a.at, b.at));
  plain.sort((a, b) => isBefore(a.at, b.at));
  return [
    ...(inOrder.length ? [`Amounts in this scene: ${inOrder.length}`] : []),
    ...inOrder.flatMap(({ lines }) => lines),
    ...(plain.length ? [`Plain numbers, no unit: ${plain.map(({ text }) => text).join(' · ')}`] : []),
  ];
}

export interface PictureLimit {
  code: typeof PICTURE_LIMIT_CODE;
  message: string;
  suggestion: string;
  loc: SourceLocation;
}

/**
 * The numbers that the picture can not use as they are. `mass: 0` is left alone: it is how people write
 * that a thing stays where it is.
 */
export function checkPictureLimits(scene: HoloComposition): PictureLimit[] {
  const found = new Map<string, PictureLimit>();
  const look = (
    holder: Holder,
    key: keyof typeof PICTURE_LIMITS,
    value: unknown,
    note: AmountNote | undefined,
    near: { start?: SourceLocation } | undefined
  ): void => {
    const { least, most, unit } = PICTURE_LIMITS[key];
    // Below zero kilograms is HS1014.
    if (typeof value !== 'number' || (key === 'mass' && value <= 0)) return;
    if (value >= least && value <= most) return;
    const loc = note?.loc ?? near?.start ?? holder.loc?.start ?? { line: 1, column: 1 };
    const limit = value > most ? most : least;
    const read = note?.amount && `${note.amount.written} (${showAmountFor(key, note.amount.written).value} ${unit})`;
    found.set(`${loc.line}:${loc.column}:${key}`, {
      code: PICTURE_LIMIT_CODE,
      message: `The ${key} of ${nameOf(holder)} is ${read ?? `${value} ${unit}`}, and the picture uses ${limit} ${unit} instead`,
      suggestion: `The picture can use ${least} to ${most} ${unit}. Exports are given the number as it is.`,
      loc: { line: loc.line, column: loc.column },
    });
  };

  for (const holder of holders(scene)) {
    const { properties = [], traits = [] } = holder;
    // A lamp's temperature is the colour of its light, in kelvin.
    const kind = properties.find(({ key }) => key === 'type' || key === 'geometry')?.value;
    const isLamp = typeof kind === 'string' && /light|lamp/i.test(kind);
    for (const { key, value, amounts, loc } of properties) {
      if (key === 'temperature' && !isLamp) look(holder, key, value, amounts?.[key], loc);
      if ((key === 'physics' || key === 'rigidBody') && value && typeof value === 'object')
        look(holder, 'mass', (value as Record<string, unknown>).mass, undefined, loc);
    }
    for (const { name, config, amounts, loc } of traits)
      if (name === 'physics') look(holder, 'mass', config?.mass, amounts?.mass, loc);
  }
  return [...found.values()].sort((a, b) => isBefore(a.loc, b.loc));
}
