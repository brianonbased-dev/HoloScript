/** One item of a list, `list[0]`, read in the real browser runtime. */
import { afterEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createRuntime, type BrowserRuntime } from '../browser/BrowserRuntime';

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['by number', 'list[0]', 10],
  ['by a name that holds the number', 'list[i]', 20],
  ['by a sum', 'list[i + 1]', 30],
  ['past the end', 'list[9]', undefined],
  ['by a name every object shares', 'list["__proto__"]', undefined],
  ['by another such name', 'list["constructor"]', undefined],
])('an item %s is read', async (_, item, value) => {
  vi.stubGlobal('window', new EventTarget());
  const runtime = createRuntime({
    mode: 'manual',
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    renderer: { domElement: new EventTarget() } as never,
  }) as BrowserRuntime;
  await runtime.load(
    `composition "T" {\nstate { got: 0 }\nlogic {\naction go(list, i) {\nstate.got = ${item}\n}\n}\n}`
  );
  runtime.executeAction('go', [10, 20, 30], 1);
  expect(runtime.getState().got).toBe(value);
});
