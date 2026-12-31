/**
 * Clicking and pointing in the scene window (docs/proposals/when-this-then-that.md). Runs the real
 * renderer with a stand-in for the graphics card and hands its things the events three.js would.
 * That a real pointer or finger lands on the thing is checked in a browser, not here.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { createElement } from 'react';
import { act, createRoot, extend, type RootState } from '@react-three/fiber';
import * as THREE from 'three';
import type { Mesh, MeshPhysicalMaterial, Object3D } from 'three';
import * as hs from '@holoscript/wasm/node';
import { joinScene, parseHolo, SceneIRCompiler, toPlainSceneIR } from '@holoscript/core/compiler/scene-ir';
import type { R3FNode } from '@holoscript/core';
import { HoloSceneIRRenderer } from '../components/HoloSceneIRRenderer';
import { MeshNode } from '../components/MeshNode';
import { DrawnTogether } from '../utils/drawnTogether';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
extend(THREE as never);
let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

function read(body: string): R3FNode {
  const parsed = parseHolo(`composition "S" {\n${body}\n}`);
  expect(parsed.errors ?? []).toEqual([]);
  return toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parsed.ast!)) as unknown as R3FNode;
}
type Handler = 'onClick' | 'onPointerDown' | 'onPointerOver' | 'onPointerOut';

async function open() {
  const canvas = Object.assign(new EventTarget(), { style: {} as Record<string, string>, width: 100, height: 100 });
  const gl = {
    domElement: canvas, render() {}, setSize() {}, setPixelRatio() {}, dispose() {}, shadowMap: {},
    xr: Object.assign(new EventTarget(), { setAnimationLoop() {} }),
  };
  const root = createRoot(canvas as never);
  await root.configure({ gl: () => gl as never, frameloop: 'never', size: { width: 100, height: 100, top: 0, left: 0 } });
  let state!: RootState;
  let time = 0;
  close = async () => {
    await act(async () => root.unmount());
  };
  const get = (id: string) => {
    let found: Object3D | undefined;
    state.scene.traverse((o) => {
      if ((o as Mesh).isMesh && o.userData.nodeId === id) found = o;
    });
    return found as Mesh | undefined;
  };
  return {
    canvas,
    get,
    sign() {
      let found: Mesh | undefined;
      state.scene.traverse((o) => {
        if (((o as Mesh).material as { map?: unknown } | undefined)?.map) found = o as Mesh;
      });
      return found!;
    },
    // The test's copy of three.js is not the renderer's, so a colour can still be the word it was given.
    color: (id: string) => `#${new THREE.Color((get(id)!.material as MeshPhysicalMaterial).color).getHexString()}`,
    async show(node: R3FNode, more: Record<string, unknown> = {}) {
      await act(async () => {
        state = root.render(createElement(HoloSceneIRRenderer, { node, ...more })).getState();
      });
    },
    /** Lets `seconds` go by, in one picture. */
    async pass(seconds: number) {
      await act(async () => state.advance((time += seconds)));
    },
    async showMesh(node: R3FNode, more: Record<string, unknown> = {}) {
      await act(async () => {
        state = root.render(createElement(MeshNode, { node, ...more })).getState();
      });
    },
    /** Hands things their events in one go, as three.js does when the pointer crosses from one to another. */
    async send(...events: Array<[string, Handler, string?]>) {
      const stop = vi.fn();
      await act(async () => {
        for (const [id, handler, pointerType = 'mouse'] of events) {
          const own = (get(id) as unknown as { __r3f: { handlers: Record<string, (e: unknown) => void> } }).__r3f.handlers[handler];
          own?.({ stopPropagation: stop, pointerType });
        }
      });
      return stop.mock.calls.length;
    },
  };
}
const ball = (id: string, inside: string) => `object "${id}" {\n geometry: "sphere"\n color: "#cc3333"\n ${inside}\n}`;

describe('clicking', () => {
  it('turns it blue, and back', async () => {
    const page = await open();
    await page.show(read(ball('Ball', 'on_click() { this.color = this.color == "#cc3333" ? "#2255cc" : "#cc3333" }')));
    expect(page.color('Ball')).toBe('#cc3333');
    await page.send(['Ball', 'onClick']);
    expect(page.color('Ball')).toBe('#2255cc');
    await page.send(['Ball', 'onClick']);
    expect(page.color('Ball')).toBe('#cc3333');
  });
  it('changes another thing, turned in degrees like the scene\'s own', async () => {
    const page = await open();
    await page.show(read(`${ball('Ball', 'on_click() { Box.rotation = [0, 90, 0] }')}\nobject "Box" { geometry: "cube" }`));
    await page.send(['Ball', 'onClick']);
    expect(page.get('Box')!.rotation.y).toBeCloseTo(Math.PI / 2, 10);
  });
  it('a part of a thing counts as the thing', async () => {
    const page = await open();
    await page.show(read(ball('Ball', 'on_click() { this.color = "#2255cc" }\n object "Ear" { geometry: "cube" }')));
    await page.send(['Ear', 'onClick']);
    expect(page.color('Ball')).toBe('#2255cc');
  });
  it('see-through needs the material made again', async () => {
    const page = await open();
    await page.show(read(ball('Ball', 'on_click() { this.opacity = 0.3 }')));
    const before = page.get('Ball')!.material as MeshPhysicalMaterial;
    const version = before.version;
    await page.send(['Ball', 'onClick']);
    const now = page.get('Ball')!.material as MeshPhysicalMaterial;
    expect([now.opacity, now.transparent]).toEqual([0.3, true]);
    // three.js draws a material solid until it is made again or told to look again.
    expect(now !== before || now.version > version).toBe(true);
  });
  it('a new scene starts from the beginning', async () => {
    const page = await open();
    const text = ball('Ball', 'on_click() { this.color = "#2255cc" }');
    await page.show(read(text));
    await page.send(['Ball', 'onClick']);
    await page.show(read(text));
    expect(page.color('Ball')).toBe('#cc3333');
  });
  it('still tells the page what was clicked, and break mode only removes', async () => {
    const page = await open();
    const onSelect = vi.fn();
    const onRemove = vi.fn();
    const scene = read(ball('Ball', 'on_click() { this.color = "#2255cc" }'));
    await page.show(scene, { onSelect });
    await page.send(['Ball', 'onClick']);
    expect(onSelect).toHaveBeenCalledWith('Ball');
    vi.stubGlobal('document', { body: { style: {} } });
    const fresh = read(ball('Ball', 'on_click() { this.color = "#2255cc" }'));
    await page.show(fresh, { onRemove, isBreakMode: true });
    await page.send(['Ball', 'onClick']);
    expect(onRemove).toHaveBeenCalledWith('Ball');
    expect(page.color('Ball')).toBe('#cc3333');
    vi.unstubAllGlobals();
  });
});

describe('pointing', () => {
  const grow = 'on_hover_enter() { this.scale = 1.3 }\n on_hover_exit() { this.scale = 1 }';
  it('grows while pointed at', async () => {
    const page = await open();
    await page.show(read(ball('Ball', grow)));
    await page.send(['Ball', 'onPointerOver']);
    expect(page.get('Ball')!.scale.x).toBe(1.3);
    await page.send(['Ball', 'onPointerOut']);
    expect(page.get('Ball')!.scale.x).toBe(1);
  });
  it.each(['pointerup', 'pointercancel'])('a finger held on it counts as pointing, until %s', async (end) => {
    const page = await open();
    await page.show(read(ball('Ball', grow)));
    await page.send(['Ball', 'onPointerDown', 'mouse']);
    expect(page.get('Ball')!.scale.x, 'a mouse button is not pointing').toBe(1);
    await page.send(['Ball', 'onPointerDown', 'touch']);
    expect(page.get('Ball')!.scale.x).toBe(1.3);
    await act(async () => void page.canvas.dispatchEvent(new Event(end)));
    expect(page.get('Ball')!.scale.x).toBe(1);
  });
  it('going from one to the next leaves the first', async () => {
    const page = await open();
    await page.show(read(`${ball('A', grow)}\n${ball('B', grow)}`));
    await page.send(['A', 'onPointerOver']);
    await page.send(['A', 'onPointerOut'], ['B', 'onPointerOver']);
    expect([page.get('A')!.scale.x, page.get('B')!.scale.x]).toEqual([1, 1.3]);
  });
  it('moving between a thing and its own part is not leaving it', async () => {
    const page = await open();
    await page.show(read(ball('Ball', 'on_hover_enter() { this.color = this.color == "#cc3333" ? "#2255cc" : "#33cc33" }\n object "Ear" { geometry: "cube" }')));
    await page.send(['Ball', 'onPointerOver']);
    await page.send(['Ball', 'onPointerOut'], ['Ear', 'onPointerOver']);
    await page.send(['Ear', 'onPointerOut'], ['Ball', 'onPointerOver']);
    expect(page.color('Ball')).toBe('#2255cc');
  });
  it('shows a hand over what can be clicked, and only there', async () => {
    const page = await open();
    await page.show(read(`${ball('A', 'on_click() { this.color = "#00f" }')}\n${ball('B', grow)}`));
    await page.send(['A', 'onPointerOver']);
    expect(page.canvas.style.cursor).toBe('pointer');
    await page.send(['A', 'onPointerOut'], ['B', 'onPointerOver']);
    expect(page.canvas.style.cursor).toBe('');
    await page.send(['B', 'onPointerOut'], ['A', 'onPointerOver']);
    await page.show(read(ball('C', '')));
    expect(page.canvas.style.cursor, 'and not left behind by a new scene').toBe('');
  });
  it('a thing in front keeps the pointer from the thing behind', async () => {
    const page = await open();
    await page.show(read(`${ball('A', grow)}\n${ball('Wall', '')}`));
    expect(await page.send(['Wall', 'onPointerOver'])).toBe(1);
  });
});

describe('signs', () => {
  const pen = { measureText: () => ({ width: 200 }), scale() {}, fillText() {} };
  const sign = (inside: string) => `object "Go" { geometry: "text"\n text: "GO"\n color: "#cc3333"\n ${inside} }`;
  async function openSign(inside: string) {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => pen }) });
    const page = await open();
    await page.show(read(sign(inside)));
    const mesh = page.sign();
    return { mesh, handlers: (mesh as unknown as { __r3f: { handlers: Record<string, (e: unknown) => void> } }).__r3f.handlers };
  }
  afterEach(() => vi.unstubAllGlobals());

  it('a sign with something to do answers a click, a pointer and a finger', async () => {
    const { mesh, handlers } = await openSign('on_click() { this.position = [0, 5, 0] }\n on_hover_enter() { this.scale = 2 }\n on_hover_exit() { this.scale = 1 }');
    const event = { stopPropagation: vi.fn(), pointerType: 'touch' };
    await act(async () => handlers.onClick(event));
    expect(mesh.position.y).toBe(5);
    await act(async () => handlers.onPointerOver(event));
    expect(mesh.scale.x).toBe(2);
    await act(async () => handlers.onPointerOut(event));
    expect(mesh.scale.x).toBe(1);
    await act(async () => handlers.onPointerDown(event));
    expect(mesh.scale.x).toBe(2);
    expect(event.stopPropagation).toHaveBeenCalledTimes(3);
  });
  it('a sign with nothing to do lets the pointer through, even in a scene that reacts', async () => {
    const { handlers } = await openSign(`}\n${ball('Ball', 'on_click() { this.scale = 2 }').slice(0, -1)}`);
    expect(Object.keys(handlers)).toEqual([]);
  });
});

describe('hiding', () => {
  it('a hidden thing is not there, nor its parts, and can come back', async () => {
    const page = await open();
    await page.show(
      read(`${ball('Ball', 'on_click() { Box.visible = Box.visible == false ? true : false }')}\nobject "Box" { geometry: "cube"\n visible: false\n object "Lid" { geometry: "cube" } }`)
    );
    expect([page.get('Box'), page.get('Lid')]).toEqual([undefined, undefined]);
    await page.send(['Ball', 'onClick']);
    expect(page.get('Box') && page.get('Lid')).toBeTruthy();
    await page.send(['Ball', 'onClick']);
    expect(page.get('Box')).toBeUndefined();
  });
});

describe('where nothing reacts', () => {
  it('a scene with no reactions is drawn and behaves as before', async () => {
    const page = await open();
    await page.show(read(ball('Ball', '')));
    expect(await page.send(['Ball', 'onPointerOver'])).toBe(0);
    expect(page.canvas.style.cursor).toBeUndefined();
  });
  it('a mesh on its own (old Studio\'s viewers) does not react', async () => {
    const page = await open();
    const scene = read(ball('Ball', 'on_click() { this.color = "#2255cc" }'));
    await page.showMesh(scene.children!.find((n) => n.id === 'Ball')!);
    await page.send(['Ball', 'onClick']);
    expect(page.color('Ball')).toBe('#cc3333');
  });
});

describe('what must stay true', () => {
  const tank = (level: number) => `import { fill, drain, noticed } from "./tank.hsplus"
composition "Tank" {
  sim_contract { invariant "not too full" { below(state.level) } }
  on_wrong(failed) { noticed(failed) }
  object "Tap" { geometry: "sphere" on_click() { fill() } }
  object "Drain" { geometry: "sphere" on_click() { drain() } }
  object "Alarm" { geometry: "cylinder" radius: 1 height: bind(state.alarms) }
}
// tank.hsplus
@import { below } from "./tank.hs"
composition "Tank" {
  state { level: ${level} alarms: 1 said: "" }
  logic {
    action fill() { state.level = state.level + 1 }
    action drain() { state.level = state.level - 1 }
    action noticed(failed) { state.alarms = state.alarms + 1  state.said = failed }
  }
}
// tank.hs
export function below(level: i32): bool { return level < 3 }
`;
  const joined = (level: number): R3FNode => {
    const { holo, behavior } = joinScene(tank(level), hs) as Extract<ReturnType<typeof joinScene>, { holo: string }>;
    return toPlainSceneIR(new SceneIRCompiler({ behavior }).compileComposition(parseHolo(holo).ast!)) as unknown as R3FNode;
  };
  /** How many times on_wrong has been done, as the window draws it, once it has settled. */
  const alarms = async (page: Awaited<ReturnType<typeof open>>) => {
    for (let i = 0; i < 6; i++) await page.pass(1);
    const { geometry } = page.get('Alarm')!;
    geometry.computeBoundingBox();
    return Math.round(geometry.boundingBox!.max.y - geometry.boundingBox!.min.y) - 1;
  };

  it('tells the scene each time it stops being so, and not again while it stays wrong', async () => {
    const page = await open();
    await page.show(joined(1));
    expect(await alarms(page)).toBe(0);
    const heard: number[] = [];
    for (const what of ['Tap', 'Tap', 'Tap', 'Drain', 'Drain', 'Tap']) {
      await page.send([what, 'onClick']);
      heard.push(await alarms(page));
    }
    expect(heard).toEqual([0, 1, 1, 1, 1, 2]);
  });
  it('tells it once when the scene opens wrong, and again only after it has been right', async () => {
    const page = await open();
    await page.show(joined(4));
    const heard = [await alarms(page)];
    for (const what of ['Tap', 'Drain', 'Drain', 'Drain', 'Tap']) {
      await page.send([what, 'onClick']);
      heard.push(await alarms(page));
    }
    expect(heard).toEqual([1, 1, 1, 1, 1, 2]);
  });
});

describe('what a scene rehearses', () => {
  // The test's copy of three.js is not the renderer's, so what moves as one piece cannot be joined here.
  beforeEach(() => void vi.spyOn(DrawnTogether.prototype, 'gather').mockImplementation(() => {}));
  afterEach(() => void vi.restoreAllMocks());
  const clock = (inside: string) => `import { ask, noticed } from "./clock.hsplus"
composition "Clock" {
  sim_contract { invariant "in time" { slow_enough(state.beats, state.turns) } }
  ${inside}
  object "Wheel" { geometry: "gear" height: 0.002 teeth: 5 size: 0.04 position: [-0.2, 0, 0] drives: "Pendulum" object "Drum" { geometry: "cylinder" radius: 0.0125 height: 0.03 rotation: [90, 0, 0] position: [0, 0, 0.018] } }
  object "Weight" { @physics { type: "kinematic" mass: 6 } geometry: "cylinder" radius: 0.03 height: 0.2 position: [-0.2125, -0.3, 0.018] object "Line" { geometry: "cylinder" radius: 0.0008 height: 0.05 position: [0, 0.124, 0] drives: "Drum" } }
  object "Pendulum" {
    @pendulum { length: 0.9933 oscillating: bind(state.going) }
    catches: "Wheel" beats_done: bind(state.beats) beats_remaining: bind(state.left)
    geometry: "cylinder" radius: 0.0015 position: [-0.2, -0.45, -0.05]
    on_beat() { ask() }
  }
}
`;
  it('is refused inside a copy, so a rehearsal cannot start another', async () => {
    const plus = `// clock.hsplus
@import { slow_enough } from "./clock.hs"
composition "Clock" {
  state { beats: 0 left: 1000 going: true turns: 0 fits: false said: "" }
  logic {
    action ask() { state.fits = rehearse("Wheel", "teeth", 6, 20) }
    action noticed(failed) { state.said = failed }
  }
}
// clock.hs
export function slow_enough(beats: i32, turns: i32): bool { return beats - turns < 100 }
`;
    const { holo, behavior } = joinScene(clock('on_wrong(failed) { noticed(failed) }') + plus, hs) as Extract<ReturnType<typeof joinScene>, { holo: string }>;
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const page = await open();
    await page.show(toPlainSceneIR(new SceneIRCompiler({ behavior }).compileComposition(parseHolo(holo).ast!)) as unknown as R3FNode);
    for (let i = 0; i < 4; i++) await page.pass(0.6);
    await vi.waitFor(() => expect(info).toHaveBeenCalledWith(expect.stringContaining('no, "ask" stopped after 0 beats: a rehearsal cannot rehearse')));
  });
  const bell = (fits: boolean) => `import { ask } from "./clock.hsplus"${clock('').slice(clock('').indexOf('\n')).replace('on_beat() { ask() }', '')
    .replace('object "Pendulum"', 'object "Button" { geometry: "sphere" on_click() { ask() } }\n  object "Lamp" { geometry: "cylinder" radius: 1 height: bind(state.lamp) }\n  object "Pendulum"')}// clock.hsplus
@import { slow_enough } from "./clock.hs"
composition "Clock" {
  state { beats: 0 left: 1000 going: true turns: 0 lamp: 1 }
  logic { action ask() { if (rehearse("Wheel", "teeth", 6, ${fits ? 20 : 40})) { state.lamp = 3 } } }
}
// clock.hs
export function slow_enough(beats: i32, turns: i32): bool { return beats - turns < 30 }
`;
  it.each([[true, 3], [false, 1]])('is worked out behind the drawn scene when it is asked, and answered (%s)', async (fits, tall) => {
    const { holo, behavior } = joinScene(bell(fits), hs) as Extract<ReturnType<typeof joinScene>, { holo: string }>;
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const page = await open();
    await page.show(toPlainSceneIR(new SceneIRCompiler({ behavior }).compileComposition(parseHolo(holo).ast!)) as unknown as R3FNode);
    await page.pass(1);
    expect(info).not.toHaveBeenCalled(); // nothing is rehearsed until it is asked for
    await page.send(['Button', 'onClick']);
    await vi.waitFor(() => expect(info).toHaveBeenCalledTimes(1));
    for (let i = 0; i < 6; i++) await page.pass(1);
    const { geometry } = page.get('Lamp')!;
    geometry.computeBoundingBox();
    expect(Math.round(geometry.boundingBox!.max.y - geometry.boundingBox!.min.y)).toBe(tall);
  });
  it('is offered to the page around the window by mend, and changes nothing here', async () => {
    const heals = bell(true).replace('state.lamp = 3 }', 'mend("Wheel", "teeth", 6) }');
    const { holo, behavior } = joinScene(heals, hs) as Extract<ReturnType<typeof joinScene>, { holo: string }>;
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const node = toPlainSceneIR(new SceneIRCompiler({ behavior }).compileComposition(parseHolo(holo).ast!)) as unknown as R3FNode;
    const before = JSON.stringify(node);
    const page = await open();
    await page.show(node);
    const heard = vi.fn();
    page.canvas.addEventListener('scene-mend', (event) => heard((event as CustomEvent).detail));
    await page.pass(1);
    await page.send(['Button', 'onClick']);
    await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(1));
    expect(heard).toHaveBeenLastCalledWith({ part: 'Wheel', property: 'teeth', value: 6, was: 5, beats: 20 });
    await page.send(['Button', 'onClick']); // asked again: the first offer is taken back, and it is made anew
    await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(3));
    expect(heard.mock.calls[1]).toEqual([null]);
    expect(JSON.stringify(node)).toBe(before);
  });
});
