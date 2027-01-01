/**
 * Case C26 of the amounts design: text known to be `.hsplus` is never read with amounts, whatever the
 * default is. The scene reader stands in here with its release default, amounts on, and every use of it
 * on `.hsplus` text has to say `readAmounts: false`.
 */
import { expect, it, vi } from 'vitest';
import * as hs from '@holoscript/wasm/node';

const calls: { source: string; readAmounts: unknown }[] = [];
vi.mock('../../parser/HoloCompositionParser', async (original) => {
  const reader = await original<typeof import('../../parser/HoloCompositionParser')>();
  const parseHolo: typeof reader.parseHolo = (source, options) => {
    calls.push({ source, readAmounts: options?.readAmounts });
    return reader.parseHolo(source, options);
  };
  return { ...reader, parseHolo };
});
import { joinScene } from '../SceneFiles';

it('a scene is read by the default, and the .hsplus file it follows without amounts', () => {
  const joined = joinScene(
    `import { turn } from "./lamp.hsplus"
composition "Lamp" { object "Bulb" { geometry: "sphere" radius: 0.1 on_click() { turn() } } }
// lamp.hsplus
composition "Plus" { state { on: 0 } logic { action turn() { state.on = 1 } } }
`,
    hs
  );
  expect(joined).toMatchObject({ behavior: { state: { on: 0 } } });
  const of = (name: string) => calls.filter(({ source }) => source.includes(name)).map(({ readAmounts }) => readAmounts);
  expect(of('"Plus"')).toEqual([false]);
  expect(of('composition "Lamp"')).toEqual([undefined]);
});
