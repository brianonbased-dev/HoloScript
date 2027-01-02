/**
 * `holoscript validate` warns (HS1052) where the window can not use a number as it is. Core names the
 * least and the most; these are the functions that hold a number to them.
 */
import { describe, expect, it } from 'vitest';
import { PICTURE_LIMITS } from '../../core/src/validation/SceneAmounts';
import { airOf, warmthOf } from '../../r3f-renderer/src/utils/heat';
import { bodyOf } from '../../r3f-renderer/src/utils/sceneBodies';

const uses = {
  mass: [(mass: number) => bodyOf({ physics: { mass } }).mass],
  temperature: [
    (temperature: number) => airOf({ temperature }).temperature,
    (temperature: number) => warmthOf({ temperature }).temperature,
  ],
};

describe.each(['mass', 'temperature'] as const)('%s', (key) => {
  const { least, most } = PICTURE_LIMITS[key];
  it('is held to the limits that core warns of, and to no others', () => {
    for (const use of uses[key]) {
      expect([use(least), use(most)]).toEqual([least, most]);
      expect([use(least - 0.0001), use(most + 1)]).toEqual([least, most]);
      // Just inside, it is used as it is.
      expect([use(least + 0.0001), use(most - 1)]).toEqual([least + 0.0001, most - 1]);
    }
  });
});
