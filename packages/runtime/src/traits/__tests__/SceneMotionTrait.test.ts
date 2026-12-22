/** The browser runtime plays animate / animSpeed the way core's SceneMotion says. */
import { afterEach, describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { TraitSystem } from '../TraitSystem';
import { createRuntime, type BrowserRuntime } from '../../browser/BrowserRuntime';
import { SceneMotionTrait, withSceneMotion } from '../SceneMotionTrait';

function play(properties: Record<string, unknown>, seconds: number, object = new THREE.Object3D()) {
  object.position.set(2, 1, 3);
  const traits = withSceneMotion([], (key) => properties[key]);
  const system = new TraitSystem({} as never);
  system.register(SceneMotionTrait);
  for (const trait of traits) system.apply(object, trait.name, trait.config);
  const run = (s: number) => {
    for (let i = 0; i < Math.round(s * 50); i++) system.update(0.02);
  };
  run(seconds);
  return { object, run };
}
const at = (object: THREE.Object3D) => object.position.toArray();
const near = (actual: number[], expected: number[]) =>
  actual.forEach((n, i) => expect(n).toBeCloseTo(expected[i], 5));

describe('browser runtime motions', () => {
  it('adds nothing for an object with no motion', () => {
    expect(withSceneMotion([], () => undefined)).toEqual([]);
    const reduced = [{ name: 'motion_reduced', config: {} }];
    expect(withSceneMotion(reduced, (key) => (key === 'animate' ? 'spin' : undefined))).toBe(reduced);
  });

  it('bounce, and slower', () => {
    near(at(play({ animate: 'bounce' }, 0.5).object), [2, 2, 3]);
    near(at(play({ animate: 'bounce', animSpeed: 0.5 }, 0.5).object), [2, 1.75, 3]);
  });

  it('spin, and slower, on the spot and on top of the way it already faces', () => {
    for (const [animSpeed, angle] of [[1, 1], [0.5, 0.5]]) {
      const tilted = new THREE.Object3D();
      tilted.rotation.set(0, 0.25, 0);
      const { object } = play({ animate: 'spin', animSpeed }, 0.5, tilted);
      near(at(object), [2, 1, 3]);
      expect(object.rotation.y).toBeCloseTo(0.25 + angle, 5);
    }
  });

  it('sway, and slower', () => {
    const lean = (seconds: number, speed: number) => Math.sin(seconds * 2 * speed) * 0.3;
    for (const speed of [1, 0.5]) {
      const { object } = play({ animate: 'sway', animSpeed: speed }, 0.5);
      expect(object.rotation.z).toBeCloseTo(lean(0.5, speed), 5);
      expect(object.position.x).toBeCloseTo(2 - lean(0.5, speed), 5);
    }
  });

  it('float, back and forth, pulse and flicker', () => {
    near(at(play({ animate: 'float' }, 0.5).object), [2, 1 + Math.sin(1) * 0.3, 3]);
    near(at(play({ animate: 'oscillate' }, 0.5).object), [2 + Math.sin(1), 1, 3]);
    const big = new THREE.Object3D();
    big.scale.setScalar(2);
    expect(play({ animate: 'pulse' }, 0.5, big).object.scale.x).toBeCloseTo(2 * (1 + Math.sin(1.5) * 0.15), 5);
    const glass = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5 });
    play({ animate: 'flicker' }, 0.3, new THREE.Mesh(new THREE.BoxGeometry(), glass));
    expect(glass.opacity).toBeCloseTo(0.5 * (1 - Math.abs(Math.sin(1.5) * Math.sin(0.93)) * 0.7), 5);
  });

  it('goes on from the new place when something else moves the object', () => {
    const { object, run } = play({ animate: 'bounce' }, 1);
    object.position.set(7, 1, 0);
    run(0.5);
    near(at(object), [7, 2, 0]);
  });
});

describe('from scene text, in the real browser runtime', () => {
  afterEach(() => vi.unstubAllGlobals());

  async function run(source: string, seconds: number) {
    vi.stubGlobal('window', new EventTarget());
    const scene = new THREE.Scene();
    const runtime = createRuntime({
      mode: 'manual',
      scene,
      camera: new THREE.PerspectiveCamera(),
      renderer: { domElement: new EventTarget() } as never,
    }) as BrowserRuntime;
    await runtime.load(source);
    for (let i = 0; i < Math.round(seconds * 50); i++) runtime.update(0.02);
    return (name: string) => {
      const object = scene.getObjectByName(name);
      if (!object) throw new Error(`no ${name}`);
      return object;
    };
  }

  it('plays each motion, and slower, for objects in and out of a group', async () => {
    const get = await run(
      `composition "S" {
  object "Ball" {
    geometry: "sphere"
    position: [0, 1, 0]
    animate: "bounce"
  }
  object "SlowBall" {
    geometry: "sphere"
    position: [0, 1, 0]
    animate: "bounce"
    animSpeed: 0.5
  }
  object "Still" {
    geometry: "sphere"
    position: [0, 1, 0]
  }
  spatial_group "G" {
    object "Top" {
      geometry: "cube"
      animate: "spin"
    }
    object "Reed" {
      geometry: "cube"
      animate: "sway"
    }
  }
}`,
      0.5
    );
    expect(get('Ball').position.y).toBeCloseTo(2, 5);
    expect(get('SlowBall').position.y).toBeCloseTo(1.75, 5);
    expect(get('Still').position.y).toBeCloseTo(1, 5);
    expect(get('Top').rotation.y).toBeCloseTo(1, 5);
    expect(get('Reed').rotation.z).toBeCloseTo(Math.sin(1) * 0.3, 5);
  });
});
