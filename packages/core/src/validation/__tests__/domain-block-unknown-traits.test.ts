/**
 * HS1006 on domain blocks (`simulation "A" @x { @y }`). The `.holo` parser keeps their traits as
 * plain names, and the `.hsplus` parser passes over a domain block inside a composition or an
 * object, so neither once said a misspelled trait there.
 */
import { describe, expect, it } from 'vitest';
import { validateCanonicalSource } from '../CanonicalSourceValidator';
import { collectTraitUses } from '../KnownTraits';
import * as parser from '../../parser/index';
import { KEYWORDS } from '../../parser/composition/tokens';
import { HoloCompositionParser } from '../../parser/HoloCompositionParser';
import { HoloScriptPlusParser } from '../../parser/HoloScriptPlusParser';
// @ts-expect-error -- plain .mjs without types
import { analyze } from '../../../strict/holo_strict.mjs';

type Found = { code?: string; line?: number; column?: number; message: string };
const said = (list: Found[]) =>
  list
    .filter((d) => d.code === 'HS1006')
    .map((d) => `${d.line}:${d.column} ${/"@([^"]+)"/.exec(d.message)?.[1]}`);
const canonical = (source: string, fileName: string, knownTraits?: string[]) =>
  validateCanonicalSource({ source, fileName, knownTraits });
const readers: Record<string, (source: string) => string[]> = {
  '.holo': (source) => said(canonical(source, 't.holo').warnings),
  '.hsplus': (source) => said(canonical(source, 't.hsplus').warnings),
  parseHolo: (source) =>
    said(
      parser.parseHolo(source).warnings.map((w) => ({
        ...w,
        line: w.loc?.line,
        column: w.loc?.column,
      }))
    ),
  strict: (source) => said(analyze(source, parser).diagnostics),
};

/** Where `@nope_xyz` is written in a source, as the readers say it. */
const written = (source: string) =>
  source
    .split('\n')
    .flatMap((text, line) =>
      [...text.matchAll(/@nope_xyz/g)].map((at) => `${line + 1}:${at.index + 1} nope_xyz`)
    );
const PLACES: Record<string, (block: string) => string> = {
  'in a composition': (block) => `composition "T" {\n  ${block}\n}\n`,
  'in an object': (block) => `composition "T" {\n  object "O" {\n    ${block}\n  }\n}\n`,
  'at the top of a file': (block) => `${block}\n`,
};
const FORMS: Record<string, (word: string) => string> = {
  bare: (word) => `${word} "A" {\n@nope_xyz\n}`,
  'bare, indented': (word) => `${word} "A" {\n      @nope_xyz\n      x: 1\n}`,
  'with (...)': (word) => `${word} "A" { @nope_xyz(a: 1) }`,
  'with {...}': (word) => `${word} "A" { @nope_xyz { a: 1 } }`,
  'before the {': (word) => `${word} "A" @nope_xyz {\n x: 1\n}`,
  'before the {, with (...)': (word) => `${word} "A" @nope_xyz(a: 1) {\n x: 1\n}`,
  'in both places': (word) => `${word} "A" @nope_xyz(a: { b: 1 }) {\n  @nope_xyz\n}`,
  'on a block with no name': (word) => `${word} {\n  @nope_xyz\n}`,
};
const DOMAIN_WORDS = Object.keys(KEYWORDS).filter((word) =>
  HoloCompositionParser.opensDomainBlock(word, false)
);

describe.each(Object.keys(PLACES))('a misspelled trait on a domain block %s', (place) => {
  it.each(Object.keys(FORMS))('%s: every reader says it, once, at its @', (form) => {
    for (const word of ['simulation', 'sensor', 'rigidbody', 'pipeline', 'pcg_graph']) {
      const source = PLACES[place](FORMS[form](word));
      for (const [reader, read] of Object.entries(readers)) {
        expect(read(source), `${reader}: ${source}`).toEqual(written(source));
      }
    }
  });

  it('and so does every other domain word, in both readers', () => {
    expect(DOMAIN_WORDS.length).toBeGreaterThan(150);
    for (const word of DOMAIN_WORDS) {
      const source = PLACES[place](FORMS['in both places'](word));
      expect(readers['.holo'](source), `.holo: ${source}`).toEqual(written(source));
      expect(readers['.hsplus'](source), `.hsplus: ${source}`).toEqual(written(source));
    }
  });
});

// `data "A" { ... }` is a domain block in a composition: a name makes any word without a meaning one.
it.each(Object.keys(FORMS).filter((form) => !form.includes('no name')))(
  'a named block whose word the grammar does not know, in a composition, %s',
  (form) => {
    for (const word of ['data', 'fdtd_simulation']) {
      const source = PLACES['in a composition'](FORMS[form](word));
      for (const [reader, read] of Object.entries(readers)) {
        expect(read(source), `${reader}: ${source}`).toEqual(written(source));
      }
    }
  }
);

describe('only a misspelled trait is said, and only as a warning', () => {
  const inBlock = (trait: string) =>
    `composition "T" {\n  data "A" @${trait} {\n    @${trait}\n  }\n}`;

  it('a known trait is not said, in any spelling', () => {
    for (const trait of ['grabbable', 'Grabbable', 'spatial_audio', 'spatialAudio']) {
      for (const read of Object.values(readers)) expect(read(inBlock(trait)), trait).toEqual([]);
    }
  });

  it('nor is one the file declares, or the caller passes', () => {
    const declares = '@trait { name: "@made_here_xyz" }';
    const use = inBlock('made_here_xyz');
    for (const source of [
      `${declares}\n${use}`,
      use.replace('\n}', `\n  data "B" { ${declares} }\n}`),
    ]) {
      for (const reader of ['.holo', 'parseHolo', 'strict']) {
        expect(readers[reader](source), `${reader}: ${source}`).toEqual([]);
      }
    }
    for (const file of ['t.holo', 't.hsplus']) {
      expect(said(canonical(inBlock('nope_xyz'), file, ['nope_xyz']).warnings), file).toEqual([]);
    }
  });

  it('it refuses no file, in strict mode either', () => {
    expect(canonical(inBlock('nope_xyz'), 't.holo').valid).toBe(true);
    const inObject = PLACES['in an object'](FORMS.bare('rigidbody'));
    expect(canonical(inObject, 't.holo').valid).toBe(true);
    expect(canonical(inObject, 't.hsplus').valid).toBe(true);
    const strict = new HoloScriptPlusParser({ strict: true }).parse(inObject);
    expect(strict.errors).toEqual([]);
    expect(strict.warnings.map((w) => w.message).join()).toContain('@nope_xyz');
  });
});

describe('what the parser keeps of such a trait', () => {
  const block = (source: string) =>
    parser.parseHolo(`composition "T" {\n${source}\n}`).ast?.domainBlocks?.[0];

  it('a pcg_graph trait is not a node', () => {
    const graph = block('pcg_graph "G" {\n  @nope_xyz(a: 1)\n  scatter(mesh, 5) -> prune(x: 1)\n}');
    expect(graph?.traits).toEqual(['nope_xyz']);
    expect(graph?.properties['@nope_xyz']).toEqual({ a: 1 });
    expect((graph?.properties.nodes as { kind: string }[]).map((node) => node.kind)).toEqual([
      'scatter',
      'prune',
    ]);
  });

  it("a pipeline trait is the pipeline's own; an @ in a value or a step is not", () => {
    const pipeline = block(
      'pipeline "P" {\n  schedule: @daily\n  @nope_xyz\n  source S {\n    type: "rest"\n    @in_a_step\n  }\n}'
    );
    expect(pipeline?.traits).toEqual(['nope_xyz']);
    expect(pipeline?.pipelineAST?.schedule).toContain('daily');
    expect(pipeline?.pipelineAST?.steps.map((step) => step.kind)).toEqual(['source']);
  });
});

it('a check of settings does not get them by default: those before the { are not kept', () => {
  const { ast } = parser.parseHolo(
    'composition "T" {\n  data "A" @needs_key(ref: "vault:A") { x: 1 }\n}'
  );
  expect(collectTraitUses(ast)).toEqual([]);
  const [use] = collectTraitUses(ast, { domainBlocks: true });
  expect([use.name, use.trait.config]).toEqual(['needs_key', undefined]);
  // So this correct program is not refused for a `ref` that only the parser left out.
  const source = 'composition "T" {\n  data "A" @needs_key(ref: "vault:A") { x: 1 }\n}';
  expect(canonical(source, 't.holo').errors).toEqual([]);
});
