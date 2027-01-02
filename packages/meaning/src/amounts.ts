/**
 * Amounts: a written number with its unit and how far off it may be.
 *
 * `readAmount` reads one from text. `readAmountFor` reads one for a setting that has a unit of its
 * own, and converts it. Both either understand all of what they pass over or refuse it, in words.
 * Neither says what may follow: the reader that calls them knows what starts its next setting, and
 * must refuse anything else that stands between `end` and the end of the line.
 */

import {
  add,
  divide,
  exactText,
  fraction,
  less,
  multiply,
  rounded,
  subtract,
  toNumber,
  type Fraction,
} from './exact';
import { UNIT_SIGNS, signForWord, unitOfSign, type UnitKind, type UnitSign } from './units';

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
