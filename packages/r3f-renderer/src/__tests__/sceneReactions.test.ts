/**
 * Clicking and pointing in the scene window (docs/proposals/when-this-then-that.md). Runs the real
 * renderer with a stand-in for the graphics card and hands its things the events three.js would.
 * That a real pointer or finger lands on the thing is checked in a browser, not here.
 */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { createElement } from 'react';
import { act, createRoot, extend, type RootState } from '@react-three/fiber';
import * as THREE from 'three';
import type { Mesh, MeshPhysicalMaterial, Object3D } from 'three';
import { parseHolo, SceneIRCompiler, toPlainSceneIR } from '@holoscript/core/compiler/scene-ir';
import type { R3FNode } from '@holoscript/core';
import { HoloSceneIRRenderer } from '../components/HoloSceneIRRenderer';
import { MeshNode } from '../components/MeshNode';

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
  it('so do seeds, coming and going', async () => {
    const page = await open();
    const of = async (material: string) => (await page.show(read(`object "It" { geometry: "sphere" material: "${material}" }`)), page.get('It')!.material);
    const seen = [await of('apple'), await of('strawberry'), await of('apple')];
    expect(new Set(seen).size).toBe(3);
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
