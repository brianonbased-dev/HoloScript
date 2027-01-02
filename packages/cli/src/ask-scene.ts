/**
 * `holoscript ask room.holo Ball --at 0.5`: where things are after so many seconds.
 *
 * The answer is read from Studio's own window, run with no screen (../ask-bundle.ts). A question it
 * cannot answer gets no number: a name that is not in the scene, or a scene that cannot be read.
 */
import { similarity } from '@holoscript/std';

/** Longer than this, and it is a wait, not an answer. */
const LONGEST = 60;

/** As r3f-renderer's sceneAt.ts gives it. */
interface SceneAt {
  seconds: number;
  steps: number;
  things: {
    name: string;
    partOf?: string;
    middle: number[];
    lowest: number;
    standsOn: string[];
    pushedInto: { name: string; by: number }[];
    moving: boolean;
    falls: boolean;
    atSpeedLimit: boolean;
  }[];
}
/** `notRun` is what the answer does not take in, and `notes` what to know before trusting it. */
export type AskAnswer = SceneAt & { file: string; notRun: string[]; notes: string[] };
export type NoAnswer = { ok: false; code: string; message: string; hint?: string };

interface Scene {
  children?: { type?: string; id?: string }[];
}
interface Bundle {
  readScene(code: string, how: { standIns: boolean }): { ok: true; scene: Scene; missing: string[] } | { ok: false; why: string; line?: number; wrong?: string };
  sceneAt(scene: Scene, seconds: number): Promise<SceneAt>;
}

const no = (code: string, message: string, hint?: string): NoAnswer => ({ ok: false, code, message, ...(hint && { hint }) });
const quoted = (names: string[]) => names.map((name) => `"${name}"`).join(', ');

/** The names most like this one, the most like it first. */
function nearest(name: string, names: string[]): string[] {
  const [said, ...plain] = [name, ...names].map((text) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''));
  const like = new Map(names.map((one, i) => [one, said && (plain[i].includes(said) || said.includes(plain[i])) ? 1 : similarity(said, plain[i])]));
  return [...like.keys()].sort((a, b) => like.get(b)! - like.get(a)!).slice(0, 5);
}

export async function askScene(code: string, file: string, thing: string | undefined, seconds: number): Promise<AskAnswer | NoAnswer> {
  if (!(seconds >= 0 && seconds <= LONGEST)) return no('E003', `--at takes seconds, from 0 to ${LONGEST}.`);
  // Beside this file when it is built, and where the build put it when it is run from its source.
  const built = '../dist/ask.mjs';
  const { readScene, sceneAt } = (await import(built)) as Bundle;
  const read = readScene(code, { standIns: true });
  if (!read.ok) {
    const where = read.line ? ` Line ${read.line}${read.wrong ? `: ${read.wrong}` : ''}.` : '';
    return no('E002', read.why === 'empty' ? 'There is nothing to see in this scene.' : `This scene cannot be read.${where}`, `Run holoscript validate ${file} to see what is wrong.`);
  }
  let at: SceneAt;
  try {
    at = await sceneAt(read.scene, seconds);
  } catch (error) {
    return no('E004', `This scene could not be run, so there is no answer: ${(error as Error)?.message ?? error}`);
  }
  const things = thing === undefined ? at.things : at.things.filter(({ name }) => name === thing.trim());
  if (!things.length) return no('E003', `Nothing in this scene is called "${thing}".`, `It has: ${quoted(nearest(thing ?? '', at.things.map(({ name }) => name)))}.`);
  const fast = at.things.filter(({ atSpeedLimit }) => atSpeedLimit).map(({ name }) => name);
  const worlds = (read.scene.children ?? []).filter(({ type }) => type === 'World').map(({ id }) => `the world "${id}": only the first was run`);
  const notes = [
    ...(at.things.some(({ falls }) => falls) ? [] : ['Nothing in this scene can fall. A thing falls when it says @physics, and is not static.']),
    ...(fast.length ? [`${quoted(fast)} fell at 12 m/s, which is as fast as anything here goes. A real one would be lower.`] : []),
  ];
  return { file, ...at, things, notRun: [...read.missing, ...worlds, 'clicks, keys and walking: nobody is in the scene'], notes };
}

export function sayAnswer({ file, seconds, steps, things, notRun, notes }: AskAnswer): string {
  const said = things.map(({ name, partOf, middle, lowest, standsOn, pushedInto, moving, falls }) => {
    const [across, up, deep] = middle.map((n) => n.toFixed(3));
    const held = standsOn.length ? [`standing on ${standsOn.join(' and ')}`] : pushedInto.length ? [] : [`standing on nothing${falls ? '' : ' (it does not fall: no @physics)'}`];
    const sunk = pushedInto.map(({ name: other, by }) => `sunk ${by.toFixed(3)} m into ${other}`);
    return [
      name + (partOf ? ` (part of ${partOf})` : ''),
      `  middle        across ${across}, up ${up}, deep ${deep}`,
      `  lowest point  ${lowest.toFixed(3)} m`,
      `  ${[...held, ...sunk, moving ? 'moving' : 'not moving'].join(', ')}`,
    ].join('\n');
  });
  return [
    `${file} after ${Number(seconds.toFixed(4))} seconds. Places are in metres, and up is the height.`,
    ...said,
    ...notes.map((note) => `Note: ${note}`),
    `Worked out by running Studio's own physics for ${steps} steps of 1/180 of a second.`,
    `Not run or not shown: ${notRun.join('; ')}.`,
  ].join('\n\n');
}
