/**
 * Golden scenes for the words that came into HoloScript in December 2026: saved right answers that fail
 * when what a scene becomes changes by accident.
 *
 * HOW THIS WORKS
 * ──────────────
 * 1. Each scene is real source text in new-words/scenes/*.holo, read by the real reader, so a mistake in
 *    reading is caught too. Nothing is built by hand.
 * 2. For each one, what it becomes is put together at every place a word does its work here:
 *      read     what the reader says of it (mistakes and warnings)
 *      checked  what the checker of a whole text says (HS1014 impossible values, HS1017 vault,
 *               HS1018 borrow, HS1019 revoke and the rest)
 *      written  what the reader makes of it: the whole tree, without the places in the text
 *      drawn    the scene Studio's window draws from, as it is sent there
 *      ran      for keys: what a made-up lender is asked, what the operation gets, how the loan ends
 *      exports  for ten targets, whether the output is any different with the word than without it
 * 3. That is compared with new-words/saved/<scene>.golden.json. Any difference fails.
 * 4. What Studio's window does with a drawn scene (holes, heat, damp, wind, parts) is saved by
 *    packages/r3f-renderer/src/__tests__/newWords.golden.test.ts, from the same scene files.
 *
 * `exports` is a record, not a wish. "the same with and without the word" means that target does not
 * know the word. It is saved so that it is seen when that changes, and it is no promise that it is right.
 *
 * A line of a scene that ends in `//~` says the word the scene is about. The scene without those lines
 * is the same scene without the word.
 *
 * TO CHANGE A SAVED ANSWER (after a change that is meant):
 *   HOLO_GOLDEN_WRITE=1 pnpm --filter @holoscript/core exec vitest run \
 *     src/compiler/__tests__/golden-output/new-words.golden.test.ts
 * then read the difference in new-words/saved before it is committed. A plain run never writes one:
 * a saved answer that is lost fails, and is not quietly made again.
 *
 * RULE: add a scene for a new word. Do not change a scene that is here, or all it saved goes with it.
 * NEVER edit the .golden.json files by hand.
 */
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseHolo } from '../../../parser/HoloCompositionParser';
import type { HoloComposition } from '../../../parser/HoloCompositionTypes';
import { validateCanonicalSource } from '../../../validation/CanonicalSourceValidator';
import { HoloScriptRuntime } from '../../../HoloScriptRuntime';
import { takesKey, type KeyLoanRequest } from '../../../runtime/key-loan';
import type { HoloScriptValue } from '../../../types';
import { ExportManager } from '../../ExportManager';
import { SceneIRCompiler } from '../../SceneIRCompiler';
import { toPlainSceneIR } from '../../SceneIRTsxEmitter';
import { SCENES, savedAnswer, savedNames, sceneNames, sceneText, tidy, withoutTheWord } from './new-words/readScene';

const SAVED = join(SCENES, '..', 'saved');

/** The targets that give their output as one text. The others are not looked at here. */
const TARGETS = ['unity', 'godot', 'usd', 'usdz', 'urdf', 'sdf', 'mjcf', 'webgpu', 'visionos', 'openxr'] as const;

interface Scene {
  /** The words it is about, each of which a line ending in `//~` has to say. */
  words: string[];
  /** Whether it is given to the exports. Not what is written wrongly on purpose. */
  exports: boolean;
  /** The actions to run with a made-up lender. */
  runs?: string[];
}
/** Every scene there is. One that is in the folder and not here fails, and so does the other way round. */
const ALL: Record<string, Scene> = {
  'air-dryer': { words: ['@wind'], exports: true },
  'change-a-part-lamps': { words: ['object "Flame"'], exports: true },
  'cut-jar': { words: ['cut'], exports: true },
  'heat-breakfast': { words: ['temperature', 'stays_at', 'clock'], exports: true },
  'humidity-washing-day': { words: ['humidity'], exports: true },
  'keys-refused': { words: [], exports: false },
  'keys-shop': { words: ['vault'], exports: true, runs: ['answer', 'stop'] },
  'places-table': { words: ['on_top_of', 'next_to'], exports: true },
  'planet-beach': { words: ['planet', 'latitude', 'start'], exports: true },
  'planet-moon': { words: ['planet', 'latitude', 'start'], exports: true },
  'planet-own': { words: ['planet', 'day', 'year', 'tilt', 'gravity', 'sunlight', 'air', 'latitude', 'start'], exports: true },
  'planet-pinned': { words: ['planet', 'latitude', 'start'], exports: true },
  'repeat-herd': { words: ['repeat'], exports: true },
  'repeat-stair': { words: ['repeat', 'turn', 'move'], exports: true },
  'scale-parts-towers': { words: ['scale_parts'], exports: true },
  'ways-bakery': { words: ['way', 'controls'], exports: true },
  'when-then-ball': { words: ['on_click', 'on_hover_enter', 'on_hover_exit'], exports: true },
};

/**
 * What an export gives that is wrong. It is not saved as an answer: the place says that it is a fault, and
 * a test below fails on the day it is mended, so that the right answer is saved then.
 */
const FAULTS: Record<string, Partial<Record<(typeof TARGETS)[number], { fault: string; shows: string }>>> = {
  'places-table': {
    visionos: {
      fault: 'visionos takes on_top_of for something that happens, as on_click is, because both begin with on_: the lamp is made a thing to press, and is not put on the table',
      shows: 'EventHandlers = ["on_top_of"]',
    },
  },
};

// The same RBAC mock the other compiler tests use.
vi.mock('../../identity/AgentRBAC', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...(actual as object), getRBAC: () => ({ checkAccess: () => ({ allowed: true }) }) };
});

/** Without where in the text each thing stood: a scene may be laid out anew and mean the same. */
const withoutPlaces = (tree: unknown) => JSON.parse(JSON.stringify(tree, (key, value) => (key === 'loc' ? undefined : value)));

const said = (list: readonly unknown[] = []) =>
  (list as { code?: string; severity?: string; message?: string; line?: number; column?: number; suggestion?: string }[]).map(
    ({ code, severity, message, line, column, suggestion }) => ({ code, severity, message, line, column, suggestion })
  );

const sha = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);
/** The longest line that is saved whole, and the most lines. What is longer is saved as how long it is and a hash of it. */
const LONGEST_LINE = 240;
const MOST_LINES = 40;

/** The lines one text has and the other has not, each as often as it has it more. */
function onlyIn(text: string, other: string): string[] | { lines: number; sha256: string } {
  const left = new Map<string, number>();
  for (const line of other.split('\n')) left.set(line, (left.get(line) ?? 0) + 1);
  const lines = text.split('\n').filter((line) => {
    const there = left.get(line) ?? 0;
    if (there) left.set(line, there - 1);
    return !there;
  });
  if (lines.length > MOST_LINES) return { lines: lines.length, sha256: sha(lines.join('\n')) };
  return lines.map((line) => (line.length > LONGEST_LINE ? `${line.slice(0, 80)} ... (${line.length} characters, sha256 ${sha(line)})` : line));
}

const manager = new ExportManager({ useCircuitBreaker: false, useMemoryMonitoring: false });
const read = (text: string) => parseHolo(text).ast as HoloComposition;

async function exported(text: string, faults: (typeof FAULTS)[string] = {}) {
  const without = withoutTheWord(text);
  const all: Record<string, unknown> = {};
  for (const target of TARGETS) {
    const [withIt, bare] = [await manager.export(target, read(text)), await manager.export(target, read(without))];
    const warnings = withIt.warnings.filter((one) => !bare.warnings.includes(one));
    if (!bare.success || typeof bare.output !== 'string') throw new Error(`${target} does not give the scene without the word, so nothing can be said of the word: ${bare.error?.message}`);
    const fault = faults[target];
    if (fault) all[target] = { becomes: 'not saved, it is a fault', fault: fault.fault };
    else if (!withIt.success || typeof withIt.output !== 'string') all[target] = { becomes: 'refused', why: withIt.error?.message ?? 'no output', warnings };
    else if (withIt.output === bare.output) all[target] = { becomes: 'the same with and without the word', warnings };
    else all[target] = { becomes: 'different with the word', warnings, onlyWithTheWord: onlyIn(withIt.output, bare.output), onlyWithoutIt: onlyIn(bare.output, withIt.output) };
  }
  return all;
}

/** Runs an action with a lender and operations that are made up, and says what each of them saw. No real key is near. */
async function ran(ast: HoloComposition, action: string) {
  const KEY = 'made-up-key-for-a-golden-scene';
  const [asked, got, ended, emitted]: [KeyLoanRequest[], unknown[][], string[], unknown[][]] = [[], [], [], []];
  const takenBack: string[] = [];
  const runtime = new HoloScriptRuntime();
  runtime.setKeyLender({
    lend: async (request) => {
      asked.push(request);
      return {
        use: (operation) => {
          if (!request.operations.includes(operation)) throw new Error('not lent for that');
          return KEY;
        },
        end: (how) => void ended.push(how),
      };
    },
    revoke: (ref) => void takenBack.push(ref),
  });
  const seen = (value: unknown) => (value === KEY ? '(the key)' : value);
  runtime.registerFunction('ask', takesKey((args: HoloScriptValue[]) => (got.push(['ask', ...args.map(seen)]), 'an answer')));
  runtime.on('answered', (data: unknown) => void emitted.push(['answered', seen(data)]));
  const steps = ast.logic!.actions.find(({ name }) => name === action)!.body;
  const quiet = (['log', 'warn', 'error', 'info'] as const).map((way) => vi.spyOn(console, way).mockImplementation(() => undefined));
  let results: unknown;
  try {
    results = await runtime.executeHoloProgram(steps);
  } finally {
    quiet.forEach((spy) => spy.mockRestore());
  }
  const record = { results, lenderWasAsked: asked, operationGot: got, loanEnded: ended, lenderTookBack: takenBack, emitted };
  expect(JSON.stringify(record) + JSON.stringify([...runtime.getContext().variables])).not.toContain(KEY);
  return record;
}

async function becomes(name: string) {
  const text = sceneText(name);
  const { words, exports, runs } = ALL[name];
  const parsed = parseHolo(text);
  const checked = validateCanonicalSource({ source: text, surface: 'holo' });
  const ast = parsed.ast as HoloComposition | undefined;
  const drawn = ast && parsed.success !== false ? toPlainSceneIR(new SceneIRCompiler().compileComposition(ast as never)) : null;
  const record: Record<string, unknown> = {
    scene: name,
    words,
    read: { mistakes: said(parsed.errors), warnings: said(parsed.warnings) },
    checked: { passes: checked.valid, mistakes: said(checked.errors), warnings: said(checked.warnings) },
    written: withoutPlaces(ast ?? null),
    drawn,
  };
  if (runs && ast) record.ran = Object.fromEntries(await Promise.all(runs.map(async (action) => [action, await ran(ast, action)])));
  if (exports) record.exports = await exported(text, FAULTS[name]);
  return tidy(record);
}

describe('golden scenes of the new words', () => {
  it('every scene has a saved answer, and every saved answer a scene', () => {
    expect(sceneNames()).toEqual(Object.keys(ALL).sort());
    expect(savedNames(SAVED)).toEqual(Object.keys(ALL).sort());
  });

  it.each(Object.entries(ALL).filter(([, { exports }]) => exports))('%s says its words on the lines that are marked', (name, { words }) => {
    const marked = sceneText(name).split('\n').filter((line) => line.trimEnd().endsWith('//~')).join('\n');
    for (const word of words) expect(marked).toContain(word);
    // And with those lines gone it is still a scene.
    expect(parseHolo(withoutTheWord(sceneText(name))).errors ?? []).toEqual([]);
  });

  const faults = Object.entries(FAULTS).flatMap(([name, by]) => Object.entries(by).map(([target, { fault, shows }]) => [name, target, fault, shows] as const));
  // This holds while the fault is there. When it fails the fault is mended: take it out of FAULTS, and save the answer.
  it.each(faults)('FAULT in %s for %s, not a saved answer: %s', async (name, target, _fault, shows) => {
    const { output } = await manager.export(target as (typeof TARGETS)[number], read(sceneText(name)));
    expect(output).toContain(shows);
  });

  it.each(Object.keys(ALL))('%s becomes what is saved', async (name) => {
    const now = await becomes(name);
    expect(now).toEqual(savedAnswer(SAVED, name, now));
  });
});
