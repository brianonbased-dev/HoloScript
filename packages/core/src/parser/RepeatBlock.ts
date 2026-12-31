/**
 * RepeatBlock: say a thing once and how each next one differs (docs/proposals/repeat.md).
 *
 *   repeat 15 {
 *     turn: 30              // each one turned this much further round the middle, in degrees
 *     move: [0, 0.2, 0]     // and moved this much further
 *     object "Step" { ... }
 *   }
 *
 * It means exactly what typing every copy out would mean: the reader puts ordinary objects where
 * the block stands, with their places and turns worked out, so nothing after the reader needs to
 * know about it. The first copy is where the text puts it. "The middle" is the middle of whatever
 * the block is written in. Pure: the objects it is given are left alone.
 */
import type { HoloComposition, HoloObjectDecl, HoloObjectProperty, HoloValue } from './HoloCompositionTypes';

type Three = [number, number, number];
export interface Repeat {
  count: number;
  turn: number;
  move: Three;
}

/** The most copies one block may ask for, and the most a whole text may: a text can come from a stranger. */
export const MOST_COPIES = 1_000;
export const MOST_REPEATED = 5_000;

/** The settings that name another thing (docs/proposals/on-top-of-and-next-to.md). */
const BY_NAME = new Set(['on_top_of', 'next_to']);
const RAD = Math.PI / 180;

export function isThree(value: unknown): value is Three {
  return Array.isArray(value) && value.length === 3 && value.every((n) => typeof n === 'number' && Number.isFinite(n));
}
/** `{ x: 1, y: 2 }` as `[1, 2, 0]`, as ScenePlaceSpelling reads it. Null for what is not a place. */
function asThree(value: unknown): Three | null {
  if (isThree(value)) return value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const sides = Object.keys(value);
  if (!sides.length || !sides.every((side) => 'xyz'.includes(side) && side.length === 1)) return null;
  const { x = 0, y = 0, z = 0 } = value as Record<string, unknown>;
  const three = [x, y, z];
  return isThree(three) ? three : null;
}

/** Far finer than anything that can be seen, and free of 0.30000000000000004. */
const tidy = (n: number) => Math.round(n * 1e6) / 1e6 + 0;

/** A turn (degrees, x then y then z about the thing's own sides) turned further about the upright. */
function turned([x, y, z]: Three, more: number): Three {
  if (!x && !z) return [0, tidy((y + more) % 360), 0];
  const [cx, sx, cy, sy, cz, sz] = [x, y, z].flatMap((n) => [Math.cos(n * RAD), Math.sin(n * RAD)]);
  const [c, s] = [Math.cos(more * RAD), Math.sin(more * RAD)];
  // Rows of the thing's own turn, then the top and bottom rows turned about the upright.
  const top = [cy * cz, -cy * sz, sy];
  const mid = [cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy];
  const low = [sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy];
  const m0 = top.map((n, i) => c * n + s * low[i]);
  const m2 = top.map((n, i) => -s * n + c * low[i]);
  const across = Math.asin(Math.min(1, Math.max(-1, m0[2])));
  // Straight up or down, two of the three turns are the same one: keep it in the first.
  const flat = Math.abs(m0[2]) > 0.9999999;
  const first = flat ? Math.atan2(m2[1], mid[1]) : Math.atan2(-mid[2], m2[2]);
  const last = flat ? 0 : Math.atan2(-m0[1], m0[0]);
  return [tidy(first / RAD), tidy(across / RAD), tidy(last / RAD)];
}

function placed([x, y, z]: Three, { turn, move }: Repeat, times: number): Three {
  const [c, s] = [Math.cos(turn * times * RAD), Math.sin(turn * times * RAD)];
  return [tidy(c * x + s * z + move[0] * times), tidy(y + move[1] * times), tidy(c * z - s * x + move[2] * times)];
}

/** What stops this thing from being repeated, in plain words, or nothing. */
export function cannotRepeat({ name, properties }: HoloObjectDecl, beside: readonly HoloObjectDecl[]): string | undefined {
  const by = properties.find(({ key }) => BY_NAME.has(key));
  if (by && !properties.some(({ key }) => key === 'position') && !beside.some((one) => one.name !== name && JSON.stringify(by.value).includes(JSON.stringify(one.name))))
    return `every "${name}" would stand in the same place, ${by.key.replace(/_/g, ' ')} something that is not repeated: give it a position`;
  const odd = properties.find(({ key, value }) => (key === 'position' || key === 'rotation') && value !== true && !asThree(value));
  return odd && `the ${odd.key} of "${name}" must be three numbers for repeat to work out where the next one goes`;
}

export interface Leaning {
  name: string;
  template: string;
  word: 'position' | 'rotation';
  loc?: { line: number; column: number };
}
/** What this thing leaves for its template to say, and a repeat has to know. The template may come later in the text. */
export function leansOn({ name, template, properties, loc }: HoloObjectDecl, { count, turn }: Repeat): Leaning[] {
  if (!template || count < 2) return [];
  const words = turn ? (['position', 'rotation'] as const) : (['position'] as const);
  return words.filter((word) => !properties.some(({ key }) => key === word)).map((word) => ({ name, template, word, loc: loc?.start }));
}

/** What a thing in a copy is called where it is written, if that may be a part of a template. The template may come later. */
const WRITTEN = Symbol('written');
type Copied = HoloObjectDecl & { [WRITTEN]?: string };

/** Every object in this one, itself first. */
function* everyObject(object: HoloObjectDecl): Generator<HoloObjectDecl> {
  yield object;
  for (const child of object.children ?? []) yield* everyObject(child);
}

/** How many things these are, with everything written inside them. */
export function howMany(objects: readonly HoloObjectDecl[]): number {
  return objects.reduce((sum, object) => sum + [...everyObject(object)].length, 0);
}

/** `name` in what this says, wherever it names another thing. */
function renamed(value: HoloValue, called: (name: string) => string | undefined): HoloValue {
  if (typeof value === 'string') return called(value) ?? value;
  return Array.isArray(value) ? (value.map((one) => renamed(one as HoloValue, called)) as HoloValue) : value;
}

/**
 * What a copy changes in a part of its template is called what that part is called, or it would not be found:
 * the "Trunk" of "Cow 2" is "Trunk", as it is when each cow is typed out. For a whole text, once it is read.
 */
export function nameKeptParts(ast: HoloComposition): void {
  const templates = new Map((ast.templates ?? []).map((one) => [one.name, one]));
  const all: Copied[] = [];
  JSON.stringify(ast, (_key, value) => (value?.type === 'Object' && all.push(value), value));
  /** Gives the parts their names back, and says which those were. */
  const keep = (object: Copied, parts: readonly HoloObjectDecl[], back: Map<string, string>) => {
    for (const child of (object.children ?? []) as Copied[]) {
      const written = child[WRITTEN] ?? child.name;
      const part = parts.find(({ name }) => name === written);
      if (!part) continue;
      if (written !== child.name) back.set(child.name, written);
      child.name = written;
      keep(child, [...(templates.get(part.template ?? '')?.children ?? []), ...(part.children ?? [])], back);
    }
  };
  /** What stands on or next to such a part follows it, unless something here is still called that. */
  const follow = (among: readonly HoloObjectDecl[], back: Map<string, string>) => {
    if (!back.size) return;
    const names = new Set(among.map(({ name }) => name));
    for (const one of among) one.properties = one.properties.map((p) => (BY_NAME.has(p.key) ? { ...p, value: renamed(p.value, (name) => (names.has(name) ? undefined : back.get(name))) } : p));
  };
  const every = new Map<string, string>();
  for (const object of all) {
    const template = templates.get(object.template ?? '');
    if (!template) continue;
    const back = new Map<string, string>();
    keep(object, template.children ?? [], back);
    follow([...everyObject(object)], back);
    for (const [now, written] of back) every.set(now, written);
  }
  follow(all, every);
  for (const one of all) delete one[WRITTEN];
}

/** The copies, first to last. The name of each ends in its number: "Step 1", "Step 2". */
export function repeatObjects(objects: readonly HoloObjectDecl[], repeat: Repeat): HoloObjectDecl[] {
  const names = new Set(objects.flatMap((object) => [...everyObject(object)].map(({ name }) => name)));
  return Array.from({ length: repeat.count }, (_, times) => {
    const called = (name: string) => `${name} ${times + 1}`;
    const follow = (value: HoloValue) => renamed(value, (name) => (names.has(name) ? called(name) : undefined));
    const copy = (object: Copied, outermost: boolean, made: boolean): HoloObjectDecl => {
      const own = (key: string) => object.properties.filter((p) => p.key === key && p.value !== true).pop();
      const place = asThree(own('position')?.value) ?? [0, 0, 0];
      const turn = asThree(own('rotation')?.value) ?? [0, 0, 0];
      const next: HoloObjectProperty[] = object.properties.map((p) => (BY_NAME.has(p.key) ? { ...p, value: follow(p.value) } : p));
      const set = (key: string, value: Three, needed: boolean) => {
        const at = next.map((p) => p.key === key && p.value !== true).lastIndexOf(true);
        if (at >= 0) next[at] = { ...next[at], value };
        else if (needed) next.push({ type: 'ObjectProperty', key, value });
      };
      if (outermost && times) {
        const to = placed(place, repeat, times);
        const round = turned(turn, repeat.turn * times);
        // A thing placed by name is not given a place it did not have.
        set('position', to, to.some(Boolean) && !object.properties.some(({ key }) => BY_NAME.has(key)));
        set('rotation', round, round.some(Boolean));
      }
      const madeFrom = made || !!object.template;
      return {
        ...object,
        ...(made && { [WRITTEN]: object[WRITTEN] ?? object.name }),
        name: called(object.name),
        properties: next,
        ...(object.children ? { children: object.children.map((child) => copy(child, false, madeFrom)) } : {}),
      };
    };
    return objects.map((object) => copy(object, true, false));
  }).flat();
}
