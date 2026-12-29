/** Planes and turns in the browser runner, as docs/guides/objects.md has them. */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createRuntime, type BrowserRuntime } from '../browser/BrowserRuntime';
import { emit, eventBus } from '../events';
import { PhysicsWorld } from '../physics/PhysicsWorld';

let runtime: BrowserRuntime;
beforeEach(() => void vi.stubGlobal('window', new EventTarget()));
afterEach(() => {
  runtime?.dispose();
  eventBus.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const world = async (text: string) => {
  const canvas = Object.assign(new EventTarget(), {
    remove() {},
    style: {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
  });
  runtime = createRuntime({
    mode: 'manual',
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(50, 1, 0.1, 100),
    renderer: { domElement: canvas, dispose() {} } as never,
  }) as BrowserRuntime;
  await runtime.load(`composition "T" {\nstate { n: 0 }\n${text}\n}`);
};
const thing = (id: string) =>
  (runtime as unknown as { objectMap: Map<string, THREE.Object3D> }).objectMap.get(
    id
  ) as THREE.Mesh;

/** How large it is in the world, and which way its first corner faces. */
const seen = (id: string) => {
  const mesh = thing(id);
  mesh.updateWorldMatrix(true, false);
  const round = (v: THREE.Vector3) => v.toArray().map((n) => Math.round(n * 1000) / 1000 + 0);
  const normals = mesh.geometry.getAttribute('normal');
  const faces = new THREE.Vector3().fromBufferAttribute(normals, 0);
  return {
    size: round(new THREE.Box3().setFromObject(mesh, true).getSize(new THREE.Vector3())),
    faces: round(faces.applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld))),
  };
};

describe('a plane', () => {
  it.each([
    ['scale: [20, 1, 10]', [20, 0, 10], [0, 1, 0]],
    ['scale: [20, 10, 1]\nrotation: [-90, 0, 0]', [20, 0, 10], [0, 1, 0]],
    ['scale: [20, 1, 10]\nrotation: [180, 0, 0]', [20, 0, 10], [0, -1, 0]],
    ['scale: [2, 0.5, 1]', [2, 0.5, 0], [0, 0, 1]],
    ['scale: [2, 0.5, 1]\nrotation: [0, 90, 0]', [0, 0.5, 2], [1, 0, 0]],
    ['scale: 6', [6, 0, 6], [0, 1, 0]],
    ['width: 2\nheight: 0.5', [2, 0.5, 0], [0, 0, 1]],
    ['width: 20\nheight: 10\nrotation: [-90, 0, 0]', [20, 0, 10], [0, 1, 0]],
  ])('written %j', async (words, size, faces) => {
    await world(`object "P" { geometry: "plane"\n${words} }`);
    expect(seen('P')).toEqual({ size, faces });
  });

  it('reads the size its template gives it', async () => {
    await world(
      'template "Sign" { geometry: "plane"\nscale: [2, 0.5, 1] }\nobject "P" using "Sign" { position: [0, 1, 0] }'
    );
    expect(seen('P').faces).toEqual([0, 0, 1]);
  });
});

describe('a turn', () => {
  it('is in degrees, about z, then y, then x', async () => {
    await world('object "A" { geometry: "cube"\nrotation: [90, 90, 0] }');
    const x = new THREE.Vector3(1, 0, 0).applyEuler(thing('A').rotation).toArray();
    [0, 1, 0].forEach((n, i) => expect(x[i]).toBeCloseTo(n, 9));
  });

  it('is in degrees for a loaded model, and for what is inside it while it loads', async () => {
    let loaded!: (file: unknown) => void;
    vi.spyOn(GLTFLoader.prototype, 'load').mockImplementation(
      (_, done) => void (loaded = done as never)
    );
    await world(`object "M" { model: "a.glb"\nrotation: [0, 90, 0]
      object "In" { geometry: "cube"\nposition: [1, 0, 0] } }`);
    const where = () => {
      thing('In').updateWorldMatrix(true, false);
      return thing('In').getWorldPosition(new THREE.Vector3()).z;
    };
    expect(where()).toBeCloseTo(-1, 9);
    loaded({ scene: new THREE.Group(), animations: [] });
    expect(thing('M').rotation.y).toBeCloseTo(Math.PI / 2, 9);
    expect(where()).toBeCloseTo(-1, 9);
  });

  it('is read and written in degrees by steps', async () => {
    await world(`object "A" { geometry: "cube"\nrotation: [0, 45, 0] }
      on "go" { state.n = A.rotation.y\nstate.all = A.rotation\nA.rotation.y = 90 }
      on "more" { A.rotation.y += 45 }
      on "whole" { A.rotation = [0, 0, 180]\nA.position = [1, 2, 3]\nA.scale = [1, 2, 1] }`);
    emit('go');
    expect(runtime.getState().n).toBe(45);
    expect(runtime.getState().all).toEqual([0, 45, 0]);
    expect(thing('A').rotation.y).toBeCloseTo(Math.PI / 2, 9);
    emit('more');
    expect(thing('A').rotation.y).toBeCloseTo((Math.PI * 3) / 4, 9);
    emit('whole');
    expect(thing('A').rotation.toArray().slice(0, 3)).toEqual([0, 0, Math.PI]);
    expect(thing('A').position.toArray()).toEqual([1, 2, 3]);
    expect(thing('A').scale.toArray()).toEqual([1, 2, 1]);
  });
});

describe('what a plane stops', () => {
  const body = (mesh: THREE.Mesh, scale: number[], turn = 0) => {
    mesh.scale.set(...(scale as [number, number, number]));
    mesh.rotation.x = turn;
    const physics = new PhysicsWorld();
    physics.addBody('P', mesh, 'plane');
    return (physics as unknown as { _shapes: Map<string, { halfExtents: number[] }> })._shapes.get(
      'P'
    )!.halfExtents;
  };
  const standing = (wide = 1, high = 1) => new THREE.Mesh(new THREE.PlaneGeometry(wide, high));
  it('is all of the ground when it lies, and only as much as it shows when it stands', () => {
    const lying = standing();
    lying.geometry.rotateX(-Math.PI / 2);
    expect(body(lying, [20, 1, 20])).toEqual([500, 0.01, 500]);
    expect(body(standing(), [4, 2, 1])).toEqual([2, 1, 0.01]);
    expect(body(standing(4, 2), [1, 3, 1])).toEqual([2, 3, 0.01]);
    expect(body(standing(), [20, 10, 1], -Math.PI / 2)).toEqual([10, 5, 0.01]);
  });
});

describe('what is in a group', () => {
  const GROUPS = `spatial_group "Outer" { position: [10, 0, 0]\nrotation: [0, 90, 0]\nscale: 2
    object "A" { geometry: "cube"\nposition: [1, 0, 0] }
    spatial_group "Inner" { position: [0, 3, 0]
      object "B" { geometry: "cube" } } }`;
  const at = (id: string) => {
    thing(id).updateWorldMatrix(true, false);
    return thing(id).getWorldPosition(new THREE.Vector3()).toArray();
  };
  it('is moved, turned and sized with it, also in a group within a group', async () => {
    await world(GROUPS);
    [10, 0, -2].forEach((n, i) => expect(at('A')[i]).toBeCloseTo(n, 9));
    [10, 6, 0].forEach((n, i) => expect(at('B')[i]).toBeCloseTo(n, 9));
    expect(seen('A').size).toEqual([2, 2, 2]);
  });
  it('is not mixed up with a group of the same name', async () => {
    await world(`spatial_group "A" { position: [0, 5, 0]
      object "A" { geometry: "cube"\nposition: [1, 0, 0] }
      object "B" { geometry: "cube" } }`);
    expect(thing('A').isMesh).toBe(true);
    expect(at('A')).toEqual([1, 5, 0]);
    expect(at('B')).toEqual([0, 5, 0]);
  });
});
