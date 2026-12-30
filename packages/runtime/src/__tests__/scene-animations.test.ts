/** `animation` blocks move things in the browser runner, as docs/guides/animations.md has them. */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRuntime, type BrowserRuntime } from '../browser/BrowserRuntime';
import { emit, eventBus } from '../events';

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
  await runtime.load(`composition "T" {\n${text}\n}`);
};
const thing = (id: string) =>
  (runtime as unknown as { objectMap: Map<string, THREE.Object3D> }).objectMap.get(
    id
  ) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
const wait = (seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 50); i++) runtime.update(0.02);
};
const degrees = (id: string) => THREE.MathUtils.radToDeg(thing(id).rotation.y);

describe('an animation block', () => {
  it('moves up and down for ever', async () => {
    await world(
      'object "A" { position: [3, 1, 4]\nanimation "bob" { property: "position.y" from: 1 to: 2 duration: 2000 loop: infinite } }'
    );
    for (const height of [1.5, 2, 1.5, 1, 1.5]) {
      wait(1);
      expect(thing('A').position.x).toBe(3);
      expect(thing('A').position.y).toBeCloseTo(height);
    }
  });

  it('turns by degrees, from steps in percent', async () => {
    await world(
      'object "A" { animation spin { loop: true duration: 4 keyframes: {\n0%: { rotation: [0, 0, 0] }\n100%: { rotation: [0, 360, 0] } } } }'
    );
    wait(1);
    expect(degrees('A')).toBeCloseTo(90);
  });

  it('changes size, colour, glow and how see-through it is, two at once', async () => {
    await world(`object "A" { color: "#000000" emissive: "#ffffff"
      animation "a" { autoplay: true property: "scale" from: 1 to: 3 duration: 2 }
      animation "b" { autoplay: true property: "color" from: "#000000" to: "#ff0000" duration: 2 }
      animation "c" { autoplay: true property: "material.emissiveIntensity" from: 0 to: 2 duration: 2 }
      animation "d" { autoplay: true property: "opacity" from: 1 to: 0 duration: 2 } }`);
    wait(1);
    const { scale, material } = thing('A');
    expect(scale.toArray().map((n) => n.toFixed(3))).toEqual(['2.000', '2.000', '2.000']);
    expect(material.color.getHexString()).toBe('800000');
    expect(material.emissiveIntensity).toBeCloseTo(1);
    expect(material.opacity).toBeCloseTo(0.5);
    expect(material.transparent).toBe(true);
  });

  it('that ends leaves the thing there, free for a step to move', async () => {
    await world(`object "A" { animation "a" { autoplay: true property: "position.x" to: 2 duration: 1 } }
      logic { on "back" { A.position.x = 7 } }`);
    wait(2);
    expect(thing('A').position.x).toBe(2);
    emit('back');
    wait(1);
    expect(thing('A').position.x).toBe(7);
  });

  it('comes from a template, and moves a group with what is in it', async () => {
    await world(`template "Up" { animation "a" { autoplay: true property: "position.y" to: 2 duration: 2 } }
      object "A" using "Up" { position: [1, 0, 0] }
      spatial_group "G" { animation: { property: "position.y" to: 4 duration: 2 }\nobject "B" { position: [0, 1, 0] } }`);
    wait(1);
    expect(thing('A').position.toArray()).toEqual([1, expect.closeTo(1), 0]);
    expect(thing('B').getWorldPosition(new THREE.Vector3()).y).toBeCloseTo(3);
  });

  it('stays still for someone who asked for less motion', async () => {
    await world(
      'object "A" { @motion_reduced\nanimation "a" { autoplay: true property: "position.y" to: 2 } }'
    );
    wait(3);
    expect(thing('A').position.y).toBe(0);
  });

  it('a slow frame does not jump', async () => {
    await world(
      'object "A" { animation "a" { autoplay: true property: "position.y" to: 10 duration: 10 } }'
    );
    runtime.update(5);
    expect(thing('A').position.y).toBeCloseTo(0.1);
  });

  it('says so when it can move nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await world('object "A" { animation "odd" { property: "health" to: 1 } }');
    expect(warn.mock.calls.flat().join()).toContain('The animation "odd" on "A"');
  });

  it('is gone with the scene it was in', async () => {
    await world(
      'object "A" { animation "a" { autoplay: true property: "position.y" to: 10 duration: 10 } }'
    );
    await runtime.load('composition "U" { object "A" { position: [0, 5, 0] } }');
    wait(1);
    expect(thing('A').position.y).toBe(5);
  });
});

it('`@animated(animation: "bounce")` is `animate: "bounce"`, and a group plays that too', async () => {
  await world(`object "A" { @animated(animation: "bounce") }
    object "B" { animate: "spin"\n@animated(animation: "bounce") }
    spatial_group "G" { animate: "bounce" }`);
  wait(0.5);
  expect(thing('A').position.y).toBeCloseTo(1);
  expect(thing('B').position.y).toBe(0);
  expect(thing('B').rotation.y).toBeCloseTo(1);
  expect(thing('G').position.y).toBeCloseTo(1);
});

describe('a step', () => {
  it('reads the colour and the place an animation has brought it to', async () => {
    await world(`object "A" { color: "#000000"\nanimation: { keyframes: { 0%: { color: "#000000", position: [0, 0, 0] }\n100%: { color: "#ff0000", position: [0, 4, 0] } } } }
      object "B" {}
      logic { on "look" { if (A.color == "#ff0000") { B.position.x = A.position.y } } }`);
    wait(2);
    emit('look');
    expect(thing('B').position.x).toBe(4);
  });
  it('runs when the thing is clicked', async () => {
    await world(`object "Door" { animation "open" { property: "position.y" from: 0 to: 3 duration: 1000 }
      on_click() { animate "Door" { animation: "open" } } }`);
    emit('Door.click');
    wait(2);
    expect(thing('Door').position.y).toBe(3);
  });
  it('starts an animation the thing has, which waits until then', async () => {
    await world(`object "Door" { animation "open" { property: "position.y" from: 0 to: 3 duration: 1000 } }
      logic { on "open" { animate "Door" { animation: "open" } } }`);
    wait(2);
    expect(thing('Door').position.y).toBe(0);
    emit('open');
    wait(0.5);
    expect(thing('Door').position.y).toBeCloseTo(1.5);
    wait(1);
    expect(thing('Door').position.y).toBe(3);
  });

  it('starts one from where the thing is now, over the one it plays', async () => {
    await world(`object "Door" { position: [0, 1, 0]
        animation "a" { property: "position.y" to: 3 duration: 2 loop: true } }
      logic { on "open" { animate "Door" { property: "position.y" to: 10 duration: 1000 } } }`);
    wait(1);
    expect(thing('Door').position.y).toBeCloseTo(2);
    emit('open');
    wait(0.5);
    expect(thing('Door').position.y).toBeCloseTo(6);
    wait(5);
    expect(thing('Door').position.y).toBe(10);
  });

  it('turns from the angle the thing has, and mixes from the colour it has', async () => {
    await world(`object "A" { rotation: [0, 90, 0]\ncolor: "#000000" }
      logic { on "go" { animate "A" { property: "rotation.y" to: 180 duration: 1 }\nanimate "A" { property: "color" to: "#ff0000" duration: 1 } } }`);
    emit('go');
    wait(0.5);
    expect(degrees('A')).toBeCloseTo(135);
    expect(thing('A').material.color.getHexString()).toBe('800000');
  });

  it('is at the end at once for someone who asked for less motion', async () => {
    await world(`object "A" { @motion_reduced }
      logic { on "go" { animate "A" { property: "position.x" to: 4 duration: 5 delay: 2 } } }`);
    emit('go');
    wait(0.02);
    expect(thing('A').position.x).toBe(4);
  });

  it('says so when it can move nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await world('object "A" {}\nlogic { on "go" { animate "A" { property: "health" to: 1 } } }');
    emit('go');
    expect(warn.mock.calls.flat().join()).toContain('The animation of "A"');
  });
});
