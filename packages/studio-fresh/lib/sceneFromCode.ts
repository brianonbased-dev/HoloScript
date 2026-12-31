/**
 * sceneFromCode: read the scene the house AI wrote and turn it into plain scene data the
 * 3D window can draw. Runs on the server, called by pages/api/build.ts.
 *
 * Rule this file keeps: a scene is shown only if Studio could read all of it. Text with
 * mistakes in it, or a scene with nothing in it to see, gives null, and the page then
 * shows no scene at all. Never half a scene, never a made-up one.
 *
 * Second rule: nothing that names a picture, model or sound file, or a web address, is ever
 * sent to the window. The 3D window would make each visitor's browser fetch them (the
 * renderer's texture loader takes any address, from any site), and a missing picture
 * can break the window. Such a scene is refused, or, on the Build page, they are taken out
 * first (withoutFiles): the rest of the scene shows, a
 * wire box stands where a model or picture goes, and the page names each. What comes out is
 * then checked as before (namesAFile), and one name left in it refuses the whole scene.
 *
 * What Studio read but the window cannot show is named, never passed over: see `missing`.
 *
 * The text is only read and compiled. Nothing it names is fetched or opened here.
 */
// The parser comes from the scene entry, not @holoscript/core/parser: once bundled, that entry's
// parser is never set up (core's package-exports-bundled test).
import { joinScene, parseHolo, SceneIRCompiler, toPlainSceneIR, type JoinedScene } from '@holoscript/core/compiler/scene-ir';
import { compile_to_uaal, parse, validate_detailed } from '@holoscript/wasm/node';
import { outline, sameName } from './gatherParts';
import { MOTIONS, fromFiles, hiddenBySize, noSuchPart, notAimed, notControlled, notCut, notFalling, notFollowed, notHollow, notInWays, notNumbers, notPlaced, notPlayed, notShown, notToothed, nowhere } from './whatStudioShows';

/** Longer answers are refused before they are read. */
export const MAX_SCENE_CHARS = 100_000;
/** How deep the "is there anything to see" check looks. */
const MAX_DEPTH = 64;

/** Addresses a browser would fetch from (checked at the start of any text in the scene). */
const ADDRESS = /^(?:https?:|\/\/|data:|blob:|file:|ftp:|wss?:|javascript:)/i;
/** Picture, model, sound and font files (checked at the end of any text in the scene). */
const FILE_ENDING =
  /\.(?:png|jpe?g|gif|webp|avif|bmp|svg|ico|tiff?|ktx2?|basis|hdr|exr|tga|dds|glb|gltf|obj|fbx|usdz?|ply|stl|splat|spz|drc|mp4|webm|mov|m4v|ogv|mp3|wav|ogg|m4a|aac|flac|ttf|otf|woff2?)(?:[?#].*)?$/i;
const SOUND_ENDING = /\.(?:mp3|wav|ogg|m4a|aac|flac)(?:[?#].*)?$/i;
const PICTURE_ENDING = /\.(?:png|jpe?g|gif|webp|avif|bmp|svg|ico|tiff?|tga|mp4|webm|mov|m4v|ogv)(?:[?#].*)?$/i;
/** Settings the renderer's texture loader reads (r3f-renderer hooks/useHoloTextures.ts). */
const TEXTURE_KEY = /^(?:textureMaps|textures)$|(?:Map|_map)$/;

function isColour(text: string): boolean {
  return text.startsWith('#') || /^rgba?\(/i.test(text) || /^hsla?\(/i.test(text);
}

function isFilled(value: unknown): boolean {
  if (typeof value === 'string') return value.trim() !== '' && !isColour(value.trim());
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === 'object') return JSON.stringify(value) !== '{}';
  return false;
}

/**
 * True when anything in the scene names a file or a web address, or fills a texture
 * setting. The walk is JSON.stringify's own, so no property is read by a name built at
 * run time (the fence refuses that). Fails closed: a scene that cannot be walked counts
 * as naming a file.
 */
export function namesAFile(value: unknown): boolean {
  let found = false;
  try {
    JSON.stringify(value, (key: string, item: unknown) => {
      if (found) return undefined;
      if (typeof item === 'string') {
        const text = item.trim();
        if (ADDRESS.test(text) || FILE_ENDING.test(text)) found = true;
      }
      if (TEXTURE_KEY.test(key) && isFilled(item)) found = true;
      return item;
    });
  } catch {
    return true;
  }
  return found;
}

/** Does this one value, under this name, ask for a file? */
function asksForFile(key: string, item: unknown): boolean {
  if (TEXTURE_KEY.test(key) && isFilled(item)) return true;
  return typeof item === 'string' && (ADDRESS.test(item.trim()) || FILE_ENDING.test(item.trim()));
}

type SceneNode = { type?: unknown; id?: unknown; props?: object; children?: unknown; controls?: unknown; controlsLeftOut?: unknown; ways?: unknown; startWay?: unknown; waysLeftOut?: unknown };
/** How thick the wire box of a picture is, beside its height and width. */
const PICTURE_DEPTH = 0.02;

/** The wire box that stands where a model or a picture goes: same place, turn and size. */
function wireBox(node: SceneNode, flat: boolean) {
  const { position, rotation, scale, visible } = (node.props ?? {}) as Record<string, unknown>;
  const [x, y, z] = Array.isArray(scale) ? scale : [1, 1, 1];
  return {
    type: 'mesh',
    id: node.id,
    props: {
      hsType: 'cube',
      size: 1,
      position,
      rotation,
      visible,
      scale: [x, y, flat ? PICTURE_DEPTH : z],
      color: '#7a7a85',
      materialProps: { wireframe: true, fog: false },
      castShadow: false,
    },
    children: [],
    traits: {},
    directives: [],
  };
}

/**
 * The scene with every file and web address taken out of it, and what to say about each. A scene
 * that names none comes back as it was. `readScene` checks the result: this is not the gate.
 */
export function withoutFiles(scene: unknown): { scene: unknown; said: string[] } {
  if (!namesAFile(scene)) return { scene, said: [] };
  const places: string[] = [];
  const surfaces: string[] = [];
  const sounds: string[] = [];
  const clean = (node: unknown, depth: number): unknown[] => {
    if (!node || typeof node !== 'object' || depth > MAX_DEPTH) return [];
    const { children, ...own } = node as SceneNode;
    const id = typeof own.id === 'string' ? own.id : '';
    const kept = Array.isArray(children) ? children.flatMap((child) => clean(child, depth + 1)) : children;
    if (!namesAFile(own)) return [{ ...own, children: kept }];
    const { src, hsType } = (own.props ?? {}) as { src?: unknown; hsType?: unknown };
    const file = [src, hsType].find((said) => typeof said === 'string' && FILE_ENDING.test(said.trim()));
    if (own.type === 'gltfModel' || asksForFile('', hsType)) {
      if (typeof file === 'string' && SOUND_ENDING.test(file.trim())) {
        sounds.push(id);
        return Array.isArray(kept) ? kept : [];
      }
      places.push(id);
      const box = wireBox(own, typeof file === 'string' && PICTURE_ENDING.test(file.trim()));
      return [{ ...box, children: kept }];
    }
    // A sky from a file is named where the text is read (whatStudioShows.ts).
    if (own.type !== 'Environment') surfaces.push(id);
    const rest = JSON.parse(JSON.stringify(own, (key: string, item: unknown) => (asksForFile(key, item) ? undefined : item)));
    return [{ ...rest, children: kept }];
  };
  try {
    return { scene: clean(scene, 0).at(0), said: fromFiles(places, surfaces, sounds) };
  } catch {
    return { scene, said: [] };
  }
}

/**
 * True when the window cannot draw this shape for its `size`: it does sums on it, and a list, "2m" or
 * { x, y, z } comes to no number (r3f-renderer utils/materialUtils.tsx, getGeometry; test/sizes.test.ts
 * holds the two together). A shape that takes all its measures from other words is drawn.
 */
export function hidden({ hsType, size, radius, radiusTop, radiusBottom, width, height, cut, blobs, points, anchors }: Record<string, unknown>): boolean {
  try {
    const whole = Number(size || 1);
    if (cut || (whole !== 0 && Number.isFinite(whole))) return false;
  } catch {
    // It cannot be made a number at all.
  }
  const given = (...either: unknown[]) => either.some((one) => typeof one === 'number');
  const shape = String(hsType);
  if (['sphere', 'orb', 'circle', 'disc', 'lilypad', 'tetrahedron', 'octahedron', 'dodecahedron', 'icosahedron'].includes(shape)) return !given(radius);
  if (shape === 'cylinder' || shape === 'tube') return !(given(radiusTop, radius) && given(radiusBottom, radius) && given(height));
  if (shape === 'cone') return !(given(radius) && given(height));
  if (shape === 'plane') return !(given(width) && given(height));
  if (['hull', 'metaball', 'blob'].includes(shape)) return !Array.isArray(blobs);
  return !(shape === 'spline' && Array.isArray(points)) && !(shape === 'membrane' && Array.isArray(anchors));
}

/** The scene with a wire box in place of each shape its size hides. Those shapes are added to `found`. */
function withBoxes(node: unknown, found: SceneNode[], depth = 0): unknown {
  if (!node || typeof node !== 'object' || depth > MAX_DEPTH) return node;
  const thing = node as SceneNode;
  const unseen = thing.type === 'mesh' && hidden((thing.props ?? {}) as Record<string, unknown>);
  if (unseen) found.push(thing);
  const { children } = thing;
  return {
    ...thing,
    ...(unseen ? wireBox(thing, false) : {}),
    children: Array.isArray(children) ? children.map((child) => withBoxes(child, found, depth + 1)) : children,
  };
}

/** True when the scene holds at least one shape the 3D window draws. */
export function hasSomethingToSee(node: unknown, depth = 0): boolean {
  if (!node || typeof node !== 'object' || depth > MAX_DEPTH) return false;
  const { type, children, props } = node as { type?: unknown; children?: unknown; props?: { text?: unknown } };
  if (type === 'mesh') return true;
  if (type === 'Text') return typeof props?.text === 'string' && props.text.trim() !== '';
  return Array.isArray(children) && children.some((child) => hasSomethingToSee(child, depth + 1));
}

/** True when the window draws these teeth (r3f-renderer utils/outlineGeometry.ts holds the same rule). */
const drawnTeeth = ({ hsType, teeth, toothList }: Record<string, unknown>): boolean =>
  hsType === 'gear' && (toothList !== undefined || (Number.isInteger(teeth) && Number(teeth) > 4 && Number(teeth) <= 1000));

/** True when the window draws this thing with walls (r3f-renderer utils/hollowBox.ts holds the same rule). */
export function drawnHollow(props: Record<string, unknown>): boolean {
  const { hollow, hsType, size, scale = 1 } = props as {
    hollow?: { wall_thickness?: unknown; open_side?: unknown }; hsType?: unknown; size?: unknown; scale?: unknown;
  };
  const wall = hollow?.wall_thickness;
  const open = hollow?.open_side ?? 'top';
  if (hsType !== 'cube' && hsType !== 'box') return false;
  if (typeof wall !== 'number' || !(wall > 0)) return false;
  if (!['top', 'bottom', 'left', 'right', 'back', 'front'].includes(String(open))) return false;
  const whole = typeof size === 'number' && size ? size : 1;
  return (Array.isArray(scale) ? scale : [scale]).every((n) => wall / Math.abs(Number(n) * whole) < 0.5);
}

/**
 * The place, turn and size of a thing that the window cannot use (r3f-renderer's sceneForWindow.ts
 * holds the same rule). One given as a word is named where the text is read (whatStudioShows.ts).
 */
function oddPlaces({ position, rotation, scale }: Record<string, unknown>): string[] {
  const word = (value: unknown) => value === undefined || value === null || typeof value === 'string';
  const three = (value: unknown) => word(value) || (Array.isArray(value) && value.length === 3 && value.every((n) => Number.isFinite(n)));
  // The compiler gives one size three times over.
  const [first, second] = Array.isArray(scale) ? scale : [];
  const size = (first === null || typeof first === 'string') && first === second ? first : scale;
  return [
    ...(three(position) ? [] : ['position']),
    ...(three(rotation) ? [] : ['rotation']),
    ...(three(size) || Number.isFinite(size) ? [] : ['scale']),
  ];
}

/** Has it an animation that takes it somewhere? Then it does not fall (r3f-renderer's playing.ts holds the same rule). */
const movesByItself = (animations: unknown): boolean =>
  Array.isArray(animations) &&
  animations.some(({ tracks }) => tracks.some(({ property }: { property: string }) => /^(?:position|rotation|scale)/.test(property)));

/** The reactions, places, walls and views a scene asks for that could not be followed, in plain words. */
export function leftOut(node: unknown, depth = 0, goes = Boolean(node) && partsGo(node as SceneNode)): string[] {
  if (!node || typeof node !== 'object' || depth > MAX_DEPTH) return [];
  const { type, id, props, children, whenThenLeftOut, animations, animationsLeftOut, placeLeftOut, cutLeftOut, controlsLeftOut, ways, startWay, waysLeftOut } = node as {
    type?: unknown;
    id?: unknown;
    props?: object;
    children?: unknown;
    whenThenLeftOut?: unknown;
    animations?: unknown;
    animationsLeftOut?: unknown;
    placeLeftOut?: unknown;
    cutLeftOut?: unknown;
    controlsLeftOut?: unknown;
    ways?: unknown;
    startWay?: unknown;
    waysLeftOut?: unknown;
  };
  const name = typeof id === 'string' ? id : '';
  const said = (props ?? {}) as Record<string, unknown>;
  const aimed = said.target !== undefined || said.distance_m !== undefined;
  const { type: weight } = (said.rigidBody ?? said.physics ?? {}) as { type?: unknown };
  const own = [
    ...(Array.isArray(whenThenLeftOut) ? whenThenLeftOut.map((moment) => notFollowed(String(moment), name)) : []),
    ...(Array.isArray(animationsLeftOut) ? animationsLeftOut.map((word) => notPlayed(String(word), name)) : []),
    ...(Array.isArray(placeLeftOut) ? placeLeftOut.map((word) => notPlaced(String(word), name, props ?? {})) : []),
    ...(cutLeftOut ? [notCut(name)] : []),
    ...(type === 'mesh' && said.teeth !== undefined && !drawnTeeth(said) ? [notToothed(name)] : []),
    ...(goes && !said.works && [said.catches, said.strikes, said.beats_done, said.beats_remaining].some((one) => one !== undefined) ? ['a part that catches, strikes or counts with nothing to make it go'] : []),
    ...(typeof said.notAPartOf === 'string' ? [noSuchPart(name, said.notAPartOf)] : []),
    // A flat panel's place is two numbers, and Studio names the panel itself.
    ...(type === 'UIElement' ? [] : oddPlaces(said)).map((word) => notNumbers(word, name)),
    ...(Array.isArray(controlsLeftOut) ? controlsLeftOut.map((word) => notControlled(String(word))) : []),
    ...(Array.isArray(waysLeftOut) ? waysLeftOut.map((one) => String(one).replace(/\.$/, '')) : []),
    ...(Array.isArray(ways) ? notInWays(ways as Parameters<typeof notInWays>[0]) : []),
    ...(type === 'mesh' && said.hollow !== undefined && !drawnHollow(said) ? [notHollow(name)] : []),
    ...(type === 'mesh' && weight === 'dynamic' && (MOTIONS.includes(String(said.animate).toLowerCase()) || movesByItself(animations)) ? [notFalling(name)] : []),
    ...(type === 'Camera' && aimed && !(said.position && said.lookAt) ? [notAimed(said.target)] : []),
  ];
  return [...own, ...(Array.isArray(children) ? children.flatMap((child) => leftOut(child, depth + 1, goes)) : [])];
}

/**
 * `missing` is what the scene asks for that the window will not show (lib/whatStudioShows.ts).
 * It comes with a scene, and with one Studio read fine but that has nothing to see in it.
 */
/** The most worlds in one text. It can come from a stranger, and each is read on its own. */
export const MAX_WORLDS = 20;

export type SceneReading =
  | { ok: true; scene: unknown; missing: string[] }
  /** `file` and `wrong` when it is about a file the scene follows (core's SceneFiles.ts). */
  | { ok: false; why: 'unreadable' | 'files' | 'empty'; missing?: string[]; line?: number; file?: string; wrong?: string };

type SceneBehavior = Extract<JoinedScene, { behavior: unknown }>['behavior'];

/** One composition's text as scene data, or the line of its first mistake (0 when that is not known). */
type Mistake = { line: number; file?: string; wrong?: string };
function readOne(code: string, behavior?: SceneBehavior): { scene: SceneNode } | Mistake {
  try {
    const parsed = parseHolo(code);
    if (!parsed || !parsed.success || !parsed.ast || (parsed.errors && parsed.errors.length > 0)) {
      const line = parsed?.errors?.at(0)?.loc?.line;
      return { line: typeof line === 'number' ? line : 0 };
    }
    return { scene: toPlainSceneIR(new SceneIRCompiler({ behavior }).compileComposition(parsed.ast)) as SceneNode };
  } catch (error) {
    // Parts that cannot work together (core's SceneWorks.ts) are named.
    const { thing, says, message } = error as { thing?: string; says?: string; message: string };
    if (!thing) return { line: 0 };
    const at = code.indexOf(`"${says}"`, code.indexOf(`object "${thing}"`));
    return { line: code.slice(0, at).split('\n').length, file: 'the scene', wrong: message };
  }
}

/** Are there parts in it that make each other go? */
function partsGo({ props, children }: SceneNode): boolean {
  return Boolean((props as { works?: unknown } | undefined)?.works) || (Array.isArray(children) && children.some((child) => partsGo(child as SceneNode)));
}

/** What a world's own `way` and `controls` blocks say, to go along with it. */
function controlsOf({ controls, controlsLeftOut, ways, startWay, waysLeftOut }: SceneNode): Partial<SceneNode> {
  return {
    ...(ways ? { ways, startWay } : {}),
    ...(waysLeftOut ? { waysLeftOut } : {}),
    ...(controls ? { controls } : {}),
    ...(controlsLeftOut ? { controlsLeftOut } : {}),
  };
}

/** The doors in a scene and where each says it leads (core's SceneDoors.ts makes them). */
function doorsIn(node: unknown, depth = 0): { name: string; to: string }[] {
  if (!node || typeof node !== 'object' || depth > MAX_DEPTH) return [];
  const { id, props, children } = node as SceneNode;
  const { door } = ((props as { userData?: unknown } | undefined)?.userData ?? {}) as { door?: { to?: unknown } };
  const own = door ? [{ name: typeof id === 'string' ? id : '', to: String(door.to ?? '') }] : [];
  return [...own, ...(Array.isArray(children) ? children.flatMap((child) => doorsIn(child, depth + 1)) : [])];
}

/**
 * The scene, and every world its doors lead to. A world is another composition in the same text,
 * found by its name; it goes among the scene's children as a `World` node, so whatever is checked
 * about the scene is checked about all of its worlds. A mistake in one of them refuses the whole.
 * A composition no door leads to is not looked at, and is named.
 */
function readWorlds(code: string, behavior?: SceneBehavior): { scene: unknown; missing: string[] } | Mistake {
  const compositions = outline(code)?.compositions ?? [];
  // Each world is read on the lines it stands on, so that a mistake in it is given its own line.
  const texts = compositions.slice(0, MAX_WORLDS).map(({ name, end }, i) => {
    const start = i ? compositions.at(i - 1)!.end : 0;
    return { name, text: code.slice(0, start).replace(/[^\n]/g, ' ') + code.slice(start, i + 1 < compositions.length ? end : undefined) };
  });
  const [first = { name: '', text: code }, ...others] = texts;
  const read = readOne(first.text, behavior);
  if ('line' in read) return read;
  const { scene } = read;
  // What follows the state is shown, whatever it is just now.
  const missing = notShown(behavior ? first.text.replace(/\bbind\([\w.]+\)/g, '[0, 0, 0]').replace(/\bstate\s*\{[^{}]*\}/g, '') : first.text, partsGo(scene), Boolean(behavior?.watch));
  const worlds: SceneNode[] = [];
  const reached = new Set([first]);
  const doors = doorsIn(scene);
  for (const { name, to } of doors) {
    const next = [first, ...others].find((one) => sameName(one.name, to));
    if (!next) missing.push(nowhere(name));
    if (!next || reached.has(next)) continue;
    reached.add(next);
    const world = readOne(next.text);
    if ('line' in world) return world;
    missing.push(...notShown(next.text));
    worlds.push({ type: 'World', id: next.name, props: {}, children: world.scene.children, ...controlsOf(world.scene) });
    doors.push(...doorsIn(world.scene));
  }
  if (reached.size < compositions.length) missing.push('the scenes after the first');
  const children = Array.isArray(scene.children) ? scene.children : [];
  return { scene: worlds.length ? { ...scene, children: [...children, ...worlds] } : scene, missing };
}

/**
 * Read a scene's text. Says why when there is no scene to show, and the line of the first mistake.
 * A scene that names files is refused, unless `standIns` asks for the rest of it with wire boxes in
 * their place: the Build page does. Sharing and Google Drive do not, so nothing is kept or sent to
 * others that points at a file elsewhere.
 */
export function readScene(code: unknown, { standIns = false }: { standIns?: boolean } = {}): SceneReading {
  if (typeof code !== 'string' || !code.trim() || code.length > MAX_SCENE_CHARS) {
    return { ok: false, why: 'unreadable' };
  }
  const joined = joinScene(code, { compile_to_uaal, parse, validate_detailed });
  if (joined && 'wrong' in joined) return { ok: false, why: 'unreadable', ...joined };
  const read = joined ? readWorlds(joined.holo, joined.behavior) : readWorlds(code);
  if ('line' in read) return { ok: false, why: 'unreadable', ...(read.line ? read : {}) };
  let { scene } = read;
  const own = standIns ? withoutFiles(scene) : { scene, said: [] };
  if (namesAFile(own.scene)) return { ok: false, why: 'files' };
  const missing = [...new Set([...own.said, ...read.missing, ...leftOut(own.scene)])];
  scene = own.scene;
  const unseen: SceneNode[] = [];
  const boxed = standIns ? withBoxes(scene, unseen) : scene;
  if (unseen.length) {
    scene = boxed;
    missing.unshift(hiddenBySize(unseen));
  }
  if (!hasSomethingToSee(scene)) return { ok: false, why: 'empty', missing };
  return { ok: true, scene, missing };
}

/** The text with one number of the scene changed, letter for letter as it was otherwise; null when it cannot be. The files it follows are never written to. */
export function mendedCode(code: string, mend: unknown): string | null {
  const { part, property, value } = (mend ?? {}) as Record<string, unknown>;
  if (code.length > MAX_SCENE_CHARS || typeof part !== 'string' || typeof property !== 'string' || typeof value !== 'number') return null;
  const joined = joinScene(code, { compile_to_uaal, parse, validate_detailed });
  return joined && 'mended' in joined ? joined.mended(part, property, value) : null;
}

/** The scene data to show, or null when there is none. */
export function sceneFromCode(code: unknown): unknown | null {
  const reading = readScene(code);
  return reading.ok ? reading.scene : null;
}
