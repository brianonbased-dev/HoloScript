/**
 * The everyday helpers a program may use by name in every runner: `Math.floor(x)`, `Date.now()`,
 * `JSON.stringify(x)`, `round(x)`. Only what is listed here; nothing else of the host is reached.
 */
const pick = (from: object, names: string): Readonly<Record<string, unknown>> => {
  const host = from as Record<string, unknown>;
  const ask = (name: string) => {
    // Asked anew each time, so that a page or a test can put its own clock or chance in place.
    return (...args: unknown[]) => (host[name] as (...args: unknown[]) => unknown)(...args);
  };
  return Object.freeze(
    Object.fromEntries(
      names
        .split(' ')
        .map((name) => [name, typeof host[name] === 'function' ? ask(name) : host[name]])
    )
  );
};

const MATH = pick(
  Math,
  'abs acos asin atan atan2 cbrt ceil cos exp floor hypot log log10 log2 max min pow random round sign sin sqrt tan trunc E PI'
);

/** Used without `Math.` in front. The main runner has had these. */
const PLAIN_MATH = pick(Math, 'abs ceil floor max min random round');

/** Used without anything in front, to make one kind of value into another. */
export const CONVERSIONS: Readonly<Record<string, (...args: unknown[]) => unknown>> = Object.freeze(
  {
    Number: (value?: unknown) => Number(value),
    String: (value?: unknown) => String(value),
    parseInt: (text?: unknown, base?: unknown) =>
      parseInt(String(text), typeof base === 'number' ? base : 10),
    parseFloat: (text?: unknown) => parseFloat(String(text)),
  }
);

const EVERYDAY = new Map<string, unknown>([
  ['Math', MATH],
  ['Date', pick(Date, 'now')],
  ['JSON', pick(JSON, 'parse stringify')],
  ['Object', pick(Object, 'entries keys values')],
  ['Array', pick(Array, 'isArray')],
  ...Object.entries(PLAIN_MATH),
  ...Object.entries(CONVERSIONS),
]);

/** The helper of that name, or undefined. What a program itself calls by that name comes first. */
export function everyday(name: string): unknown {
  return EVERYDAY.get(name);
}
