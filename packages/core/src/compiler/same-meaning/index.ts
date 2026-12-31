/**
 * Does one still scene mean the same thing in two targets?
 *
 * v1 holds WebGPU, which HoloScript draws itself, against Godot, an engine of others. The two work
 * out shapes, places, sizes and looks in code of their own, so either can drift. Nothing here
 * reads the scene for them: each target's output is read back into the same facts (facts.ts) and
 * the facts are compared.
 *
 * Equal facts are not enough. A target that does not know the word for a shape shows a box, and a
 * scene of boxes would then agree by luck. So every value is also changed a little, and a target
 * whose output does not follow has not read it.
 *
 * What it can not see: a mistake that both targets make in the same way.
 */
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloComposition } from '../../parser/HoloCompositionTypes';
import { GodotCompiler } from '../GodotCompiler';
import { WebGPUCompiler } from '../WebGPUCompiler';
import { type Difference, differences, type Look, type Reading, UnreadableOutput } from './facts';
import { readGodot } from './read-godot';
import { readWebGPU } from './read-webgpu';
import { besides, readStillScene } from './still-scene';

export type { Difference, Fact, Look } from './facts';

export type MeaningTarget = 'webgpu' | 'godot';

export interface SameMeaningReport {
  /**
   * `refused`: not a still scene, so nothing was compared. `unreadable`: a target wrote something
   * the check does not know, so nothing can be said. Neither is a pass.
   */
  verdict: 'same' | 'different' | 'refused' | 'unreadable';
  /** Why, for `refused` and `unreadable`. */
  reasons: string[];
  /** Facts the targets show differently: what WebGPU shows, then what Godot shows. */
  differences: Difference[];
  /** Words of the scene that a target does not follow. */
  notRead: Array<{ thing: string; word: string; target: MeaningTarget }>;
  /** Looks the scene does not give, so that each target may choose. Not compared. */
  open: Array<{ thing: string; look: Look }>;
  /** All of it, in plain sentences. */
  says: string[];
}

export type MeaningCompilers = Record<MeaningTarget, (scene: HoloComposition) => string>;

const COMPILERS: MeaningCompilers = {
  webgpu: (scene) => new WebGPUCompiler().compile(scene, ''),
  godot: (scene) => new GodotCompiler().compile(scene, ''),
};
const READERS: Record<MeaningTarget, (output: string) => Reading> = {
  webgpu: readWebGPU,
  godot: readGodot,
};
const CALLED: Record<MeaningTarget, string> = { webgpu: 'WebGPU', godot: 'Godot' };
const LOOKS: Look[] = ['colour', 'roughness', 'metalness'];

export function checkSameMeaning(
  source: string,
  compilers: MeaningCompilers = COMPILERS
): SameMeaningReport {
  const report: SameMeaningReport = {
    verdict: 'same',
    reasons: [],
    differences: [],
    notRead: [],
    open: [],
    says: [],
  };
  const stop = (verdict: 'refused' | 'unreadable', reasons: string[]): SameMeaningReport => ({
    ...report,
    verdict,
    reasons,
    says: reasons.map((reason) => `Not compared: ${reason}.`),
  });

  const { success, ast, errors, warnings } = parseHolo(source);
  // A part the parser left out would be missing from both targets, and so would agree.
  const lost = [...errors, ...(warnings ?? [])].map(({ message }) => message);
  if (!success || !ast || lost.length) return stop('refused', lost);
  const still = readStillScene(ast);
  if (still.refused.length) return stop('refused', still.refused);

  const read = (target: MeaningTarget): Reading => {
    try {
      return READERS[target](compilers[target](structuredClone(ast)));
    } catch (error) {
      if (error instanceof UnreadableOutput) error.message = `${CALLED[target]}: ${error.message}`;
      throw error;
    }
  };
  try {
    const shown = { webgpu: read('webgpu'), godot: read('godot') };
    report.differences = differences(shown.webgpu, shown.godot, still.looks);
    for (const target of ['webgpu', 'godot'] as const) {
      const before = JSON.stringify([...shown[target]]);
      for (const written of still.values) {
        const sides = shown[target].get(written.thing)?.placed.axes;
        const follows = besides(written).every((other, i) => {
          // The height of a plane is nothing, however it is scaled. Only a child would show it.
          const isSize = Array.isArray(other) && ['scale', 'size'].includes(written.word);
          if (isSize && !written.holds && sides && !Math.hypot(...sides[i])) return true;
          written.change(other);
          return JSON.stringify([...read(target)]) !== before;
        });
        written.change(written.value);
        if (!follows) report.notRead.push({ thing: written.thing, word: written.word, target });
      }
    }
  } catch (error) {
    if (error instanceof UnreadableOutput) return stop('unreadable', [error.message]);
    throw error;
  }

  for (const [thing, given] of still.looks) {
    for (const look of LOOKS) if (!given.has(look)) report.open.push({ thing, look });
  }
  if (report.differences.length || report.notRead.length) report.verdict = 'different';
  report.says = [
    ...report.differences.map(
      ({ thing, fact, shows: [webgpu, godot] }) =>
        `The ${fact === 'there' ? 'presence' : fact} of "${thing}" differs. WebGPU: ${webgpu}. Godot: ${godot}.`
    ),
    ...report.notRead.map(
      ({ thing, word, target }) => `${CALLED[target]} does not follow "${word}" of "${thing}".`
    ),
  ];
  if (report.verdict === 'same') {
    const count = still.looks.size;
    report.says = [
      `WebGPU and Godot show ${count === 1 ? 'the thing' : `all ${count} things`} alike.`,
    ];
  }
  return report;
}
