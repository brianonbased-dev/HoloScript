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
import { thingsIn, type Thing } from './whichOne';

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
const within = (path: string, one: string) => path === one || path.startsWith(`${one}/`);

type Place = { type?: string; id?: unknown; children?: Place[] };
const WORLD = 'the world ';
/** Everything in the scene, the worlds behind its doors too. askFirst.ts looks at the first world only. */
function everything({ scene, code }: Made): Thing[] {
  const worlds = ((scene as Place | null)?.children ?? []).filter((one) => one?.type === 'World');
  return [...thingsIn(scene, code), ...worlds.flatMap((world) => {
    const [name, inside] = [`${WORLD}${String(world.id)}`, thingsIn(world, code)];
    const itself: Thing = { path: name, name, heads: [], words: [], number: 0, at: [], reach: 0, look: '', colour: '', own: JSON.stringify(inside.map(({ own }) => own)) };
    return [itself, ...inside.map((thing) => ({ ...thing, path: `${name}/${thing.path}`, name: `${thing.name} (in ${String(world.id)})` }))];
  })];
}

/** What was in the one scene and is not in the other. A thing stands for its parts, and a new name is not a loss. */
export function takenAway(was: Made, is: Made): Thing[] {
  const [before, after] = [everything(was), everything(is)];
  const renamed = after.filter(({ path }) => !before.some((one) => one.path === path)).map(({ own }) => own);
  const gone = before.filter(({ path, own }) => {
    if (after.some((one) => one.path === path)) return false;
    const now = renamed.indexOf(own);
    if (now >= 0) renamed.splice(now, 1);
    return now < 0;
  });
  return gone.filter(({ path }) => !gone.some((one) => path.startsWith(`${one.path}/`)));
}

const TOLD = 'You told Studio to ask first. Nothing is changed yet.';

/** A request that also does something else does not say which things it takes away: the AI's answer does. */
const onlyTakes = ({ kinds }: Plan) => kinds.length === 1 && kinds[0] === 'remove';

/** A question before a request to take something away. One that is asked already is enough. */
export function askMe(plan: Plan, picked?: Offer): Plan {
  if (picked || plan.stop || !onlyTakes(plan)) return plan;
  const whole = thingsIn(plan.had.scene, plan.had.code).filter(({ path }) => plan.paths.includes(path));
  const say = whole.length ? `Take away ${list(labels(whole))}?` : 'Go ahead? This may take things away.';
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
  const more = takenAway(plan.had, made).filter(({ path }) => !yes.some((one) => within(path, one)));
  if (!more.length) return null;
  const names = list(labels(more));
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
