/**
 * What stands after a number and would be lost: `5kg`, `5 ± 0.1`, `4..6`, `0xFF`.
 *
 * The readers of `.holo`, `.hs` and `.hsplus` all ask here, so that they name the same things.
 * Each decides where a number is a value. In a step `5 % 2` and in a loop `0..n` have a meaning.
 */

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
