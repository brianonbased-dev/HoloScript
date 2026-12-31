/**
 * Amounts: a written number with its unit and how far off it may be.
 *
 * `readAmount` reads one from text. `readAmountFor` reads one for a setting that has a unit of its
 * own, and converts it. Both either understand all of what they pass over or refuse it, in words.
 * Neither says what may follow: the reader that calls them knows what starts its next setting, and
 * must refuse anything else that stands between `end` and the end of the line.
 */

/**
 * The units a written amount can carry: one table, as data, imported everywhere.
 *
 * Every number here is exact by definition, and written as text so that it stays exact. A kind is a
 * name, not a row of seven exponents: the engine's registry orders those kg, m, s, K, A and core's
 * dimension checker orders them M, L, T, I, θ, so one row means two things. A name cannot be put in
 * the wrong order.
 */

export type UnitKind = 'mass' | 'length' | 'time' | 'temperature' | 'volume';

export interface UnitSign {
  readonly sign: string;
  readonly kind: UnitKind;
  /** In the base unit of its kind (kg, m, s, K, m³): `(number + plus) × times ÷ over`. */
  readonly times: string;
  readonly over?: string;
  readonly plus?: string;
  /** Other spellings that are read as this sign, for a keyboard without it. */
  readonly also?: readonly string[];
  /** What people write for it that is refused, with this sign as the hint. In any capitals. */
  readonly words: readonly string[];
}

export const UNIT_SIGNS: readonly UnitSign[] = [
  {
    sign: 'kg',
    kind: 'mass',
    times: '1',
    words: ['kilogram', 'kilograms', 'kilo', 'kilos', 'kgs'],
  },
  { sign: 'g', kind: 'mass', times: '0.001', words: ['gram', 'grams', 'gs'] },
  { sign: 'mg', kind: 'mass', times: '0.000001', words: ['milligram', 'milligrams'] },
  { sign: 'lb', kind: 'mass', times: '0.45359237', words: ['pound', 'pounds', 'lbs'] },
  { sign: 'oz', kind: 'mass', times: '0.028349523125', words: ['ounce', 'ounces', 'ozs'] },

  { sign: 'm', kind: 'length', times: '1', words: ['metre', 'metres', 'meter', 'meters'] },
  {
    sign: 'cm',
    kind: 'length',
    times: '0.01',
    words: ['centimetre', 'centimetres', 'centimeter', 'centimeters'],
  },
  {
    sign: 'mm',
    kind: 'length',
    times: '0.001',
    words: ['millimetre', 'millimetres', 'millimeter', 'millimeters'],
  },
  {
    sign: 'km',
    kind: 'length',
    times: '1000',
    words: ['kilometre', 'kilometres', 'kilometer', 'kilometers'],
  },
  { sign: 'in', kind: 'length', times: '0.0254', words: ['inch', 'inches'] },
  { sign: 'ft', kind: 'length', times: '0.3048', words: ['foot', 'feet'] },
  { sign: 'yd', kind: 'length', times: '0.9144', words: ['yard', 'yards', 'yds'] },
  { sign: 'mi', kind: 'length', times: '1609.344', words: ['mile', 'miles'] },

  { sign: 's', kind: 'time', times: '1', words: ['second', 'seconds', 'sec', 'secs'] },
  { sign: 'ms', kind: 'time', times: '0.001', words: ['millisecond', 'milliseconds'] },
  { sign: 'min', kind: 'time', times: '60', words: ['minute', 'minutes', 'mins'] },
  { sign: 'h', kind: 'time', times: '3600', words: ['hour', 'hours', 'hr', 'hrs'] },
  { sign: 'd', kind: 'time', times: '86400', words: ['day', 'days'] },

  { sign: 'K', kind: 'temperature', times: '1', words: ['kelvin', 'kelvins', '°K'] },
  {
    sign: '°C',
    kind: 'temperature',
    times: '1',
    plus: '273.15',
    also: ['degC'],
    words: ['celsius', 'centigrade', 'C', 'ºC', '℃'],
  },
  {
    sign: '°F',
    kind: 'temperature',
    times: '5',
    over: '9',
    plus: '459.67',
    also: ['degF'],
    words: ['fahrenheit', 'F', 'ºF', '℉'],
  },

  {
    sign: 'L',
    kind: 'volume',
    times: '0.001',
    words: ['litre', 'litres', 'liter', 'liters'],
  },
  {
    sign: 'mL',
    kind: 'volume',
    times: '0.000001',
    words: ['millilitre', 'millilitres', 'milliliter', 'milliliters'],
  },
];

const BY_SIGN = new Map(
  UNIT_SIGNS.flatMap((unit) => [unit.sign, ...(unit.also ?? [])].map((s) => [s, unit] as const))
);

/** Words first, so that a bare `C` is a hint for `°C`, then the signs in other capitals. */
const BY_WORD = new Map<string, UnitSign>();
for (const unit of UNIT_SIGNS) for (const word of unit.words) BY_WORD.set(word.toLowerCase(), unit);
for (const [sign, unit] of BY_SIGN)
  if (!BY_WORD.has(sign.toLowerCase())) BY_WORD.set(sign.toLowerCase(), unit);

/** The unit a sign stands for. Capitals count: `KG` is not a sign. */
export function unitOfSign(sign: string): UnitSign | undefined {
  return BY_SIGN.get(sign);
}

/** The sign to write in place of a word that is not one: `lb` for `pounds`, `kg` for `KG`. */
export function signForWord(word: string): string | undefined {
  return BY_SIGN.has(word) ? undefined : BY_WORD.get(word.toLowerCase())?.sign;
}

/**
 * Exact fractions, for converting a written number and rounding it once, at the end.
 *
 * `5 lb` is 2.26796185 kg. Ordinary multiplying gives 2.2679618500000003, and a reader in another
 * language may give something else again.
 */

interface Fraction {
  readonly n: bigint;
  /** Above zero. */
  readonly d: bigint;
}

const tens = (power: number): bigint => 10n ** BigInt(power);

/** A decimal number as written, exactly. The caller has checked its form and its size. */
function fraction(text: string): Fraction {
  const [, minus, whole, part = '', power = '0'] =
    /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text)!;
  const shift = Number(power) - part.length;
  const n = BigInt(minus + whole + part);
  return shift < 0 ? { n, d: tens(-shift) } : { n: n * tens(shift), d: 1n };
}

const add = (a: Fraction, b: Fraction): Fraction => ({
  n: a.n * b.d + b.n * a.d,
  d: a.d * b.d,
});
const subtract = (a: Fraction, b: Fraction): Fraction => add(a, { n: -b.n, d: b.d });
const multiply = (a: Fraction, b: Fraction): Fraction => ({ n: a.n * b.n, d: a.d * b.d });
/** `b` is above zero. */
const divide = (a: Fraction, b: Fraction): Fraction => ({ n: a.n * b.d, d: a.d * b.n });
const less = (a: Fraction, b: Fraction): boolean => a.n * b.d < b.n * a.d;

const size = (n: bigint): bigint => (n < 0n ? -n : n);

type Rounding = 'nearest' | 'down' | 'up';

function wholeOf(n: bigint, d: bigint, rounding: Rounding): bigint {
  const floor = n / d - (n % d < 0n ? 1n : 0n);
  const over = n - floor * d;
  if (over === 0n || rounding === 'down') return floor;
  if (rounding === 'up') return floor + 1n;
  const twice = 2n * over;
  return twice > d || (twice === d && floor % 2n !== 0n) ? floor + 1n : floor;
}

/** The nearest number the machine can hold; a tie goes to the even one, as in reading a decimal. */
function toNumber(x: Fraction): number {
  if (x.n === 0n) return 0;
  const n = size(x.n);
  // The power of two at or below the value, and from it the size of the number's last place.
  let top = n.toString(2).length - x.d.toString(2).length;
  if (top >= 0 ? n < x.d << BigInt(top) : n << BigInt(-top) < x.d) top--;
  const last = Math.max(top - 52, -1074);
  if (last > 971) return x.n < 0n ? -Infinity : Infinity;
  const steps =
    last >= 0
      ? wholeOf(n, x.d << BigInt(last), 'nearest')
      : wholeOf(n << BigInt(-last), x.d, 'nearest');
  const value = Number(steps) * 2 ** last;
  return x.n < 0n ? -value : value;
}

/** `digits × 10^power` as people write it. */
function decimalText(digits: bigint, power: number): string {
  if (digits === 0n) return '0';
  while (digits % 10n === 0n) {
    digits /= 10n;
    power++;
  }
  const minus = digits < 0n ? '-' : '';
  const text = size(digits).toString();
  const first = text.length - 1 + power;
  if (first >= 21 || first < -6)
    return `${minus}${text[0]}${text.length > 1 ? `.${text.slice(1)}` : ''}e${first}`;
  if (power >= 0) return minus + text + '0'.repeat(power);
  const padded = text.padStart(1 - power, '0');
  return `${minus}${padded.slice(0, power)}.${padded.slice(power)}`;
}

/** All the digits of a number that was written as a decimal, or added up from such numbers. */
function exactText(x: Fraction): string {
  let places = 0;
  while ((x.n * tens(places)) % x.d !== 0n) places++;
  return decimalText((x.n * tens(places)) / x.d, -places);
}

/** The value to so many digits, never fewer than its whole part has. */
function rounded(x: Fraction, digits: number, rounding: Rounding): { text: string; off: Fraction } {
  if (x.n === 0n) return { text: '0', off: x };
  const n = size(x.n);
  // The power of ten at or below the value.
  let top = n.toString().length - x.d.toString().length;
  if (top >= 0 ? n < x.d * tens(top) : n * tens(-top) < x.d) top--;
  const last = top - digits + 1;
  const power = top < 21 ? Math.min(last, 0) : last;
  const q =
    power >= 0
      ? wholeOf(x.n, x.d * tens(power), rounding)
      : wholeOf(x.n * tens(-power), x.d, rounding);
  const shown: Fraction = power >= 0 ? { n: q * tens(power), d: 1n } : { n: q, d: tens(-power) };
  const off = subtract(shown, x);
  return { text: decimalText(q, power), off: { n: size(off.n), d: off.d } };
}

/** One amount, exactly as the author wrote it. Nothing here is converted. */
export interface Amount {
  type: 'Amount';
  /** `45 in ± 0.5`: the author's text, without the source. */
  written: string;
  /** Absent on a range: no middle is claimed. */
  value?: number;
  /** The limits, in the written unit. Absent when how far off it may be was not stated. */
  lo?: number;
  hi?: number;
  how?: 'plus-minus' | 'range';
  /** The sign, `degC` as `°C`. Absent on a plain number. */
  unit?: string;
  /** Where it came from, in the author's words. The caller reads it from what follows. */
  source?: string;
}

export type AmountRefusalKind =
  | 'not-a-number'
  | 'not-a-unit'
  | 'wrong-kind'
  | 'range-not-allowed'
  | 'ill-formed'
  | 'impossible'
  | 'too-large-or-small';

export interface AmountRefusal {
  why: AmountRefusalKind;
  /** What is refused, as places in the text. */
  from: number;
  end: number;
  message: string;
  suggestion: string;
}

export type ReadAmount =
  { ok: true; amount: Amount; end: number } | { ok: false; refused: AmountRefusal };

/** The settings that have a unit of their own, and what each may hold. */
export const AMOUNT_SETTINGS = {
  // `mass: -5` is refused by core's impossible-value check, HS1014. `mass: -5 lb` is left to it too.
  mass: { unit: 'kg', lowest: '0', belowIsCheckedElsewhere: true },
  temperature: { unit: '°C', lowest: '-273.15', belowIsCheckedElsewhere: false },
} as const;

export type AmountSetting = keyof typeof AMOUNT_SETTINGS;

export interface ConvertedAmount {
  value: number;
  unit: string;
  lo?: number;
  hi?: number;
}

export type ReadAmountFor =
  | {
      ok: true;
      amount: Amount;
      end: number;
      /** The plain number to hand on. */
      value: number;
      /** Absent on a plain number: it is handed on as written, and nothing is claimed about it. */
      readAs?: ConvertedAmount;
    }
  | { ok: false; refused: AmountRefusal };

// ── Reading ──────────────────────────────────────────────────────────────────

/** A space, a tab, or one of the thin and unbreaking spaces that text programs put here. */
const GAP = '[ \\t\\u00a0\\u2009\\u202f]';
const NUMBER = '\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?';
const TEXT = '(?:"(?:\\\\.|[^"\\\\\\r\\n])*"|\'(?:\\\\.|[^\'\\\\\\r\\n])*\')';

const FIRST_NUMBER = new RegExp(`(-${GAP}*)?(${NUMBER})`, 'y');
const NEXT_NUMBER = new RegExp(`(-)?(${NUMBER})`, 'y');
const GAPS = new RegExp(`${GAP}*`, 'y');
const PLUS_MINUS = /±|\+\/-/y;
const WORD = /[\p{L}\p{Nd}_$°º℃℉µ]+/uy;
/** A word that starts the next setting, not a unit: `d: 3`, `state {`, `click(`, `source "x" {`. */
const NEXT_SETTING = new RegExp(
  `[\\p{L}_$][\\p{L}\\p{N}_$]*${GAP}*(?:[:=({]|${TEXT}${GAP}*[({])`,
  'uy'
);
/** What makes a sign part of something longer: `m/s`, `m^2`, `m²`, `kg*m`. A comment does not. */
const LONGER_UNIT = /(?:\/(?![/*])|[\^*·²³])[^\s,;)\]}]*/uy;
/** Forms of a number the language does not have. Their own words are in core's lostAfterNumber.ts. */
const NOT_A_NUMBER = /[xXbBoO][0-9a-fA-F]+|_\d[\d_]*|\.\.+|[ \t]*\^|[ \t]*%/y;

const LONGEST = 400;

const matchAt = (pattern: RegExp, text: string, at: number): RegExpExecArray | null => {
  pattern.lastIndex = at;
  return pattern.exec(text);
};
const afterGap = (text: string, at: number): number => at + matchAt(GAPS, text, at)![0].length;

class Refused extends Error {
  constructor(readonly refusal: AmountRefusal) {
    super(refusal.message);
  }
}
const refuse = (
  why: AmountRefusalKind,
  from: number,
  end: number,
  message: string,
  suggestion: string
): never => {
  throw new Refused({ why, from, end, message, suggestion });
};

interface Exact {
  text: string;
  from: number;
  end: number;
  /** The first number and its sign end here: what a hint quotes. */
  value: Fraction;
  lo?: Fraction;
  hi?: Fraction;
  how?: 'plus-minus' | 'range';
  unit?: UnitSign;
}

function exactly(text: string, from: number, digits: string): Fraction {
  const power = Math.abs(Number(/[eE](.+)$/.exec(digits)?.[1] ?? 0));
  if (digits.length > LONGEST || power > LONGEST)
    refuse(
      'too-large-or-small',
      from,
      from + digits.length,
      `${digits.length > 24 ? `${digits.slice(0, 21)}...` : digits} is too long a number to read`,
      `Write it in ${LONGEST} characters or fewer, with an exponent of ${LONGEST} or less.`
    );
  return fraction(digits);
}

/** The sign at `at`, touching or after a gap, unless a next setting starts there. */
function signAt(
  text: string,
  at: number
): { unit: UnitSign; from: number; end: number } | undefined {
  const from = afterGap(text, at);
  const word = matchAt(WORD, text, from)?.[0];
  if (!word) return undefined;
  const touching = from === at;
  if (!touching && matchAt(NEXT_SETTING, text, from)) return undefined;
  const end = from + word.length;
  const unit = unitOfSign(word);
  const longer = matchAt(LONGER_UNIT, text, end)?.[0];
  if (unit && !longer) return { unit, from, end };
  const hint = signForWord(word);
  // A word that is no unit word may be anything. Only the caller knows, and it must refuse it.
  if (!touching && !unit && !hint) return undefined;
  const whole = word + (longer ?? '');
  return refuse(
    'not-a-unit',
    from,
    end + (longer?.length ?? 0),
    longer ? `"${whole}" is not a unit an amount can have` : `"${word}" is not the sign of a unit`,
    !longer && hint
      ? `For ${word} write ${hint}.`
      : `The signs are ${UNIT_SIGNS.map((u) => u.sign).join(', ')}.`
  );
}

function readExact(text: string, from: number): Exact {
  const first = matchAt(FIRST_NUMBER, text, from);
  if (!first)
    return refuse('not-a-number', from, from, 'There is no number here', 'Start with a number.');
  const digits = (first[1] ? '-' : '') + first[2];
  let end = from + first[0].length;
  const notANumber = (at: number) => {
    const odd = matchAt(NOT_A_NUMBER, text, at)?.[0];
    if (odd)
      refuse(
        'not-a-number',
        from,
        at + odd.length,
        `"${text.slice(from, at + odd.length)}" is not a number`,
        odd.trim() === '%'
          ? 'Write how far off it may be in the same unit as the number.'
          : 'Write it as a plain number.'
      );
  };
  notANumber(end);
  const value = exactly(text, from, digits);
  const sign = signAt(text, end);
  if (sign) end = sign.end;
  const amount: Exact = { text: '', from, end, value, unit: sign?.unit };

  const mark = afterGap(text, end);
  const plusMinus = matchAt(PLUS_MINUS, text, mark)?.[0];
  const isRange =
    mark > end &&
    /^to(?![\p{L}\p{N}_$])/u.test(text.slice(mark, mark + 4)) &&
    !matchAt(NEXT_SETTING, text, mark);
  if (plusMinus || isRange) {
    const at = afterGap(text, mark + (plusMinus ?? 'to').length);
    const second = matchAt(NEXT_NUMBER, text, at);
    if (!second || (isRange && at === mark + 2))
      return refuse(
        'ill-formed',
        from,
        mark + (plusMinus ?? 'to').length,
        `There is no number after "${plusMinus ?? 'to'}"`,
        plusMinus ? 'Write how far off it may be, as in 5 kg ± 0.1.' : 'Write a range as 4 to 6 kg.'
      );
    end = at + second[0].length;
    notANumber(end);
    const other = exactly(text, at, second[0]);
    const otherSign = signAt(text, end);
    if (otherSign) end = otherSign.end;
    const written = text.slice(from, end);
    if (sign && otherSign && sign.unit !== otherSign.unit)
      refuse(
        'ill-formed',
        from,
        end,
        `"${written}" is written in two units`,
        `Write both numbers in ${sign.unit.sign}, or both in ${otherSign.unit.sign}.`
      );
    amount.unit = sign?.unit ?? otherSign?.unit;
    if (plusMinus) {
      if (other.n <= 0n)
        refuse(
          'ill-formed',
          from,
          end,
          `"${written}" does not say how far off the number may be`,
          `Write a number above zero after ${plusMinus}, or leave it out.`
        );
      amount.how = 'plus-minus';
      amount.lo = subtract(value, other);
      amount.hi = add(value, other);
    } else {
      if (sign && !otherSign)
        refuse(
          'ill-formed',
          from,
          end,
          `"${written}" has a unit on its first number only`,
          `Write the unit at the end, as in 4 to 6 ${sign.unit.sign}.`
        );
      if (!less(value, other))
        refuse(
          'ill-formed',
          from,
          end,
          `"${written}" does not go from a smaller number to a larger one`,
          'Write the smaller number first.'
        );
      amount.how = 'range';
      amount.lo = value;
      amount.hi = other;
    }
    const third = afterGap(text, end);
    const more = matchAt(PLUS_MINUS, text, third)?.[0];
    const to = /^to(?![\p{L}\p{N}_$])/u.test(text.slice(third, third + 4));
    if (more || (to && third > end && !matchAt(NEXT_SETTING, text, third)))
      refuse(
        'ill-formed',
        from,
        third + (more ?? 'to').length,
        `"${text.slice(from, third + (more ?? 'to').length)}" says twice how far off the number may be`,
        'Write ± or to, once.'
      );
  }
  amount.end = end;
  amount.text = text.slice(from, end);
  return amount;
}

/** What the machine holds for the value and its limits, or a refusal when it cannot hold them. */
function held(
  exact: Exact,
  convert: (x: Fraction) => Fraction
): { value?: number; lo?: number; hi?: number } {
  const hold = (x: Fraction): number => {
    const number = toNumber(convert(x));
    if (!Number.isFinite(number) || (number === 0 && convert(x).n !== 0n))
      refuse(
        'too-large-or-small',
        exact.from,
        exact.end,
        `"${exact.text}" is too ${number === 0 ? 'small' : 'large'} a number to keep`,
        'The largest is about 1.8e308 and the smallest about 5e-324.'
      );
    return number;
  };
  const value = exact.how === 'range' ? undefined : hold(exact.value);
  if (!exact.lo || !exact.hi) return { value };
  const lo = hold(exact.lo);
  const hi = hold(exact.hi);
  if (lo === hi || lo === value || hi === value)
    refuse(
      'too-large-or-small',
      exact.from,
      exact.end,
      `"${exact.text}" gives limits too close together to keep apart`,
      'A number is kept to about 16 digits.'
    );
  return value === undefined ? { lo, hi } : { value, lo, hi };
}

const asWritten = (x: Fraction): Fraction => x;

function amountOf(exact: Exact): Amount {
  return {
    type: 'Amount',
    written: exact.text,
    ...held(exact, asWritten),
    ...(exact.how && { how: exact.how }),
    ...(exact.unit && { unit: exact.unit.sign }),
  };
}

function orRefusal<T>(read: () => T): T | { ok: false; refused: AmountRefusal } {
  try {
    return read();
  } catch (error) {
    if (error instanceof Refused) return { ok: false, refused: error.refusal };
    throw error;
  }
}

/** The amount written at `from`: a number, and its unit and how far off it may be when they are there. */
export function readAmount(text: string, from = 0): ReadAmount {
  return orRefusal<ReadAmount>(() => {
    const exact = readExact(text, from);
    return { ok: true, amount: amountOf(exact), end: exact.end };
  });
}

// ── Converting ───────────────────────────────────────────────────────────────

function converter(from: UnitSign, to: UnitSign): (x: Fraction) => Fraction {
  const zero = fraction('0');
  const [plus, times, over] = [from.plus, from.times, from.over ?? '1'].map((t) =>
    t ? fraction(t) : zero
  );
  const [toPlus, toTimes, toOver] = [to.plus, to.times, to.over ?? '1'].map((t) =>
    t ? fraction(t) : zero
  );
  return (x) =>
    subtract(
      divide(multiply(divide(multiply(add(x, plus), times), over), toOver), toTimes),
      toPlus
    );
}

const A_KIND: Record<UnitKind, string> = {
  mass: 'a mass',
  length: 'a length',
  time: 'a time',
  temperature: 'a temperature',
  volume: 'a volume',
};

function readExactFor(setting: AmountSetting, text: string, from: number) {
  const { unit: ownSign, lowest, belowIsCheckedElsewhere } = AMOUNT_SETTINGS[setting];
  const own = unitOfSign(ownSign)!;
  const exact = readExact(text, from);
  if (exact.unit && exact.unit.kind !== own.kind)
    refuse(
      'wrong-kind',
      exact.from,
      exact.end,
      `${setting} takes ${A_KIND[own.kind]}, and "${exact.text}" is ${A_KIND[exact.unit.kind]}`,
      `Write it in ${UNIT_SIGNS.filter((u) => u.kind === own.kind)
        .map((u) => u.sign)
        .join(', ')}.`
    );
  if (exact.how === 'range')
    refuse(
      'range-not-allowed',
      exact.from,
      exact.end,
      `${setting} needs one number, and "${exact.text}" is a range`,
      'Put a range in the amounts group, or write one number and how far off it may be.'
    );
  const convert = exact.unit ? converter(exact.unit, own) : asWritten;
  const floor = fraction(lowest);
  const valueIsBelow = less(convert(exact.value), floor);
  if (
    valueIsBelow
      ? !belowIsCheckedElsewhere
      : exact.lo !== undefined && less(convert(exact.lo), floor)
  )
    refuse(
      'impossible',
      exact.from,
      exact.end,
      `"${exact.text}" ${valueIsBelow ? 'is' : 'allows'} a ${setting} below ${lowest} ${ownSign}`,
      `The lowest there can be is ${lowest} ${ownSign}.`
    );
  return { exact, convert, own };
}

/** The amount written at `from` for a setting that has a unit of its own, and what it comes to there. */
export function readAmountFor(setting: AmountSetting, text: string, from = 0): ReadAmountFor {
  return orRefusal<ReadAmountFor>(() => {
    const { exact, convert, own } = readExactFor(setting, text, from);
    const amount = amountOf(exact);
    const { value, lo, hi } = held(exact, convert);
    return {
      ok: true,
      amount,
      end: exact.end,
      value: value!,
      ...((exact.unit || exact.how) && {
        readAs: { value: value!, unit: own.sign, ...(lo !== undefined && { lo, hi }) },
      }),
    };
  });
}

// ── Showing ──────────────────────────────────────────────────────────────────

export interface ShownAmount {
  value?: string;
  lo?: string;
  hi?: string;
  unit?: string;
}

/** The limits of an amount that is kept as written: every digit of them. */
export function showAmount(written: string): ShownAmount {
  const { value, lo, hi, how, unit } = readExact(written, 0);
  return {
    ...(how !== 'range' && { value: exactText(value) }),
    ...(lo && hi && { lo: exactText(lo), hi: exactText(hi) }),
    ...(unit && { unit: unit.sign }),
  };
}

/**
 * A converted amount, to six digits, or to more when six would move a number by over a hundredth of
 * how far off it may be. The lower limit is rounded down and the upper one up, so that what is shown
 * is never narrower than the truth.
 */
export function showAmountFor(setting: AmountSetting, written: string): ShownAmount {
  const { exact, convert, own } = readExactFor(setting, written, 0);
  const value = convert(exact.value);
  if (!exact.lo || !exact.hi) return { value: rounded(value, 6, 'nearest').text, unit: own.sign };
  const lo = convert(exact.lo);
  const hi = convert(exact.hi);
  const hundredth = divide(subtract(hi, lo), fraction('200'));
  for (let digits = 6; ; digits++) {
    const shown = [
      rounded(value, digits, 'nearest'),
      rounded(lo, digits, 'down'),
      rounded(hi, digits, 'up'),
    ];
    if (shown.every(({ off }) => !less(hundredth, off)))
      return { value: shown[0].text, lo: shown[1].text, hi: shown[2].text, unit: own.sign };
  }
}
