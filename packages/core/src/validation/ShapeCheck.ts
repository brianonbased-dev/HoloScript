/**
 * HS1020, the shape check (a warning): `geometry: "spear"` names no shape anything here draws. It used
 * to pass every check and be drawn as something else: a ball by one target, a box by another.
 *
 * Known = any word some target draws, exactly as written: the window's own (r3f-renderer materialUtils
 * getGeometry, held to it by shape-names.test.ts), the shared geometry registry's, and the parser's
 * shape words. That a word is known does not say every target draws it.
 *
 * Only a warning, as an unknown trait is (strict/ERROR_CONTRACT.md): many scenes name a shape they hope
 * for ("humanoid"), and they still open. A name with a `/` or a `.` is a file, and `mesh:` may name a part
 * of a loaded model, so a `mesh:` is reported only when it is nearly a shape's name.
 */
import { REGISTERED_SHAPES } from '../compiler/render-modules/geometry-registry';
import { PRIMITIVE_SHAPES } from '../parser/composition/tokens';

export const UNKNOWN_SHAPE_CODE = 'HS1020' as const;

/** The window's shapes, the everyday ones first: these are what a hint offers. */
export const WINDOW_SHAPES = [
  'box', 'cube', 'sphere', 'cylinder', 'cone', 'plane', 'capsule', 'torus', 'ring', 'pyramid', 'circle', 'disc',
  'tube', 'orb', 'star', 'heart', 'gear', 'crystal', 'gem', 'diamond', 'lightning', 'lilypad',
  'tetrahedron', 'octahedron', 'dodecahedron', 'icosahedron', 'hull', 'metaball', 'blob', 'spline', 'membrane',
] as const;

/** Words that are not a shape but have a drawing of their own, and one the engine's own window draws. */
const OTHERS = [
  'light', 'sparkles', 'portal', 'audio', 'gaussian_splat', 'dna', 'volumetric_video', 'object', 'none', 'torusknot',
];

const KNOWN: ReadonlySet<string> = new Set([...WINDOW_SHAPES, ...REGISTERED_SHAPES, ...PRIMITIVE_SHAPES, ...OTHERS]);

export const isKnownShape = (word: string): boolean => KNOWN.has(word);

const fold = (word: string) => word.toLowerCase().replace(/[\s_-]/g, '');

/** How many letters must be put in, taken out or changed to make `a` into `b`. */
function lettersApart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** The shapes `word` may have been meant to be, nearest first, at most three. A shared start counts for much. */
export function nearShapes(word: string): string[] {
  const said = fold(word);
  if (!said || said.length > 40) return [];
  return WINDOW_SHAPES.flatMap((shape) => {
    const apart = lettersApart(said, shape);
    const alike = said[0] !== shape[0] ? 0 : said[1] !== shape[1] ? 1 : 2;
    const near = apart <= (said.length < 5 ? 1 : 3) && apart - alike <= 1;
    return near ? [{ shape, far: apart - alike }] : [];
  })
    .sort((a, b) => a.far - b.far)
    .slice(0, 3)
    .map(({ shape }) => shape);
}

export interface UnknownShapeFinding {
  message: string;
  hint: string;
  line: number;
  column: number;
}

/** Where `key: "word"` is written, at or after the thing that says it, or else where that thing starts. */
function whereSaid(source: string, key: string, word: string, start?: { line?: number; column?: number }) {
  const lines = source.split(/\r\n|\n|\r/);
  const written = new RegExp(`(^|[^\\w])${key}\\s*:\\s*["']?${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`);
  for (let at = Math.max(0, (start?.line ?? 1) - 1); at < lines.length; at++) {
    const found = written.exec(lines[at].replace(/\/\/.*$/, ''));
    if (found) return { line: at + 1, column: found.index + found[1].length + 1 };
  }
  return { line: start?.line ?? 1, column: start?.column ?? 1 };
}

/** Every shape in `ast` that nothing draws, in the order the things that say them are written. */
export function checkShapes(ast: unknown, source: string): UnknownShapeFinding[] {
  const found: UnknownShapeFinding[] = [];
  const seen = new WeakSet<object>();
  type Start = { line?: number; column?: number };
  const look = (key: unknown, word: unknown, start?: Start) => {
    if ((key !== 'geometry' && key !== 'mesh') || typeof word !== 'string') return;
    if (!word.trim() || /[/.\\:$]/.test(word) || isKnownShape(word)) return;
    const near = nearShapes(word);
    if (key === 'mesh' && (!near.length || /[A-Z]/.test(word))) return;
    const offered = near.map((one) => `"${one}"`).join(' or ');
    found.push({
      message: `There is no shape called "${word}", so something else is drawn in its place (HS1020).`,
      hint: offered
        ? `Did you mean ${offered}?`
        : `Shapes to choose from: ${WINDOW_SHAPES.slice(0, 12).join(', ')}.`,
      ...whereSaid(source, key, word, start),
    });
  };
  const walk = (node: unknown, start?: Start) => {
    if (!node || typeof node !== 'object' || node instanceof Map || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) return node.forEach((one) => walk(one, start));
    const n = node as Record<string, unknown> & { loc?: { start?: Start } };
    const from = n.loc?.start ?? start;
    const held = n.properties;
    // `.hsplus` keeps an object's properties in one record.
    const said: [unknown, unknown][] = Array.isArray(held)
      ? held.map((one) => [one?.key, one?.value])
      : (n.type === 'orb' || n.type === 'object') && held && typeof held === 'object'
        ? Object.entries(held)
        : [];
    // What loads a model is drawn as that model, whatever shape it says.
    if (!said.some(([key]) => key === 'model' || key === 'src' || key === 'source'))
      for (const [key, word] of said) look(key, word, from);
    for (const [key, value] of Object.entries(n)) if (key !== 'traits' && key !== 'directives') walk(value, from);
  };
  walk(ast);
  return found;
}
