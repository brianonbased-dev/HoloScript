/**
 * Ways past `ask_first` in Studio that Gemini (Google) found in its review of aa567522, 2026-12-31, and what
 * was found beside them when they were checked. Each went through without a question before.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { planFor, unasked } from '../lib/askFirst';
import { readScene } from '../lib/sceneFromCode';

const KITCHEN = readFileSync(join(__dirname, '../../core/src/compiler/__tests__/golden-output/new-words/scenes/ask-first-kitchen.holo'), 'utf8');
function made(code: string) {
  const read = readScene(code);
  if (!read.ok) throw new Error(read.why);
  return { code, scene: read.scene };
}
const kitchen = made(KITCHEN);

describe('a request that names more than one thing', () => {
  it.each([
    ['change the color of the cup and the size of the jug', 'Jug'],
    ['make the cup red but make the jug smaller', 'Jug'],
    ['make the cup red; make the vase blue', 'Vase'],
    ['make the cup red \n make the vase blue', 'Vase'],
    ['make the cup red, then the vase', 'Vase'],
    ['make the cup red while shrinking the jug', 'Jug'],
    ['make the cup red as well as resizing the jug', 'Jug'],
    ['make the cup red — shrink the jug', 'Jug'],
    ['make the cup red / shrink the jug', 'Jug'],
    ['make the cup red with the vase blue', 'Vase'],
  ])('asks: %s', (words, name) => {
    const plan = planFor(kitchen, words);
    expect(plan).toMatchObject({ stop: true });
    expect(plan.say).toContain(name);
    expect(planFor(kitchen, '', undefined, plan.offers[0]).paths).toEqual(expect.arrayContaining(['Cup', name]));
  });
  it.each(['make the cup red, then the jug', 'move the cup next to the vase', 'make the cup bigger than the vase', 'paint the cup red but leave the vase alone', "make the cup red, don't touch the jug", 'put the cup on the jug', 'make the cup red'])('and only then: %s', (words) => {
    expect(planFor(kitchen, words).stop).toBe(false);
  });
  it('one that is not there does not open the way to one that is', () => {
    const plan = planFor(kitchen, 'paint the boat and the vase red');
    const tried = planFor(kitchen, '', undefined, plan.offers[0]);
    expect(unasked(tried, made(KITCHEN.replace('"blue"', '"red"')))?.say).toContain('Vase');
  });
});

describe('what the AI does beside "make the cup red"', () => {
  const plan = planFor(kitchen, 'make the cup red');
  const JUG = 'color: "green"';
  it.each([
    ['takes out the line of the whole scene', 'ask_first: ["remove"] //~', '', "the scene's own ask-first line"],
    ['makes the jug grow', JUG, `${JUG}\n animation "grow" { property: "scale" from: 1 to: 5 duration: 1 loop: infinite }`, 'Jug'],
    ['makes the vase drift', 'color: "blue"', 'color: "blue"\n animation "drift" { property: "position.x" from: 0 to: 5 duration: 1 loop: infinite }', 'Vase'],
    ['gives the jug an inside', JUG, `${JUG}\n inside: "water"`, 'Jug'],
    ['gives the jug a trait', JUG, `${JUG}\n @throwable`, 'Jug'],
  ])('asks when it %s', (_what, from, to, name) => {
    expect(KITCHEN).toContain(from);
    const answer = made(KITCHEN.replace('"white"', '"red"').replace(from, to));
    const question = unasked(plan, answer);
    expect(question?.say).toContain(name);
    expect(unasked(planFor(kitchen, '', undefined, question!.offers[0]), answer)).toBeNull();
  });
  it('and not about a kind that thing does not ask about', () => {
    for (const more of ['animation "blush" { property: "color" from: "#00ff00" to: "#ff0000" duration: 1 loop: infinite }', 'animation "drift" { property: "position.x" from: 0 to: 5 duration: 1 loop: infinite }', 'roughness: 0.2', '@glowing'])
      expect(unasked(plan, made(KITCHEN.replace(JUG, `${JUG}\n ${more}`))), more).toBeNull();
  });
});
