/**
 * kindOfChange: what kind of change a request asks for, and what kind one was, in the words `ask_first` has
 * for them (docs/proposals/ask-first.md): look, size, place, contents and remove. For scenes that say what is to be
 * asked about first.
 *
 * It errs towards asking. A request can be of more than one kind. Words that are known to lose nothing
 * (whichOne.ts) but do not tell which of look, size and place it is, are taken for all three. Any others are
 * taken for a kind nobody named, and that always gets a question.
 */
import { COLOUR, LOSES, SAFE, type Thing } from './whichOne';

/** Neither of the five: always asked about, and a yes to it is a yes to whatever the change does. */
export const MAY_BE_ANYTHING = 'anything';
const UNTOLD = ['look', 'size', 'place'];

/**
 * Core's needsAsking (SceneAskFirst.ts), for a page: this package may take only four names from core
 * (test/fence.test.ts). A test holds the two to the same answers.
 */
export function needsAsking(kind: string, asks: readonly string[] = []): boolean {
  return !UNTOLD.includes(kind) || asks.includes(kind);
}

export const SIZE = /\b(?:size|bigg?(?:er)?|large[r]?|small(?:er)?|tiny|huge|giant|tall(?:er)?|short(?:er)?|long(?:er)?|wide[r]?|narrow(?:er)?|thick(?:er)?|thin(?:ner)?|high(?:er)?|low(?:er)?|scale|resize|double|halve|half|twice|stretch|squash|shrink|grow|enlarge|widen|lengthen|shorten|flat(?:ter)?|fat(?:ter)?|slim(?:mer)?|big|deep(?:er)?|height|width|length)\b/;
export const PLACE = /\b(?:move|put|place|bring|push|pull|slide|drag|shift|nudge|raise|lift|lower|higher|hang|stand|lay|lean|set|stack|line|cent(?:er|re)|align|rotate|spin|twist|tilt|flip|swing|sway|bounce|float|fly|jump|roll|wobble|shake|animate|start|stop|straighten|point|aim|face|closer|nearer|further|faster|slower|upright|sideways|upside)\b|^(?:please )?turn (?:the |my |it|this|that)[\p{L}\d ]*?(?:round|around|over|left|right|back)?$/u;
export const LOOK = /\b(?:paint|colou?r|dye|tint|recolou?r|glow|glowing|shiny|shine|dull|matte?|gloss|polish|light|lighter|dim|dimmer|bright|brighter|brighten|dark|darker|darken|lighten|hide|show|see-through|transparent|clear|glass|wood|wooden|metal|metallic|gold|golden|silver|copper|stone|marble|plastic|rough|rougher|smooth|smoother)\b/;
const REMOVE = /\b(?:remove|delete|erase|get rid|take (?:\S+ ){0,6}(?:away|out|off)|take away|throw (?:\S+ ){0,6}(?:away|out)|clear away|scrap|discard|disappear|vanish|(?:give|put) (?:\S+ ){1,6}away)\b/;
const CONTENTS = /\b(?:add|fill|pour|empty|spill|another|more|new|insert|copy|duplicate|clone|repeat|draw|plant|spawn|create)\b|^(?:please )?(?:put|make|build|place|hang|give) (?:me )?(?:an?|some|two|three|four|five|six|ten) /;
/** Said of what was asked before: "do the same to the jug", "now the others too". */
const AS_BEFORE = /\b(?:same|again|too|also|more|less)\b|^(?:(?:and|now|then) )*(?:the|this|that|them|those|these|it|all|both)\b/;
/** Only a name, after an "and": what is said of the one before is said of it. */
const NAME = /^(?:the|my|all|both|every|each)\b[^,]*$|^\p{L}+(?: \d+)?$/u;

/** Only what to do it to, with the rest said after an "and": "make the cup and the jug red". */
const BARE = /^\p{L}+ (?:the|my|all|both|every|each) \p{L}+(?: \d+)?$/u;

/** What is to be left as it is: "but leave the vase alone", "don't touch the jug". */
export const LET_BE = /\b(?:don't|do not|not|never|leave|keep|except(?: for)?|apart from)\b(?:(?!\b(?:and|but|then)\b)[^,.;\n])*/g;

/** The kinds of change `request` asks for. `before` is the words of the change before it, for "do the same". */
export function kindsOf(request: string, before = ''): string[] {
  const text = request.toLowerCase().replace(/[’`]/g, "'").replace(LET_BE, ' ').replace(/colour/g, 'color').replace(/(?:[^\p{L}\d',.-]|\bplease\b)+/gu, ' ').trim();
  const found = new Set<string>();
  let bare = false;
  const parts = text.split(/[,.]|\band\b|\bthen\b|\bbut\b/).map((part) => part.trim()).filter(Boolean);
  if (LOSES.test(text)) found.add(REMOVE.test(text) ? 'remove' : MAY_BE_ANYTHING);
  for (const [i, part] of parts.entries()) {
    const words = part.split(' ');
    const coloured = words.some((word) => COLOUR.has(word));
    const told = [
      ...(REMOVE.test(part) ? ['remove'] : []),
      ...(CONTENTS.test(part) ? ['contents'] : []),
      ...(SIZE.test(part) ? ['size'] : []),
      ...(PLACE.test(part) ? ['place'] : []),
      ...(LOOK.test(part) || (coloured && (SAFE.test(part) || COLOUR.has(words.at(-1)!))) ? ['look'] : []),
    ];
    const safe = SAFE.test(part);
    // A safe word, or one that says itself what kind it is. "Turn" and "make" say neither: "turn the vase green".
    if (told.includes('remove') || told.includes('contents')) told.forEach((kind) => found.add(kind));
    else if (told.length && (safe || words.length < 4)) told.forEach((kind) => found.add(kind));
    else if (AS_BEFORE.test(part) && before && !safe) kindsOf(before).forEach((kind) => found.add(kind));
    // "the size of the jug", after an "and": what it says itself counts.
    else if (i && NAME.test(part)) told.forEach((kind) => found.add(kind));
    else if (safe && !i && parts.length > 1 && BARE.test(part)) bare = true;
    else if (safe && !/\b(?:name|rename|call)\b/.test(part)) UNTOLD.forEach((kind) => found.add(kind));
    else found.add(MAY_BE_ANYTHING);
    // "Do the same" is what it was before, whatever else is said.
    if (/\b(?:same|again)\b/.test(part)) (before ? kindsOf(before) : [MAY_BE_ANYTHING]).forEach((kind) => found.add(kind));
  }
  return found.size ? [...found] : bare ? UNTOLD : [MAY_BE_ANYTHING];
}

const SIZES = new Set(['scale', 'args', 'size', 'radius', 'radiusTop', 'radiusBottom', 'width', 'height', 'depth', 'length', 'scale_parts']);
const PLACES = new Set(['position', 'rotation', 'animate', 'animSpeed', 'animAmplitude', 'animated']);
/** By their whole names: "inside" is not a side. A setting that is not here may be anything. */
const LOOKS = new Set([
  'color', 'baseColor', 'base_color', 'material', 'materialProps', 'roughness', 'metalness', 'metallic', 'opacity', 'transparent',
  'emissive', 'emissiveIntensity', 'emissive_intensity', 'transmission', 'thickness', 'ior', 'clearcoat', 'clearcoatRoughness', 'wireframe',
  'visible', 'castShadow', 'castShadows', 'cast_shadows', 'receiveShadow', 'receiveShadows', 'receive_shadows', 'glowing', 'reflective',
]);

/** Each setting of a thing and what it is, read with no name built at run time (the fence refuses that). */
function settings(props: unknown): Map<string, string> {
  const all = new Map<string, string>();
  JSON.stringify(props ?? {}, (key: string, item: unknown) => {
    if (!key) return item;
    all.set(key, JSON.stringify(item));
    return undefined;
  });
  return all;
}

/** What kind of change an animation makes is told by what it moves. */
function kindsPlayed(was = '[]', is = '[]'): string[] {
  type Played = { tracks?: { property?: unknown }[] };
  const [before, after] = [JSON.parse(was), JSON.parse(is)] as Played[][];
  const same = (one: Played, others: Played[]) => others.some((other) => JSON.stringify(other) === JSON.stringify(one));
  const other = [...before.filter((one) => !same(one, after)), ...after.filter((one) => !same(one, before))];
  return other.flatMap(({ tracks }) => (tracks?.length ? tracks : [{}])).map(({ property }: { property?: unknown }) => {
    const moved = String(property).split('.')[0];
    return SIZES.has(moved) ? 'size' : PLACES.has(moved) ? 'place' : LOOKS.has(moved) ? 'look' : MAY_BE_ANYTHING;
  });
}

/** The kinds of change there are between a thing as it was and as it is. What is in it is not looked at. */
export function kindsThatChanged(was: Thing, is: Thing): string[] {
  const [[type, before, ...does], [newType, after, ...doesNow]] = [JSON.parse(was.own), JSON.parse(is.own)] as unknown[][];
  const found = new Set<string>();
  const [old, now] = [settings(before), settings(after)];
  for (const key of new Set([...old.keys(), ...now.keys()])) {
    // Core's own list of traits: each of them is a setting as well.
    if (old.get(key) === now.get(key) || key === '__unrecognizedTraits') continue;
    found.add(SIZES.has(key) ? 'size' : PLACES.has(key) ? 'place' : LOOKS.has(key) ? 'look' : MAY_BE_ANYTHING);
  }
  for (const kind of kindsPlayed(was.plays, is.plays)) found.add(kind);
  if (type !== newType || JSON.stringify(does) !== JSON.stringify(doesNow)) found.add(MAY_BE_ANYTHING);
  return [...found];
}
