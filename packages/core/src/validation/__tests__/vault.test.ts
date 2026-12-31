/** HS1017: what a `vault` block has to say (src/validation/VaultCheck.ts, docs/proposals/vault.md). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { validateCanonicalSource } from '../CanonicalSourceValidator';

// Every planted value holds this word, so a message that repeats one is caught.
const PLANTED = 'planted';
const HOUSE = `vault "House" {
  tier: "device"
  owner: "infra"
  serves: ["vault:A", "infra://mcp/B"]
}`;
const SECOND = 'vault "Shop" { tier: "store", owner: "alice", serves: ["vault:C"] }';
const need = {
  holo: (ref: string) => `object "R" {\n  @needs_key { ref: "${ref}" }\n}`,
  hsplus: (ref: string) => `object "R" @needs_key { ref: "${ref}" } {\n  geometry: "cube"\n}`,
};
type Surface = 'holo' | 'hsplus';
type Place = 'top' | 'inside';
const program = (surface: Surface, place: Place, vault: string, ref = 'vault:A') => {
  const object = need[surface](ref);
  if (place === 'inside') return `composition "T" {\n${vault}\n${object}\n}`;
  return `${vault}\n${surface === 'holo' ? `composition "T" {\n${object}\n}` : object}`;
};
const check = (source: string, surface: Surface) => validateCanonicalSource({ source, surface });
const vaults = (list: { code?: string }[]) => list.filter((d) => d.code === 'HS1017');

const allowed: [string, string][] = [
  ['a vault', HOUSE],
  [
    'a name and a tier without quotes',
    HOUSE.replace('"House"', 'house').replace('"device"', 'device'),
  ],
  ['two vaults', `${HOUSE}\n${SECOND}`],
  ['an agent as the owner', HOUSE.replace('"infra"', '"infra://agent/claude1"')],
  ['a comment and a text that say vault', `// vault { old }\n${HOUSE}`],
];

const refused: [string, string, RegExp][] = [
  ['no name', HOUSE.replace('"House" ', ''), /no name/],
  ['two of one name', `${HOUSE}\n${SECOND.replace('Shop', 'house')}`, /two vaults of this name/],
  ['no tier', HOUSE.replace(/ {2}tier.*\n/, ''), /`tier` must be/],
  ['a tier there is not', HOUSE.replace('device', 'car'), /`tier` must be/],
  ['no owner', HOUSE.replace(/ {2}owner.*\n/, ''), /`owner` must be/],
  ['an address as the owner', HOUSE.replace('"infra"', '"planted@example.com"'), /`owner` must be/],
  ['no serves', HOUSE.replace(/ {2}serves.*\n/, ''), /`serves` must be a list/],
  ['an empty serves', HOUSE.replace(/\[.*\]/, '[]'), /`serves` must be a list/],
  [
    'one pointer that is not in a list',
    HOUSE.replace(/\[.*\]/, '"vault:A"'),
    /`serves` must be a list/,
  ],
  ['a pasted value', HOUSE.replace('infra://mcp/B', 'planted-value'), /not a pointer/],
  [
    'a value joined from pieces',
    HOUSE.replace('"infra://mcp/B"', '"vault:" + "planted"'),
    /not a pointer/,
  ],
  ['a setting nothing reads', HOUSE.replace('tier', 'value: "planted"\n  tier'), /nothing reads/],
  ['an object inside', HOUSE.replace('tier', 'object "planted" { }\n  tier'), /nothing reads/],
  [
    'a setting hidden by a second',
    HOUSE.replace('tier', 'owner: "planted"\n  tier'),
    /written twice/,
  ],
  [
    'a key listed twice in one vault',
    HOUSE.replace('infra://mcp/B', 'infra://x/A'),
    /already listed/,
  ],
  [
    'a key listed in two vaults',
    `${HOUSE}\n${SECOND.replace('vault:C', 'vault:B')}`,
    /already listed/,
  ],
];

describe.each([
  ['holo', 'top'],
  ['holo', 'inside'],
  ['hsplus', 'top'],
  ['hsplus', 'inside'],
] as const)('.%s, %s', (surface, place) => {
  it.each(allowed)('%s passes, with no warning', (_, vault) => {
    const result = check(program(surface, place, vault), surface);
    expect([...result.errors, ...result.warnings]).toEqual([]);
  });

  it.each(refused)('%s is refused, and not repeated', (_, vault, says) => {
    const result = check(program(surface, place, vault), surface);
    expect(result.valid).toBe(false);
    const found = vaults(result.errors);
    expect(found.map((d) => (d as { message: string }).message).join()).toMatch(says);
    expect(JSON.stringify(found)).not.toContain(PLANTED);
  });

  it('a key that no vault serves is refused at the need, whichever way it is pointed to', () => {
    const says = (ref: string) =>
      vaults(check(program(surface, place, HOUSE, ref), surface).errors);
    expect(says('vault:Z')).toMatchObject([{ message: expect.stringMatching(/no vault/) }]);
    expect(says('vault:B')).toEqual([]);
    expect(says('infra://A')).toEqual([]);
  });
});

describe('where it stands', () => {
  it.each([
    ['holo', 'an object', `composition "T" { object "S" {\n${HOUSE}\n} }`],
    ['holo', 'a scene', `composition "T" { scene "S" {\n${HOUSE}\n} }`],
    ['hsplus', 'an object', `object "S" {\n${HOUSE}\n}`],
  ] as const)('.%s: inside %s nothing reads it, so it is refused', (surface, _, source) => {
    expect(vaults(check(source, surface).errors)).toMatchObject([
      { line: 2, column: 1, message: expect.stringMatching(/where nothing reads it/) },
    ]);
  });

  it('points at the vault at fault', () => {
    const source = program('holo', 'inside', `${HOUSE}\n${SECOND.replace('store', 'car')}`);
    expect(vaults(check(source, 'holo').errors)).toMatchObject([{ line: 7, column: 1 }]);
  });

  it('parseHolo refuses it too', () => {
    const bad = parseHolo(program('holo', 'inside', HOUSE.replace('device', 'car')));
    expect(bad.success).toBe(false);
    expect(vaults(bad.errors)).toHaveLength(1);
    expect(parseHolo(program('holo', 'inside', HOUSE)).success).toBe(true);
  });

  it('the word still works as a name and as a setting', () => {
    for (const surface of ['holo', 'hsplus'] as const) {
      const source = 'composition "T" {\n  vault: "x"\n  object "vault" { vault: "y" }\n}';
      expect(check(source, surface).valid).toBe(true);
    }
  });

  it('without a vault, a need stands on its own', () => {
    expect(check(`composition "T" {\n${need.holo('vault:Z')}\n}`, 'holo').valid).toBe(true);
  });
});

it('the example in the document passes', () => {
  const text = readFileSync(join(__dirname, '../../../../../docs/proposals/vault.md'), 'utf8');
  const source = /```holo\n([\s\S]*?)```/.exec(text)?.[1] ?? '';
  expect(source).toContain('vault "House"');
  expect(check(source, 'holo')).toMatchObject({ valid: true, warnings: [] });
});
