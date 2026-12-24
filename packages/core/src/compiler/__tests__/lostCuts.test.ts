import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloComposition } from '../../parser/HoloCompositionTypes';
import { ExportManager } from '../ExportManager';
import { lostCuts } from '../lostCuts';

const read = (inside: string) => parseHolo(`composition "S" { ${inside} }`).ast as HoloComposition;
const HOLE = 'cut { geometry: "cylinder" radius: 0.04 height: 0.1 }';
const thing = (name: string, more = '') => `object "${name}" { geometry: "cylinder" radius: 0.05 height: 0.1 ${more} }`;

describe('a scene with holes, given to a target that cannot make them', () => {
  it.each([true, false])('is told so with the result (circuit breaker %s)', async (useCircuitBreaker) => {
    const manager = new ExportManager({ useCircuitBreaker, useMemoryMonitoring: false });
    for (const target of ['unity', 'unreal', 'godot', 'usdz', 'urdf'] as const) {
      const { success, warnings } = await manager.export(target, read(thing('Jar', HOLE)));
      expect(success).toBe(true);
      expect(warnings).toContain(`Holes are lost: ${target} does not know "cut", so it gives "Jar" whole.`);
      expect((await manager.export(target, read(thing('Jar')))).warnings.join()).not.toContain('Holes');
    }
  });
  it('finds them in parts, groups, repeats and things made from a template', () => {
    const said = (inside: string) => lostCuts(read(inside), 'unity').join();
    expect(said(thing('Jar', thing('Lip', HOLE)))).toContain('"Lip"');
    expect(said(`spatial_group "Shelf" { ${thing('Cup', HOLE)} }`)).toContain('"Cup"');
    expect(said(`repeat 3 { move: [1, 0, 0] ${thing('Mug', HOLE)} }`)).toContain('"Mug');
    const template = `template "Pot" { geometry: "cylinder" radius: 0.05 height: 0.1 ${HOLE} }`;
    expect(said(`${template} object "Mine" using "Pot" { position: [0, 0, 0] }`)).toContain('gives "Mine" whole');
    expect(said(template)).toBe('');
  });
  it('is quiet where the holes are made, and short where there are many', () => {
    expect(lostCuts(read(thing('Jar', HOLE)), 'r3f')).toEqual([]);
    const [many] = lostCuts(read(Array.from({ length: 8 }, (_, i) => thing(`T${i}`, HOLE)).join('\n')), 'unity');
    expect(many).toContain('"T4" and 3 more whole');
  });
});
