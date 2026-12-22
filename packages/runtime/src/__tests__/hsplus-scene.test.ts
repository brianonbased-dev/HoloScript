/** A .hsplus scene, from its text, in the real browser runtime: what is written is what stands there. */
import { afterEach, describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { createRuntime, type BrowserRuntime } from '../browser/BrowserRuntime';

async function run(source: string, seconds = 0) {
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
    const object = scene.getObjectByName(name) as THREE.Mesh | undefined;
    if (!object) throw new Error(`no ${name}`);
    return object;
  };
}
const colorOf = (mesh: THREE.Mesh) => (mesh.material as THREE.MeshStandardMaterial).color.getHexString();

afterEach(() => vi.unstubAllGlobals());

describe('a .hsplus scene in the browser runtime', () => {
  it('keeps position, size, colour and shape', async () => {
    const get = await run(`orb Ball {
  color: "#ff0000"
  position: [1, 2, 3]
  scale: 2
}
object Crate {
  geometry: "cylinder"
  color: "#00ff00"
  position: [4, 5, 6]
}
object Plain {
  position: [7, 0, 0]
}`);
    expect(get('Ball').position.toArray()).toEqual([1, 2, 3]);
    expect(get('Ball').scale.toArray()).toEqual([2, 2, 2]);
    expect(get('Ball').geometry.type).toBe('SphereGeometry');
    expect(colorOf(get('Ball'))).toBe('ff0000');
    expect(get('Crate').position.toArray()).toEqual([4, 5, 6]);
    expect(get('Crate').geometry.type).toBe('CylinderGeometry');
    expect(colorOf(get('Crate'))).toBe('00ff00');
    expect(get('Plain').geometry.type).toBe('BoxGeometry');
  });

  it('keeps traits and their settings', async () => {
    const get = await run(`object Pane @transparent(opacity: 0.25) {
  color: "#0000ff"
}`);
    expect((get('Pane').material as THREE.Material).opacity).toBe(0.25);
  });

  it('takes from a template what the object leaves out', async () => {
    const get = await run(`template "Post" {
  geometry: "cylinder"
  color: "#00ff00"
}
object "A" using "Post" {
  position: [1, 0, 0]
}
object "B" using "Post" {
  color: "#ff0000"
}
template "Red" {
  color: "#ff0000"
}
orb "C" using "Red" {
}
orb "D" using "Post" {
}`);
    expect(get('A').geometry.type).toBe('CylinderGeometry');
    expect([colorOf(get('A')), colorOf(get('B'))]).toEqual(['00ff00', 'ff0000']);
    expect(get('A').position.x).toBe(1);
    expect(get('C').geometry.type).toBe('SphereGeometry');
    expect(get('D').geometry.type).toBe('CylinderGeometry');
  });

  it('plays motions, and slower', async () => {
    const get = await run(
      `orb Ball {
  position: [0, 1, 0]
  animate: "bounce"
}
orb SlowBall {
  position: [0, 1, 0]
  animate: "bounce"
  animSpeed: 0.5
}`,
      0.5
    );
    expect(get('Ball').position.y).toBeCloseTo(2, 5);
    expect(get('SlowBall').position.y).toBeCloseTo(1.75, 5);
  });
});
