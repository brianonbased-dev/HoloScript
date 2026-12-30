/**
 * What of a scene is there to be seen, and which shape words mean the same shape. Every target asks
 * here, so none draws a box for a thing that has no shape at all.
 */
interface Thing {
  properties?: unknown;
  children?: unknown;
  template?: unknown;
  /** What it is made with is not in the scene (fillTemplates.ts). */
  notMadeFrom?: unknown;
  /** It changes a part its template does not have. */
  notAPartOf?: unknown;
}

const said = (thing: Thing) =>
  Array.isArray(thing.properties) ? (thing.properties as { key: string; value: unknown }[]) : [];

/** Said of a thing itself, any of these means it is there to be seen. */
const SEEN_WORDS = new Set([
  'geometry',
  'mesh',
  'shape',
  'type',
  'model',
  'src',
  'source',
  'text',
  'size',
  'radius',
  'color',
  'colour',
  'material',
  'opacity',
  'emissive',
  'texture',
  'wireframe',
]);

/** What a thing can be that has no shape: a place, or something that looks or is heard. */
const NO_SHAPE = new Set([
  'behavior',
  'empty',
  'group',
  'camera',
  'perspective_camera',
  'orthographic_camera',
  'camera_target',
  'audio_emitter',
  'audio_volume',
  'scene_lifecycle',
]);

/** `behavior "ProductInfo" { price: 899 }` in a sofa is something about the sofa, and not a thing beside it. */
export function isBehaviour(thing: Thing): boolean {
  return said(thing).some(({ key, value }) => key === 'type' && value === 'behavior');
}

export function saysItsLook(thing: Thing): boolean {
  return said(thing).some(({ key }) => SEEN_WORDS.has(key));
}

const partsOf = (thing: Thing): Thing[] =>
  Array.isArray(thing.children)
    ? (thing.children as Thing[]).filter((part) => !isBehaviour(part))
    : [];

/** Whether its last word for a shape is one that has none, and it is no text or model either. */
function hasNoShape(thing: Thing): boolean {
  const words = new Map(said(thing).map(({ key, value }) => [key, value]));
  const word = (key: string) => words.get(key);
  if (word('model') || word('src') || word('source') || word('text')) return false;
  const shape = word('geometry') || word('mesh') || word('type');
  return typeof shape === 'string' && NO_SHAPE.has(shape.toLowerCase());
}

/**
 * A name for its parts together, like "street lamp": it has parts, and nothing is said of a look of
 * its own, or it is said to have none.
 */
export function onlyHolds(thing: Thing): boolean {
  return (
    partsOf(thing).length > 0 && (!saysItsLook(thing) || (hasNoShape(thing) && !isBehaviour(thing)))
  );
}

/** Whether nothing of the thing itself is to be drawn. Its parts are drawn all the same. */
export function drawsNothing(thing: Thing): boolean {
  return (
    isBehaviour(thing) ||
    hasNoShape(thing) ||
    onlyHolds(thing) ||
    !!thing.notAPartOf ||
    (!!thing.notMadeFrom && !saysItsLook(thing))
  );
}

/** Whether it is told to be hidden, `visible: false`. What is in it is hidden with it. */
export const isHidden = (thing: Thing): boolean =>
  said(thing).some(({ key, value }) => key === 'visible' && value === false);

const SAME_SHAPE = new Map([
  ['box', 'cube'],
  ['mesh', 'cube'], // it has a shape, and does not say which
  ['rounded_box', 'cube'],
  ['roundedbox', 'cube'],
  ['rounded_panel', 'cube'],
  ['orb', 'sphere'],
  ['tube', 'cylinder'],
  ['disc', 'circle'],
]);

/** One word for each shape: a disc is a circle, and a tube is a cylinder. */
export function shapeName(word: unknown): string {
  const name = String(word ?? '')
    .trim()
    .toLowerCase();
  return SAME_SHAPE.get(name) ?? name;
}

const MODEL_ENDING = /\.(glb|gltf|vrm|usdz|usdc|usda|usd|reality|fbx|obj|stl)$/i;

/**
 * The file its shape comes from, as the scene writes it: `model: "temple.glb"`, or `src`, `source`,
 * `geometry` or `mesh`. A `model` with no such ending can be another thing: a language model, say.
 */
export function modelFile(thing: Thing): string | undefined {
  const words = new Map(said(thing).map(({ key, value }) => [key, value]));
  return ['model', 'src', 'source', 'geometry', 'mesh']
    .map((key) => words.get(key))
    .find((file): file is string => typeof file === 'string' && MODEL_ENDING.test(file.trim()))
    ?.trim();
}

/** Every file that the shapes of a scene come from, each once. */
export function modelFiles(scene: object): string[] {
  const files = new Set<string>();
  const look = (thing: Thing) => {
    const file = modelFile(thing);
    if (file) files.add(file);
    const { objects, spatialGroups, groups, children } = thing as Record<string, unknown>;
    for (const parts of [objects, spatialGroups, groups, children])
      if (Array.isArray(parts)) (parts as Thing[]).forEach(look);
  };
  look(scene as Thing);
  return [...files];
}

/** Where a game engine looks for it: in its own `models` folder, whatever the scene calls that. */
export const modelPath = (file: string): string =>
  file.replace(/^\.?\/+/, '').replace(/^models?\//i, '');
