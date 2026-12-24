/**
 * controls: the choices under the 3D window while somebody walks in it: what people can do there,
 * how that is shown to them, and when the words go away.
 *
 * Each choice is written into the scene's own text: what they can do in the `@moves` of the Way they
 * are in (core's SceneWays.ts), the rest in the `controls` block (SceneControlWords.ts). So it goes
 * wherever the scene goes. The scene's data is changed in the same way, so no request is sent;
 * test/controls.test.ts holds the two together.
 *
 * What people can do is the first world's own. How it is shown, and for how long, is the same in
 * every world of the scene: a control that looks one way here and another way there is harder to learn.
 */
import { outline } from './gatherParts';

type Kind = 'show' | 'until';
type Look = { show: string; until: string | number };
type Choice = { id: string; label: string };
export type ControlChoices = { moves: Choice[]; show: Choice[]; until: Choice[] };

/** As a scene is that says nothing about it. */
const PLAIN: Look = { show: 'icons', until: 'used' };
/** The language's own moves, but for walking, which stays, with their icons (core's ViewsAndMoves.ts). */
export const MOVES = [['run', 'Run', 'run'], ['jump', 'Jump', 'jump'], ['crouch', 'Crouch', 'crouch'], ['prone', 'Lie down', 'prone'], ['fly', 'Fly', 'fly'], ['interact', 'Use', 'hand']] as const;
const SHOW = [['icons', 'Icons'], ['shapes', 'Shapes']] as const;
const UNTIL = [['used', 'Once used'], ['10', 'After 10 seconds'], ['always', 'Never']] as const;

type Move = { name: string; label: string; icon: string };
type Way = { name: string; icon: string; body: { of?: string; of_any?: string; control: string } | null; view: { kind: string; also: string[] }; moves: Move[] };
type Node = { type?: unknown; controls?: Partial<Look>; ways?: Way[]; startWay?: string; waysLeftOut?: unknown; children?: unknown };

/** What people do in a scene that has no Ways (core's WALK_AROUND). */
export const WALK_AROUND: Way = {
  name: 'Walk around',
  icon: 'walk',
  body: { control: 'drive' },
  view: { kind: 'first_person', also: [] },
  moves: [{ name: 'walk', label: 'Walk', icon: 'walk' }, { name: 'run', label: 'Run', icon: 'run' }, { name: 'jump', label: 'Jump', icon: 'jump' }],
};
/** The Way they are in, or null where it is not one they walk in here, so there is nothing to choose. */
function wayOf(scene: unknown): Way | null {
  const { ways, startWay, waysLeftOut } = (scene ?? {}) as Node;
  if (!ways?.length) return waysLeftOut ? null : WALK_AROUND;
  const way = ways.find(({ name }) => name === startWay);
  const { body } = way ?? { body: null };
  return way && body && !body.of && !body.of_any && body.control === 'drive' && (way.view.kind === 'first_person' || way.view.kind === 'third_person') ? way : null;
}

function lookOf(scene: unknown): Look {
  const { show = PLAIN.show, until = PLAIN.until, ...more } = (scene as Node | null)?.controls ?? {};
  return { ...more, show, until };
}

/** What can be chosen, with a tick on what is chosen now. */
export function controlChoices(scene: unknown): ControlChoices {
  const { show, until } = lookOf(scene);
  const way = wayOf(scene);
  const ticked = (list: readonly (readonly [string, string, ...string[]])[], on: (id: string) => boolean) =>
    list.map(([id, said]) => ({ id, label: on(id) ? `✓ ${said}` : said }));
  const own = typeof until === 'number' && String(until) !== '10' ? [[String(until), `After ${until} seconds`] as const] : [];
  return {
    moves: way ? ticked(MOVES, (id) => way.moves.some(({ name }) => name === id)) : [],
    show: ticked(SHOW, (id) => id === show),
    until: ticked([...UNTIL.slice(0, 2), ...own, ...UNTIL.slice(2)], (id) => id === String(until)),
  };
}

const said = (value: string | number) => (typeof value === 'number' ? String(value) : `"${value}"`);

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
  const chosen = said(kind === 'show' ? look.show : look.until);
  const at = all.findIndex(({ text, depth }, i) => depth === 0 && text === 'controls' && all.at(i + 1)?.text === '{');
  if (at < 0) {
    if (!make) return code;
    const block = `\n  controls { show: ${said(look.show)} until: ${said(look.until)} }`;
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

/** One world's text with a move put into its Way, or taken out of it. The same text when the Way is not found in it. */
function moveIn(code: string, open: number, end: number, scene: Node, move: string): string {
  if (!scene.ways?.length) {
    const moves = [...WALK_AROUND.moves.map(({ name }) => name).filter((name) => name !== move), ...(WALK_AROUND.moves.some(({ name }) => name === move) ? [] : [move])];
    return `${code.slice(0, open)}\n  way "${WALK_AROUND.name}" { icon: "${WALK_AROUND.icon}" @body {} @moves { ${moves.join(', ')} } }${code.slice(open)}`;
  }
  const all = pieces(code, open, end - 1);
  const way = all.findIndex(({ text, depth }, i) => depth === 0 && text === 'way' && all.at(i + 1)?.text.slice(1, -1).trim() === scene.startWay && all.at(i + 2)?.text === '{');
  if (way < 0) return code;
  const wayEnds = all.findIndex(({ text, depth }, i) => i > way && depth === 0 && text === '}');
  const list = all.findIndex(({ text, depth }, i) => i > way && i < wayEnds && depth === 1 && text === 'moves' && all.at(i - 1)?.text === '@');
  if (list < 0) {
    const { end: inside } = all.at(way + 2)!;
    return `${code.slice(0, inside)} @moves { ${move} }${code.slice(inside)}`;
  }
  const closes = all.findIndex(({ text, depth }, i) => i > list && depth === 1 && text === '}');
  const at = all.findIndex(({ text, depth }, i) => i > list && i < closes && depth === 2 && text === move);
  if (at < 0) {
    const last = all.at(closes - 1)!;
    return `${code.slice(0, last.end)}${/^[{,]$/.test(last.text) ? '' : ','} ${move}${code.slice(last.end)}`;
  }
  let to = at;
  if (all.at(at + 1)?.text === ':') to = all.findIndex(({ text, depth }, i) => i > at && depth === 2 && text === '}');
  const before = all.at(at - 1)!;
  // The comma after it goes with it, or, where it is the last, the one before.
  if (all.at(to + 1)?.text === ',') return code.slice(0, all.at(at)!.start) + code.slice(all.at(to + 1)!.end).replace(/^ +/, '');
  return code.slice(0, before.text === ',' ? before.start : all.at(at)!.start) + code.slice(all.at(to)!.end);
}

/** The scene, text and data, with a move people can do added, or taken away. */
function chooseMove(code: string, scene: Node, world: { open: number; end: number }, id: string): { code: string; scene: unknown } {
  const way = wayOf(scene);
  const move = MOVES.find(([one]) => one === id);
  if (!way || !move) return { code, scene };
  const text = moveIn(code, world.open, world.end, scene, id);
  if (text === code) return { code, scene };
  const rest = way.moves.filter(({ name }) => name !== id);
  const next: Way = { ...way, moves: rest.length < way.moves.length ? rest : [...rest, { name: id, label: move[1], icon: move[2] }] };
  const ways = scene.ways?.length ? scene.ways.map((one) => (one === way ? next : one)) : [next];
  return { code: text, scene: { ...scene, ways, startWay: way.name } };
}

/** The scene, text and data, with one choice made in it. The same scene when it is not a choice. */
export function chooseControl(code: string, scene: unknown, kind: unknown, id: unknown): { code: string; scene: unknown } {
  const worlds = outline(code)?.compositions;
  const now = lookOf(scene);
  const same = { code, scene };
  if (!worlds?.length || typeof id !== 'string') return same;
  if (kind === 'moves') return chooseMove(code, scene as Node, worlds.at(0)!, id);
  let look: Look;
  if (kind === 'show' && SHOW.some(([one]) => one === id)) look = { ...now, show: id };
  else if (kind === 'until' && controlChoices(scene).until.some((one) => one.id === id)) look = { ...now, until: /^[\d.]+$/.test(id) ? Number(id) : id };
  else return same;

  let text = code;
  // From the last to the first, so that the places of the others stay right.
  for (const { open, end } of [...worlds].reverse()) text = setIn(text, open, end, kind, look, open === worlds.at(0)!.open);
  const { children } = scene as Node;
  const others = (world: Node): Node =>
    world.type === 'World' && world.controls
      ? { ...world, controls: { ...world.controls, ...(kind === 'show' ? { show: look.show } : { until: look.until }) } }
      : world;
  return { code: text, scene: { ...(scene as Node), controls: look, children: Array.isArray(children) ? children.map(others) : children } };
}
