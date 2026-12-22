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
 * a word, move it here from NOT_YET and the page stops apologising for it.
 */

/** Shapes the renderer has its own drawing for (r3f-renderer materialUtils getGeometry). Anything else draws a box. */
export const SHAPES = [
  'cube', 'box', 'sphere', 'orb', 'cylinder', 'pyramid', 'cone', 'torus', 'ring', 'capsule',
  'circle', 'disc', 'lilypad', 'plane', 'hull', 'metaball', 'blob', 'spline', 'membrane',
];
/** Core's SceneMotion.ts. */
export const MOTIONS = ['bounce', 'spin', 'sway'];
/** The light words the renderer has lights for. */
export const LIGHTS = ['directional', 'point', 'spot', 'hemisphere', 'ambient', 'area'];
/**
 * Core's MATERIAL_PRESETS that change the picture (each seen in a browser, 2026-12-22). Wood and
 * rubber do not: the shape looks the same as without them. The metals come out nearly black, and
 * what stands behind glass does too.
 */
export const MATERIALS = [
  'plastic', 'fabric', 'leather', 'stone', 'marble', 'cotton',
];
/** Traits with a look the window draws. Every other trait only tints the shape, or does nothing. */
const TRAITS = new Set(['glowing', 'emissive', 'transparent', 'motion_reduced']);
/** Asks for what the window does anyway: nothing moves by itself, and a plain surface is matte. */
const TRUE_ALREADY = new Set(['static', 'matte']);
/** Notes for people, not for the window. */
const NOTES = new Set(['name', 'id', 'title', 'description', 'version', 'author', 'comment', 'tags']);

const SURFACE = [
  'color', 'baseColor', 'base_color', 'roughness', 'metalness', 'metallic', 'opacity', 'transparent',
  'emissive', 'emissiveIntensity', 'emissive_intensity', 'transmission', 'thickness', 'ior',
  'clearcoat', 'clearcoatRoughness', 'wireframe',
];
const PLACE = ['position', 'rotation', 'scale'];
const MOTION = ['animate', 'animSpeed', 'animAmplitude'];
const SIZE = ['size', 'radius', 'height', 'width', 'radiusTop', 'radiusBottom', 'radialSegments'];
const PROCEDURAL = ['blobs', 'resolution', 'threshold', 'points', 'radii', 'anchors', 'subdivisions', 'bulge'];
const LIGHT = [
  'type', 'light_type', 'color', 'intensity', 'position', 'distance', 'decay', 'angle', 'penumbra',
  'ground_color', 'groundColor', 'width', 'height',
];

type Place = 'root' | 'object' | 'group' | 'light' | 'material' | 'environment';
/** The settings each kind of block may hold. */
const SETTINGS: ReadonlyMap<Place, ReadonlySet<string>> = new Map<Place, ReadonlySet<string>>([
  ['root', new Set<string>()],
  ['object', new Set(['geometry', 'mesh', 'material', ...PLACE, ...SURFACE, ...MOTION, ...SIZE, ...PROCEDURAL])],
  ['group', new Set([...PLACE, ...MOTION])],
  ['light', new Set(LIGHT)],
  ['material', new Set(['preset', ...SURFACE])],
  ['environment', new Set(['ambient_light'])],
]);

/** Plain words for what is not there yet. A word missing here is reported by its own name. */
const NOT_YET = new Map<string, string>(
  (
    [
      ['reacting to a click', 'clickable pointable on_click onclick on_tap on_press on_pointer_down click tap'],
      ['reacting when pointed at', 'hoverable on_hover on_hover_enter on_hover_exit onhover on_pointer_enter'],
      ['picking things up', 'grabbable on_grab ongrab on_release draggable'],
      ['throwing things', 'throwable on_throw'],
      ['resizing by hand', 'scalable'],
      ['falling and bumping into things', 'physics collidable rigid rigidbody rigid_body gravity kinematic soft_body mass collider on_collision friction restitution'],
      ['reacting to what happens', 'logic trigger behavior on_event on_enter on_exit reactive'],
      ['changing from one state to another', 'state states state_machine statemachine'],
      ['changes over time', 'timeline transition transitions keyframes'],
      ['moving along a path', 'animation path follow orbit patrol movement_path waypoints'],
      ['this kind of movement', 'animated'],
      ['rain, smoke, sparks and other particles', 'particle particles particle_system particle_emitter sparkles emitter gpu_particle'],
      ['rain', 'rain'],
      ['snow', 'snow'],
      ['weather', 'weather'],
      ['clouds', 'clouds volumetric_clouds'],
      ['wind', 'wind'],
      ['time of day', 'time_of_day'],
      ['fog', 'fog volumetric_fog'],
      ['the sky', 'skybox sky preset background'],
      ['shadows', 'shadow shadows cast_shadow cast_shadows castshadow receive_shadow receive_shadows receiveshadow'],
      ['reflections', 'reflective mirror reflection'],
      ['screen effects like bloom', 'effects post_processing post_fx bloom vignette'],
      ['signs and writing', 'text label billboard font_size fontsize'],
      ['buttons and menus', 'ui button panel'],
      ['sound', 'audio sound spatial_audio ambient_audio music'],
      ['where you look from', 'camera'],
      ['pictures and models from files', 'model src source texture image video'],
      ['hiding things', 'visible'],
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

const METALS = new Set(['metal', 'chrome', 'gold', 'copper', 'silver', 'steel', 'iron', 'brass', 'bronze']);
const SAY_METAL = 'shiny metal (it comes out nearly black)';
const SAY_GLASS = 'clear glass (what is behind it comes out dark)';
const SAY_PLANE = 'flat ground (it stands up like a wall)';
const SAY_CONE = 'a round cone (it comes out with four flat sides)';
const SAY_ANGLE = 'turning things by degrees (they end up at the wrong angle)';
/** More than a full turn in radians, which is what the window reads, is somebody writing degrees. */
const FULL_TURN = 6.3;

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

/** What a scene's text asks for that the window will not show. Empty when it shows all of it. */
export function notShown(code: string): string[] {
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
  let at = 0;
  const take = () => tokens.at(at++)!;

  const missing = (word: string, kind: string) => {
    const said = NOT_YET.get(word.toLowerCase()) ?? NOT_YET.get(plain(word).replace(/ /g, '_'));
    found.add(said ?? `${kind} "${tidy(plain(word))}"`);
  };
  const isMark = (text: string, i = at) => tokens.at(i)?.kind === 'mark' && tokens.at(i)?.text === text;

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
      else at++;
      if (isMark('(')) bracket();
      const next = tokens.at(at);
      if (!next || next.kind !== 'mark' || !'.+-*/?:<>=!&|'.includes(next.text)) break;
      at++;
    }
    return tokens.slice(start, at);
  };

  const checkSetting = (place: Place, key: string, tokensOfValue: Token[], quiet: (word: string) => boolean) => {
    const first = tokensOfValue[0];
    const word = first && (first.kind === 'text' || first.kind === 'word') ? first.text.trim() : '';
    if ((key === 'geometry' || key === 'mesh') && place === 'object') {
      const shape = word.toLowerCase();
      if (shape === 'text') found.add('signs and writing');
      else if (shape === 'plane') found.add(SAY_PLANE);
      else if (shape === 'cone' && !quiet('radialSegments')) found.add(SAY_CONE);
      else if (!SHAPES.includes(word)) found.add(`${a(tidy(plain(word)) || 'shape')} (it comes out as a box)`);
      return;
    }
    if (key === 'type' && (place === 'object' || place === 'light')) {
      if (word === 'text') found.add('signs and writing');
      else if (!LIGHTS.includes(word)) missing(word || key, 'the kind');
      return;
    }
    if (NOTES.has(key)) return;
    if (!SETTINGS.get(place)?.has(key)) {
      missing(key, 'the setting');
      return;
    }
    if (key === 'animate' && !MOTIONS.includes(word.toLowerCase())) {
      found.add(`the movement "${tidy(plain(word))}"`);
    } else if (key === 'metallic' || key === 'metalness') {
      if (Number(first?.text) >= 0.5) found.add(SAY_METAL);
    } else if (key === 'transmission') {
      if (Number(first?.text) > 0) found.add(SAY_GLASS);
    } else if (key === 'rotation') {
      if (tokensOfValue.some((t) => t.kind === 'number' && Math.abs(Number(t.text)) > FULL_TURN)) found.add(SAY_ANGLE);
    } else if ((key === 'material' || key === 'preset') && word) {
      if (METALS.has(word)) found.add(SAY_METAL);
      else if (word === 'glass') found.add(SAY_GLASS);
      else if (!MATERIALS.includes(word) && !TRUE_ALREADY.has(word)) found.add(`the material "${tidy(plain(word))}"`);
    }
  };

  /** Reads what is inside one block, up to and including its closing bracket. */
  const inside = (place: Place) => {
    const start = at;
    /** Is this setting written in this same block? */
    const has = (key: string) => {
      let depth = 0;
      for (let i = start; i < tokens.length; i++) {
        if (isMark('{', i)) depth++;
        else if (isMark('}', i) && depth-- === 0) return false;
        else if (depth === 0 && tokens.at(i)?.text === key && isMark(':', i + 1)) return true;
      }
      return false;
    };
    while (at < tokens.length) {
      if (isMark('}')) {
        at++;
        return;
      }
      const token = take();
      if (token.kind === 'trait') {
        const config = isMark('(') || isMark('{') ? bracket() : [];
        if (token.text === 'material') {
          const end = at;
          at -= config.length - 1;
          if (config.length) inside('material');
          at = end;
        } else if (!TRAITS.has(token.text) && !TRUE_ALREADY.has(token.text)) missing(token.text, 'the ability');
        continue;
      }
      if (token.kind !== 'word' && token.kind !== 'text') continue;
      if (isMark(':')) {
        at++;
        if (token.text === 'material' && isMark('{')) {
          at++;
          inside('material');
        } else checkSetting(place, token.text, value(), has);
        continue;
      }
      // A block: its kind, its name and so on, up to its opening bracket.
      const kind = token.text;
      const header: Token[] = [];
      while (at < tokens.length && !isMark('{') && !isMark('}') && !tokens.at(at)?.line) {
        if (isMark('[') || isMark('(')) header.push(...bracket());
        else header.push(take());
      }
      const using = header.findIndex((t) => t.kind === 'word' && t.text === 'using');
      const from = using >= 0 ? header.at(using + 1)?.text : undefined;
      if (from !== undefined && !templates.has(from)) found.add(`the template "${tidy(from)}" (there is none)`);
      if (!isMark('{')) {
        missing(kind, 'the word');
        continue;
      }
      at++;
      if (kind === 'composition' || kind === 'scene') inside('root');
      else if (kind === 'object' || kind === 'template') inside('object');
      else if (kind === 'spatial_group' || kind === 'group') inside('group');
      else if (kind === 'environment') inside('environment');
      else if (kind === 'material' && place === 'object') inside('material');
      else if (place === 'root' && (kind === 'light' || LIGHTS.some((name) => kind === `${name}_light`))) inside('light');
      else if (SHAPES.includes(kind)) {
        checkSetting('object', 'geometry', [{ kind: 'word', text: kind, line: false }], has);
        inside('object');
      } else {
        missing(kind, 'the word');
        at--;
        bracket();
      }
    }
  };
  inside('root');
  return [...found];
}

/** The most things named in one message; the rest are counted, never dropped. */
export const MAX_NAMED = 8;

/** The sentence the page adds, or nothing when all of it shows. */
export function notShownNote(missing: readonly string[]): string {
  if (!missing.length) return '';
  const rest = missing.length - MAX_NAMED;
  return ` Studio can't show this yet: ${missing.slice(0, MAX_NAMED).join('; ')}${rest > 0 ? `; and ${rest} more` : ''}.`;
}

/** What the house AI is told on top of its general guide, which teaches the whole language. */
export function studioGuide(): string {
  const shapes = SHAPES.filter((s) => !['orb', 'box', 'plane', 'disc', 'hull', 'metaball', 'blob', 'spline', 'membrane'].includes(s));
  return [
    "This scene is for Studio's 3D window, which draws only part of HoloScript. Use only:",
    `- shapes: ${shapes.join(', ')} (for ground, use a wide, thin cube)`,
    '- position, scale, color, roughness, opacity, emissive with emissiveIntensity, @glowing, @transparent',
    `- material: ${MATERIALS.join(', ')}`,
    `- animate: ${MOTIONS.join(', ')}, with animSpeed`,
    `- lights: ${LIGHTS.join(', ')}`,
    '- template, spatial_group and comments',
    'Do not use files, skybox, fog, physics, clicks, text, cameras, timelines, states or any other trait or block: nothing would show.',
    "If the request asks for something this list cannot do, leave it out and write one line inside the composition for it: // can't show: <what it was, in the visitor's words>",
  ].join('\n');
}
