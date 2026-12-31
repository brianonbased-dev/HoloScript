/** Changing one number of a scene's text and nothing else (what `rehearse` tries its changes on). */
import { describe, expect, it } from 'vitest';
import { numberIn, textWith } from '../SceneCopies';

const TEXT = `composition "Gears" {
  // object "Small" { teeth: 12 }
  template "Wheel" { geometry: "gear" teeth: 12 }
  object "Big" using "Wheel" { teeth: 12 note: "teeth: 12" position: [0, 1, 0]
    object "Small" { size: 0.5 @spin { teeth: 12 } teeth : 12 height: -0.25 }
  }
  object "Twin" { teeth: 12 } object "Twin" { teeth: 12 }
  object "Many" { teeth: [1, 2] }
}`;

describe('a scene with one number changed', () => {
  it('is the same text, letter for letter, but for that number', () => {
    expect(textWith(TEXT, 'Small', 'teeth', 13)).toBe(TEXT.replace('teeth : 12', 'teeth : 13'));
    expect(textWith(TEXT, 'Big', 'teeth', 100)).toBe(TEXT.replace('{ teeth: 12 note', '{ teeth: 100 note'));
    expect(textWith(TEXT, 'Small', 'height', 1.5)).toBe(TEXT.replace('height: -0.25', 'height: 1.5'));
    expect(textWith(TEXT, 'Small', 'size', -2)).toBe(TEXT.replace('size: 0.5', 'size: -2'));
    expect(textWith(TEXT, 'Small', 'teeth', 12)).toBe(TEXT);
  });
  it('is not made when it is not clear which number is meant, or there is none', () => {
    for (const [part, property] of [['Twin', 'teeth'], ['Many', 'teeth'], ['Big', 'size'], ['Big', 'note'], ['Nobody', 'teeth'], ['Wheel', 'teeth'], ['Big', '.*']]) expect(numberIn(TEXT, part, property)).toBeNull();
    expect(textWith('not a scene', 'Small', 'teeth', 1)).toBeNull();
    expect(textWith(TEXT, 'Small', 'teeth', Infinity)).toBeNull();
  });
});
