import { describe, expect, it } from 'vitest';
import * as hs from '@holoscript/wasm/node';
import { joinScene } from '../SceneFiles';

const scene = (rule: string, asks = 'turn') => `import { ${asks} } from "./lamp.hsplus"
composition "Lamp" { object "Bulb" { geometry: "sphere" radius: 0.1 on_click() { ${asks}() } } }
// lamp.hsplus
@import { next } from "./next.hs"
composition "Lamp" { state { on: 0 } logic { action turn() { state.on = next(state.on) } } }
// next.hs
export function next(now: i32): i32 {
  ${rule}
}
`;

describe('a scene joined to the files that say how it behaves', () => {
  it('reads a rule that changes a variable of its own', () => {
    const joined = joinScene(scene('var n: i32 = now\n  while (n < 3) { n = n + 1 }\n  return n'), hs);
    expect(joined).toMatchObject({ behavior: { state: { on: 0 }, rules: { next: { takes: 1 } } } });
  });
  it('names a word that is not there, with its file', () => {
    expect(joinScene(scene('return now', 'trun'), hs)).toMatchObject({ file: 'the scene', wrong: expect.stringContaining('trun') });
    expect(joinScene(scene('return later(now)'), hs)).toMatchObject({ file: 'next.hs', wrong: expect.stringContaining('later') });
  });
});
