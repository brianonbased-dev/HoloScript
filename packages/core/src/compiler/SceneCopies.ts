/**
 * SceneCopies: the hidden copies a scene's `rehearse("Wheel", "teeth", 20, 60)` tries a change on.
 * A copy is the scene's own text with one number changed, read again from the start. The scene
 * itself, and its `.hsplus` and `.hs` files, are never written to. Only text is worked on here.
 */
import { parseHolo } from '../parser/HoloCompositionParser';
import type { SceneBehavior, SceneCopy } from './SceneState';
import { SceneIRCompiler } from './SceneIRCompiler';
import { toPlainSceneIR } from './SceneIRTsxEmitter';

const plain = (_key: string, v: unknown) => (_key === 'loc' ? undefined : v);

/** A text's scene as data, with the number asked for taken out of it. Null when there is not just one such number. */
function without(holo: string, part: string, property: string): { rest: string; value: number } | null {
  const { ast, errors } = parseHolo(holo);
  if (!ast || errors.length) return null;
  const tree = JSON.parse(JSON.stringify(ast, plain));
  const found: { value: unknown }[] = [];
  let called = 0;
  JSON.stringify(tree, (_key, v) => {
    if (v?.type === 'Object' && v.name === part) {
      called++;
      found.push(...v.properties.filter((one: { key: string }) => one.key === property));
    }
    return v;
  });
  const [one] = found;
  if (called !== 1 || found.length !== 1 || typeof one.value !== 'number') return null;
  const { value } = one;
  one.value = null;
  return { rest: JSON.stringify(tree), value: value as number };
}

/** Where a part's number stands in the text. Null when there is not just one such part, or it has no such number. */
export function numberIn(holo: string, part: string, property: string): { from: number; to: number; value: number } | null {
  const was = without(holo, part, property);
  if (!was) return null;
  const spots = [...holo.matchAll(new RegExp(`(?<![\\w.])["']?${property.replace(/\W/g, '\\$&')}["']?\\s*:\\s*(-?[\\d.]+(?:e[+-]?\\d+)?)`, 'gi'))].filter((m) => Number(m[1]) === was.value);
  // The one that, changed, changes that number and nothing else. It mostly stands soon after the part's name.
  const name = holo.indexOf(`"${part}"`);
  const ordered = [...spots.filter(({ index }) => index > name), ...spots.filter(({ index }) => index <= name)];
  for (const { index, 0: all, 1: number } of ordered) {
    const [from, to] = [index + all.length - number.length, index + all.length];
    const now = without(`${holo.slice(0, from)}${was.value + 1}${holo.slice(to)}`, part, property);
    if (now?.value === was.value + 1 && now.rest === was.rest) return { from, to, value: was.value };
  }
  return null;
}

/** The scene's text with that one number changed. Null when it cannot be, letter for letter as it was otherwise. */
export function textWith(holo: string, part: string, property: string, value: number): string | null {
  const at = numberIn(holo, part, property);
  if (!at) return null;
  const text = `${holo.slice(0, at.from)}${value}${holo.slice(at.to)}`;
  return without(text, part, property)?.value === value ? text : null;
}

interface Part {
  id?: string;
  props: Record<string, unknown>;
  children?: Part[];
  state?: unknown;
  whenThen?: unknown;
}
/** Only what moves in it and what it does: a copy is never drawn or heard. */
function hidden({ id, props, children, state, whenThen }: Part): Part {
  return { id, props: props.works ? { works: props.works } : {}, ...(state ? { state } : {}), ...(whenThen ? { whenThen } : {}), children: children?.map(hidden) };
}

export function copyWith(holo: string, behavior: SceneBehavior, part: string, property: string, value: number): SceneCopy {
  const was = numberIn(holo, part, property)?.value;
  const text = textWith(holo, part, property, value);
  if (text === null || was === undefined) return { why: `"${part}" cannot have ${value} for "${property}"` };
  try {
    const scene = toPlainSceneIR(new SceneIRCompiler({ behavior }).compileComposition(parseHolo(text).ast!)) as unknown as Part;
    return { was, scene: hidden(scene) as unknown as Extract<SceneCopy, { scene: unknown }>['scene'] };
  } catch (error) {
    // Parts that cannot work together (SceneWorks.ts): the changed scene cannot be run.
    return { why: (error as Error).message };
  }
}
