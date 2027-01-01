/** The clock in examples/clock, read from its own three files and run by the window's own code for twelve hours. */
import { readFileSync } from 'node:fs';
import { Group, Mesh, Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { Works } from '../../r3f-renderer/src/utils/works';
import { readScene } from '../lib/sceneFromCode';

const files = ['clock.holo', 'clock.hsplus', 'clock.hs'].map((name) => readFileSync(new URL(`../../../examples/clock/${name}`, import.meta.url), 'utf8')).join('\n');

function read(code: string): any {
  const reading: any = readScene(code);
  if (!reading.ok) throw new Error(`not read: line ${reading.line} ${reading.wrong ?? ''}`);
  return reading.scene;
}
const partsOf = (node: any): any[] => [node, ...(node.children ?? []).flatMap(partsOf)];

/** The blows struck in each of the twelve hours after ten past ten, with the pendulum pushed. */
function hours(code: string): number[] {
  const scene = read(code);
  let state = { ...scene.behavior.state, going: true };
  const root = new Scene();
  for (const { id, props } of partsOf(scene).filter((part) => part.props?.works)) {
    const holder = new Group().add(new Mesh());
    holder.userData = { works: props.works, key: id };
    root.add(holder);
  }
  const works = new Works(undefined, () => {});
  return Array.from({ length: 12 }, () => {
    const before = state.blows;
    for (let half = 0; half < 7200; half++) works.update(root, 0.5, () => state, (_key, next) => void (state = next as typeof state));
    return state.blows - before;
  });
}

describe('the clock in the examples', () => {
  it('is read, and Studio can show all of it', () => {
    expect(readScene(files)).toMatchObject({ ok: true, missing: [] });
  });
  it('strikes 11, 12, 1, 2 ... 10: 78 blows in twelve hours', () => {
    expect(hours(files)).toEqual([11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
  it('strikes the wrong hours with one tooth less', () => {
    expect(files).toContain('teeth: 78');
    expect(hours(files.replace('teeth: 78', 'teeth: 77'))).not.toEqual([11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
});
