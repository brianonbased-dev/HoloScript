/**
 * whichOne: which things in the scene a request is about ("the middle lamp", "it", "all the cups").
 * Joseph's yes, 2026-12-25: look first, ask last. In order: the words, what was just tapped or
 * changed, what is in the scene, a guess that is said out loud. A question comes last, and only when
 * a wrong guess would lose something and the choices do not look the same.
 *
 * No AI is asked, nothing is sent, and the same words about the same scene give the same answer.
 */
type Node = { type?: unknown; id?: unknown; children?: unknown; props?: Record<string, unknown>; askFirst?: unknown; askFirstSaid?: unknown; animations?: unknown };
/**
 * `path` is its name after the names of what it is part of: "Lamp 2/Flame". `asks` is every kind of change to it
 * that gets a question first, when the scene says `ask_first` (core's SceneAskFirst.ts).
 */
export type Thing = { path: string; name: string; heads: string[]; words: string[]; number: number; at: number[]; reach: number; look: string; colour: string; own: string; asks?: string[]; said?: string[]; plays?: string };
/** What was tapped or changed last, and all it was picked from when that was a guess. */
export type Just = { paths: string[]; all?: string[] };
export type Which =
  /** `again`: what was asked before, for these and not for the ones guessed then. */
  | { kind: 'do'; things: string[]; took?: string; again?: true }
  | { kind: 'guess'; things: string[]; all: string[]; what: string; took?: string }
  | { kind: 'ask'; all: string[]; what: string }
  | { kind: 'not there'; what: string }
  | { kind: 'open' };

const set = (text: string) => new Set(text.split(' '));
const COLOURS = 'red 220 40 40, orange 255 140 30, yellow 245 215 50, green 60 160 70, blue 50 110 230, purple 140 60 190, pink 250 150 190, brown 125 80 45, black 20 20 20, white 248 248 248, gray 128 128 128'.split(', ').map((one) => one.split(' '));
export const COLOUR = new Set(COLOURS.map(([name]) => name));
/** Other words for the same thing, or for the kind of thing it is. The first is what the rest may be called too. */
const SAME = ['lamp light lantern', 'flame fire', 'cup mug', 'sofa couch settee', 'rug carpet', 'car automobile vehicle', 'truck vehicle', 'bike bicycle', 'sphere ball orb', 'ball sphere orb', 'box cube block crate', 'cube box block', 'ground floor grass', 'floor ground', 'path road', 'dog puppy animal pet', 'cat kitten animal pet', 'horse animal', 'bird animal', 'cow animal', 'rose flower', 'tulip flower', 'daisy flower', 'sunflower flower', 'lily flower', 'oak tree', 'pine tree', 'palm tree', 'person man woman figure', 'pond water', 'picture painting', 'torus ring donut'].map((one) => one.split(' '));
const NEW = /^(?!.*\b(?:hole|dent|crack|mark|notch|slot|scar|scratch|name|initials)s? (?:in|on|into|onto|through|across)\b)(?:.*\b(?:add|create|draw|plant|spawn|insert|another|more|new)\b|(?:please )?(?:put|make|build|place|hang|give me|i want|i need)(?: me)? (?:an?|some|two|three|four|five|six|ten) (?!(?:the|them|these|those|my)\b|.*\b(?:bigger|smaller|taller|shorter|brighter|darker)\b))/;
/** Changes that lose nothing: how a thing looks, moves, stands and is lit. Any other word may lose something, so it is asked about. */
export const SAFE = /^(?:(?:can|could|would|you|i|i'd|want|like|to|now|just|then|also|let's) |(?:let|have) (?:\w+ ){1,3}?)*(?:make|turn|change|paint|colou?r|dye|tint|recolou?r|move|put|place|bring|push|pull|slide|drag|shift|nudge|raise|lift|lower|hang|stand|lay|lean|set|stack|line|cent(?:er|re)|align|rotate|spin|twist|tilt|flip|swing|sway|bounce|float|fly|jump|roll|wobble|shake|animate|start|stop|scale|resize|increase|decrease|reduce|double|halve|straighten|soften|warm|cool|round|smooth|stretch|squash|shrink|grow|enlarge|widen|lengthen|shorten|hide|show|light|dim|brighten|darken|lighten|glow|polish|switch|point|aim|face|copy|duplicate|clone|repeat|name|rename|call|give)\b|\btoo \w+$|\b(?:should|needs?|be)\b(?! \w+(?:ed|en)\b)|\b(?:bigg|small|larg|tall|short|long|wid|narrow|thick|thinn|high|low|bright|dark|light|fast|slow|round|smooth|clos|near|warm|cool)er\b/;
/** What loses something though its first word is a safe one. */
export const LOSES = /\b(?:permanent(?:ly)?|forever|for good|broken|apart|disappear|vanish|on fire|change .+ to an? \w+$|(?:turn|make|change|put|split) .+ into (?:an?|two|pieces|bits)|change .+ for|(?:give|put|turn) .+ away|start .+ (?:over|again))\b/;
/** What comes before the thing that is saved over: "save this over", "use this instead of". */
const ONTO = /\b(?:(?:save|write|copy|paste|paint) (?:[^,]+ )?over|(?:use|put|have|let) [^,]+ (?:instead|in place|the place) of) (?=(?:the|my|this|that|our|all|one)\b|\p{L}+'s )/u;
/** Of the scene as a whole, and not of one thing in it. */
const WHOLE = set('scene everything world place room sky weather night day daytime nighttime morning evening sunset sunrise dawn dusk rain raining rainy snow snowing snowy fog foggy windy stormy sunny cloudy dark mood music sound view camera background lighting lights sun moon time colours colors whole thing name air summer winter spring autumn christmas halloween spooky cosy cozy cheerful');
const THE = set('same the that this my those these all every each both our his her their a an any one');
const NEAR = /\b(?:(?:nearest|closest)(?: to)?(?= the\b)|next to|close to|on top of|in front of|on|under|near|beside|behind|by|above|below|over|in|inside|into|onto|through|across|around|to|towards?|with|from|at|than|like|between|against|of)\b/;
const ORDER = new Map('first second third fourth fifth sixth seventh eighth ninth tenth last'.split(' ').map((word, i) => [word, word === 'last' ? -1 : i]));
const COUNT = new Map<string, number>([['one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5], ['couple', 2]]);
const HERE = set('left right middle center centre leftmost rightmost front back nearest closest farthest furthest last big biggest large largest tall tallest long longest small smallest little tiny short shortest other others rest');

/** Words that tell one thing from the others of its kind. */
const TELLS = new Set([...HERE, ...ORDER.keys(), ...COLOUR]);
const SIDE = new RegExp(`\\b(?:left|right|middle|center|front|back|${[...ORDER.keys()].join('|')})\\b`);
const HAS = new RegExp(`\\b(?:${[...TELLS].join('|')})$`);
/** Said on its own, it is of what was just changed: "bigger", "a bit more". */
const MORE = /^(?:a |even |much |now |bit |little |too |please |more |less |again |\w+er )*(?:more|less|again|\w+er)(?: please)?$/;

export const one = (word: string) => (/(?:ss|us|is)$/.test(word) || word.length < 4 ? word : word.replace(/ies$/, 'y').replace(/(ch|sh|x|ss)es$/, '$1').replace(/ves$/, 'f').replace(/s$/, ''));
const wordsOf = (text: string) => text.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([a-z])(\d)/gi, '$1 $2').toLowerCase().replace(/colour/g, 'color').replace(/\bgrey\b/g, 'gray').match(/[\p{L}]+|\d+/gu) ?? [];
const lastThe = (words: string[]) => words.reduce((at, word, i) => (THE.has(word) ? i : at), -1);
const alike = (word: string) => [word, ...SAME.filter(([first]) => first === word).flat()];

function colourOf(value: unknown): string {
  const hex = typeof value === 'string' && /^#([\da-f]{6})/i.exec(value)?.[1];
  if (!hex) return typeof value === 'string' ? value.toLowerCase().replace('grey', 'gray') : '';
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const far = ([, x, y, z]: string[]) => (r - +x) ** 2 + (g - +y) ** 2 + (b - +z) ** 2;
  return COLOURS.reduce((best, next) => (far(next) < far(best) ? next : best))[0];
}
const three = (value: unknown, or: number): number[] => (Array.isArray(value) ? value : [value, value, value]).map((n) => (typeof n === 'number' ? n : or));

/** What the scene, or one thing in it, says itself about asking first. */
export function saidBy(node: unknown): string[] {
  const said = (node as Node | null)?.askFirstSaid;
  return Array.isArray(said) ? said.map(String) : [];
}

/** Everything in the first world with a name, parts too. */
export function thingsIn(scene: unknown, code = ''): Thing[] {
  const made = new Map([...code.matchAll(/"([^"\n]+)"\s+using\s+"([^"\n]+)"/g)].map(([, name, template]) => [name, template]));
  const things: Thing[] = [];
  const visit = (node: Node, owner: string, from: number[]): { reach: number; look: string } => {
    const { props = {}, id, type } = node;
    const at = three(props.position, 0).map((n, i) => n + (from.at(i) ?? 0));
    const colour = colourOf(props.color ?? (props.materialProps as { color?: unknown } | undefined)?.color);
    const own = Math.max(0, ...(Array.isArray(props.args) ? props.args : []).slice(0, props.hsType === 'sphere' ? 1 : /^(?:box|cube|cylinder)$/.test(String(props.hsType)) ? 3 : 2).filter((n) => typeof n === 'number')) * Math.max(...three(props.scale, 1));
    const name = typeof id === 'string' ? id : '';
    let [path, twins] = [owner + name, 1];
    while (name && things.some((thing) => thing.path === path)) path = `${owner}${name}#${++twins}`;
    const thing: Thing = { path, name, heads: [], words: [], number: 0, at, reach: 0, look: '', colour, own: JSON.stringify([type, props, (node as { whenThen?: unknown }).whenThen, (node as { remembers?: unknown }).remembers]) };
    if (Array.isArray(node.askFirst)) [thing.asks, thing.said, thing.plays] = [node.askFirst.map(String), saidBy(node), JSON.stringify(node.animations ?? [])];
    if (name && owner !== null && type !== 'Camera') things.push(thing);
    const parts = (Array.isArray(node.children) ? (node.children as Node[]) : []).filter((child) => child && child.type !== 'World');
    const seen = parts.map((child) => visit(child, name ? `${path}/` : owner, at));
    const kinds = [name, made.get(name) ?? '', String(props.hsType ?? ''), String(type ?? '').replace(/^.*Light$/, 'light')].map((text) => wordsOf(text).filter((word) => !/^\d/.test(word)));
    thing.heads = [...new Set(kinds.flatMap((words) => alike(one(words.at(-1) ?? ''))))].filter(Boolean);
    thing.words = [...kinds[0], ...kinds[1], colour, ...(seen.length ? things.filter((part) => part.path.startsWith(`${path}/`)).flatMap(({ words }) => words.filter((word) => COLOUR.has(word))) : [])];
    thing.number = Number(/(\d+)\s*$/.exec(name)?.[1] ?? 0);
    thing.reach = Math.max(own, ...parts.map((child, i) => seen.at(i)!.reach + Math.max(...three(child.props?.position, 0).map(Math.abs))));
    thing.look = JSON.stringify([props.hsType, props.args, props.scale, colour, seen.map(({ look }) => look)]);
    return thing;
  };
  for (const child of ((scene as Node | null)?.children ?? []) as Node[]) if (child?.type !== 'World') visit(child, '', []);
  return things;
}

/** Two letters changed round, or one too many or too few, in a word long enough to know. */
function slip(a: string, b: string): boolean {
  if (a === b.replace(/(.)$/, '$1$1') || (a.length === 4 && a !== b && [...a].sort().join() === [...b].sort().join())) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a.charAt(i) === b.charAt(i)) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y || y.slice(1) === x || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

type Found = { things: Thing[]; sure: boolean; what: string; took?: string; missing?: boolean; marked?: boolean; some?: number };

export function whichOne(scene: unknown, request: string, just: Just = { paths: [] }, code = ''): Which {
  const things = thingsIn(scene, code);
  const of = (paths: readonly string[] = []) => things.filter(({ path }) => paths.includes(path));
  const recent = of(just.paths);
  const text = ` ${request} `.toLowerCase().replace(/[’`]/g, "'").replace(/colour/g, 'color').replace(/\bgrey\b/g, 'gray').replace(/\b(the|that|this|my) ([\w -]+?)'s ([a-z]+)/g, '$1 $3 of the $2').replace(/(?:[^\p{L}\d',.]|\bplease\b)+/gu, ' ').replace(/\b(one|two|three|four|five|both|all|any|each|every|some) of (?=the|them|these|those|my)/g, '$1 ').replace(/\b(?:the )?same (?:to|for|with|on)\b/, 'change').replace(ONTO, 'overwrite ').trim();
  const related = (a: Thing, b: Thing) => a.path === b.path || a.path.startsWith(`${b.path}/`) || b.path.startsWith(`${a.path}/`);
  const known = new Set(things.flatMap(({ heads }) => heads));
  const kindOf = (list: Thing[]) => things.filter(({ heads, path }) => list.some((other) => other.heads[0] === heads[0] && other.path.split('/').length === path.split('/').length));

  const across = ({ at }: Thing) => at[0];
  const rank = (list: Thing[]) => (list.every(({ number }) => number) ? ({ number }: Thing) => number : across);
  const row = (list: Thing[], by = rank(list)) => [...list].sort((a, b) => by(a) - by(b));
  /** `count` of them from place `from` on, by their numbers or from the left. More when some are level, so that a tie is said. */
  const nth = (list: Thing[], from: number, count = 1, by = rank(list)) => row(list, by).filter((thing) => row(list, by).slice(from).slice(0, count).some((other) => Math.abs(by(other) - by(thing)) < 1e-6));

  /** Those of `list` that a word before the name leaves. */
  const narrowed = (list: Thing[], word: string): Thing[] | null => {
    const named = list.filter(({ words }) => words.includes(word));
    if (named.length && named.length < list.length) return named;
    if (/^(?:left|right)(?:most)?$/.test(word)) return nth(list, word.startsWith('left') ? 0 : -1, 1, across);
    if (/^(?:middle|center|centre)$/.test(word)) return nth(list, Math.ceil(list.length / 2) - 1, list.length % 2 || 2, across);
    if (/^(?:front|nearest|closest|back|farthest|furthest)$/.test(word)) return nth(list, /^[bf][au]/.test(word) ? 0 : -1, 1, ({ at }) => at[2]);
    if (/^(?:others?|rest)$/.test(word)) return list.filter((thing) => !recent.some((was) => related(was, thing)));
    if (ORDER.has(word)) return nth(list, ORDER.get(word)!);
    if (/^\d+$/.test(word)) return list.filter(({ number }) => number === Number(word));
    if (HERE.has(word)) return nth(list, /^(?:small|little|tiny|short)/.test(word) ? 0 : -1, 1, ({ reach }) => reach);
    return COLOUR.has(word) && !named.length ? [] : null; // a word that says nothing here
  };

  let loses = false;
  /** What one part of the request names, or null when it names nothing. */
  const find = (part: string, before: Thing[]): Found | null => {
    const place = NEAR.exec(part);
    const words: string[] = part.slice(0, place?.index).match(/[\p{L}']+|\d+/gu) ?? [];
    const after = place ? part.slice(place.index + place[0].length) : '';
    let took: string | undefined;
    let at = words.findIndex((word) => known.has(one(word)));
    // The name is the last known word in a row: "lamp post" is a post.
    while (at >= 0 && at + 1 < words.length && known.has(one(words.at(at + 1)!)) && !COLOUR.has(words.at(at + 1)!)) at++;
    const start = words.findIndex((word) => THE.has(word));
    if (at < 0) {
      const wrong = words.findIndex((word) => !THE.has(word) && !WHOLE.has(word) && [...known].some((head) => slip(one(word), head)));
      if (wrong >= 0) [at, took] = [wrong, words.at(wrong)];
    }
    const head = took ? [...known].find((name) => slip(one(took!), name))! : one(words.at(at) ?? '');
    const says = words.findIndex((word) => /^(?:it|this|that|them|these|those|one|ones|others?|rest|thing|object|shape)$/.test(word) && !(at >= 0 && THE.has(word)));
    let [list, extra]: [Thing[], string[]] = [[], []];
    if (at >= 0) {
      list = things.filter(({ heads }) => heads.includes(head));
      // What a thing is called comes before what it could be called.
      const called = list.filter(({ name }) => wordsOf(name).filter((word) => !/^\d/.test(word)).map(one).at(-1) === head);
      if (called.length && called.length < list.length && !SAME.some(([first, ...rest]) => rest.includes(head) && list.some(({ heads }) => heads[0] === first))) list = called;
      const from = lastThe(words.slice(0, at));
      extra = words.slice(from < 0 ? 0 : from + 1, at);
      if (/^\d+$/.test(words.at(at + 1) ?? '')) extra.push(words.at(at + 1)!);
    } else if (says >= 0) {
      const base = before.length ? before : recent;
      const word = words.at(says)!;
      const vague = /^(?:thing|object|shape)$/.test(word) && !words.slice(0, says).some((other) => TELLS.has(other));
      if (vague || words.slice(says + 1).some((other) => WHOLE.has(other))) return null;
      extra = words.slice(Math.max(0, lastThe(words.slice(0, says)) + 1), says).filter((other) => TELLS.has(other));
      if (/^(?:others?|rest)$/.test(word)) return base.length ? { things: (just.all ? of(just.all) : kindOf(base)).filter((thing) => !base.some((was) => was.path === thing.path)), sure: true, what: word } : null;
      const all = /^(?:them|these|those)$/.test(word) && base.length === 1 && words.includes('all');
      if (all || !extra.length) return base.length ? { things: all ? kindOf(base) : base, sure: true, what: word } : null;
      list = base.length ? kindOf(base) : things.filter(({ path }) => !path.includes('/'));
    } else {
      // "the color of the bench": the color is not a thing, and the bench is.
      // "burn my mark onto the pot": the mark is what is made, and the pot is what it is made on.
      if (after && (loses ? /^(?:of|on|in|into|onto|over|through|across|around)$/ : /^(?:of|on|in)$/).test(place![0])) {
        const owner = find(after, before);
        if (owner && !owner.missing) return { ...owner, marked: owner.marked || place![0] !== 'of' };
      }
      const noun = start < 0 ? [] : words.slice(start + 1).filter((word) => !THE.has(word));
      const what = noun.slice(0, noun.length > 1 && (COLOUR.has(noun[0]) || HERE.has(noun[0])) ? 2 : 1).join(' ');
      return !what || noun.some((word) => WHOLE.has(word)) || /^(?:an?|any|one)$/.test(words.at(start)!) ? null : { things: [], sure: false, what, missing: true };
    }
    const what = [...extra.filter((word) => TELLS.has(word) || /^\d/.test(word)), took ? head : words.at(Math.max(at, says))].join(' ');
    const some = words.slice(0, Math.max(at, says)).map((word) => COUNT.get(word)).find(Boolean);
    const end = some && some < list.length ? extra.find((word) => word === 'first' || word === 'last') : undefined;
    if (end) list = nth(list, end === 'first' ? 0 : -some!, some);
    if (end && list.length === some) return { things: list, sure: true, what, took };
    for (const word of end ? [] : extra) list = narrowed(list, word) ?? list;
    const many = words.slice(0, Math.max(at, says)).some((word) => /^(?:all|every|each|both|everything)$/.test(word)) || (at >= 0 && one(words.at(at)!) !== words.at(at));
    // "the lamp on the left", "the flame of the middle lamp", "the cup near the kettle". Where to move it is not one of these.
    if (list.length > 1 && after && !/^(?:move|put|place|bring|push|slide|hang|stand|hide|lay|set|drop|lean)\b/.test(part) && !/^(?:into|onto|to|towards?|with|from|than|like|against|over)$/.test(place![0])) {
      const side = /^(?:the )?(?:far )?(left|right|middle|center|centre|front|back|end)\b/.exec(after.trim())?.[1];
      const beside = side ? null : find(after, before);
      if (side) list = narrowed(list, side === 'end' ? 'last' : side)!;
      // "the stool by the window", with no window there: the one that is called so.
      else if (beside?.missing) list = narrowed(list, beside.what) ?? list;
      else if (beside?.things.length) {
        const inside = list.filter((thing) => beside.things.some((other) => thing !== other && related(thing, other)));
        const far = ({ at: a }: Thing) => Math.min(...beside.things.map(({ at: b }) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])));
        if (inside.length) list = inside;
        // "in the chest" is where it goes or stands, and does not say which.
        else if (!many && !/^(?:in|on|inside)$/.test(place![0])) list = nth(list, 0, 1, far);
      }
    }
    if (!list.length) return { things: [], sure: false, what, missing: true };
    if (some && some < list.length) return { things: list, sure: false, what, took, some };
    return { things: list, sure: many || list.length === 1, what, took };
  };

  if (just.all && /^(?:yes|yeah|yep|ok|okay|sure|please)?[ ,.]*(?:(?:do|change|make) )?(?:(?:all|both)(?: (?:of )?(?:them|it|\w+))?|every one|them all)?(?: please| too)?[.]?$/.test(text)) return { kind: 'do', things: of(just.all).map(({ path }) => path), again: true };
  if (recent.length && MORE.test(text)) return { kind: 'do', things: recent.map(({ path }) => path) };
  if (NEW.test(text)) return { kind: 'open' };
  const [said, but] = text.split(/\b(?:except(?: for)?|apart from|but not|but)\b/);
  // "roses 2 and 4", "the first and third lamps", "the red and blue cups": the name is said once, for each of them.
  const [pieces, parts]: string[][] = [said.split(/,|\band\b|\bthen\b/).map((piece) => piece.trim()).filter(Boolean), []];
  const name = (piece = '') => one(piece.match(/\p{L}+/gu)?.find((word) => known.has(one(word)) && !COLOUR.has(word)) ?? '');
  pieces.forEach((piece, i) => {
    const [was, next] = [parts.at(-1) ?? '', name(pieces.at(i + 1))];
    let part = piece;
    if (/^\d+\b/.test(part) && name(was)) part = `${name(was)} ${part}`;
    else if (!name(part) && name(was) && SIDE.test(was) && new RegExp(`^(?:on )?(?:the )?${SIDE.source}`).test(part)) part = `the ${SIDE.exec(part)![0]} ${name(was)}`;
    else if (!name(part) && next && /\b(?:the|all) \w+$/.test(part) && HAS.test(part)) part = `${part} ${next}`;
    if (/^\p{L}+ \d+\b/u.test(part) || /\p{L}s \d+$/u.test(part)) part = part.replace(/(\p{L}+)(?= \d)/u, one);
    parts.push(part);
  });
  let [picked, not]: Thing[][] = [[], []];
  let guessed: Thing[] | undefined;
  let [what, took]: (string | undefined)[] = [''];
  for (const [i, part] of parts.entries()) {
    // "sand the plank and the jar": what is said of the first is said of the next.
    if (!i || !/^(?:the|my|all|both|every|each)\b|^\p{L}+(?: \d+)?$/u.test(part)) loses = LOSES.test(text) || !(SAFE.test(part) || HAS.test(part));
    const first = find(part, picked);
    // "pour the kettle into the cup": the cup is changed too, so it may be what has to be asked about.
    const other = loses && first?.sure ? find(/\b(?:into|onto|over) (.+)/.exec(part)?.[1] ?? '', picked) : null;
    const found = other && !other.sure && !other.missing ? other : first;
    if (!found) continue;
    if (/\b(?:don't|do not|not|leave|keep)\b/.test(part)) {
      not.push(...found.things);
      continue;
    }
    if (found.missing) return { kind: 'not there', what: found.what };
    took ??= found.took;
    const near = found.things.filter((thing) => recent.some((was) => related(was, thing)));
    let now = !found.sure && near.length ? near : found.things;
    if (!found.sure && now.length > 1 && now.length === found.things.length) {
      if ((loses || found.marked) && new Set(now.map(({ look }) => look)).size > 1) return { kind: 'ask', all: now.map(({ path }) => path), what: found.what };
      [guessed, what] = [now, found.what];
      now = found.some ? row(now).slice(0, found.some) : row(now).slice(Math.ceil(now.length / 2) - 1, Math.ceil(now.length / 2));
    }
    picked = [...picked, ...now.filter((thing) => !picked.includes(thing))];
  }
  if (but) not.push(...(find(but.trim(), picked)?.things ?? []));
  const paths = picked.filter((thing) => !not.includes(thing)).map(({ path }) => path);
  if (!paths.length) return { kind: 'open' };
  if (just.all && /^no\b[ ,.]*(?:i meant? )?(?:the|that|this) (?!.*\b(?:should|needs?|is|to be)\b)[\p{L}\d ]+$/u.test(text)) return { kind: 'do', things: paths, again: true };
  return guessed ? { kind: 'guess', things: paths, all: guessed.map(({ path }) => path), what: what!, took } : { kind: 'do', things: paths, took };
}
