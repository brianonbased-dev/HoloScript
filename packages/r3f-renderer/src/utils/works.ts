/**
 * Moves the parts that drive each other (core's SceneWorks.ts has worked out how). The pendulum
 * swings as its length and gravity say, and each time it passes the middle it lets half a tooth go.
 * Every wheel, hand and weight is then put where the count of beats says.
 *
 * A hammer's train runs only while its latch is let go. A pin on the other train lifts the latch, and it
 * drops back by itself when a gap of the wheel it catches comes under it. How many blows that takes is not
 * written or asked anywhere.
 */
import { Quaternion, Vector3, type Object3D } from 'three';
import type { SceneStateValues, SceneWork } from '@holoscript/core/compiler/scene-render-helpers';

/** GUESSES: the least swing that lets a tooth go, how far a push sends it (degrees), and how many swings it goes on for by itself. */
const LEAST = 1.5;
const PUSH = 3;
const DIES_IN = 1300;
/** The longest stretch worked out at once, in seconds. */
const STRETCH = 60;
/** GUESSES: seconds from one blow to the next, and how far a hammer leans back and a latch lifts (degrees). */
const BLOW = 2;
const LEAN = 15;
const LIFT = 7;
/** The least time from one sound to the next, in the visitor's own seconds. */
const APART = 0.25;
/** A pin this near its latch has come to it, in turns: sums with angles are never quite whole. */
const NEAR = 1e-7;
const FORWARD = new Vector3(0, 0, 1);
const [axis, pivot, turned] = [new Vector3(), new Vector3(), new Quaternion()];

/** Turns what `holder` holds by `angle` about the forward axis of its thing, `up` from its middle. */
function turnAbout(holder: Object3D, angle: number, up = 0): void {
  const thing = holder.children[0];
  axis.copy(FORWARD).applyQuaternion(thing.quaternion);
  holder.quaternion.copy(turned.setFromAxisAngle(axis, angle));
  pivot.set(0, up, 0).applyQuaternion(thing.quaternion).add(thing.position);
  holder.position.copy(pivot).sub(pivot.clone().applyQuaternion(turned));
}

/** Seconds from one side to the other: a longer swing takes a little longer. */
export function beatSeconds(length: number, gravity: number, wide: number): number {
  return Math.PI * Math.sqrt(length / gravity) * (1 + ((wide * Math.PI) / 180) ** 2 / 16);
}

/** When a pin comes to its latch, in seconds from the start of a stretch: each time its wheel has made a whole turn past it. */
function liftedAt({ turn: [over, under], past }: NonNullable<SceneWork['lifts']>[number], gone: { from: number; many: number; when: (beat: number) => number } | undefined, time: number): number[] {
  if (!gone?.many) return [];
  const [each, before] = [under / Math.abs(over), past * Math.sign(over)];
  const turns = (beats: number) => Math.floor(beats / each + before + NEAR);
  const all = [];
  for (let whole = turns(gone.from) + 1; whole <= turns(gone.from + gone.many); whole++) all.push(Math.min(time, Math.max(0, gone.when(Math.ceil((whole - before - NEAR) * each)))));
  return all;
}

/** Is a latch down in a gap of the wheel it catches after so many blows? */
export function inGap({ turn: [over, under], teeth: { arcs } }: NonNullable<SceneWork['counts']>, blows: number): boolean {
  const at = Math.abs((blows * over) % under) / under;
  return !arcs.some(([from, to]) => at > from && at < to);
}

export class Works {
  /** For each pendulum: how far it swings now, how much of a beat has passed, and where it is drawn in its swing. */
  private readonly pendulums = new Map<number, { wide: number; part: number; at: number }>();
  /** For each hammer: how much of a blow has passed, and how long until its bell may be heard again. */
  private readonly hammers = new Map<number, { part: number; quiet: number }>();
  /** `ring` is told how wide the bell is, once for each fall that can be heard. */
  constructor(private readonly gravity = 9.80665, private readonly ring: (across: number) => void = () => {}) {}

  /** Runs one hammer's train on by `time` seconds, and says how it then is. `lifts` is when a pin comes to its latch. */
  private strike(works: SceneWork, was: SceneStateValues, time: number, lifts: number[]): SceneStateValues {
    const { follows = {}, counts, train } = works;
    const own = this.hammers.get(train) ?? { part: 0, quiet: 0 };
    this.hammers.set(train, own);
    const [free, first, most] = [!(follows.locked ? was[follows.locked] : works.locked), Number(was[follows.beats_done]), Number(was[follows.beats_remaining])];
    let [up, blows, at] = [!was[follows.engaged], 0, 0];
    [...lifts.sort((a, b) => a - b), time].forEach((until, i) => {
      while (up && free && blows < most && at < until) {
        const rest = (1 - own.part) * BLOW;
        own.part = rest > until - at ? own.part + (until - at) / BLOW : 0;
        if (!own.part) up = !inGap(counts!, first + ++blows);
        at += rest;
      }
      at = until;
      // Lifted while the train is held or run down, a latch just falls back.
      if (i < lifts.length && free && blows < most) up = true;
    });
    return blows || up === was[follows.engaged] ? { ...was, [follows.beats_done]: first + blows, [follows.beats_remaining]: most - blows, [follows.engaged]: !up } : was;
  }

  /**
   * Moves on by `seconds`, `speed` times as fast. `now` gives the state a pendulum keeps, and `beat` is
   * told what it is once teeth have been let go or a latch has moved. A pendulum is never drawn faster than it swings.
   */
  update(root: Object3D, seconds: number, now: (key: string) => SceneStateValues, beat: (key: string, state: SceneStateValues, fell: boolean) => void, speed = 1): void {
    const parts: { holder: Object3D; works: SceneWork; key: string }[] = [];
    root.traverse((holder) => void (holder.userData.works && parts.push({ holder, works: holder.userData.works, key: holder.userData.key })));
    /** Where each train stands: its count, and what is left of its line. */
    const stands: [train: number, count: number, left: number][] = [];
    /** What each pendulum has let go this time: the count before, how many, and when each beat fell. */
    const gone = new Map<number, { from: number; many: number; when: (beat: number) => number }>();
    for (const { holder, works, key } of parts) {
      const { train, hung, wide: most = 0, follows = {}, counts } = works;
      if (!hung || counts) continue;
      const state = now(key);
      const [going, left, from] = [state[follows.oscillating] === true, Number(state[follows.beats_remaining]), Number(state[follows.beats_done])];
      const own = this.pendulums.get(train) ?? { wide: 0, part: 0, at: 0 };
      this.pendulums.set(train, own);
      const length = beatSeconds(hung, this.gravity, most);
      const begun = own.part;
      let let_go = 0;
      const held = !going && left > 0;
      if (held) own.wide *= Math.exp(-seconds * 6); // a hand on it
      else if (going && left && own.wide < 0.01) own.wide = PUSH;
      for (let rest = held ? 0 : seconds * speed; rest > 0; rest -= STRETCH) {
        const beats = Math.min(rest, STRETCH) / length;
        const pulled = let_go < left ? most : 0;
        own.wide = Math.sqrt(pulled ** 2 + (own.wide ** 2 - pulled ** 2) * Math.exp(-beats / (DIES_IN / 2)));
        own.part += beats;
        if (own.wide > LEAST) let_go = Math.min(left, let_go + Math.floor(own.part));
        own.part %= 1;
      }
      gone.set(train, { from, many: let_go, when: (beat) => (beat - from - begun) * length });
      if (let_go) beat(key, { ...state, [follows.beats_done]: from + let_go, [follows.beats_remaining]: left - let_go }, true);
      const count = from + let_go;
      own.at = speed === 1 && going && left ? (count % 2) + own.part : own.at + (held ? 0 : seconds / length);
      turnAbout(holder, ((own.wide * Math.PI) / 180) * Math.sin(Math.PI * own.at), hung / 2);
      stands.push([train, count, left - let_go]);
    }
    for (const { holder, works, key } of parts) {
      const { train, counts, lifts = [], follows = {}, hung = 0, back = 1, bell } = works;
      if (!counts) continue;
      const [time, was] = [seconds * speed, now(key)];
      const state = this.strike(works, was, time, lifts.flatMap((one) => liftedAt(one, gone.get(one.train), time)));
      const own = this.hammers.get(train)!;
      own.quiet -= seconds;
      const fell = state[follows.beats_done] !== was[follows.beats_done];
      if (fell && bell && own.quiet <= 0 && !state[follows.muted]) {
        own.quiet = APART;
        this.ring(bell);
      }
      if (state !== was) beat(key, state, fell);
      turnAbout(holder, ((back * LEAN * Math.PI) / 180) * Math.max(0, own.part * 2 - 1), -hung / 2);
      for (const { holder: other, works: { latch, train: by } } of parts) if (latch && by === train) turnAbout(other, state[follows.engaged] ? 0 : (LIFT * Math.PI) / 180);
      stands.push([train, Number(state[follows.beats_done]) + own.part, Number(state[follows.beats_remaining]) - own.part]);
    }
    for (const [train, count, left] of stands) {
      for (const { holder: other, works: { train: by, turn, drum, full = 0, line } } of parts) {
        if (by !== train || !turn) continue;
        const [over, under] = turn;
        if (!drum) {
          turnAbout(other, (((count * over) % under) / under) * Math.PI * 2);
          continue;
        }
        const down = ((full - left) * Math.abs(over) * drum * Math.PI * 2) / under;
        if (!line) other.position.y = -down;
        else {
          other.scale.y = (line + down) / line; // it is fixed to the weight, and gets longer upwards
          other.position.y = (other.children[0].position.y - line / 2) * (1 - other.scale.y);
        }
      }
    }
  }
}
