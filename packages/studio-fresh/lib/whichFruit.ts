/**
 * whichFruit: `material: "fruit"` is no fruit anyone could hold it against, so Studio looks at what the thing
 * is called, and asks only when that does not say (docs/proposals/fruit.md). Asked once for all of them.
 */
import { plainLine } from './whatChanged';

/** The fruits Studio knows: each is a material of its own (whatStudioShows.ts). */
export const FRUITS = ['apple', 'strawberry', 'orange'];

type Found = { from: number; to: number; name: string; kind?: string; looks: string };
/** Notes and texts are stepped over, so that only what the scene does is read. */
const PIECES = /\/\/.*|\/\*[\s\S]*?\*\/|\bmaterial\s*:\s*(?:"fruit"|'fruit'|fruit\b(?!["'\w-]))|"(?:[^"\\\n]|\\.)*"|[{}]/g;

/** The one fruit a name speaks of: "RedApples" is an apple, "Pineapple" and "Apples and strawberries" are not. */
function kindIn(name: string): string | undefined {
  const words = name.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').toLowerCase().match(/\p{L}+/gu) ?? [];
  const kinds = FRUITS.filter((fruit) => words.some((word) => word === fruit || word === `${fruit}s` || word === fruit.replace(/y$/, 'ies')));
  return kinds.length === 1 ? kinds.at(0) : undefined;
}

/** What a thing looks most like: small and red is a strawberry, and orange an orange. The sizes are those of a big strawberry and a small apple. */
function looksLike(said: string): string {
  const [, size, across] = /\b(?:radius\s*:\s*([\d.]+)|(?:scale|size)\s*:\s*\[?\s*([\d.]+))/.exec(said) ?? [];
  const [red, green, blue] = (/\bcolor\s*:\s*"#([\da-f]{6})"/i.exec(said)?.at(1) ?? 'ff0000').match(/../g)!.map((two) => parseInt(two, 16));
  if (red > 1.35 * green && green > 0.4 * red && blue < 0.6 * green) return 'orange';
  return Number(size ?? Number(across) / 2) < 0.025 && red > 1.5 * Math.max(green, blue) ? 'strawberry' : 'apple';
}

/** Every thing said to be of fruit, and which one the names say: its own, or else that of what it is in. */
function fruitIn(code: string): Found[] {
  if (/\bmaterial\s+"fruit"\s*\{/.test(code)) return []; // the scene says itself what its fruit is like
  const found: Found[] = [];
  const inside: { names: string[]; from: number; own: Found[] }[] = [];
  let start = 0;
  for (const piece of code.matchAll(PIECES)) {
    const [text] = piece;
    if (text === '{') {
      const said = [...code.slice(start, piece.index).matchAll(/(\w+)\s+"([^"\n]+)"/g)].filter(([, word]) => word !== 'using').at(-1);
      const [, word, name] = said ?? [];
      // A template is known by what is made from it as well.
      const uses = word === 'template' ? [...code.matchAll(/"([^"\n]+)"\s+using\s+"([^"\n]+)"/g)].filter(([, , of]) => of === name).map(([, one]) => one) : [];
      inside.push({ names: name && word !== 'composition' ? [name, uses.join(' ')] : [], from: piece.index, own: [] });
    } else if (text === '}') {
      const { from, own } = inside.pop() ?? { from: 0, own: [] };
      for (const one of own) one.looks = looksLike(code.slice(from, piece.index));
    }
    else if (text.startsWith('material')) {
      const names = [...inside].reverse().flatMap(({ names }) => names).filter(Boolean);
      const to = piece.index + text.length;
      found.push({ from: to - text.replace(/^material\s*:\s*/, '').length, to, name: names.at(0) ?? '', kind: names.map(kindIn).find(Boolean), looks: 'apple' });
      inside.at(-1)?.own.push(found.at(-1)!);
    }
    if (text === '{' || text === '}') start = piece.index + 1;
  }
  return found;
}

/** With no kind given, what each looks most like. */
const put = (code: string, found: Found[], kind = '') => found.reduceRight((all, one) => `${all.slice(0, one.from)}"${one.kind ?? (kind || one.looks)}"${all.slice(one.to)}`, code);
const list = (all: string[]) => all.join(', ').replace(/, ([^,]*)$/, ' and $1');

/** "A variety of fruit" says it: whatever each looks like. */
const MIXED = /\b(?:variety|mix(?:ed|ture)?|assort(?:ed|ment)|selection|different|various|all kinds|all sorts)\b[^.!?]*\bfruits?\b|\bfruit (?:mix|salad)\b/i;
/** The scene with every fruit that its names tell, or the words it was made from. */
export const namedFruit = (code: string, words = ''): string => put(code, fruitIn(code).filter(({ kind }) => kind || MIXED.test(words)));
/** The scene with all the fruit left being this one, or what each looks like. */
export const allFruit = (code: string, kind: string): string => put(code, fruitIn(code), kind);

/** What to ask about the fruit no name tells. Nothing when there is none. */
export function whichFruit(code: string): { say: string; offers: { id: number; label: string; kind: string }[] } {
  const left = fruitIn(code).filter(({ kind }) => !kind);
  const names = [...new Set(left.map(({ name }) => (name ? `“${plainLine(name, 40)}”` : 'one with no name')))];
  if (!names.length) return { say: '', offers: [] };
  const who = names.length > 3 ? [...names.slice(0, 3), `${names.length - 3} more`] : names;
  return {
    say: ` Which fruit ${names.length > 1 ? 'are' : 'is'} ${list(who)}? Studio knows ${list(FRUITS)}.`,
    offers: [...FRUITS, ...(left.length > 1 ? [''] : [])].map((kind, id) => ({ id, kind, label: kind ? kind[0].toUpperCase() + kind.slice(1) : 'Studio picks' })),
  };
}
