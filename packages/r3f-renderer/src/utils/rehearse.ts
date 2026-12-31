/**
 * Runs a hidden copy of a scene with one number changed, and says whether all that must stay true in
 * it stayed true for so many beats. The copy starts where the scene's files start. It is never drawn
 * or heard, and shares nothing with the scene that is.
 *
 * A yes is about the copy, for that many beats, and no more.
 */
import { firstState, rehearsed, stateKeeper, type SceneBehavior, type SceneStates, type SceneWork } from '@holoscript/core/compiler/scene-render-helpers';
import { Group, Mesh } from 'three';
import { act, holdsIn, type OfItself } from './behavior';
import { beatSeconds, Works } from './works';

/** The verdict, how many beats it is for, and why when it is no. */
export type Verdict = { holds: true; beats: number } | { holds: false; beats: number; why: string };
/** The most beats a copy is run for. */
export const MOST_BEATS = 5000;
/** How long the page is kept waiting at a time, in milliseconds. */
const TURN = 8;
/** Beats that may be missed before a copy is said to have stopped. */
const MISSED = 4;

type CopyNode = Parameters<typeof firstState>[0];
const breathe = () => new Promise<void>((done) => void setTimeout(done));

export async function rehearse(behavior: SceneBehavior, copy: CopyNode, beats: number, given_up: () => boolean = () => false): Promise<Verdict> {
  if (!Number.isInteger(beats) || beats < 1 || beats > MOST_BEATS) throw new Error(`a rehearsal is from 1 to ${MOST_BEATS} whole beats`);
  const scene: CopyNode = { ...copy, behavior };
  const root = new Group();
  const things = new Map<string, CopyNode>();
  let swings: { key: string; works: SceneWork } | undefined;
  const add = (node: CopyNode, key: string) => {
    things.set(key, node);
    const works = node.props?.works as SceneWork | undefined;
    if (works) {
      const holder = new Group().add(new Mesh());
      holder.userData = { works, key };
      root.add(holder);
      if (works.hung && !works.counts) swings ??= { key, works };
    }
    node.children?.forEach((child, i) => add(child, key ? `${key}.${i}` : `${i}`));
  };
  add(scene, '');
  if (!swings) return { holds: false, beats: 0, why: 'nothing in the scene beats, so it cannot be rehearsed' };

  const { key: pendulum, works: { hung, wide, follows = {} } } = swings;
  const works = new Works();
  const half = beatSeconds(hung!, works.gravity, wide ?? 0) / 2;
  let now: SceneStates = {};
  const own = (key: string) => now[stateKeeper(scene, key)] ?? firstState(scene, stateKeeper(scene, key));
  const count = () => Number(own(pendulum)[follows.beats_done]);
  const start = count();
  let seen: unknown;
  let turn = performance.now();
  for (let done = 0, last = 0, still = 0; ; ) {
    if (own('') !== seen) {
      const state = own('');
      for (const { name, ask } of behavior.watch?.must ?? []) {
        try {
          if (!(await holdsIn(behavior, ask, state))) return { holds: false, beats: done, why: `"${name}" was not so after ${done} beats` };
        } catch (error) {
          return { holds: false, beats: done, why: `"${name}" could not be judged after ${done} beats: ${(error as Error).message}` };
        }
      }
      seen = now[''];
    }
    if (done >= beats) return { holds: true, beats };
    if (still > MISSED * 2) return { holds: false, beats: done, why: `it stopped after ${done} beats` };
    const does: [key: string, name: string][] = [];
    works.update(root, half, own, (key, state, fell) => {
      now = { ...now, [stateKeeper(scene, key)]: state };
      for (const { on, does: name } of things.get(key)!.whenThen ?? []) if (fell && on === 'beat' && name) does.push([key, name]);
    });
    for (const [key, name] of does) {
      try {
        const after = await act(behavior, () => own(key), name);
        now = { ...now, [stateKeeper(scene, key)]: after };
      } catch (error) {
        return { holds: false, beats: done, why: `"${name}" stopped after ${done} beats: ${(error as Error).message}` };
      }
    }
    done = count() - start;
    still = done === last ? still + 1 : 0;
    last = done;
    if (performance.now() - turn > TURN) {
      await breathe();
      if (given_up()) throw new Error('the scene was closed');
      turn = performance.now();
    }
  }
}

/** A change the scene offers to make to itself, and how long a copy with it stayed right. */
export interface SceneMend {
  part: string;
  property: string;
  value: number;
  was: number;
  beats: number;
}

/**
 * What answers a scene's own `rehearse(…)` and `mend(…)`. A no says why where a developer can see it.
 *
 * `mend` only offers. It is allowed for the change that passed the latest rehearsal of this very
 * scene, and `offer` is told of it. Another rehearsal takes the offer back (`offer(null)`). Nothing
 * here can change the scene: whoever is told of the offer does that, when the visitor says yes.
 */
export function ofItself(behavior: SceneBehavior, given_up: () => boolean, offer: (mend: SceneMend | null) => void): OfItself {
  let passed: { key: string; beats: number; was: number } | undefined;
  let offering = false;
  return {
    async rehearse(part, property, value, beats) {
      const key = rehearsed(part, property, value);
      const copy = behavior.copies?.[key];
      if (!copy) throw new Error(`there is no copy with ${value} for "${property}" of "${part}"`);
      passed = undefined;
      if (offering) offer(null);
      offering = false;
      const verdict: Verdict = 'why' in copy ? { holds: false, beats: 0, why: copy.why } : await rehearse(behavior, copy.scene, beats, given_up);
      console.info(`rehearse "${part}" ${property} ${value}, ${beats} beats: ${verdict.holds ? 'yes' : `no, ${verdict.why}`}`);
      if (verdict.holds && 'was' in copy) passed = { key, beats, was: copy.was };
      return verdict.holds;
    },
    may(part, property, value) {
      const may = passed?.key === rehearsed(part, property, value);
      if (!may) console.info(`mend "${part}" ${property} ${value}: refused, it did not just pass a rehearsal`);
      return may;
    },
    offer(part, property, value) {
      offering = true;
      offer({ part, property, value, was: passed!.was, beats: passed!.beats });
    },
  };
}
