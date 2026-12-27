/**
 * askFirst: what Studio says and offers about which thing a change is for (whichOne.ts finds it).
 *
 * A guess is said, with the others one tap away. So is a change to anything else in the scene, which
 * is found by comparing the two scenes and not by asking the AI. Every offer starts from the scene as
 * it was before the change it is about, so picking another one puts the first one back.
 */
import { plainLine } from './whatChanged';
import { thingsIn, whichOne, type Just, type Thing } from './whichOne';

type Made = { code: string; scene: unknown };
/** The last change or tap. It counts only while `scene` is the one on screen. */
export type Last = Just & { scene: unknown; words: string; had: Made };
/** Things to change, or null to leave it to the AI. */
export type Offer = { id: number; label: string; words: string; had: Made; paths: string[] | null; after: string };
export type Plan = { words: string; had: Made; paths: string[]; all?: string[]; after: string; say: string; offers: Offer[]; stop: boolean };

const MOST = 5;
const list = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ').replace(/, ([^,]*)$/, ' and $1'));

/** What each is called on a button: "Lamp 2" for its flame when all are flames, "Cup 3 (white)" among coloured cups. */
export function labels(things: Thing[]): string[] {
  const parts = things.every(({ path, name }) => path.includes('/') && name === things[0].name);
  const coloured = new Set(things.map(({ colour }) => colour)).size > 1;
  return things.map(({ path, name, colour }) => {
    const said = plainLine(parts && things.length > 1 ? path.split('/').at(-2) : name, 40);
    return coloured && colour && !said.toLowerCase().includes(colour) ? `${said} (${colour})` : said;
  });
}

/** What a request will change, or what to say in place of changing anything. */
export function planFor(now: Made, request: string, last?: Last, picked?: Offer): Plan {
  const just = last?.scene === now.scene ? last : undefined;
  const plan: Plan = { words: request, had: now, paths: [], after: just?.words ?? '', say: '', offers: [], stop: false };
  if (picked) return { ...plan, words: picked.words, had: picked.had, paths: picked.paths ?? [], after: picked.after };
  const which = whichOne(now.scene, request, just, now.code);
  if (which.kind === 'open') return plan;
  const things = thingsIn(now.scene, now.code);
  const of = (paths: string[]) => things.filter(({ path }) => paths.includes(path));
  const offer = (label: string, paths: string[] | null): Offer => ({ id: 0, label, words: request, had: now, paths, after: plan.after });
  const others = (all: string[], but: string[], more: string) => {
    const names = labels(of(all));
    const each = of(all).map(({ path }, i) => offer(names.at(i)! + more, [path])).filter(({ paths }) => !but.includes(paths![0])).slice(0, MOST);
    const every = offer(all.length > 2 ? 'All of them' : 'Both of them', all);
    return (but.length ? [every, ...each] : [...each, every]).map((one, id) => ({ ...one, id }));
  };
  if (which.kind === 'not there') {
    return { ...plan, stop: true, say: `Studio sees no “${plainLine(which.what, 40)}” in your scene. Nothing was changed.`, offers: [offer('Let the AI try', null)] };
  }
  if (which.kind === 'ask') return { ...plan, stop: true, say: `Which ${plainLine(which.what, 40)}? Nothing is changed yet.`, offers: others(which.all, [], '') };
  // "yes, all of them" and "no, the right one" are about the guess before: its words, on the scene it was made in.
  const again = which.kind === 'do' && which.again && just;
  if (again) return { ...plan, words: again.words, had: again.had, paths: which.things, after: '' };
  const took = which.took ? ` Studio read “${plainLine(which.took, 40)}” as ${list(labels(of(which.things)))}.` : '';
  if (which.kind === 'do') return { ...plan, paths: which.things, say: took };
  const chosen = labels(of(which.all)).filter((_, i) => which.things.includes(of(which.all).at(i)!.path));
  return { ...plan, paths: which.things, all: which.all, say: ` There is more than one ${plainLine(which.what, 40)}, so Studio picked ${list(chosen)}.${took && ` It read “${plainLine(which.took, 40)}” as ${plainLine(which.what, 40)}.`}`, offers: others(which.all, which.things, ' instead') };
}

/** The things that are new, and what else is not as it was, in words. */
export function afterwards(plan: Plan, made: Made): { fresh: string[]; say: string } {
  const [was, is] = [thingsIn(plan.had.scene, plan.had.code), new Map(thingsIn(made.scene, made.code).map((thing) => [thing.path, thing]))];
  const fresh = [...is.keys()].filter((path) => !was.some((thing) => thing.path === path));
  if (!plan.paths.length) return { fresh, say: '' };
  const meant = ({ path }: Thing) => plan.paths.some((one) => path === one || path.startsWith(`${one}/`));
  const others = was.filter((thing) => !meant(thing) && is.get(thing.path)?.own !== thing.own);
  const names = [...new Set(others.map(({ path }) => plainLine(path.split('/')[0], 40)))];
  return { fresh, say: names.length ? ` The AI also changed ${list(names)}, which you did not ask for. You can go back below.` : '' };
}
