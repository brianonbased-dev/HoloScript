/**
 * Combining changes that several requests or servers made to one team.
 *
 * Every server keeps a whole copy of a team. Saving that copy as it stands
 * removes whatever another server saved in between. So a save carries only what
 * its request changed, and that is applied to the newest saved team.
 *
 * Everything here works on JSON values. A missing key and `undefined` are the same.
 */
import type { Bounty } from '@holoscript/framework';
import type { Team, TeamTask } from './types';

type Json = unknown;
type Obj = Record<string, Json>;

/** Lists where the position is the meaning, so they change as one value. */
const WHOLE = new Set(['slotRoles']);

/** Someone else saved first, and both changes cannot stand. Nothing of this one was saved. */
export class TeamChangedError extends Error {
  readonly statusCode = 409;
  constructor(what: string) {
    super(`${what} Nothing was saved. Read the team again before you retry.`);
    this.name = 'TeamChangedError';
  }
}

/** Class instances and dates as the JSON that is saved for them. */
function plain(value: Json): Json {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null ? value : copyJson(value);
}

export function copyJson<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

const isObject = (value: Json): value is Obj =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export function sameJson(left: Json, right: Json): boolean {
  const a = plain(left);
  const b = plain(right);
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => sameJson(item ?? null, b[i] ?? null));
  }
  if (!isObject(a) || !isObject(b)) return false;
  for (const key of Object.keys(a)) if (!sameJson(a[key], b[key])) return false;
  for (const key of Object.keys(b)) if (b[key] !== undefined && a[key] === undefined) return false;
  return true;
}

/** JSON text that does not depend on key order. PostgreSQL returns keys in its own order. */
function text(value: Json): string {
  return JSON.stringify(value, (_key, inner: Json) =>
    isObject(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)))
      : inner
  );
}

/** The items of each list by what identifies them: a name they all carry, or their content. */
function identify(lists: Json[][]): Map<string, Json>[] {
  for (const name of ['id', 'taskId', 'agentId']) {
    const maps = lists.map(
      (list) => new Map(list.map((item) => [isObject(item) ? item[name] : undefined, item]))
    );
    const named = maps.every(
      (map, i) =>
        map.size === lists[i].length &&
        [...map.keys()].every((key) => key && typeof key === 'string')
    );
    if (named) return maps as Map<string, Json>[];
  }
  return lists.map((list) => {
    const map = new Map<string, Json>();
    for (const item of list) {
      const content = text(item);
      let copy = 0;
      while (map.has(`${content}#${copy}`)) copy += 1;
      map.set(`${content}#${copy}`, item);
    }
    return map;
  });
}

type Check = (before: Json, ours: Json, theirs: Json) => void;

function combineLists(before: Json[], ours: Json[], theirs: Json[], check?: Check): Json[] {
  const [b, o, t] = identify([before, ours, theirs]);
  const merged = new Map<string, Json>();
  for (const key of new Set([...t.keys(), ...o.keys()])) {
    check?.(b.get(key), o.get(key), t.get(key));
    if (o.has(key) && t.has(key)) merged.set(key, combine(b.get(key), o.get(key), t.get(key)));
    // On one side only: added there, or removed on the other. Removing wins.
    else if (!b.has(key)) merged.set(key, o.has(key) ? o.get(key) : t.get(key));
  }

  // Keep their order unless we changed it. The other side's additions go before
  // the item they stood in front of, or last.
  const kept = (map: Map<string, Json>) => [...map.keys()].filter((key) => b.has(key));
  const shared = kept(o).filter((key) => t.has(key));
  const weSorted = !sameJson(
    shared,
    kept(b).filter((key) => o.has(key) && t.has(key))
  );
  const [first, second] = weSorted ? [o, t] : [t, o];
  const order = [...first.keys()].filter((key) => merged.has(key));
  const placed = new Set(order);
  const rest = [...second.keys()].filter((key) => merged.has(key));
  let next: string | undefined;
  for (const key of rest.reverse()) {
    if (!placed.has(key)) {
      order.splice(next === undefined ? order.length : order.indexOf(next), 0, key);
      // Additions at the end stay in the order they were made.
      placed.add(key);
    }
    next = key;
  }
  return order.map((key) => merged.get(key));
}

/**
 * `theirs` with what changed between `before` and `ours`. Where both changed the
 * same single value, `ours` wins. The result can share parts with its inputs.
 */
export function combine(
  before: Json,
  ours: Json,
  theirs: Json,
  checks?: Record<string, Check>
): Json {
  const [b, o, t] = [plain(before), plain(ours), plain(theirs)];
  if (sameJson(o, b)) return t;
  if (sameJson(t, b)) return o;
  if (isObject(o) && isObject(t)) {
    const old = isObject(b) ? b : {};
    const merged: Obj = {};
    for (const key of new Set([...Object.keys(t), ...Object.keys(o)])) {
      const lists = Array.isArray(o[key]) && Array.isArray(t[key]);
      const value = WHOLE.has(key)
        ? sameJson(o[key], old[key])
          ? t[key]
          : o[key]
        : lists
          ? combineLists(
              Array.isArray(old[key]) ? (old[key] as Json[]) : [],
              o[key] as Json[],
              t[key] as Json[],
              checks?.[key]
            )
          : combine(old[key], o[key], t[key]);
      if (value !== undefined) merged[key] = value;
    }
    return merged;
  }
  if (Array.isArray(o) && Array.isArray(t)) return combineLists(Array.isArray(b) ? b : [], o, t);
  return o;
}

const holder = (task: TeamTask | undefined) => [task?.status, task?.claimedBy];

/** One task cannot have two holders, and work on a task that is gone is not saved. */
const checkTask: Check = (before, ours, theirs) => {
  const [b, o, t] = [before, ours, theirs] as (TeamTask | undefined)[];
  if (!b || (!o && !t) || sameJson(o, b) || sameJson(t, b) || sameJson(o, t)) return;
  const name = `"${b.title ?? b.id}"`;
  if (!t) throw new TeamChangedError(`Task ${name} was finished or removed by someone else.`);
  if (sameJson(holder(t), holder(b))) return;
  if (o && (sameJson(holder(o), holder(b)) || sameJson(holder(o), holder(t)))) return;
  const who = t.claimedBy ? ` by ${t.claimedByName ?? t.claimedBy}` : '';
  throw new TeamChangedError(`Task ${name} was just changed to ${t.status}${who}.`);
};

/** A bounty is claimed and paid once, a listing sold once. A second change is never saved. */
const once =
  (name: string): Check =>
  (before, ours, theirs) => {
    if (!before || sameJson(ours, before) || sameJson(theirs, before)) return;
    const { id, status } = (theirs ?? { ...(before as Bounty), status: 'removed' }) as Bounty;
    throw new TeamChangedError(`${name} ${id} was just changed to ${status} by someone else.`);
  };

/** What to save: `stored` with the change one request made from `before` to `ours`. */
export function saveOnto(before: Team | undefined, ours: Team, stored: Team): Team {
  const merged = combine(before, ours, stored, {
    taskBoard: checkTask,
    bounties: once('Bounty'),
    knowledgeListings: once('Listing'),
  }) as Team;
  const count = (team: Team) => team.members?.length ?? 0;
  if (
    count(merged) > merged.maxSlots &&
    count(merged) > count(stored) &&
    count(ours) <= ours.maxSlots
  ) {
    throw new TeamChangedError('Someone else took the last place in this team.');
  }
  return merged;
}

/**
 * Bring `live` to `target` without replacing the objects a request may be
 * holding: the team, its lists, and the items in them.
 */
export function updateInPlace(live: Obj, target: Obj): void {
  for (const key of Object.keys(live)) if (target[key] === undefined) delete live[key];
  for (const [key, value] of Object.entries(target)) {
    const current = live[key];
    if (sameJson(current, value)) continue;
    if (Array.isArray(current) && Array.isArray(value)) {
      const [now, wanted] = identify([current, value]);
      const items = [...wanted].map(([id, item]) => {
        const held = now.get(id);
        if (!isObject(held) || !isObject(item)) return copyJson(item);
        if (!sameJson(held, item)) updateItem(held, item);
        return held;
      });
      current.splice(0, current.length, ...items);
    } else {
      live[key] = copyJson(value);
    }
  }
}

function updateItem(held: Obj, item: Obj): void {
  for (const key of Object.keys(held)) if (item[key] === undefined) delete held[key];
  for (const [key, value] of Object.entries(item)) {
    if (!sameJson(held[key], value)) held[key] = copyJson(value);
  }
}
