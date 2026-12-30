import { afterEach, describe, expect, it, vi } from 'vitest';
import { Group, Mesh, Scene } from 'three';
import type { SceneStateValues, SceneWork } from '@holoscript/core/compiler/scene-render-helpers';
import { Bell, stroke } from '../utils/bell';
import { Works } from '../utils/works';

const follows = { locked: 'held', beats_done: 'blows', beats_remaining: 'pull', engaged: 'caught', muted: 'muted' };
/** A wheel whose teeth are 1 to 12 blows long, with a gap of half a blow between. */
const teeth = { way: -1, arcs: Array.from({ length: 12 }, (_, i): [number, number] => [((i * (i + 1)) / 2 + 0.25) / 78, (((i + 1) * (i + 2)) / 2 - 0.25) / 78]) };
const hammer: SceneWork = { train: 1, hung: 0.1, follows, counts: { turn: [-1, 78], teeth }, bell: 0.06, lifts: [{ train: 0, turn: [-1, 3600], past: 0 }] };
const pendulum: SceneWork = { train: 0, hung: 0.9933, wide: 3, follows: { oscillating: 'going', beats_done: 'beats', beats_remaining: 'left' } };

/** A clock of two moving parts, just before three. */
function clock(changes: SceneStateValues = {}) {
  let state: SceneStateValues = { going: true, beats: 3 * 3600 - 10, left: 100000, held: false, blows: 3, pull: 1248, caught: true, muted: false, ...changes };
  const root = new Scene();
  for (const works of [hammer, pendulum]) {
    const holder = new Group().add(new Mesh());
    holder.userData = { works, key: String(works.train) };
    root.add(holder);
  }
  let sounds = 0;
  const works = new Works(undefined, () => void sounds++);
  const run = (seconds: number, step = 0.1, speed = 1) => {
    for (let i = 0; i < Math.round(seconds / step); i++) works.update(root, step, () => state, (_key, next) => void (state = next), speed);
    return { ...state, sounds } as SceneStateValues & { sounds: number };
  };
  return { run, set: (more: SceneStateValues) => void (state = { ...state, ...more }) };
}

describe('a clock strikes', () => {
  it('three at three, one sound for each blow, and then stops itself', () => {
    const { run } = clock();
    expect(run(9)).toMatchObject({ blows: 3, sounds: 0 });
    expect(run(60)).toMatchObject({ blows: 6, pull: 1245, caught: true, sounds: 3 });
  });
  it('the same in one go as step by step', () => {
    expect(clock().run(1, 1, 7200 * 5)).toMatchObject({ blows: clock().run(3600 * 10, 5).blows });
  });
  it('misses the hour while the hammer is held, and is then one behind', () => {
    const { run, set } = clock({ held: true });
    expect(run(60)).toMatchObject({ blows: 3, caught: true });
    set({ held: false });
    expect(run(3600, 0.5).blows).toBe(6);
  });
  it('is silent with its weight down or a hand on the bell', () => {
    expect(clock({ pull: 0 }).run(60)).toMatchObject({ blows: 3, sounds: 0 });
    expect(clock({ muted: true }).run(60)).toMatchObject({ blows: 6, sounds: 0 });
  });
  it('is never heard more than four times a second', () => {
    expect(clock({ caught: false, blows: 66 }).run(1, 0.02, 60).sounds).toBeLessThanOrEqual(4);
  });
});

describe('the sound of a bell', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('is not heard before a tap, and nothing is kept for later', () => {
    let started = 0;
    vi.stubGlobal('AudioContext', class {
      state = 'suspended';
      sampleRate = 8000;
      resume() { this.state = 'running'; }
      createBuffer() { return { copyToChannel() {} }; }
      createBufferSource() { return { connect() {}, start: () => void started++ }; }
    });
    const bell = new Bell();
    bell.ring(0.06);
    bell.wake();
    expect(started).toBe(0);
    bell.ring(0.06);
    expect(started).toBe(1);
  });
  it('dies away and never clips', () => {
    const wave = stroke(0.06, 8000);
    const loudest = (part: Float32Array) => part.reduce((most, one) => Math.max(most, Math.abs(one)), 0);
    expect(loudest(wave)).toBeLessThan(1);
    expect(loudest(wave.slice(-800))).toBeLessThan(loudest(wave) / 8);
  });
});
