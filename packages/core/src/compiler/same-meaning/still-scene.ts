/**
 * Which scenes the check is for: still things, and nothing else.
 *
 * It lists what may be there. Whatever is not listed is refused by name, so a word this check has
 * never heard of can not slip through as "the same".
 */
import type { HoloComposition, HoloObjectDecl, HoloValue } from '../../parser/HoloCompositionTypes';
import { sizesItsParts } from '../SceneParts';
import type { Look } from './facts';

/** One value of the scene: whose it is, its word, and where it is written. */
export interface WrittenValue {
  thing: string;
  word: string;
  value: HoloValue;
  /** Whether its thing has others inside it that have its size too. */
  holds: boolean;
  /** Puts another value in its place. */
  change(value: HoloValue): void;
}

export interface StillScene {
  /** Why it is not one. Empty when it is. */
  refused: string[];
  looks: Map<string, Set<Look>>;
  values: WrittenValue[];
}

export const SHAPES = ['cube', 'box', 'sphere', 'cylinder', 'cone', 'plane', 'torus', 'capsule'];

const isNumber = (value: unknown): value is number => Number.isFinite(value);
const isThree = (value: unknown) =>
  Array.isArray(value) && value.length === 3 && value.every(isNumber);
const isSize = (value: unknown) =>
  (isNumber(value) && value > 0) ||
  (isThree(value) && (value as number[]).every((side) => side > 0));
const isShare = (value: unknown) => isNumber(value) && value >= 0 && value <= 1;
const isColour = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const isShape = (value: unknown) => SHAPES.includes(value as string);

interface Word {
  fits(value: unknown): boolean;
  wants: string;
  look?: Look;
}
const shape: Word = { fits: isShape, wants: `one of ${SHAPES.join(', ')}` };
const three: Word = { fits: isThree, wants: 'three numbers' };
const size: Word = { fits: isSize, wants: 'one number or three, all above 0' };
const colour: Word = { fits: isColour, wants: 'a colour such as #3366cc', look: 'colour' };
const yesNo: Word = { fits: (value) => typeof value === 'boolean', wants: 'true or false' };
const share = (look: Look): Word => ({ fits: isShare, wants: 'a number from 0 to 1', look });

const WORDS = new Map<string, Word>([
  ['geometry', shape],
  ['mesh', shape],
  ['type', shape],
  ['position', three],
  ['rotation', three],
  ['scale', size],
  ['size', size],
  ['color', colour],
  ['scale_parts', yesNo],
]);
const MATERIAL_WORDS = new Map<string, Word>([
  ['color', colour],
  ['baseColor', colour],
  ['roughness', share('roughness')],
  ['metalness', share('metalness')],
  ['metallic', share('metalness')],
]);

/** What a thing says that is of its place alone. */
const PLACE = new Set(['position', 'rotation', 'scale', 'scale_parts']);

/** What a scene or a thing may hold besides its values. Anything else must be empty. */
const PLAIN = new Set(['type', 'name', 'loc', 'objects', 'properties', 'children']);
const isEmpty = (value: unknown) =>
  value === undefined || value === null || (Array.isArray(value) && value.length === 0);

export function readStillScene(scene: HoloComposition): StillScene {
  const still: StillScene = { refused: [], looks: new Map(), values: [] };
  const holding = new Set<string>();
  const named = new Set<string>();

  const onlyPlain = (node: object, where: string) => {
    for (const [key, value] of Object.entries(node)) {
      if (!PLAIN.has(key) && !isEmpty(value)) {
        still.refused.push(`${where} has "${key}", which is not part of a still thing`);
      }
    }
  };

  const read = (
    holder: Record<string, HoloValue>,
    key: string,
    words: Map<string, Word>,
    thing: string,
    name: string
  ) => {
    const word = words.get(name);
    const value = holder[key];
    const whole = words === MATERIAL_WORDS ? `material.${name}` : name;
    if (!word) {
      still.refused.push(`"${thing}" has "${whole}", which this check does not know`);
    } else if (!word.fits(value)) {
      still.refused.push(`"${whole}" of "${thing}" is not ${word.wants}`);
    } else {
      if (word.look) still.looks.get(thing)!.add(word.look);
      const change = (other: HoloValue) => (holder[key] = other);
      still.values.push({ thing, word: whole, value, holds: holding.has(thing), change });
    }
  };

  const visit = (thing: HoloObjectDecl) => {
    const { name } = thing;
    const said = thing.properties.find(({ key }) => key === 'scale_parts');
    if (thing.children?.length && sizesItsParts(said?.value)) holding.add(name);
    if (named.has(name)) {
      still.refused.push(`two things are called "${name}", so they can not be told apart`);
      return;
    }
    named.add(name);
    // A name for its parts together: nothing of it is there to be seen, and no target may show it.
    const names = !!thing.children?.length && thing.properties.every(({ key }) => PLACE.has(key));
    if (!names) still.looks.set(name, new Set());
    onlyPlain(thing, `"${name}"`);
    const seen = new Set<string>();
    for (const property of thing.properties) {
      const { key, value } = property;
      if (seen.has(key)) still.refused.push(`"${name}" says "${key}" twice`);
      seen.add(key);
      if (key === 'material' && value && typeof value === 'object' && !Array.isArray(value)) {
        const material = value as Record<string, HoloValue>;
        for (const word of Object.keys(material)) read(material, word, MATERIAL_WORDS, name, word);
      } else {
        read(property as unknown as Record<string, HoloValue>, 'value', WORDS, name, key);
        // The size of a name shows nowhere, unless it is that of its parts too.
        if (names && key === 'scale' && !holding.has(name))
          still.values = still.values.filter((one) => one.thing !== name || one.word !== key);
      }
    }
    thing.children?.forEach(visit);
  };

  onlyPlain(scene, 'the scene');
  scene.objects.forEach(visit);
  if (!still.looks.size) still.refused.push('the scene has nothing in it');
  return still;
}

/** Values a little beside this one, one for every part of it that a target could miss. */
export function besides({ value }: WrittenValue): HoloValue[] {
  const beside = (n: number) => (n >= 0.5 && n <= 1 ? n - 0.25 : n + 0.25);
  if (typeof value === 'number') return [beside(value)];
  if (typeof value === 'boolean') return [!value];
  if (Array.isArray(value)) {
    return value.map((n, i) => value.map((m, j) => (i === j ? beside(n as number) : m)));
  }
  const text = value as string;
  if (!text.startsWith('#')) return [text === 'sphere' ? 'cube' : 'sphere'];
  return [1, 3, 5].map((at) => {
    const part = (parseInt(text.slice(at, at + 2), 16) + 64) % 256;
    return text.slice(0, at) + part.toString(16).padStart(2, '0') + text.slice(at + 2);
  });
}
