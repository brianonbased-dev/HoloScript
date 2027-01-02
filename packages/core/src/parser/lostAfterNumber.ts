/**
 * What stands after a number and would be lost: `5kg`, `5 ± 0.1`, `4..6`, `0xFF`.
 *
 * The readers of `.holo`, `.hs` and `.hsplus` all ask here, so that they name the same things.
 * Each decides where a number is a value. In a step `5 % 2` and in a loop `0..n` have a meaning.
 */
import type { Token, TokenType } from './composition/tokens';

/** Letters that stand for a unit when a space parts them from the number: `5 kg`. Other words there are read as before. */
const UNITS =
  'kg|g|mg|lb|lbs|oz|km|m|cm|mm|nm|um|ft|in|inch|inches|mi|s|ms|us|ns|sec|secs|second|seconds|min|mins|minute|minutes|h|hr|hrs|hour|hours|day|days|' +
  'meter|meters|metre|metres|Hz|hz|kHz|MHz|GHz|N|kN|Pa|kPa|MPa|GPa|bar|psi|J|kJ|W|kW|V|mV|A|mA|K|C|F|deg|degree|degrees|rad|rpm|fps|mph|kph|px|em|rem|pt|dB|db|lux|lm|KB|MB|GB|TB|percent';

/** A letter of a word, or a sign no word of the language has: `°`, `±`, `µ`. */
const LETTER = '(?:[\\w$~]|[^\\x00-\\x7f\\s])';

/** What can stand after a number and would be lost. The first that fits is the one that is named. */
const AFTER_A_NUMBER: { what: RegExp; suggestion: (number: string, after: string) => string }[] = [
  {
    // 5 ± 0.1, 5 +/- 0.1
    what: /[ \t]*(?:±|\+\/-)[ \t]*[\w.]*/y,
    suggestion: (number) => `Write ${number}, and give how far it can be off a name of its own.`,
  },
  {
    // 4..6, 4...6
    what: /[ \t]*(?:\.\.(?!\.)=?|\.\.\.(?=[ \t]*-?\d))[ \t]*-?[\w.]*/y,
    suggestion: () => 'Write one number, or give the lowest and the highest a name each.',
  },
  {
    // 0xFF. The number read so far is its 0.
    what: /[xXbBoO][0-9a-fA-F]+(?!\w)/y,
    suggestion: (number, after) =>
      number === '0' && Number.isFinite(Number(number + after))
        ? `Write it as ${Number(number + after)}.`
        : 'Write it as a plain number.',
  },
  {
    // 86_400_000
    what: /(?:_\d+)+(?!\w)/y,
    suggestion: (number, after) => `Write ${number}${after.replace(/_/g, '')}.`,
  },
  {
    // 2^19
    what: /[ \t]*\^[ \t]*-?[\w.]*/y,
    suggestion: () => 'Write the number it comes to.',
  },
  {
    // 50%, but not the remainder in 5 % 2
    what: /[ \t]*%(?=[ \t]*(?:$|[\r\n,;)\]}]|\/[/*])|[ \t]+\w+[ \t]*:)/y,
    suggestion: (number) => `Write ${number}, or ${Number(number) / 100} if a whole is 1.`,
  },
  {
    // 5kg, 9.8m/s^2, 195°F
    what: new RegExp(`${LETTER}+(?:[/^*]-?${LETTER}+)*`, 'y'),
    suggestion: (number) =>
      `Write ${number}. A unit can go in the name, as in mass_kg, or in a comment.`,
  },
  {
    // 5 kg, 195 °F
    what: new RegExp(
      `[ \\t]+(?:[^\\x00-\\x7f\\s]${LETTER}*|(?:${UNITS})(?!${LETTER}|[ \\t]*[:=({.\\["']))(?:[/^*]-?${LETTER}+)*`,
      'y'
    ),
    suggestion: (number) =>
      `Write ${number}. A unit can go in the name, as in mass_kg, or in a comment.`,
  },
];

export interface LostAfterNumber {
  /** The text that would be lost, with the spaces before it. */
  after: string;
  message: string;
  suggestion: string;
}

/** Texts, comments, and words that hold digits (`a1`, `#00e5ff`), which are passed over, or a number. */
const NUMBER_OR_NOT =
  /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[^]*?\*\/|[#@]?[A-Za-z_]\w*|[#@]\w+|(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;

/**
 * The number that a reader stopped at `stop` for: it took the lost `kg` of `5kg` for the name of the
 * next setting, and stopped at what comes after it. A range and a power are not lost to that reader.
 */
export function numberBehind(
  source: string,
  stop: number
): (LostAfterNumber & { at: number }) | undefined {
  for (const { 0: all, 1: number, index } of source.matchAll(NUMBER_OR_NOT)) {
    if (index > stop) return undefined;
    const end = index + all.length;
    const lost = number && lostAfter(source, end, number);
    if (!lost || /^\s*(?:\.\.|\^)/.test(lost.after)) continue;
    const between = source.slice(end + lost.after.length, stop);
    // After `50%` it takes the next name for the other side of a remainder.
    if (
      /^(?:\s|\/\/[^\n]*\n)*$/.test(between) ||
      (/%$/.test(lost.after) && /^\s*\w+\s*$/.test(between))
    )
      return { ...lost, at: index };
  }
  return undefined;
}

/** What would be lost of `source` at `at`, right after `number`. */
export function lostAfter(source: string, at: number, number: string): LostAfterNumber | undefined {
  if (!Number.isFinite(Number(number)))
    return {
      after: '',
      message: `${number} is too large a number`,
      suggestion: 'The largest is about 1.8e308.',
    };
  for (const { what, suggestion } of AFTER_A_NUMBER) {
    what.lastIndex = at;
    const after = what.exec(source)?.[0];
    if (after)
      return {
        after,
        message: `"${number}${after}" is not a number: "${after.trim()}" would be lost`,
        suggestion: suggestion(number, after),
      };
  }
  return undefined;
}

/**
 * What may stand after a number on its line, when a scene is read with amounts on.
 *
 * Only the end of the line, a comment, a comma or a semicolon, a closing bracket, or the start of the
 * next member. Whatever else stands there was meant to say something about the number (`5 stone`,
 * `5 + 2`, `520 (lb)`), and is refused rather than dropped.
 *
 * Only what truly starts a member counts: `name:`, a block that opens its bracket, or a trait. The
 * readers of a few blocks know more members than that, so each says where the number stands.
 */

export type NumberPlace =
  /** Any `{ }` of settings that has no more members than the common ones. */
  | 'group'
  /** A thing, where `stone physics { }` would be a flag and then a block. */
  | 'thing'
  /** `( )` of a trait. A comma parts its values, so a second number after one is right. */
  | 'args'
  | 'list'
  | 'composition'
  | 'steps'
  | 'machine'
  /** `idle -> run over 0.2 easing spring` */
  | 'arrow'
  | 'graph'
  | 'block'
  | 'panel'
  | 'chunk';

/** The reader, as far as this needs it. */
export interface TokenReader {
  tokens: Token[];
  traitNameLength(index: number): number;
  indexAfterBalancedTokens(start: number, open: TokenType, close: TokenType): number;
}

const ENDS = new Set<TokenType>([
  'NEWLINE',
  'COMMA',
  'SEMICOLON',
  'RBRACE',
  'RBRACKET',
  'RPAREN',
  'EOF',
]);
const NOT_WORDS = new Set<TokenType>(['STRING', 'BOOLEAN', 'NULL']);
const STEPS = new Set<TokenType>([
  'IF',
  'FOR',
  'WHILE',
  'LET',
  'VAR',
  'CONST',
  'RETURN',
  'EMIT',
  'AWAIT',
  'ON_ERROR',
  'ANIMATE',
]);
const AFTER_A_NAME_IN_A_STEP = new Set<TokenType>([
  'LPAREN',
  'EQUALS',
  'DOT',
  'PLUS_EQUALS',
  'MINUS_EQUALS',
  'STAR_EQUALS',
  'SLASH_EQUALS',
]);
const IN_AN_ARROW =
  /^(?:when|on|over|duration|easing|exit_?time|pause_?when_?exiting|priority|can_?transition_?to_?self)$/i;
/** Words that open a block with a bare name behind them in a thing: `on click {`, `animation spin {`. */
const NAMES_A_BLOCK = /^(?:on|animation|async)$/;
const END: Token = { type: 'EOF', value: '', line: 0, column: 0 };

export const endsSetting = (type: TokenType): boolean => ENDS.has(type);

export const isWord = ({ type, value }: Token): boolean =>
  /^[A-Za-z_$][\w$]*$/.test(value) && !NOT_WORDS.has(type);

/** Whether a member starts at `at`, on the line of a number that stands in `place`. */
export function startsMember(reader: TokenReader, at: number, place: NumberPlace): boolean {
  const { tokens } = reader;
  const token = (index: number): Token => tokens[index] ?? END;
  const is = (index: number, type: TokenType): boolean => token(index).type === type;
  const arrow = (index: number): boolean =>
    is(index, 'ARROW') || (is(index, 'MINUS') && is(index + 1, 'GREATER'));
  const word = isWord(token(at));

  if (place === 'list') return false;
  if (is(at, 'AT')) return true; // one with no name is told as such (HS1005)
  if (is(at, 'NUMBER') && is(at + 1, 'PERCENT')) return is(at + 2, 'COLON');
  if (is(at, 'STRING') || is(at, 'NUMBER')) {
    return is(at + 1, 'COLON') || (place === 'machine' && is(at, 'STRING') && arrow(at + 1));
  }
  if (!word) return place === 'graph' && arrow(at);
  if (isKey(token, at) || opensBlock(reader, token, at, place)) return true;

  const { type, value } = token(at);
  const next = token(at + 1);
  switch (place) {
    case 'composition':
      return (
        ['IF', 'FOR', 'IMPORT', 'USING', 'CONNECT', 'WAYPOINTS'].includes(type) ||
        next.type === 'LBRACKET' ||
        (value === 'on' && (next.type === 'LPAREN' || next.type === 'STRING' || isWord(next)))
      );
    case 'steps':
      return STEPS.has(type) || AFTER_A_NAME_IN_A_STEP.has(next.type);
    case 'machine':
      return arrow(at + 1) || value === 'input' || value === 'listen' || next.type === 'LPAREN';
    case 'arrow':
      return IN_AN_ARROW.test(value);
    case 'graph':
      return arrow(at + 1) || next.type === 'LPAREN';
    case 'block':
      return arrow(at + 1);
    case 'panel':
      return next.type === 'STRING' && arrow(at + 2);
    case 'chunk':
      return value === 'asset_manifest';
    default:
      return false;
  }
}

/** `name:`, `name?:` or `a.b.c:`. */
function isKey(token: (index: number) => Token, at: number): boolean {
  let index = at + 1;
  if (token(index).type === 'QUESTION') index++;
  while (token(index).type === 'DOT' && isWord(token(index + 1))) {
    index += 2;
    if (token(index).type === 'QUESTION') index++;
  }
  return token(index).type === 'COLON';
}

/** `state {`, `on click(e) {`, `object "Leg" using "T" @grabbable {`, `cube#a {`, `repeat 3 {`. */
function opensBlock(
  reader: TokenReader,
  token: (index: number) => Token,
  at: number,
  place: NumberPlace
): boolean {
  const type = (index: number): TokenType => token(index).type;
  const pastBrackets = (index: number): number =>
    type(index) === 'LPAREN' ? reader.indexAfterBalancedTokens(index, 'LPAREN', 'RPAREN') : index;
  const first = token(at);
  let index = at + 1;
  if (first.value === 'async' && isWord(token(index))) index++;
  if (type(index) === 'HASH') index++;
  if (first.value === 'repeat' && type(index) === 'NUMBER') index++;

  // In a thing only some words take a bare name or a trait: `stone physics {` is two members there.
  const takesName =
    place !== 'thing' || first.type !== 'IDENTIFIER' || NAMES_A_BLOCK.test(first.value);
  let named = false;
  if (type(index) === 'STRING') {
    index++;
    named = true;
  } else if (takesName && isWord(token(index)) && type(index) !== 'USING') {
    index++;
    named = true;
    while (type(index) === 'DOT' && isWord(token(index + 1))) index += 2;
  }
  // light "sun" directional {
  if (named && isWord(token(index)) && type(index) !== 'USING' && type(index + 1) === 'LBRACE')
    index++;
  if (type(index) === 'USING' && type(index + 1) === 'STRING') index += 2;
  index = pastBrackets(index);

  const pastLines = (from: number): number => {
    let to = from;
    while (type(to) === 'NEWLINE') to++;
    return to;
  };
  if (named && type(pastLines(index)) === 'AT') index = pastLines(index);
  while ((named || takesName) && type(index) === 'AT') {
    named = true;
    const length = reader.traitNameLength(index + 1);
    if (!length) return false;
    index = pastBrackets(index + 1 + length);
    if (type(index) === 'COLON' && type(index + 1) === 'LBRACE') return true;
  }
  if (named) index = pastLines(index);
  return type(index) === 'LBRACE';
}
