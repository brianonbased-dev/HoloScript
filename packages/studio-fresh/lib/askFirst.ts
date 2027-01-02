/**
 * askFirst: what Studio says and offers about which thing a change is for (whichOne.ts finds it).
 *
 * A guess is said, with the others one tap away. So is a change to anything else in the scene, which
 * is found by comparing the two scenes and not by asking the AI. Every offer starts from the scene as
 * it was before the change it is about, so picking another one puts the first one back.
 *
 * A scene can say what is to be asked about first (`ask_first`, docs/proposals/ask-first.md). Then a change of
 * such a kind gets a question however clear it is, and what the house AI does beside it is held to that too.
 */
import { LET_BE, MAY_BE_ANYTHING, kindsOf, kindsThatChanged, needsAsking } from './kindOfChange';
import { plainLine } from './whatChanged';
import { COLOUR, one as single, saidBy, thingsIn, whichOne, type Just, type Thing } from './whichOne';

type Made = { code: string; scene: unknown };
/** The last change or tap. It counts only while `scene` is the one on screen. */
export type Last = Just & { scene: unknown; words: string; had: Made };
/** Things to change, or null to leave it to the AI. `takes` is what a yes lets it take away (askMe.ts). */
export type Offer = { id: number; label: string; words: string; had: Made; paths: string[] | null; after: string; kinds?: string[]; takes?: string[] };
export type Plan = { words: string; had: Made; paths: string[]; all?: string[]; after: string; say: string; offers: Offer[]; stop: boolean; kinds: string[] };

const MOST = 5;
export const list = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ').replace(/, ([^,]*)$/, ' and $1'));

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
  const plan = whichFor(now, request, last, picked);
  if (picked || plan.stop) return plan;
  // The scene the change starts from says what is asked about: "yes, all of them" goes back to the one before.
  const things = thingsIn(plan.had.scene, plan.had.code);
  const found = [...plan.paths, ...(plan.all ?? [])];
  const also = found.length ? alsoNamed(plan, things.filter(({ asks }) => asks), found) : [];
  if (also.length) plan.kinds = [...plan.kinds, MAY_BE_ANYTHING]; // what is said of which is not known
  const touched = [...found, ...also];
  const about = touched.length ? things.filter(({ path }) => touched.some((one) => path === one || path.startsWith(`${one}/`))) : things;
  const asking = about.filter(({ asks }) => asks && plan.kinds.some((kind) => needsAsking(kind, asks)));
  if (!asking.length) return plan;
  // One question is enough: which one, and picking it is the yes.
  if (plan.all) return { ...plan, stop: true, say: `Which one? ${ASKS} Nothing is changed yet.`, offers: whichOffers(plan, things, also) };
  const paths = [...plan.paths, ...also];
  const whole = about.filter(({ path }) => paths.includes(path));
  const names = whole.length ? ` Change ${list(labels(whole))}?` : ' Go ahead?';
  const yes: Offer = { id: 0, label: 'Yes, go ahead', words: plan.words, had: plan.had, paths: paths.length ? paths : null, after: plan.after, kinds: plan.kinds };
  return { ...plan, stop: true, say: `${`${plan.say}${names}`.trim()} ${ASKS} Nothing is changed yet.`, offers: [yes] };
}
const ASKS = 'This scene asks first.';

/** Said of a thing that is only there to measure or stand by. */
const BESIDE = /\b(?:next to|close to|near|beside|behind|by|above|below|under|in front of|than|like) (?:the |my |a |an )?(?:[\p{L}\d]+ ){0,2}?/u;
const STANDS_ON = /\b(?:on top of|on|onto|in|into|inside) (?:the |my |a |an )?(?:[\p{L}\d]+ ){0,2}?/u;

/**
 * Things that ask, that the request names and whichOne did not take it to be about: the jug of "make the cup red;
 * shrink the jug". Where a thing goes, or what it is measured against, is not one of them.
 */
function alsoNamed(plan: Plan, asking: Thing[], found: string[]): string[] {
  const text = plan.words.toLowerCase().replace(/[’`]/g, "'").replace(LET_BE, ' ');
  const known = (thing: Thing) => found.some((path) => path === thing.path || path.startsWith(`${thing.path}/`) || thing.path.startsWith(`${path}/`));
  const stands = plan.kinds.every((kind) => kind === 'place');
  const [counted, more]: [Map<string, number>, Set<string>] = [new Map(), new Set()];
  for (const { 0: word, index } of text.matchAll(/\p{L}+/gu)) {
    const before = text.slice(0, index);
    const only = [BESIDE, ...(stands ? [STANDS_ON] : [])].some((place) => new RegExp(`${place.source}$`, 'u').test(before));
    if (!only && !COLOUR.has(word)) counted.set(single(word), (counted.get(single(word)) ?? 0) + 1);
  }
  for (const [head, times] of counted) {
    const called = asking.filter(({ heads }) => heads.includes(head));
    // Named once for the thing it is about. Named again, or a thing that is not that one, it is another.
    if (called.some(known) && times < 2) continue;
    called.filter((thing) => !known(thing)).forEach(({ path }) => more.add(path));
  }
  return [...more].filter((path) => ![...more].some((other) => path.startsWith(`${other}/`)));
}

/** Each of those a guess was made from, and all of them. `also` is what the request names beside them. */
function whichOffers(plan: Plan, things: Thing[], also: string[]): Offer[] {
  const all = things.filter(({ path }) => plan.all!.includes(path));
  const names = labels(all);
  const offer = (label: string, paths: string[], id: number): Offer => ({ id, label, words: plan.words, had: plan.had, paths: [...paths, ...also], after: plan.after, kinds: plan.kinds });
  const each = all.slice(0, MOST).map(({ path }, i) => offer(names.at(i)!, [path], i));
  return [...each, offer(all.length > 2 ? 'All of them' : 'Both of them', plan.all!, each.length)];
}

/** Which things a request is about, or a question when that is not clear. */
function whichFor(now: Made, request: string, last?: Last, picked?: Offer): Plan {
  const just = last?.scene === now.scene ? last : undefined;
  const plan: Plan = { words: request, had: now, paths: [], after: just?.words ?? '', say: '', offers: [], stop: false, kinds: picked?.kinds ?? kindsOf(picked?.words ?? request, just?.words) };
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
    return { ...plan, stop: true, say: `Studio sees no “${plainLine(which.what, 40)}” in your scene. Nothing was changed.`, offers: [{ ...offer('Let the AI try', null), kinds: [] }] }; // no yes to anything that asks
  }
  if (which.kind === 'ask') return { ...plan, stop: true, say: `Which ${plainLine(which.what, 40)}? Nothing is changed yet.`, offers: others(which.all, [], '') };
  // "yes, all of them" and "no, the right one" are about the guess before: its words, on the scene it was made in.
  const again = which.kind === 'do' && which.again && just;
  if (again) return { ...plan, words: again.words, had: again.had, paths: which.things, after: '', kinds: kindsOf(again.words) };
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

/** In a yes: that the scene's own `ask_first` line may go. */
const THE_LINE = 'the line';
const lessSaid = (was: readonly string[] = [], is: readonly string[] = []) => was.some((kind) => !is.includes(kind));

/**
 * What the AI did to things the scene asks about first, that nobody was asked about: a question in place of
 * the change, or null when there is nothing of the kind. A yes takes in all that the AI does to those things.
 */
export function unasked(plan: Plan, made: Made): { say: string; offers: Offer[] } | null {
  const is = new Map(thingsIn(made.scene, made.code).map((thing) => [thing.path, thing]));
  const was = thingsIn(plan.had.scene, plan.had.code);
  const broke = was.filter((thing) => {
    if (!thing.asks) return false;
    const now = is.get(thing.path);
    const meant = !plan.paths.length || plan.paths.some((one) => thing.path === one || thing.path.startsWith(`${one}/`));
    if (meant && plan.kinds.includes(MAY_BE_ANYTHING)) return false;
    const kinds = now ? kindsThatChanged(thing, now) : ['remove'];
    // Something new in it, unless that is what was asked for, in it or in a part of it.
    const news = now && [...is.keys()].some((path) => path.startsWith(`${thing.path}/`) && !was.some((one) => one.path === path));
    if (news && !plan.paths.some((one) => one.startsWith(`${thing.path}/`))) kinds.push('contents');
    const loosened = now && (lessSaid(thing.asks, now.asks) || lessSaid(thing.said, now.said));
    return loosened || kinds.some((kind) => needsAsking(kind, thing.asks!) && !(meant && plan.kinds.includes(kind)));
  });
  // The line of the scene itself. A yes that takes it in says so.
  const sceneToo = lessSaid(saidBy(plan.had.scene), saidBy(made.scene)) && !plan.kinds.includes(THE_LINE) && (plan.paths.length > 0 || !plan.kinds.includes(MAY_BE_ANYTHING));
  if (!broke.length && !sceneToo) return null;
  // A thing stands for its parts.
  const whole = broke.filter(({ path }) => !broke.some((one) => path.startsWith(`${one.path}/`)));
  const names = list([...labels(whole), ...(sceneToo ? ["the scene's own ask-first line"] : [])]);
  const paths = plan.paths.length ? [...new Set([...plan.paths, ...whole.map(({ path }) => path)])] : null;
  return {
    say: `The AI's answer also changes ${names} in a way this scene asks about first. Nothing is changed yet.`,
    offers: [{ id: 0, label: `Yes, change ${names} too`, words: plan.words, had: plan.had, paths, after: plan.after, kinds: [MAY_BE_ANYTHING, ...(sceneToo ? [THE_LINE] : [])] }],
  };
}
