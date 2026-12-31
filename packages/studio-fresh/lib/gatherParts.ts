/**
 * gatherParts: makes one scene out of a scene and the files its parts come from.
 *
 * Studio never opens a file, so a scene that says `import { Lid } from "./lids.holo"` can only be
 * shown whole when that file's text is pasted after it. The first composition is the scene. From
 * the ones after it come only the templates and materials it imports by name, and what those need.
 * What the other files show by themselves is left behind, unless a door in the scene leads there:
 * then it is another world of this one (worlds.ts).
 *
 * A name that is not there, or that two files give a different meaning, is not guessed at: its
 * import stays in the text, and the page names it (whatStudioShows.ts). Text this cannot follow is
 * given back as it was, for the reader to refuse.
 */

interface Part {
  name: string;
  text: string;
}
interface Import {
  start: number;
  end: number;
  names: string[];
  from: string;
}
export interface Composition {
  name: string;
  /** Just after its opening bracket, and just after its closing one. */
  open: number;
  end: number;
  parts: Part[];
}

/** Notes, quoted text, brackets and words: enough to know what is inside what. */
const PIECE = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[{}]|[A-Za-z_$][\w$]*/g;
const IMPORT = /import\s*\{([^{}]*)\}\s*from\s*("[^"\n]*"|'[^'\n]*')[ \t]*;?/y;
const isNote = (piece: string) => piece.startsWith('//') || piece.startsWith('/*');
const isQuoted = (piece: string) => piece.startsWith('"') || piece.startsWith("'");

export function outline(text: string): { imports: Import[]; compositions: Composition[] } | null {
  const imports: Import[] = [];
  const compositions: Composition[] = [];
  let depth = 0;
  let skipTo = 0;
  let now: Composition | undefined;
  let part: { name: string; start: number } | undefined;
  // The words since the last bracket or statement, to tell what a { opens.
  let said: { piece: string; start: number }[] = [];
  for (const match of text.matchAll(PIECE)) {
    const [piece] = match;
    const start = match.index;
    if (start < skipTo || isNote(piece)) continue;
    if (piece === '{') {
      const [kind] = said;
      if (depth === 0) {
        if (kind?.piece !== 'composition') return null;
        const called = said.at(1)?.piece ?? '';
        now = { name: isQuoted(called) ? called.slice(1, -1) : called, open: start + 1, end: 0, parts: [] };
      }
      const words = said.map((one) => one.piece);
      const from = Math.max(words.lastIndexOf('template'), words.lastIndexOf('material'));
      const named = from >= 0 ? said.at(from + 1)?.piece : undefined;
      if (depth === 1 && named && isQuoted(named)) part = { name: named.slice(1, -1), start: said.at(from)!.start };
      depth++;
      said = [];
    } else if (piece === '}') {
      if (--depth < 0) return null;
      if (depth === 1 && part && now) {
        now.parts.push({ name: part.name, text: text.slice(part.start, start + 1) });
        part = undefined;
      }
      if (depth === 0 && now) {
        now.end = start + 1;
        compositions.push(now);
        now = undefined;
      }
      said = [];
    } else if (depth === 0 && piece === 'import') {
      IMPORT.lastIndex = start;
      const found = IMPORT.exec(text);
      if (!found) return null;
      const names = found[1].split(',').map((name) => name.trim()).filter(Boolean);
      if (!names.every((name) => /^[\w$]+$/.test(name))) return null;
      imports.push({ start, end: start + found[0].length, names, from: found[2] });
      skipTo = start + found[0].length;
      said = [];
    } else said.push({ piece, start });
  }
  return depth === 0 ? { imports, compositions } : null;
}

/** Does anything in this text say `destination: "name"`? */
function leadsTo(text: string, name: string): boolean {
  const said = [...text.matchAll(PIECE)].map(([piece]) => piece).filter((piece) => !isNote(piece));
  return said.some((piece, i) => said.at(i - 1) === 'destination' && isQuoted(piece) && sameName(piece.slice(1, -1), name));
}
/** Names of worlds are the same however they are capitalised (r3f-renderer's doors.ts holds the same rule). */
export function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** The scene with its parts put in it, or the text as it was when there is nothing to gather. */
export function gatherParts(text: string): string {
  // A scene with a file of actions is joined to it where it is read (core's SceneFiles.ts).
  if (/^\/\/ *[\w./-]+\.hsplus\b/m.test(text)) return text;
  const read = outline(text);
  const scene = read?.compositions.at(0);
  if (!read || !scene || read.compositions.length < 2) return text;
  const imports = read.imports.filter(({ start }) => start < scene.open);
  if (!imports.length) return text;

  // What each name means in the files after the scene; null when they do not agree.
  const meaning = new Map<string, string | null>();
  for (const { name, text: said } of read.compositions.slice(1).flatMap(({ parts }) => parts)) {
    meaning.set(name, meaning.has(name) && meaning.get(name) !== said ? null : said);
  }
  const own = new Set(scene.parts.map(({ name }) => name));
  const taken = new Map<string, string>();
  const take = (name: string) => {
    const said = own.has(name) || taken.has(name) ? null : meaning.get(name);
    if (!said) return;
    taken.set(name, said);
    for (const [piece] of said.matchAll(PIECE)) if (isQuoted(piece)) take(piece.slice(1, -1));
  };
  for (const { names } of imports) names.forEach(take);

  let head = '';
  let at = 0;
  for (const { start, end, names, from } of imports) {
    const left = names.filter((name) => !taken.has(name) && !own.has(name));
    head += text.slice(at, start);
    at = end;
    if (left.length) head += `import { ${left.join(', ')} } from ${from}`;
    else if (text.startsWith('\n', at)) at++;
  }
  head += text.slice(at, scene.open);
  const parts = [...taken.values()].map((said) => `\n  ${said}`).join('');
  const behindDoors = read.compositions.slice(1).filter(({ name }) => name && leadsTo(text, name));
  const worlds = behindDoors.map(({ name, open, end }) => `\ncomposition "${name}" {${text.slice(open, end)}\n`);
  return `${head}${parts}${text.slice(scene.open, scene.end)}\n${worlds.join('')}`;
}
