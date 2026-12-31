/**
 * The golden scenes of the new words: where they are, how one is read, and how a saved answer is held to.
 * Used by new-words.golden.test.ts here. The one in packages/r3f-renderer reads the same scene files, and
 * has these few lines again, because a package may not take code from another's folder.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const SCENES = join(HERE, 'scenes');

/** A line that ends in this says the word the scene is about. Without those lines it is the same scene without the word. */
export const SAYS_THE_WORD = '//~';

/** The names of the scenes there are, without `.holo`, in the order of the alphabet. */
export const sceneNames = (): string[] =>
  readdirSync(SCENES).filter((file) => file.endsWith('.holo')).map((file) => file.slice(0, -'.holo'.length)).sort();

/** The text of a scene, as it is written. */
export const sceneText = (name: string): string => readFileSync(join(SCENES, `${name}.holo`), 'utf8').replace(/\r\n/g, '\n');

/** The same scene with every line that says the word left out. */
export function withoutTheWord(text: string): string {
  const lines = text.split('\n');
  const kept = lines.filter((line) => !line.trimEnd().endsWith(SAYS_THE_WORD));
  if (kept.length === lines.length) throw new Error(`no line of this scene ends in ${SAYS_THE_WORD}, so nothing says which word it is about`);
  return kept.join('\n');
}

/** Numbers as far as they can be told apart by eye and by any machine: six places, and no -0. */
export function tidy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, one) => (typeof one === 'number' && Number.isFinite(one) ? Math.round(one * 1e6) / 1e6 + 0 : one)));
}

/** The names of the answers saved in `folder`, without `.golden.json`. */
export const savedNames = (folder: string): string[] =>
  existsSync(folder) ? readdirSync(folder).filter((file) => file.endsWith('.golden.json')).map((file) => file.slice(0, -'.golden.json'.length)).sort() : [];

/**
 * What is saved for `name` in `folder`, or a refusal: a saved answer that is not there is never written
 * by a plain run, which would make a lost answer pass. `HOLO_GOLDEN_WRITE=1` writes what the code gives
 * now, and is for somebody who has read the difference and means it.
 */
export function savedAnswer(folder: string, name: string, now: unknown): unknown {
  const file = join(folder, `${name}.golden.json`);
  if (process.env.HOLO_GOLDEN_WRITE === '1') {
    mkdirSync(folder, { recursive: true });
    writeFileSync(file, `${JSON.stringify(now, null, 2)}\n`);
  }
  if (!existsSync(file)) throw new Error(`no saved answer for "${name}" at ${file}: read what the scene becomes, and if it is right save it with HOLO_GOLDEN_WRITE=1`);
  return JSON.parse(readFileSync(file, 'utf8'));
}
