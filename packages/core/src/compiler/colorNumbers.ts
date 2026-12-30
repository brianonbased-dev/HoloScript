const NAMED: Record<string, [number, number, number]> = {
  red: [1, 0, 0],
  green: [0, 1, 0],
  blue: [0, 0, 1],
  white: [1, 1, 1],
  black: [0, 0, 0],
  yellow: [1, 1, 0],
  cyan: [0, 1, 1],
  magenta: [1, 0, 1],
  orange: [1, 0.5, 0],
  purple: [0.5, 0, 0.5],
};

/**
 * Red, green and blue, from 0 to 1, of a colour as a scene writes it: `#rgb`, `#rrggbb`, a name or
 * three numbers. Undefined when it is none of these.
 */
export function colorNumbers(color: unknown): [number, number, number] | undefined {
  if (Array.isArray(color)) {
    const three = color.slice(0, 3);
    return three.length === 3 && three.every(Number.isFinite)
      ? (three as [number, number, number])
      : undefined;
  }
  if (typeof color !== 'string') return undefined;
  const [, hex] = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color) ?? [];
  if (!hex) return NAMED[color.toLowerCase()];
  const pair = (i: number) => (hex.length === 3 ? hex[i] + hex[i] : hex.slice(i * 2, i * 2 + 2));
  return [parseInt(pair(0), 16) / 255, parseInt(pair(1), 16) / 255, parseInt(pair(2), 16) / 255];
}

/**
 * The same as an amount of light, which is what glTF and USD files hold: half as bright on a screen
 * is about a fifth of the light. Three numbers are an amount of light as they are.
 */
export function lightNumbers(color: unknown): [number, number, number] | undefined {
  const numbers = colorNumbers(color);
  if (!numbers || Array.isArray(color)) return numbers;
  return numbers.map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)) as [
    number,
    number,
    number,
  ];
}

/** An amount of light as the number a screen has for it. */
export const screenNumber = (light: number): number =>
  light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055;
