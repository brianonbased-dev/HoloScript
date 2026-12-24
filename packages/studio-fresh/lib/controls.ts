/**
 * controls: the choices under the 3D window while somebody walks in it: what visitors may do, how
 * that is shown to them, and when it goes away.
 *
 * Each choice is written into the scene's own text, as its `controls` block (core's
 * SceneControlWords.ts), so it goes wherever the scene goes. The scene's data is changed in the same
 * way, so no request is sent; test/controls.test.ts holds the two together.
 *
 * What visitors may do is the first world's own. How it is shown, and for how long, is the same in
 * every world of the scene: a control that looks one way here and another way there is harder to learn.
 */
import { outline } from './gatherParts';

type Kind = 'moves' | 'show' | 'until';
type Look = { moves: string[]; show: string; until: string | number };
type Choice = { id: string; label: string };
export type ControlChoices = { moves: Choice[]; show: Choice[]; until: Choice[] };

/** As a scene is that says nothing about it. */
const PLAIN: Look = { moves: [], show: 'words', until: 'always' };
const MOVES = [['jump', 'Jump'], ['crouch', 'Crouch'], ['prone', 'Lie down'], ['fly', 'Fly']] as const;
const SHOW = [['shapes', 'Shapes'], ['words', 'Words'], ['both', 'Shapes and words'], ['none', 'Nothing']] as const;
const UNTIL = [['used', 'Once used'], ['10', 'After 10 seconds'], ['always', 'Never']] as const;

type Node = { type?: unknown; controls?: Partial<Look>; children?: unknown };

function lookOf(scene: unknown): Look {
  return { ...PLAIN, ...((scene as Node | null)?.controls ?? {}) };
}

/** What can be chosen, with a tick on what is chosen now. */
export function controlChoices(scene: unknown): ControlChoices {
  const { moves, show, until } = lookOf(scene);
  const ticked = (list: readonly (readonly [string, string])[], on: (id: string) => boolean) =>
    list.map(([id, said]) => ({ id, label: on(id) ? `✓ ${said}` : said }));
  const own = typeof until === 'number' && String(until) !== '10' ? [[String(until), `After ${until} seconds`] as const] : [];
  return {
    moves: ticked(MOVES, (id) => moves.includes(id)),
    show: ticked(SHOW, (id) => id === show),
    until: ticked([...UNTIL.slice(0, 2), ...own, ...UNTIL.slice(2)], (id) => id === String(until)),
  };
}

const said = (value: string[] | string | number) => (Array.isArray(value) ? `[${value.map((one) => `"${one}"`).join(', ')}]` : typeof value === 'number' ? String(value) : `"${value}"`);

/** Notes, quoted text, brackets, words, numbers and marks. */
const PIECE = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[A-Za-z_$][\w$]*|-?[\d.]+|\S/g;
type Piece = { text: string; start: number; end: number; depth: number };
/** The pieces from `from` to `to`, without the notes, and how many brackets deep each is. */
function pieces(code: string, from: number, to: number): Piece[] {
  let depth = 0;
  const all: Piece[] = [];
  for (const { 0: text, index } of code.slice(from, to).matchAll(PIECE)) {
    if (text.startsWith('//') || text.startsWith('/*')) continue;
    if (/^[}\])]$/.test(text)) depth--;
    all.push({ text, start: from + index, end: from + index + text.length, depth });
    if (/^[{[(]$/.test(text)) depth++;
  }
  return all;
}

/** One world's text with `kind` set in its `controls` block, which is made where there is none and `make` says so. */
function setIn(code: string, open: number, end: number, kind: Kind, look: Look, make: boolean): string {
  const all = pieces(code, open, end - 1);
  const chosen = said(kind === 'moves' ? look.moves : kind === 'show' ? look.show : look.until);
  const at = all.findIndex(({ text, depth }, i) => depth === 0 && text === 'controls' && all.at(i + 1)?.text === '{');
  if (at < 0) {
    if (!make) return code;
    const block = `\n  controls { moves: ${said(look.moves)} show: ${said(look.show)} until: ${said(look.until)} }`;
    return code.slice(0, open) + block + code.slice(open);
  }
  const inside = all.at(at + 1)!.end;
  const key = all.findIndex(({ text, depth }, i) => i > at && depth === 1 && text === kind && all.at(i + 1)?.text === ':');
  const closes = all.findIndex(({ text, depth }, i) => i > at && depth === 0 && text === '}');
  if (key < 0 || key > closes) return `${code.slice(0, inside)} ${kind}: ${chosen}${code.slice(inside)}`;
  const first = all.at(key + 2)!;
  const last = first.text === '[' || first.text === '{' ? all.find(({ depth, start }) => depth === first.depth && start > first.start)! : first;
  return code.slice(0, first.start) + chosen + code.slice(last.end);
}

/** The scene, text and data, with one choice made in it. The same scene when it is not a choice. */
export function chooseControl(code: string, scene: unknown, kind: unknown, id: unknown): { code: string; scene: unknown } {
  const worlds = outline(code)?.compositions;
  const now = lookOf(scene);
  const same = { code, scene };
  if (!worlds?.length || typeof id !== 'string') return same;
  let look: Look;
  if (kind === 'moves' && MOVES.some(([one]) => one === id)) {
    look = { ...now, moves: MOVES.map(([one]) => one).filter((one) => now.moves.includes(one) !== (one === id)) };
  } else if (kind === 'show' && SHOW.some(([one]) => one === id)) look = { ...now, show: id };
  else if (kind === 'until' && controlChoices(scene).until.some((one) => one.id === id)) look = { ...now, until: /^[\d.]+$/.test(id) ? Number(id) : id };
  else return same;

  const everywhere = kind !== 'moves';
  let text = code;
  // From the last to the first, so that the places of the others stay right.
  for (const { open, end } of everywhere ? [...worlds].reverse() : worlds.slice(0, 1)) text = setIn(text, open, end, kind, look, open === worlds.at(0)!.open);
  const { children } = scene as Node;
  const others = (world: Node): Node =>
    everywhere && world.type === 'World' && world.controls
      ? { ...world, controls: { ...world.controls, ...(kind === 'show' ? { show: look.show } : { until: look.until }) } }
      : world;
  return { code: text, scene: { ...(scene as Node), controls: look, children: Array.isArray(children) ? children.map(others) : children } };
}
