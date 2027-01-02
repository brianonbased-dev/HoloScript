/**
 * askMe: "Ask me before anything is taken away", a switch the visitor sets for themselves (Joseph's yes,
 * 2027-01-01). Kept in their own browser and nowhere else: one word, with nothing of their scene or of what
 * they asked. Nothing here can send anything, and nothing here writes in a scene.
 *
 * It only ever adds a question. What a scene says for itself with `ask_first` is asked first (askFirst.ts),
 * and whether this is on or off makes no difference to that.
 *
 * It is about changes asked for in words. Building a new scene, opening one, starting over, going back and
 * saying yes to a helper's idea are each the visitor's own press, and are not asked about again.
 */
import { labels, list, type Offer, type Plan } from './askFirst';
import type { Team } from './helpers';
import type { Store } from './keepWorkspace';
import { LOOK, PLACE, SIZE, kindsOf } from './kindOfChange';
import { plainLine } from './whatChanged';
import { COLOUR, one as single, thingsIn, type Thing } from './whichOne';

export const ASK_ME_KEY = 'studio-fresh.ask-me';
/** 'no' was said to the question, or switched off: it is not offered again. '' is never answered. */
export type AskMe = 'yes' | 'no' | '';

export function readAskMe(store: Store): AskMe {
  try {
    const held = store?.getItem(ASK_ME_KEY);
    return held === 'yes' || held === 'no' ? held : '';
  } catch {
    return '';
  }
}

/** False when the browser would not keep it. What was there is then as it was. */
export function keepAskMe(store: Store, answer: 'yes' | 'no'): boolean {
  try {
    store?.setItem(ASK_ME_KEY, answer);
  } catch {
    return false;
  }
  return readAskMe(store) === answer;
}

type Made = { code: string; scene: unknown };
/**
 * A thing with what it is a part of, and the world behind a door it is in. Its `path` is told from every other:
 * a name may have a "/" in it, or be "the world B", so neither is read out of the path.
 */
type Placed = Thing & { owner?: Placed; world?: string };
/** A yes to a thing is a yes to its parts. */
const within = (thing: Placed | undefined, paths: readonly string[]): boolean => Boolean(thing && (paths.includes(thing.path) || within(thing.owner, paths)));

type Place = { type?: string; id?: unknown; children?: Place[] };
/** What the path of a world, and of all that is in it, begins with. No path in the first world does. */
const WORLD = '\n';
function placed(things: Thing[], itself?: Placed): Placed[] {
  const all: Placed[] = things.map((thing) => ({ ...thing, path: itself ? `${itself.path}/${thing.path}` : thing.path, world: itself?.world }));
  for (const thing of all) {
    // Two alike in one place are "Cup" and "Cup#2" (whichOne.ts).
    thing.owner = all.find(({ path }) => thing.path === `${path}/${thing.name}` || thing.path.startsWith(`${path}/${thing.name}#`)) ?? itself;
  }
  return all;
}
/** Everything in the scene, the worlds behind its doors too. askFirst.ts looks at the first world only. */
function everything({ scene, code }: Made): Placed[] {
  const worlds = ((scene as Place | null)?.children ?? []).filter((one) => one?.type === 'World');
  return [...placed(thingsIn(scene, code)), ...worlds.flatMap((world) => {
    const [id, inside] = [String(world.id), thingsIn(world, code)];
    const itself: Placed = { path: `${WORLD}${JSON.stringify(id)}`, name: `the world ${id}`, world: id, heads: [], words: [], number: 0, at: [], reach: 0, look: '', colour: '', own: JSON.stringify(inside.map(({ own }) => own)) };
    return [itself, ...placed(inside, itself)];
  })];
}

/** What was in the one scene and is not in the other. A thing stands for its parts, and a new name is not a loss. */
export function takenAway(was: Made, is: Made): Placed[] {
  const [before, after] = [everything(was), everything(is)];
  const renamed = after.filter(({ path }) => !before.some((one) => one.path === path)).map(({ own }) => own);
  const gone = before.filter(({ path, own }) => {
    if (after.some((one) => one.path === path)) return false;
    const now = renamed.indexOf(own);
    if (now >= 0) renamed.splice(now, 1);
    return now < 0;
  });
  const paths = gone.map(({ path }) => path);
  return gone.filter(({ owner }) => !within(owner, paths));
}

/** What each that goes is called: "Flame of Lamp 2 (in B)". Every world is named, however many go. */
function called(things: Placed[]): string {
  const isWorld = ({ world, owner }: Placed) => world !== undefined && !owner;
  const names = things.map((thing) => {
    if (isWorld(thing)) return plainLine(thing.name, 50);
    // By its own name and not by what it is a part of, and told by colour from those beside it only.
    const beside = things.filter((one) => one.world === thing.world && !isWorld(one));
    const name = labels(beside.map((one) => ({ ...one, path: '' }))).at(beside.indexOf(thing))!;
    const part = thing.owner && !isWorld(thing.owner) ? ` of ${plainLine(thing.owner.name, 40)}` : '';
    const where = thing.world === undefined ? '' : ` (in ${plainLine(thing.world, 40)})`;
    return `${name.startsWith('the world ') ? `the thing “${name}”` : name}${part}${where}`;
  });
  if (names.length <= 3) return list(names);
  const first = names.filter((_, i) => isWorld(things.at(i)!));
  const shown = [...first, ...names.filter((_, i) => !isWorld(things.at(i)!))].slice(0, Math.max(3, first.length));
  return shown.length < names.length ? `${shown.join(', ')} and ${names.length - shown.length} more` : shown.join(', ').replace(/, ([^,]*)$/, ' and $1');
}

const TOLD = 'You told Studio to ask first. Nothing is changed yet.';

const BEGINS = new Set('the my that this those these all both every each remove delete erase of'.split(' '));
const tells = (word: string) => COLOUR.has(word) || /^\d+$/.test(word) || [SIZE, LOOK, PLACE].some((kind) => kind.test(word));
/** The words without what only tells a thing from others, before its name: "the big red cup" is "the cup". */
function plainly(words: string, things: Thing[]): string {
  const names = new Set(['one', ...things.flatMap(({ heads }) => heads)]);
  const all = words.toLowerCase().split(/\s+/);
  const bare = all.map((word) => word.replace(/[^\p{L}\d-]/gu, ''));
  const kept: string[] = [];
  for (let i = 0; i < all.length; i++) {
    kept.push(all.at(i)!);
    const takeAway = i > 0 && bare.at(i - 1) === 'take' && bare.at(i) === 'away';
    if (!takeAway && !BEGINS.has(bare.at(i)!)) continue;
    const name = bare.findIndex((word, at) => at > i && !tells(word));
    if (name > i && names.has(single(bare.at(name)!))) i = name - 1;
  }
  return kept.join(' ');
}

/**
 * A request that also does something else does not say which things it takes away: the AI's answer does. "Take
 * away the big cup" does nothing else. That is only said of things Studio found, as a yes is for those.
 */
function onlyTakes({ kinds, paths, words, after, had }: Plan): boolean {
  const only = (all: string[]) => all.length === 1 && all[0] === 'remove';
  if (only(kinds)) return true;
  const told = paths.length > 0 && kinds.includes('remove') && kinds.every((kind) => ['remove', 'look', 'size', 'place'].includes(kind));
  return told && only(kindsOf(plainly(words, thingsIn(had.scene, had.code)), after));
}

/** A question before a request to take something away. One that is asked already is enough. */
export function askMe(plan: Plan, picked?: Offer): Plan {
  if (picked || plan.stop || !onlyTakes(plan)) return plan;
  const whole = everything(plan.had).filter(({ path }) => plan.paths.includes(path));
  const say = whole.length ? `Take away ${called(whole)}?` : 'Go ahead? This may take things away.';
  const yes: Offer = { id: 0, label: 'Yes, go ahead', words: plan.words, had: plan.had, paths: plan.paths.length ? plan.paths : null, after: plan.after, kinds: plan.kinds };
  return { ...plan, stop: true, say: `${`${plan.say} ${say}`.trim()} ${TOLD}`, offers: [yes] };
}

/** What the visitor has said may go, by answering a question. Saying which one of several to take away is a yes too. */
export function yesSoFar(plan: Plan, picked?: Offer): string[] {
  const asked = picked && onlyTakes(plan);
  const named = asked ? (plan.paths.length ? plan.paths : everything(plan.had).map(({ path }) => path)) : [];
  return [...new Set([...(picked?.takes ?? []), ...named])];
}

/**
 * What the AI's answer takes away that the visitor has not said yes to: a question in place of the change, or
 * null. A yes is for the things it names, so an answer that takes away something else is asked about again.
 */
export function takesMore(plan: Plan, made: Made, picked?: Offer): { say: string; offers: Offer[] } | null {
  const yes = yesSoFar(plan, picked);
  const more = takenAway(plan.had, made).filter((thing) => !within(thing, yes));
  if (!more.length) return null;
  const names = called(more);
  const gone = more.map(({ path }) => path);
  return {
    say: `The AI's answer takes away ${names}. ${TOLD}`,
    offers: [{
      id: 0, label: `Yes, take away ${names}`, words: plan.words, had: plan.had, after: plan.after, kinds: plan.kinds,
      paths: plan.paths.length ? [...new Set([...plan.paths, ...gone.filter((path) => !path.startsWith(WORLD))])] : null, takes: [...yes, ...gone],
    }],
  };
}

/** Whether going back to before this change brings back something that very change took away. */
export function bringsBack(team: Team, id: number, now: Made): boolean {
  const at = team.changes.findIndex((one) => one.id === id);
  const change = team.changes.at(at);
  if (at < 0 || !change?.before || change.who !== 'You' || !change.what.startsWith(CHANGED)) return false;
  // What it made is what the next one started from. A No in between changed nothing.
  const next = team.changes.slice(0, at).reverse().find(({ answer }) => answer !== 'no');
  const made = next ? next.before : now;
  return Boolean(made && takenAway(change.before, made).length);
}
/** How a change asked for in words begins in the list of what happened. */
export const CHANGED = 'Changed: ';
