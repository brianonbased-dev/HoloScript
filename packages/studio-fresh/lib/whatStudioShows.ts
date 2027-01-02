/**
 * whatStudioShows: the one list of what the 3D window can draw, and what follows from it.
 *
 * HoloScript has many more words than the window draws, and the reader accepts them without
 * a word (measured 2026-12-22: 23 of 33 asks came out wrong or not at all, and Studio said
 * "Your scene is ready." every time). Two things here use the same list, so they cannot
 * disagree:
 *
 *   notShown(code)  what a scene asks for that the window will not show, in plain words
 *   studioGuide()   what the house AI is told it may use
 *
 * Rule this file keeps: a word is reported UNLESS the list says the window draws it. A word
 * nobody thought of, or a misspelled one, is reported by its own name. It reads the scene's
 * text, not what the parser kept, because the parser leaves some words out without saying so
 * (`rain { amount: 3 }` at the top of a scene is gone after reading).
 *
 * The list is held to the renderer by test/what-studio-shows.test.ts. When the window learns
 * a word, move it here from NOT_YET (and off HOUSE-BUILD-LIST.md) and the page stops apologising for it.
 */

/** Shapes the renderer has its own drawing for (r3f-renderer materialUtils getGeometry). Anything else draws a box. */
export const SHAPES = [
  'cube', 'box', 'sphere', 'orb', 'cylinder', 'pyramid', 'cone', 'torus', 'ring', 'capsule',
  'tetrahedron', 'octahedron', 'dodecahedron', 'icosahedron', 'tube',
  'circle', 'disc', 'lilypad', 'plane', 'star', 'heart', 'gear', 'lightning', 'crystal', 'gem', 'diamond',
  'hull', 'metaball', 'blob', 'spline', 'membrane',
];
/** Core's SceneMotion.ts. */
export const MOTIONS = ['bounce', 'spin', 'sway', 'float', 'oscillate', 'pulse', 'grow-shrink', 'flicker'];
/** The light words the renderer has lights for. */
export const LIGHTS = ['directional', 'point', 'spot', 'hemisphere', 'ambient', 'area'];
/** `point` and `point_light` are the same lamp (core's SceneIRCompiler.ts, lampKind). */
const isLamp = (word: string) => LIGHTS.includes(word.replace(/_light$/, ''));
/** `shadows:` for a whole scene (core's SceneIRCompiler.ts, SHADOW_STYLES). */
const SCENE_SHADOWS = new Set(['true', 'false', 'pcf', 'pcf_soft', 'soft']);
/**
 * What a thing can be made of. Those in the first row change the picture (each seen in a browser,
 * 2026-12-22). Every one decides how a thing falls (core's material-registry.ts).
 */
export const MATERIALS = [
  'metal', 'chrome', 'gold', 'copper', 'glass', 'plastic', 'fabric', 'leather', 'stone', 'marble', 'cotton',
  'steel', 'wood', 'rubber', 'ice', 'clay', 'foam', 'water', 'apple',
];
/** Words in a sky's name the renderer has a sky for (r3f-renderer skies.ts). A colour works too. */
export const SKIES = [
  'night', 'space', 'nebula', 'stars', 'midnight', 'sunset', 'dusk', 'evening', 'dawn', 'sunrise', 'morning',
  'overcast', 'cloudy', 'storm', 'stormy', 'studio', 'showroom', 'gallery', 'white', 'day', 'daylight', 'noon',
  'clear', 'sunny', 'blue', 'gradient', 'sky', 'default',
];
/** Traits with a look the window draws. Every other trait only tints the shape, or does nothing. */
const TRAITS = new Set([
  'glowing', 'emissive', 'transparent', 'motion_reduced', 'viewable', 'shadow', 'cast_shadow',
  // Only a box with walls: sceneFromCode.ts names the others.
  'hollow',
]);
/**
 * Falling and being solid (r3f-renderer's sceneBodies.ts holds the same words), on a shape. Each may
 * have settings; any other setting is named.
 */
const FALLING = new Set(['physics', 'collidable']);
/** How warm a thing is, and that it stays so (r3f-renderer's heat.ts). */
const HEAT = ['temperature', 'stays_at'];
const FALLING_SETTINGS = new Set([
  'type', 'mass', 'friction', 'restitution', 'bounciness', 'enabled', 'gravity', 'useGravity',
  'static', 'isStatic', 'kinematic', 'isKinematic',
]);
/** Blown air (r3f-renderer's wind.ts), and what of it the window does. */
const WIND_SETTINGS = new Set(['direction', 'strength', 'radius', 'falloff']);
const FALLING_KINDS = new Set(['dynamic', 'static', 'fixed', 'kinematic', 'none', 'true', 'false', '']);
/** Asks for what the window does anyway: nothing moves by itself, and a plain surface is matte. */
const TRUE_ALREADY = new Set(['static', 'matte']);
/** The signs of units that `temperature:` and `mass:` take (core's reader has the table, and refuses any other). */
const UNIT = /^(?:°[CF]|deg[CF]|K|kg|g|mg|lb|oz)$/;
/** Notes for people, not for the window. */
const NOTES = new Set(['name', 'id', 'title', 'description', 'version', 'author', 'comment', 'tags']);

const SURFACE = [
  'color', 'baseColor', 'base_color', 'roughness', 'metalness', 'metallic', 'opacity', 'transparent',
  'emissive', 'emissiveIntensity', 'emissive_intensity', 'transmission', 'thickness', 'ior',
  'clearcoat', 'clearcoatRoughness', 'wireframe',
];
const PLACE = ['position', 'rotation', 'scale'];
/** Where a thing stands, by the name of another (core's ScenePlaces.ts). sceneFromCode.ts names what could not be done. */
const BY_NAME = ['on_top_of', 'next_to'];
const MOTION = ['animate', 'animSpeed', 'animAmplitude'];
/** Movements the scene spells out itself (core's SceneAnimation.ts). sceneFromCode.ts names the ones that cannot play. */
const ANIMATION = 'animation';
const SIZE = ['size', 'radius', 'height', 'width', 'radiusTop', 'radiusBottom', 'radialSegments', 'teeth'];
/** How parts make each other go (core's SceneWorks.ts), in a scene where some do. */
const WORKS = new Set(['drives', 'catches', 'strikes', 'muted', 'beats_done', 'beats_remaining', 'pendulum', 'latch', 'lockable', 'on_beat']);
const PROCEDURAL = ['blobs', 'resolution', 'threshold', 'points', 'radii', 'anchors', 'subdivisions', 'bulge'];
/**
 * What a thing can do when clicked or pointed at (core's SceneReactions.ts), when it is written
 * with its own { }. What is inside is judged where the scene is read, not here: sceneFromCode.ts
 * names the ones the window cannot follow.
 */
const REACTIONS = new Map([
  ['on_click', 'click'], ['onClick', 'click'],
  ['on_hover_enter', 'hover'], ['onHoverEnter', 'hover'], ['on_hover_exit', 'hover'], ['onHoverExit', 'hover'],
]);
/** Traits that ask for a reaction without saying what it is. */
const ASKS_TO_REACT = new Map([['clickable', 'click'], ['pointable', 'click'], ['hoverable', 'hover']]);

/**
 * On a thing. On a lamp it needs something that casts one: `shadows: true` for the whole scene, or
 * it is named.
 */
export const SHADOW = [
  'cast_shadows', 'castShadows', 'cast_shadow', 'castShadow',
  'receive_shadows', 'receiveShadows', 'receive_shadow', 'receiveShadow',
];
const LAMP_SHADOW = new Set(SHADOW.filter((word) => word.startsWith('cast')));
const LIGHT = [
  'type', 'light_type', 'color', 'intensity', 'position', 'distance', 'decay', 'angle', 'penumbra',
  'ground_color', 'groundColor', 'width', 'height',
];

/** A camera at a distance from a named thing (core's SceneWorldMode.ts). sceneFromCode.ts names one that could not be. */
const AIM = ['target', 'distance_m', 'pitch_deg', 'yaw_deg'];
/** How near, far and round a visitor may take the view by hand (r3f-renderer's lookAround.ts). */
const LOOK = ['min_distance_m', 'max_distance_m', 'min_pitch_deg', 'max_pitch_deg', 'min_yaw_deg', 'max_yaw_deg'];
/** What a material the scene names itself may say (core's SceneIRCompiler.ts, sceneMaterials). */
const OWN_MATERIAL = new Set([
  'color', 'baseColor', 'base_color', 'roughness', 'metalness', 'metallic', 'opacity', 'emissive',
  'emissiveIntensity', 'emissive_intensity', 'transmission', 'thickness', 'ior', 'clearcoat',
]);

type Place = 'own_material' | 'repeat' | 'cut' | 'root' | 'portal' | 'object' | 'text' | 'group' | 'light' | 'material' | 'environment' | 'camera' | 'fog';
const ASKS_FIRST = new Set<Place>(['root', 'object', 'text', 'group', 'light']);
/** The settings each kind of block may hold. */
const SETTINGS: ReadonlyMap<Place, ReadonlySet<string>> = new Map<Place, ReadonlySet<string>>([
  ['root', new Set<string>()],
  ['object', new Set(['geometry', 'mesh', 'material', ...PLACE, 'scale_parts', ...BY_NAME, ...SURFACE, ...MOTION, ...SIZE, ...PROCEDURAL, ...SHADOW, ...FALLING, ...HEAT, ANIMATION, 'auto_play', 'visible'])],
  ['text', new Set(['geometry', 'text', 'font_size', 'fontSize', 'size', 'color', ...PLACE, ...MOTION, ANIMATION, 'auto_play', 'visible'])],
  ['group', new Set([...PLACE, ...MOTION, ANIMATION])],
  ['repeat', new Set(['turn', 'move'])],
  // A shape taken out of a thing (core's CutShape.ts). sceneFromCode.ts names one that could not be.
  ['cut', new Set(['geometry', 'size', 'radius', 'height', 'radiusTop', 'radiusBottom', 'radialSegments', ...PLACE])],
  ['light', new Set(LIGHT)],
  ['material', new Set(['preset', ...SURFACE])],
  ['own_material', OWN_MATERIAL],
  // A door (core's SceneDoors.ts). sceneFromCode.ts names one that leads nowhere.
  ['portal', new Set([...PLACE, 'destination', 'label', 'color'])],
  ['environment', new Set(['ambient_light', 'skybox', 'preset', 'fog', 'render_mode', 'shadows', 'temperature', 'humidity', 'clock'])],
  ['camera', new Set([...AIM, ...LOOK, 'position', 'look_at', 'lookAt', 'fov', 'field_of_view'])],
  ['fog', new Set(['color', 'near', 'far'])],
]);

/**
 * Plain words for what is not there yet. A word missing here is reported by its own name.
 * The house builds from this: HOUSE-BUILD-LIST.md ranks every line of it, and the test holds the
 * two together, so a line cannot be added here without a place in the queue.
 */
export const NOT_YET = new Map<string, string>(
  (
    [
      ['reacting to a click', 'clickable pointable on_click onclick on_tap on_press on_pointer_down click tap'],
      ['reacting when pointed at', 'hoverable on_hover on_hover_enter on_hover_exit onhover on_pointer_enter'],
      ['picking things up', 'grabbable on_grab ongrab on_release draggable'],
      ['throwing things', 'throwable on_throw'],
      ['resizing by hand', 'scalable'],
      ['things that squash and bend', 'soft_body softbody cloth rope'],
      ['something happening when things bump', 'on_collision oncollision on_collide'],
      ['falling written this way', 'physics collidable rigid rigidbody rigid_body gravity kinematic mass collider friction restitution bounciness'],
      ['reacting to what happens', 'logic trigger behavior on_event on_enter on_exit reactive'],
      ['changing from one state to another', 'state states state_machine statemachine'],
      ['changes over time', 'timeline transition transitions keyframes'],
      ['moving along a path', 'path follow orbit patrol movement_path waypoints'],
      ['hiding a whole group', 'visible'],
      ['this kind of movement', 'animated'],
      ['rain, smoke, sparks and other particles', 'particle particles particle_system particle_emitter sparkles emitter gpu_particle'],
      ['rain', 'rain'],
      ['snow', 'snow'],
      ['weather', 'weather'],
      ['clouds', 'clouds volumetric_clouds'],
      ['wind that comes and goes', 'turbulence turbulence_frequency pulse pulse_frequency gust_chance gust_multiplier gust_frequency gust_strength'],
      ['time of day', 'time_of_day'],
      ['fog written this way', 'fog volumetric_fog'],
      ['a sky written this way', 'skybox sky preset background'],
      ['shadows written this way', 'shadow shadows cast_shadow cast_shadows castshadow receive_shadow receive_shadows receiveshadow'],
      ['reflections', 'reflective mirror reflection'],
      ['screen effects like bloom', 'effects post_processing post_fx bloom vignette'],
      ['writing on a thing', 'text label billboard font_size fontsize'],
      ['buttons and menus', 'ui button panel'],
      ['sound', 'audio sound spatial_audio ambient_audio music'],
      ['a flat or moving camera', 'camera'],
      ['a special way of turning the view', 'orbit_camera orbit_controls damping min_distance_m max_distance_m min_pitch_deg max_pitch_deg min_yaw_deg max_yaw_deg'],
      ['touching parts to slide, turn or lift them', 'slidable hinge dial rotatable pushable joint latch lockable tap_select'],
      ['finding things, keeping them and using them', 'collectible key_item inventory'],
      ['taps you can feel', 'haptic haptic_cue haptics'],
      ['pictures and models from files', 'model src source texture image video'],
      ['repeating things by rule', 'for foreach for_each'],
      ['things that appear only sometimes', 'if else'],
      ['characters that think for themselves', 'npc llm_agent pathfinding dialogue dialog'],
      ['playing together with others', 'networked synced multiplayer'],
      ['remembering changes', 'persistent'],
      ['scattering many things', 'scatter procedural generate distribute'],
      ['ground made of hills', 'terrain'],
    ] as const
  ).flatMap(([said, words]) => words.split(' ').map((word): [string, string] => [word, said]))
);

/** `cast_shadows` and `castShadows` as "cast shadows". */
function plain(word: string): string {
  return word.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
}
function a(word: string): string {
  return `${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`;
}
/** Words from the AI's text go on the page: letters, digits and simple marks only, and short. */
function tidy(text: string): string {
  return text.replace(/[^\p{L}\p{N} '’-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
}

type Token = { kind: 'word' | 'text' | 'number' | 'mark' | 'trait' | 'note'; text: string; line: boolean };
const TOKEN =
  /\/\/([^\n]*)|\/\*[\s\S]*?\*\/|"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)|@([A-Za-z_][\w-]*)|([A-Za-z_$][\w$]*)|([^\s])|(\n)/gi;

function tokensOf(code: string): Token[] {
  const tokens: Token[] = [];
  let line = true; // is this the first thing on its line?
  for (const [all, note, double, single, number, trait, word, mark] of code.matchAll(TOKEN)) {
    if (all === '\n') {
      line = true;
      continue;
    }
    if (note !== undefined) tokens.push({ kind: 'note', text: note, line });
    else if (double !== undefined || single !== undefined) tokens.push({ kind: 'text', text: double ?? single ?? '', line });
    else if (number !== undefined) tokens.push({ kind: 'number', text: number, line });
    else if (trait !== undefined) tokens.push({ kind: 'trait', text: trait, line });
    else if (word !== undefined) tokens.push({ kind: 'word', text: word, line });
    else if (mark !== undefined) tokens.push({ kind: 'mark', text: mark, line });
    else continue; // a block comment: not the start or end of anything
    line = false;
  }
  return tokens;
}

/** The AI's own notes of what it left out: `// can't show: rain, music` (asked for in studioGuide). */
const LEFT_OUT = /^\s*can(?:'|’)?(?:no)?t show\s*:\s*(.+)$/i;

/** What a scene's text asks for that the window will not show. Empty when it shows all of it. `goes` when parts of it make each other go, `watched` when what must stay true in it is watched. */
export function notShown(code: string, goes = false, watched = false): string[] {
  const found = new Set<string>();
  const all = tokensOf(code);
  for (const { kind, text } of all) {
    const left = kind === 'note' ? LEFT_OUT.exec(text) : null;
    if (left) for (const part of left[1].split(/[,;]/)) if (tidy(part)) found.add(tidy(part));
  }
  const tokens = all.filter((token) => token.kind !== 'note');
  const templates = new Set(
    tokens.flatMap((t, i) => (t.text === 'template' && tokens.at(i + 1)?.kind === 'text' ? [tokens.at(i + 1)!.text] : []))
  );
  const named = new Set(
    tokens.flatMap((t, i) => (t.text === 'material' && t.kind === 'word' && tokens.at(i + 1)?.kind === 'text' ? [tokens.at(i + 1)!.text] : []))
  );
  const imported = new Set<string>();
  let scenes = 0;
  let lampsCast = false;
  let sceneCasts = false;
  const reactsTo = new Set<string>();
  const asksToReact = new Map<string, string>();
  let at = 0;
  const take = () => tokens.at(at++)!;

  const missing = (word: string, kind: string) => {
    if (goes && WORKS.has(word)) return;
    const said = NOT_YET.get(word.toLowerCase()) ?? NOT_YET.get(plain(word).replace(/ /g, '_'));
    found.add(said ?? `${kind} "${tidy(plain(word))}"`);
  };
  const isMark = (text: string, i = at) => tokens.at(i)?.kind === 'mark' && tokens.at(i)?.text === text;

  /** Goes past what belongs to a number on its line: its unit, how far off it may be, where it came from. */
  const restOfAmount = () => {
    const here = (kind: Token['kind'], i = at) => tokens.at(i)?.kind === kind && !tokens.at(i)?.line;
    const unit = () => {
      const from = isMark('°') ? at + 1 : at;
      if (here('word', from) && UNIT.test((from > at ? '°' : '') + tokens.at(from)!.text) && !isMark(':', from + 1) && !isMark('{', from + 1)) at = from + 1;
    };
    unit();
    const sign = isMark('±') ? 1 : isMark('+') && isMark('/', at + 1) ? 2 + Number(isMark('-', at + 2)) : 0;
    if (sign && here('number', at + sign)) {
      at += sign + 1;
      unit();
    }
    if (tokens.at(at)?.text === 'source' && here('word') && here('text', at + 1)) at += 2;
  };

  /** Everything up to the bracket that closes the one at `at`. */
  const bracket = (): Token[] => {
    const start = at;
    let depth = 0;
    do {
      const token = take();
      if (token.kind === 'mark' && '{[('.includes(token.text)) depth++;
      if (token.kind === 'mark' && '}])'.includes(token.text)) depth--;
    } while (at < tokens.length && depth > 0);
    return tokens.slice(start, at);
  };
  /** One value after `key:`, sums included. */
  const value = (): Token[] => {
    const start = at;
    for (;;) {
      if (at >= tokens.length || isMark('}') || isMark(',')) break;
      if (isMark('{') || isMark('[') || isMark('(')) bracket();
      else if (take().kind === 'number' && at === start + 1) restOfAmount();
      if (isMark('(')) bracket();
      const next = tokens.at(at);
      if (!next || next.kind !== 'mark' || !'.+-*/?:<>=!&|'.includes(next.text)) break;
      at++;
    }
    return tokens.slice(start, at);
  };

  /** What `@physics(…)`, `physics: { … }` and `physics: false` ask for that does not happen. */
  const falling = (name: string, said: Token[]) => {
    const kind = (token?: Token) => {
      const word = token?.kind === 'text' || token?.kind === 'word' ? token.text.toLowerCase() : '';
      if (word === 'soft') missing('soft_body', 'the setting');
      else if (!FALLING_KINDS.has(word)) missing(name, 'the setting');
    };
    if (said.length === 1) kind(said.at(0));
    said.forEach(({ kind: is, text }, i) => {
      const next = said.at(i + 1);
      if ((is !== 'word' && is !== 'text') || next?.kind !== 'mark' || next.text !== ':') return;
      if (!FALLING_SETTINGS.has(text)) missing(text, 'the setting');
      else if (text === 'type') kind(said.at(i + 2));
    });
  };

  const checkSetting = (place: Place, key: string, tokensOfValue: Token[]) => {
    const first = tokensOfValue[0];
    const word = first && (first.kind === 'text' || first.kind === 'word') ? first.text.trim() : '';
    if (place === 'light' && LAMP_SHADOW.has(key) && (word === 'true' || word === 'false')) {
      if (word === 'true') lampsCast = true;
      return;
    }
    if (place === 'environment' && key === 'shadows' && SCENE_SHADOWS.has(word)) sceneCasts = word !== 'false';
    if ((key === 'geometry' || key === 'mesh') && place === 'object') {
      if (!SHAPES.includes(word)) found.add(`${a(tidy(plain(word)) || 'shape')} (it comes out as a box)`);
      return;
    }
    if (key === 'type' && (place === 'object' || place === 'light')) {
      if (!isLamp(word)) missing(word || key, 'the kind');
      return;
    }
    // What is asked about before it is changed (askFirst.ts): the page does as it says, and there is nothing to see.
    if (key === 'ask_first' && ASKS_FIRST.has(place)) return;
    if (NOTES.has(key) || (key === 'start_way' && place === 'root')) return;
    if (!SETTINGS.get(place)?.has(key)) {
      missing(key, 'the setting');
      return;
    }
    // A place, a turn or a size is numbers. Words there are read, and then nothing is moved.
    if (PLACE.includes(key) && word) {
      found.add(`the ${key} "${tidy(plain(word))}"`);
      return;
    }
    if (FALLING.has(key)) return falling(key, tokensOfValue);
    // A warmth is a number, and it stays or it does not.
    if (HEAT.includes(key) || key === 'clock') {
      if (key === 'stays_at' ? !/^(?:true|false)$/.test(word) : word || !first) found.add(`the ${plain(key)} "${tidy(plain(word || first?.text || ''))}"`);
      return;
    }
    if (key === 'render_mode' && word !== 'world') missing(key, 'the setting');
    else if (key === 'shadows' && !SCENE_SHADOWS.has(word)) missing(key, 'the setting');
    else if (key === 'animate' && !MOTIONS.includes(word.toLowerCase())) {
      found.add(`the movement "${tidy(plain(word))}"`);
    } else if (place === 'environment' && (key === 'skybox' || key === 'preset')) {
      const colour = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(word);
      const parts = word.toLowerCase().split(/[^a-z]+/);
      if (/\.\w+$|:\/\//.test(word)) found.add('the sky from a file');
      else if (word !== 'none' && !colour && !parts.some((part) => SKIES.includes(part))) {
        found.add(`the sky "${tidy(plain(word))}"`);
      }
    } else if ((key === 'material' || key === 'preset') && word) {
      if (named.has(word) || imported.has(word)) return;
      if (!MATERIALS.includes(word) && !TRUE_ALREADY.has(word)) found.add(`the material "${tidy(plain(word))}"`);
    }
  };

  /** What the block just opened says it is: its last `geometry:`, `mesh:` or `type:`, as the compiler reads it. */
  const saysItIs = () => {
    let depth = 0;
    let said = '';
    for (let i = at; i < tokens.length; i++) {
      if (isMark('{', i)) depth++;
      else if (isMark('}', i) && depth-- === 0) break;
      else if (depth === 0 && /^(?:geometry|mesh|type)$/.test(tokens.at(i)?.text ?? '') && isMark(':', i + 1)) said = tokens.at(i + 2)?.text ?? '';
    }
    return said;
  };

  /** An ability (`@name`, with its settings). Written before the {, that { is the thing's own. */
  const ability = (name: string, place: Place, before = false) => {
    const config = isMark('(') || (isMark('{') && !before) ? bracket() : [];
    if (name === 'material') {
      const end = at;
      at -= config.length - 1;
      if (config.length) inside('material');
      at = end;
    } else if (name === 'animated' && config.length > 2 && (place === 'object' || place === 'text')) return; // sceneFromCode.ts names one that cannot play
    else if (FALLING.has(name) && place === 'object') falling(name, config);
    else if (name === 'wind' && place === 'object') {
      config.forEach(({ kind, text }, i) => {
        const next = config.at(i + 1);
        if ((kind === 'word' || kind === 'text') && next?.kind === 'mark' && next.text === ':' && !WIND_SETTINGS.has(text)) missing(text, 'the setting');
      });
    }
    else if (ASKS_TO_REACT.has(name)) asksToReact.set(name, ASKS_TO_REACT.get(name)!);
    else if (!TRAITS.has(name) && !TRUE_ALREADY.has(name)) missing(name, 'the ability');
  };

  /**
   * Reads what is inside one block, up to and including its closing bracket. `reacts` where the
   * reader keeps what a click does: in an object or a template, not in the short form of a shape.
   */
  const inside = (place: Place, reacts = false) => {
    while (at < tokens.length) {
      if (isMark('}')) {
        at++;
        return;
      }
      const token = take();
      if (token.kind === 'trait') {
        ability(token.text, place);
        continue;
      }
      if (token.kind !== 'word' && token.kind !== 'text') continue;
      const moment = reacts ? (REACTIONS.get(token.text) ?? (goes && token.text === 'on_beat' ? 'beat' : undefined)) : undefined;
      if (moment) {
        const start = at;
        if (isMark(':')) at++;
        else if (isMark('(')) bracket();
        if (isMark('{')) {
          bracket();
          reactsTo.add(moment);
          continue;
        }
        at = start;
      }
      if (isMark(':')) {
        at++;
        const nested = (token.text === 'material' && 'material') || (token.text === 'fog' && place === 'environment' && 'fog');
        if (nested && isMark('{')) {
          at++;
          inside(nested);
        } else if (token.text === 'fog' && nested) {
          // `fog: true` gives no colour or distance, and the compiler makes no fog of it.
          value();
          missing('fog', 'the setting');
        } else checkSetting(place, token.text, value());
        continue;
      }
      if (token.text === 'import' && place === 'root' && isMark('{')) {
        // Its parts are in a file Studio was not given (lib/gatherParts.ts takes in the ones it was).
        for (const { kind, text } of bracket()) {
          if (kind !== 'word') continue;
          imported.add(text);
          found.add(`"${tidy(text)}" from another file`);
        }
        if (tokens.at(at)?.text === 'from') at += 2;
        continue;
      }
      // A block: its kind, its name and so on, up to its opening bracket.
      const kind = token.text;
      const header: Token[] = [];
      while (at < tokens.length && !isMark('{') && !isMark('}') && !tokens.at(at)?.line) {
        // What kind of surface a named material is, is said again by its settings.
        if (kind === 'material' && place === 'root' && tokens.at(at)?.kind === 'trait') at++;
        else if (tokens.at(at)?.kind === 'trait') ability(take().text, kind === 'object' || kind === 'template' || SHAPES.includes(kind) ? 'object' : 'root', true);
        else if (isMark('[') || isMark('(')) header.push(...bracket());
        else header.push(take());
      }
      const using = header.findIndex((t) => t.kind === 'word' && t.text === 'using');
      const from = using >= 0 ? header.at(using + 1)?.text : undefined;
      if (from !== undefined && !templates.has(from) && !imported.has(from)) found.add(`the template "${tidy(from)}" (there is none)`);
      if (!isMark('{')) {
        missing(kind, 'the word');
        continue;
      }
      at++;
      if (kind === 'composition' && ++scenes > 1) {
        found.add('the scenes after the first');
        at--;
        bracket();
      } else if (kind === 'composition' || kind === 'scene') inside('root');
      else if (kind === 'text' || (kind === 'object' && saysItIs() === 'text')) {
        // The window draws writing that stands on its own, not writing kept inside another thing.
        if (place === 'root' || place === 'group') inside('text', kind === 'object');
        else {
          missing('text', 'the word');
          at--;
          bracket();
        }
      } else if ((kind === 'object' || kind === 'template') && isLamp(saysItIs())) inside('light');
      else if (kind === 'object' || kind === 'template') inside('object', true);
      else if (kind === 'spatial_group' || kind === 'group') inside('group');
      // Core's RepeatBlock.ts: the things in it are read as if each were typed out.
      else if (kind === 'repeat' && header.length === 1 && header[0].kind === 'number') inside('repeat');
      else if (kind === 'environment') inside('environment');
      // sceneFromCode.ts names what is in it that cannot be followed.
      else if (place === 'root' && ((kind === 'controls' && !header.length) || (kind === 'way' && header[0]?.kind === 'text'))) {
        at--;
        bracket();
      } else if (watched && place === 'root' && kind === 'on_wrong') {
        at--;
        bracket();
      } else if (watched && place === 'root' && kind === 'sim_contract' && !header.length) {
        at--;
        // Only what must stay true is watched, not what comes before or after.
        for (const { kind: is, text } of bracket()) if (is === 'word' && (text === 'precondition' || text === 'receipt')) missing(text, 'the word');
      } else if (kind === 'portal' && place === 'root') inside('portal');
      else if (kind === 'camera' && place === 'root' && (!header[0] || header[0].text === 'perspective')) inside('camera');
      else if (kind === 'cut' && place === 'object') inside('cut');
      else if (kind === ANIMATION && header.length === 1 && (place === 'object' || place === 'text')) {
        at--;
        bracket();
      } else if (kind === 'state' && !header.length && (place === 'object' || place === 'text' || place === 'root')) {
        // What a click remembers. A click that cannot be followed is named by itself.
        at--;
        bracket();
      } else if (kind === 'material' && place === 'object') inside('material');
      else if (kind === 'material' && place === 'root' && header[0]?.kind === 'text') inside('own_material');
      else if (place === 'root' && (kind === 'light' || LIGHTS.some((name) => kind === `${name}_light`))) inside('light');
      else if (SHAPES.includes(kind)) {
        checkSetting('object', 'geometry', [{ kind: 'word', text: kind, line: false }]);
        inside('object', kind === 'orb');
      } else {
        missing(kind, 'the word');
        at--;
        bracket();
      }
    }
  };
  inside('root');
  if (lampsCast && !sceneCasts) missing('shadows', 'the setting');
  for (const [word, moment] of asksToReact) if (!reactsTo.has(moment)) missing(word, 'the ability');
  return [...found];
}

/** What is said of a reaction the window cannot follow. `name` is the AI's name for the thing. */
export function notFollowed(moment: string, name: string): string {
  const said = NOT_YET.get(moment === 'click' ? 'on_click' : 'on_hover');
  return `${said} the way ${tidy(name) ? `"${tidy(name)}"` : 'it'} asks`;
}

/** What is said of an animation that cannot play, or that nothing starts. `word` is its name. */
export function notPlayed(word: string, name: string): string {
  const it = tidy(name) ? `"${tidy(name)}"` : 'a thing';
  return tidy(word) && word !== '@animated' ? `the animation "${tidy(word)}" of ${it}` : `an animation of ${it}`;
}

/** What is said of a hollow thing the window draws solid. */
export function notHollow(name: string): string {
  return `the inside of ${tidy(name) ? `"${tidy(name)}"` : 'a hollow thing'}`;
}
/** What is said of teeth that are not drawn: too few, too many, or on what is not a gear. */
export function notToothed(name: string): string {
  return `the teeth of ${tidy(name) ? `"${tidy(name)}"` : 'a wheel'}`;
}
/** What is said of a cut that could not be made. */
export function notCut(name: string): string {
  return `a cut in ${tidy(name) ? `"${tidy(name)}"` : 'a thing'}`;
}
/** What is said of a change to a part that is not there. */
export function noSuchPart(name: string, template: string): string {
  return `the change to "${tidy(name)}" ("${tidy(template)}" has no such part)`;
}
/** What is said of a thing asked both to fall and to move by itself. */
export function notFalling(name: string): string {
  return `falling for ${tidy(name) ? `"${tidy(name)}"` : 'a thing'}, which has a movement of its own`;
}
/** What is said of something a `controls` block asks for (core's SceneControlWords.ts). */
export function notControlled(word: string): string {
  return `"${tidy(plain(word))}" in the controls`;
}
/** What the window can do of a Way (r3f-renderer's utils/ways.ts holds the same lists). */
export const WAY_VIEWS: readonly string[] = ['first_person', 'third_person', 'overview', 'inside', 'free'];
export const WAY_MOVES: readonly string[] = ['walk', 'run', 'jump', 'crouch', 'prone', 'fly', 'interact'];
type Way = { name: string; view: { kind: string; also: string[] }; moves: { name: string; label: string }[] };
/** What is said of the Ways of a world (core's SceneWays.ts): everything of them the window does not do yet. */
export function notInWays(ways: readonly Way[]): string[] {
  return ways.flatMap(({ name, view, moves }) => {
    const it = `"${tidy(name)}"`;
    return [
      ...[view.kind, ...view.also].filter((kind) => !WAY_VIEWS.includes(kind)).map((kind) => `the ${tidy(kind).replace('_', ' ')} view in the Way ${it}`),
      ...moves.flatMap((move) => (WAY_MOVES.includes(move.name) ? [] : move.name === 'swim' ? [`swimming in the Way ${it}`] : [`what "${tidy(move.label)}" does (it has its button)`])),
    ];
  });
}
/** What is said of a door to a world that is not there. */
export function nowhere(name: string): string {
  return `where ${tidy(name) ? `the door "${tidy(name)}"` : 'a door'} leads (there is no world of that name)`;
}
/** What is said of a view that could not be worked out. */
export function notAimed(target: unknown): string {
  return `looking at ${typeof target === 'string' && tidy(target) ? `"${tidy(target)}"` : 'something'} from the distance asked for`;
}

/** What is said of a place, turn or size that is not one the window can use (r3f-renderer's sceneForWindow.ts leaves it out). */
export function notNumbers(word: string, name: string): string {
  return `the ${word} of ${tidy(name) ? `"${tidy(name)}"` : 'something'} (it takes three numbers)`;
}

/** What is said of a place that could not be worked out. `props` are the thing's own words. */
export function notPlaced(word: string, name: string, props: { on_top_of?: unknown; next_to?: unknown }): string {
  const quoted = (said: unknown, unsaid: string) => (typeof said === 'string' && tidy(said) ? `"${tidy(said)}"` : unsaid);
  const it = quoted(name, 'something');
  if (word === 'position') return `the position of ${it} (next to sets it)`;
  if (word === 'on_top_of') return `putting ${it} on top of ${quoted(props.on_top_of, 'something')}`;
  const [beside] = Array.isArray(props.next_to) ? props.next_to : [props.next_to];
  return `putting ${it} next to ${quoted(beside, 'something')}`;
}

/** The most things named in one message; the rest are counted, never dropped. */
export const MAX_NAMED = 8;

/** The sentence the page adds, or nothing when all of it shows. */
export function notShownNote(missing: readonly string[]): string {
  // A whole sentence (hiddenBySize) is said on its own, first.
  const [said, list] = [missing.filter((one) => one.endsWith('.')), missing.filter((one) => !one.endsWith('.'))];
  const first = said.map((one) => ` ${one}`).join('');
  if (!list.length) return first;
  const rest = list.length - MAX_NAMED;
  return `${first} Studio can't show this yet: ${list.slice(0, MAX_NAMED).join('; ')}${rest > 0 ? `; and ${rest} more` : ''}.`;
}

/** What the house AI is told on top of its general guide, which teaches the whole language. */
export function studioGuide(): string {
  const shapes = SHAPES.filter((s) => !['orb', 'box', 'disc', 'gem', 'diamond', 'hull', 'metaball', 'blob', 'spline', 'membrane'].includes(s));
  return [
    "This scene is for Studio's 3D window, which draws only part of HoloScript. Use only:",
    `- shapes: ${shapes.join(', ')} (a plane with no rotation lies flat, so use one for ground)`,
    '- position, scale, rotation in degrees, color, roughness, metallic, opacity, emissive with emissiveIntensity, cast_shadows: true, @glowing, @transparent',
    '- a part, an object inside another, is placed from the middle of that one and keeps its own size. scale_parts: true on that one gives its parts its scale too',
    '- to put an object on or beside another, name it and leave position out; the place is worked out from their sizes:',
    '  on_top_of: "Table"',
    '  next_to: "Table"',
    '  next_to: ["Table", "left"]',
    '  The side is right unless you say left, right, front or behind. With both, on_top_of: "Table" and next_to: "Plate", it stands on the table by the plate. For two things on one table, add position: only its left/right and forward/back count, and they must be over the table. Give every object its own name.',
    '- text "Name" { text: "HELLO" position: [0, 2, 0] font_size: 0.5 color: "#222222" } for a sign',
    '- environment { skybox: "night" } (or sunset, dawn, overcast, day, studio), and in it fog: { color: "#cccccc", near: 5, far: 30 }',
    '- camera "perspective" { position: [0, 6, 8] look_at: [0, 1, 0] } only if asked where to look from',
    `- material: ${MATERIALS.join(', ')} (with @physics it decides the weight, how it bounces and how it slides, so leave mass, friction and restitution out unless asked; give color too)`,
    '- only if the request is about heat: temperature: 400 on an object, in degrees Celsius, and stays_at: true with it on what keeps its heat, such as a stove or a fire. Heat goes to what it touches and into the air, and above 500 a thing with a material glows by itself. Give those things a material, but not a flame: that keeps the colour you give it. In environment, temperature: 5 is the air, humidity: 80 is how damp it is in percent (50 if not said; say it if something is to dry: a puddle of material: "water" goes sooner in dry, warm or blown air, and ice melts sooner in damp air), and clock: 60 makes heat go 60 times faster than real life, only if asked. Ice at 0, gold and copper melt, get smaller and leave a pool; material: "water" boils away at 100 and steams. What lies on the rim of its pot and covers it is a lid: it keeps the water in and gets hot, and then steam comes out at its edge. Write clock: 60 if somebody wants to see it happen. Wood above 350 burns: it gets black, has flames, is used up, and heats what is in its flames or near it. One thick cold log goes out by itself, so put three close together. For a fire that lasts give it stays_at: true. Nothing else melts, boils or burns',
    '- only if asked for wind, a fan or a blow dryer: @wind(direction: [1, 0, 0], strength: 8, radius: 2, falloff: "linear") on the object that it comes out of. strength is metres a second: a breath 3, a fan 5, a blow dryer 20. radius is how many metres it goes. It goes straight on, as wide as that object, so put the object in line with what it blows at: at the middle it pushes that, at one side it also turns it round. It moves only what has @physics. With temperature: 100 stays_at: true on the object the air is hot, and melts ice sooner. It bends steam and flames, and does not blow a fire out',
    `- animate: ${MOTIONS.join(', ')}, with animSpeed`,
    `- lights: ${LIGHTS.join(', ')}`,
    '- @physics on an object that should fall when the scene opens and be pushed along when someone walks into it, or @physics(mass: 2, restitution: 0.7) where restitution is how much it bounces, 0 to 1. Only spheres roll; other shapes never tip over. Put something solid under it.',
    '- everything is solid without being told. physics: false on an object to go through it: use it for water, and for anything people should walk through',
    '- people can walk in the scene. Make it life size, 1 is one metre, with one large ground (a wide box or plane) under all of it. Put sloping sand under water so that people can wade',
    '- what people can do as they walk, once in a scene: way "Walk around" { icon: "walk" @body {} @view { kind: "first_person" } @moves { walk, run, jump, crouch, prone, fly, interact } }',
    '  Give the way a name of its own that says what people do there. Leave out the moves the scene has no use for. interact is using what can be clicked. Buttons, keys, hints and help are made from it, so never write instructions on a sign.',
    '- only if asked, how the controls look: controls { show: "shapes" until: "used" }',
    '  show is "icons" or "shapes". until is when their words go: "always", "used" (each once it has been done) or a number of seconds. For another shape: jump: { geometry: "star" color: "#ffd166" }',
    '- to move a thing another way, or change how it looks over time, inside that object:',
    '  animation "drift" { property: "position.x" from: -2 to: 2 duration: 4 loop: infinite }',
    '  property is position, rotation or scale (or one side of it, such as rotation.y), color, opacity, emissive or emissiveIntensity. from and to are places in the scene, not distances. duration is in seconds. With loop: infinite it goes there and back for ever. Without loop it waits until a click starts it:',
    '  animation "open" { property: "rotation.y" from: 0 to: 90 duration: 1 }',
    '- wheels that turn each other: geometry: "gear" teeth: 60 height: 0.002 drives: "Next wheel". Their speeds come from their teeth. What is written inside a wheel turns with it. A pendulum or a hammer has to let them go, so leave drives out unless you are shown a clock.',
    '- visible: false to hide a thing until something shows it',
    '- only if asked, what people are asked about before it is changed: ask_first: ["look", "size", "place"] on an object, or once in the scene for all of it, with any of those, or ask_first: "any". Removing things, and what is in or on them, is always asked about then',
    '- a door people walk through to another world: portal "ToForest" { position: [2, 1.2, -3] rotation: [0, 0, 0] destination: "Forest" label: "To the forest" }',
    '  The world behind it is a second composition "Forest" { ... } after the end of this one, with its own ground, sky and things, and a portal back whose destination is the name of the first composition. A door is 2.4 high, so on the ground its position is 1.2 up. People come out on its +z side. Only make another world when asked for one.',
    '- what a thing does when clicked or pointed at, inside that object:',
    '  on_click() { this.color = "#2255cc" }',
    '  on_click() { this.color = this.color == "#cc3333" ? "#2255cc" : "#cc3333" }',
    '  on_click() { Lamp.emissive = "#ffee88" }',
    '  on_click() { this.animate = this.animate == "spin" ? "none" : "spin" }',
    '  on_click() { animate "Door" { animation: "open" } }',
    '  state { on: false }  on_click() { state.on = !state.on  if (state.on) { this.scale = 1.3  Lamp.visible = true } else { this.scale = 1  Lamp.visible = false } }',
    '  on_hover_enter() { this.scale = 1.3 }',
    '  on_hover_exit() { this.scale = 1 }',
    '  In these, each line starts an animation, or sets one of color, scale, position, rotation, opacity, emissive, emissiveIntensity, animate, animSpeed or visible, on this or on another object by its name (one word, such as Lamp), to a plain value or to one of two with ? and :. state { } holds what the object remembers: words, numbers, true and false. A line can set one of these too, and if and else can ask about them. No functions, sums, counting or loops: one such line and none of it happens.',
    '- template, spatial_group and comments',
    'Do not use files, timelines, state machines or any other trait or block: nothing would show.',
    "If the request asks for something this list cannot do, leave it out and write one line inside the composition for it: // can't show: <what it was, in the visitor's words>",
  ].join('\n');
}

/** `"Chair", "Lamp" and 3 more`. */
function namesOf(ids: readonly string[]): string {
  const names = [...new Set(ids.map((id) => (tidy(id) ? `"${tidy(id)}"` : 'a thing without a name')))];
  const shown = names.slice(0, 3);
  const last = names.length > 3 ? `${names.length - 3} more` : shown.length > 1 ? shown.pop() : '';
  return shown.join(', ') + (last ? ` and ${last}` : '');
}
/** What is said of things that come from files (sceneFromCode.ts, withoutFiles). */
export function fromFiles(places: readonly string[], surfaces: readonly string[], sounds: readonly string[]): string[] {
  return [
    ...(places.length ? [`${namesOf(places)} from files (a wire box marks each place)`] : []),
    ...(surfaces.length ? [`the files ${namesOf(surfaces)} ${surfaces.length > 1 ? 'use' : 'uses'}`] : []),
    ...(sounds.length ? [`the sound of ${namesOf(sounds)}`] : []),
  ];
}

/** What is said of shapes whose size the window cannot use (sceneFromCode.ts, withBoxes), the ground first. */
export function hiddenBySize(things: readonly { id?: unknown; props?: object }[]): string {
  const name = ({ id }: { id?: unknown }) => (typeof id === 'string' ? id : '');
  const ground = things.find((thing) => /(?:^|[^A-Za-z])(?:ground|floor)|Ground|Floor/.test(name(thing))) ?? things.find(({ props }) => (props as { hsType?: unknown })?.hsType === 'plane');
  const names = namesOf([...things].sort((a, b) => Number(b === ground) - Number(a === ground)).map(name));
  const many = things.length > 1;
  return `${things.length} ${many ? 'things' : 'thing'} can't be seen, because Studio can't use ${many ? 'their sizes' : 'its size'}: ${names}. A wire box marks ${many ? 'each' : 'the'} place.`;
}
