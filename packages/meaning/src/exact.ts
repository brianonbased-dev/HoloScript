/**
 * Exact fractions, for converting a written number and rounding it once, at the end.
 *
 * `5 lb` is 2.26796185 kg. Ordinary multiplying gives 2.2679618500000003, and a reader in another
 * language may give something else again.
 */

export interface Fraction {
  readonly n: bigint;
  /** Above zero. */
  readonly d: bigint;
}

const tens = (power: number): bigint => 10n ** BigInt(power);

/** A decimal number as written, exactly. The caller has checked its form and its size. */
export function fraction(text: string): Fraction {
  const [, minus, whole, part = '', power = '0'] =
    /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text)!;
  const shift = Number(power) - part.length;
  const n = BigInt(minus + whole + part);
  return shift < 0 ? { n, d: tens(-shift) } : { n: n * tens(shift), d: 1n };
}

export const add = (a: Fraction, b: Fraction): Fraction => ({
  n: a.n * b.d + b.n * a.d,
  d: a.d * b.d,
});
export const subtract = (a: Fraction, b: Fraction): Fraction => add(a, { n: -b.n, d: b.d });
export const multiply = (a: Fraction, b: Fraction): Fraction => ({ n: a.n * b.n, d: a.d * b.d });
/** `b` is above zero. */
export const divide = (a: Fraction, b: Fraction): Fraction => ({ n: a.n * b.d, d: a.d * b.n });
export const less = (a: Fraction, b: Fraction): boolean => a.n * b.d < b.n * a.d;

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
export function toNumber(x: Fraction): number {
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
export function exactText(x: Fraction): string {
  let places = 0;
  while ((x.n * tens(places)) % x.d !== 0n) places++;
  return decimalText((x.n * tens(places)) / x.d, -places);
}

/** The value to so many digits, never fewer than its whole part has. */
export function rounded(
  x: Fraction,
  digits: number,
  rounding: Rounding
): { text: string; off: Fraction } {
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
