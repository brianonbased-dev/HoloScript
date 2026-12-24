/** Check 5 of the controls design, and the language cleanup around it: one list for each thing. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DERIVED_TRAIT_SCHEMAS } from '../../../compiler/identity/derived-trait-schemas.generated';
import { validateCanonicalSource } from '../../../validation/CanonicalSourceValidator';
import { collectTraitUses } from '../../../validation/KnownTraits';
import { LOCOMOTION_MODES, isLocomotionMode } from '../../locomotion/LocomotionActions';
import { MOVES } from '../ViewsAndMoves';

const TRAITS = path.join(__dirname, '../..');
const declared = (file: string) => readFileSync(path.join(TRAITS, file), 'utf8');
const schema = (name: string) => DERIVED_TRAIT_SCHEMAS.find((one) => one.name === name)!;
const prop = (trait: string, name: string) => schema(trait).properties!.find((one) => one.name === name);
const holo = (body: string) => validateCanonicalSource({ source: `composition "A" { object "B" { geometry: "cube" ${body} } }`, surface: 'holo' });

describe('movement styles', () => {
  it("@locomotion's own list is the master list", () => {
    const [, said] = /mode: enum\(([^)]*)\)/.exec(declared('locomotion.holo'))!;
    expect(said.split('|').map((one) => one.trim().replace(/"/g, ''))).toEqual([...LOCOMOTION_MODES]);
  });
  it('and so is the one checks are made from', () => {
    expect(prop('locomotion', 'mode')!.enumValues).toEqual([...LOCOMOTION_MODES]);
  });
  it('every move that is a movement style is in it', () => {
    for (const [name, { is }] of Object.entries(MOVES)) if ('mode' in is) expect(isLocomotionMode(is.mode), name).toBe(true);
  });
});

describe('one trait for keys', () => {
  it('@input_mapper is @input_map under an older name, and says so', () => {
    const { valid, warnings } = holo('@input_mapper(device: "gamepad")');
    expect(valid).toBe(true);
    expect(warnings.map(({ code, message }) => `${code} ${message}`)).toEqual([expect.stringMatching(/^HS1013 "@input_mapper" is an older name for "@input_map"/)]);
    expect(holo('@input_map(device: "gamepad")').warnings).toEqual([]);
  });
  it('loads as @input_map, with its older settings under their new names', () => {
    const { ast } = holo('@input_mapper(dead_zone: 0.2, profile: "gamepad", bindings: [{ action: "jump", key: "Space" }, { action: "jump", key: "A" }])') as { ast: { objects: { traits: unknown[] }[] } };
    expect(ast.objects[0].traits).toEqual([expect.objectContaining({ name: 'input_map', config: { deadzone: 0.2, device: 'gamepad', bindings: { jump: ['Space', 'A'] } } })]);
  });
  it('in .hsplus too', () => {
    const { warnings, ast } = validateCanonicalSource({ source: 'object pad @input_mapper(dead_zone: 0.2) {}', surface: 'hsplus' });
    expect(warnings.map(({ code }) => code)).toEqual(['HS1013']);
    expect(collectTraitUses(ast)).toEqual([expect.objectContaining({ trait: expect.objectContaining({ name: 'input_map', config: { deadzone: 0.2 } }) })]);
  });
});

describe('@character_controller', () => {
  it('says what CharacterTrait.ts can do: crouch and sprint', () => {
    for (const name of ['can_crouch', 'crouch_height_m', 'crouch_speed_mps', 'can_sprint', 'sprint_speed_mps', 'is_crouching', 'is_sprinting'])
      expect(prop('character_controller', name), name).toBeDefined();
  });
});
