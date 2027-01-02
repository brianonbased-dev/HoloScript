/**
 * The checks that judge a trait's settings (HS1011, HS1013, HS1014, HS1015, HS1017, HS1018, HS1019)
 * give a trait on a domain block (`data "A" @x(...) { @y(...) }`) the answer it gets on an object.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateCanonicalSource } from '../CanonicalSourceValidator';
import { collectTraitUses } from '../KnownTraits';
import * as parser from '../../parser/index';
import type { HoloDomainBlock } from '../../parser/HoloCompositionTypes';
import { HoloScriptPlusParser } from '../../parser/HoloScriptPlusParser';
// @ts-expect-error -- plain .mjs without types
import { analyze } from '../../../strict/holo_strict.mjs';

const RULES = { g: ['face'] };
type Said = { code?: string; line?: number; column?: number; severity?: string };
const show = (list: Said[]) =>
  list
    .filter((d) => d.code !== 'HS1006')
    .map((d) => `${d.code} ${d.line}:${d.column}`)
    .sort();
const canonical = (source: string, fileName = 't.holo') => {
  const r = validateCanonicalSource({ source, fileName, consentRules: RULES });
  return show([...r.errors, ...r.warnings]);
};
// The table strict/index.mjs builds for it.
const likenessSources = {
  ...parser.LIKENESS_SOURCES,
  ...parser.SOURCE_GATED_TRACKING,
  avatar_embodiment: 'body',
};
// It says every warning of the parser's as HS1008, on an object too.
const strict = (source: string) =>
  show(analyze(source, { ...parser, likenessSources }, { consentRules: RULES }).diagnostics);

const VAULT = 'vault "House" {\n  tier: "device"\n  owner: "infra"\n  serves: ["vault:A"]\n}';
const ACTION = (body: string) => `logic {\naction go(question) {\n${body}\n}\n}`;
const BORROW = ACTION('borrow key from "vault:A" for ask until "5m" {\nask(key, question)\n}');
const REVOKE = ACTION('revoke "vault:A"');

/** What is written, and around it; then the code it is given on an object, or none. */
const CASES: [string, string, string, string[]][] = [
  ['a mass below zero', '@physics(mass: -5)', '', ['HS1014']],
  ['a mass', '@physics(mass: 5)', '', []],
  ['an unusual number', '@animated(speed: -0.4)', '', ['HS1014']],
  ['a pasted value for a key', '@needs_key(ref: "planted")', '', ['HS1015']],
  ['a key that is not named', '@needs_key(purpose: "ask")', '', ['HS1015']],
  ['a setting written twice', '@needs_key(ref: "planted", ref: "vault:A")', '', ['HS1015']],
  ['a pointer to a key', '@needs_key(ref: "vault:A")', '', []],
  ['a key no vault serves', '@needs_key(ref: "vault:B")', VAULT, ['HS1017']],
  ['a key a vault serves', '@needs_key(ref: "vault:A")', VAULT, []],
  ['a borrowed key that is asked for', '@needs_key(ref: "vault:A")', BORROW, []],
  ['a borrowed key that is not', '@needs_key(ref: "vault:B")', BORROW, ['HS1018']],
  ['a revoked key that is asked for', '@needs_key(ref: "vault:A")', REVOKE, []],
  ['a revoked key that is not', '@needs_key(ref: "vault:B")', REVOKE, ['HS1019']],
  ['a face with no claim', '@face_mesh', '', ['HS1011']],
  ['a face with a claim the rule allows', '@face_mesh @consent_gate(grant: "g")', '', []],
  ['a face with a claim it does not', '@face_mesh @consent_gate(grant: "h")', '', ['HS1011']],
  ['an avatar with no real person in it', '@avatar_embodiment(tracking_source: "headset")', '', []],
  ['a live source', '@face_tracking(source: "live_self")', '', []],
  ['a recording', '@face_tracking(source: "recording")', '', ['HS1011']],
  ['an older name', '@input_mapper(dead_zone: 0.2)', '', ['HS1013']],
];
const WORDS = ['data', 'simulation', 'sensor', 'pipeline', 'pcg_graph'];
const PLACES: Record<string, (word: string, traits: string) => string> = {
  'in its body': (word, traits) => `${word} "A" {\n  ${traits}\n}`,
  'in its body, with {...}': (word, traits) =>
    `${word} "A" {\n  ${traits.replace(/\(/g, ' { ').replace(/\)/g, ' }')}\n}`,
  'before its {': (word, traits) => `${word} "A" ${traits} {\n  x: 1\n}`,
  'inside an object': (_, traits) => `object "O" {\n  rigidbody "A" {\n    ${traits}\n  }\n}`,
};
const inScene = (block: string, more: string) => `composition "T" {\n${block}\n${more}\n}`;
const codes = (list: string[]) => list.map((one) => one.split(' ')[0]);
const places = (list: string[]) => list.map((one) => one.split(' ')[1]);

describe.each(CASES)('%s', (_, traits, more, expected) => {
  const onObject = inScene(`object "A" {\n  ${traits}\n}`, more);

  it('on an object', () => {
    expect(codes(canonical(onObject))).toEqual(expected);
  });

  it.each(Object.keys(PLACES))(
    'on a domain block, %s: the same, and the strict layer agrees',
    (place) => {
      for (const word of WORDS) {
        const source = inScene(PLACES[place](word, traits), more);
        const said = canonical(source);
        expect(codes(said), source).toEqual(expected);
        expect(codes(strict(source)), source).toEqual(codes(strict(onObject)));
        expect(places(strict(source)), source).toEqual(places(said));
      }
    }
  );

  // `.hsplus` has no HS1011, and refuses each `borrow` and `revoke`, whatever the trait is on.
  if (!expected.includes('HS1011') && !more.startsWith('logic')) {
    it('in .hsplus, on a block inside an object: the same', () => {
      const source = `${more}\n${PLACES['inside an object']('', traits)}`;
      expect(codes(canonical(source, 't.hsplus')), source).toEqual(expected);
    });
  }
});

describe('with the same trait on a block and on an object after it, each has its own place', () => {
  it('HS1015', () => {
    const source = `composition "T" {
  data "A" @needs_key(ref: "vault:A") {
    @needs_key(ref: "planted")
  }
  object "B" {
    @needs_key { ref: "vault:A" }
  }
}`;
    expect(canonical(source)).toEqual(['HS1015 3:16']);
    expect(strict(source)).toEqual(['HS1015 3:16']);
  });

  it('HS1011, each with its own reason', () => {
    const source = `composition "T" {
  data "A" {
    @face_mesh
  }
  object "B" {
    @face_mesh
    @consent_gate(grant: "h")
  }
}`;
    const reasons = (list: { line?: number; message: string }[]) =>
      list.map(
        ({ line, message }) => `${line} ${/no claim/.test(message) ? 'no claim' : 'no yes'}`
      );
    const expected = ['3 no claim', '6 no yes'];
    expect(reasons(validateCanonicalSource({ source, fileName: 't.holo' }).errors)).toEqual(
      expected
    );
    expect(reasons(analyze(source, { ...parser, likenessSources }).diagnostics)).toEqual(expected);
  });
});

describe('what the parsers keep', () => {
  const block = (source: string) =>
    parser.parseHolo(`composition "T" {\n${source}\n}`).ast!.domainBlocks![0];

  it('each written trait with its own settings, and the names and settings compilers read as before', () => {
    const { traits, traitNodes, properties } = block(
      'data "A" @networked(rate: 1) @synced {\n  @networked(rate: 2)\n  @networked { rate: 3 }\n  @owned\n}'
    );
    expect(traits).toEqual(['networked', 'synced', 'networked', 'networked', 'owned']);
    expect(traitNodes?.map(({ name, config }) => [name, config])).toEqual([
      ['networked', { rate: 1 }],
      ['synced', {}],
      ['networked', { rate: 2 }],
      ['networked', { rate: 3 }],
      ['owned', {}],
    ]);
    expect(properties).toEqual({ '@networked': { rate: 3 } });
  });

  it('an older name is changed in all three places, so what the warning says is so', () => {
    const { traits, traitNodes, properties } = block(
      'data "A" @input_mapper(dead_zone: 0.1) {\n  @input_mapper(dead_zone: 0.2)\n  x: 1\n}'
    );
    expect(traits).toEqual(['input_map', 'input_map']);
    expect(traitNodes?.map(({ name, config }) => [name, config])).toEqual([
      ['input_map', { deadzone: 0.1 }],
      ['input_map', { deadzone: 0.2 }],
    ]);
    expect(properties).toEqual({ x: 1, '@input_map': { deadzone: 0.2 } });
    // Written under both names, compilers keep what they read under the one it has now.
    const both = block(
      'data "A" {\n  @input_map(deadzone: 0.3)\n  @input_mapper(dead_zone: 0.2)\n}'
    );
    expect(both.properties).toEqual({ '@input_map': { deadzone: 0.3 } });
  });

  it('a module, whose body is not read, keeps the traits before it', () => {
    const scene = (ref: string) =>
      `composition "T" {\n  module "M" @needs_key(ref: "${ref}") { let x = 1 }\n}`;
    expect(canonical(scene('planted'))).toEqual(['HS1015 2:25']);
    expect(canonical(scene('vault:A'))).toEqual([]);
  });

  it('settings that cannot be read are refused before the {, as on an object', () => {
    const said = (source: string) => parser.parseHolo(source).errors.map(({ message }) => message);
    for (const word of ['data', 'object']) {
      const [message] = said(`composition "T" {\n  ${word} "A" @networked(rate: 20hz) { x: 1 }\n}`);
      expect(message).toContain('"20hz" is not a number');
    }
  });

  it('of a .hsplus block that is passed over, only the traits and their settings', () => {
    const read = (traits: string, strict: boolean) =>
      new HoloScriptPlusParser({ strict }).parse(
        `object "O" {\n  rigidbody "A" {\n    ${traits}\n  }\n}`
      );
    for (const settings of ['{ = : }', '(rate: )', '(rate: ${rate + 1})', '{ @nope }']) {
      for (const mode of [true, false]) {
        const { errors, warnings } = read(`@networked${settings}`, mode);
        expect(errors, settings).toEqual([]);
        expect(warnings, settings).toHaveLength(settings.includes('@nope') ? 1 : 0);
      }
    }
    const { ast } = read('@physics(mass: 2) @networked { a: @synced } @owned', true);
    const uses = collectTraitUses(ast).map(({ name, trait }) => [name, trait.config]);
    expect(uses.map(([name]) => name)).toEqual(['physics', 'networked', 'owned']);
    expect(uses[0][1]).toEqual({ mass: 2 });
  });

  it('settings thousands deep are passed over, and the next trait is still read', () => {
    const deep = (levels: number) =>
      `object "O" {\n  rigidbody "A" {\n${'@x { '.repeat(levels)}${'} '.repeat(levels)}\n    @physics(mass: -5)\n  }\n}`;
    for (const levels of [60, 3000]) {
      const { ast } = new HoloScriptPlusParser().parse(deep(levels));
      expect(collectTraitUses(ast).map(({ name }) => name)).toEqual(['x', 'physics']);
      expect(codes(canonical(deep(levels), 't.hsplus'))).toContain('HS1014');
    }
  });

  const repo = path.resolve(__dirname, '../../../../..');
  it('in every tracked .holo file, the traits kept with settings are the names kept without', () => {
    const files = execFileSync('git', ['ls-files', '--', '*.holo'], {
      cwd: repo,
      encoding: 'utf8',
    });
    let blocks = 0;
    const look = (node: unknown, file: string) => {
      if (!node || typeof node !== 'object') return;
      const one = node as HoloDomainBlock;
      if (one.type === 'DomainBlock') {
        blocks++;
        expect(
          one.traitNodes?.map(({ name }) => name),
          file
        ).toEqual(one.traits);
      }
      for (const value of Object.values(node)) look(value, file);
    };
    for (const file of files.split('\n').filter(Boolean)) {
      look(
        new parser.HoloCompositionParser().parse(readFileSync(path.join(repo, file), 'utf8')).ast,
        file
      );
    }
    expect(blocks).toBeGreaterThan(900);
  });
});

it('a list of trait uses has those of domain blocks, each once', () => {
  const { ast } = parser.parseHolo(
    'composition "T" {\n  data "A" @synced {\n    @networked(rate: 2)\n    object "B" { @grabbable }\n  }\n}'
  );
  expect(collectTraitUses(ast).map(({ name }) => name)).toEqual([
    'synced',
    'networked',
    'grabbable',
  ]);
});
