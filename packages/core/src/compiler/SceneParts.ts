/**
 * How large the parts of a thing are. A part keeps its own size: a tower made twice as high does not
 * make the clock on it twice as high. With `scale_parts: true` the size of a thing is that of its
 * parts too, and stretches where they are. A group always sizes what is in it.
 *
 * Every target has the parts inside the thing, so that they move, turn and fall with it. What is
 * inside is sized with it there, so the parts are in a holder that takes back the size the thing has
 * at rest. When an animation makes the thing grow, its parts grow as much.
 */
export type Size3 = [number, number, number];

/** `word` is what the thing says as `scale_parts`. */
export const sizesItsParts = (word: unknown): boolean => word === true;

const three = (size: unknown): Size3 => {
  const [x, y, z] = Array.isArray(size) ? size : [size, size, size];
  // A side with no number, or of no size at all, is not taken back.
  return [x, y, z].map((n) =>
    typeof n === 'number' && Number.isFinite(n) && n !== 0 ? n : 1
  ) as Size3;
};

/** The size the parts of a thing have to be rid of. Undefined when there is none, or they are to have it. */
export function sizeToTakeBack(size: unknown, scaleParts: unknown): Size3 | undefined {
  const own = three(size);
  return sizesItsParts(scaleParts) || own.every((n) => n === 1) ? undefined : own;
}

/** The size of the holder that takes it back. */
export const takenBack = (size: Size3): Size3 => size.map((n) => 1 / n) as Size3;

/** A name none of the parts has. */
export function holderName(parts: readonly { name?: string }[], name = 'Parts'): string {
  const taken = new Set(parts.map((part) => part.name));
  while (taken.has(name)) name += '_';
  return name;
}
