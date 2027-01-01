/** The house search: each thing it relies on, on small projects made for it. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { readProjectLines } from '../code-lines';
import { FilePicker } from '../file-picker';
import { placesByHouse, unknownName } from '../house-search';
import { distinctWords } from '../HybridRetrieval';
import type { ProjectWords } from '../is-it-here';
import { chunkText } from '../text-chunks';
import type { ExternalSymbolDefinition } from '../types';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** Lines about nothing in particular, each with its own words. */
const walks = (count: number, name = 'path'): string[] =>
  Array.from({ length: count }, (_, i) => `${name}${i}(hill${i});`);

function project(files: Record<string, string[]>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-house-'));
  made.push(root);
  for (const [name, lines] of Object.entries(files))
    fs.writeFileSync(path.join(root, name), lines.join('\n'));
  const ask =
    (whole: boolean) =>
    (query: string, max = 10, includeWeak = false, words?: ProjectWords, onDoubt?: () => void) =>
      placesByHouse(
        root,
        Object.keys(files),
        query,
        max,
        includeWeak,
        words,
        undefined,
        whole,
        undefined,
        onDoubt
      );
  // How passages are chosen shows best when they are shown whole.
  return Object.assign(ask(true), { short: ask(false) });
}

it('shows a setting by itself, though its passage is about other things', async () => {
  const ask = project({
    'mail.ts': [...walks(40), 'const RETRY_LIMIT = 4;', ...walks(40, 'lane')],
    'notes.md': ['A retry is a second try.', '', ...walks(60, 'road')],
  });
  // Room for one passage, and the notes take it: only the line itself can show the setting.
  const found = await ask('how many times does it retry', 1);
  expect(found).toContainEqual(
    expect.objectContaining({ file: 'mail.ts', line: 41, text: 'const RETRY_LIMIT = 4;' })
  );
});

it('follows words the project uses together', async () => {
  const pair = 'A badge is a token you carry.';
  const ask = project({
    'notes.md': [pair, ...walks(20), pair, ...walks(20, 'lane'), pair, ...walks(1200, 'road')],
    'keys.ts': [...walks(30, 'track'), 'const TOKEN_HOURS = 8;', ...walks(30, 'trail')],
  });
  const texts = (await ask('when does my badge expire', 1)).map(({ text }) => text);
  expect(texts).toContain('const TOKEN_HOURS = 8;');
});

it('gives no answer about things the project never mentions, unless asked for weak ones', async () => {
  const files = { 'shop.ts': ['// the parcel desk', ...walks(3000)] };
  const ask = project(files);
  const question = 'which parcel elephant symphony';
  expect(await ask(question)).toEqual([]);
  expect((await ask(question, 10, true))[0].text).toContain('parcel desk');
  expect(await ask('elephant symphony quartet', 10, true)).toEqual([]);
  // In a small project a missing word says little.
  const small = project({ 'shop.ts': files['shop.ts'].slice(0, 40) });
  expect((await small(question))[0].text).toContain('parcel desk');
});

it('gives no answer when only stray words from many files match', async () => {
  const words = ['parcel', 'courier', 'stamp', 'ledger', 'warehouse'];
  const files = Object.fromEntries(
    words.map((word, i) => [`${word[0]}${i}.ts`, [...walks(600, `lane${i}n`), `the ${word}`]])
  );
  const question = 'parcel courier stamp ledger warehouse';
  expect(await project(files)(question)).toEqual([]);
  const together = { ...files, 'desk.ts': ['parcel courier', 'stamp ledger'] };
  expect((await project(together)(question))[0].file).toBe('desk.ts');
});

it('keeps replies short, and keys and tests out of them', async () => {
  const secret = 'sk' + '-ant-' + 'qz7k'.repeat(10);
  const long = (i: number) => `// parcel ${i} ${'waits quietly '.repeat(10)}`;
  const ask = project({
    'post.ts': [
      `const parcelKey = '${secret}';`,
      ...Array.from({ length: 200 }, (_, i) => long(i)),
    ],
    'post.test.ts': [...walks(40), 'const parcelLimit = 99;', ...walks(40, 'lane')],
  });
  const found = await ask('where does a parcel wait');
  const texts = found.map(({ text }) => text);
  expect(texts.join('')).not.toContain(secret);
  expect(texts.join('')).toContain('REDACTED');
  expect(texts).not.toContain('const parcelLimit = 99;');
  expect(texts[0].split('\n').length).toBeLessThanOrEqual(16);
  expect(texts.slice(1).every((text) => text.split('\n').length <= 8)).toBe(true);
  expect(texts.join('').length).toBeLessThanOrEqual(2400);
  expect(found.length).toBeGreaterThan(1);
});

it('shows the best passage whole and only the fitting part of the others', async () => {
  const ask = project({
    'post.md': ['The parcel desk opens for a parcel at nine.', ...walks(15)],
    'yard.md': [...walks(5, 'lane'), 'A parcel desk.', ...walks(10, 'road')],
  });
  const [first, second] = await ask('where is the parcel desk');
  expect(first).toMatchObject({ file: 'post.md', line: 1 });
  expect(first.text.split('\n')).toHaveLength(16);
  expect(second.file).toBe('yard.md');
  expect(second.text).toContain('A parcel desk.');
  expect(second.text.split('\n')).toHaveLength(8);
});

describe('a short reply', () => {
  const desk = (n: number) => `// parcel desk ${n} ${'waits quietly '.repeat(4)}`;

  it('shows the lines that answer, not the passages around them', async () => {
    const ask = project({
      'post.md': ['The parcel desk opens for a parcel at nine.', ...walks(15)],
      'yard.md': [...walks(5, 'lane'), 'A parcel desk.', ...walks(10, 'road')],
      'mail.ts': [...walks(40), 'const PARCEL_DESK_LIMIT = 4;', ...walks(40, 'lane')],
    });
    const found = await ask.short('where is the parcel desk');
    const at = (name: string) => found.find(({ file }) => file === name);
    expect(at('post.md')?.text).toContain('The parcel desk opens for a parcel at nine.');
    expect(at('yard.md')?.text).toContain('A parcel desk.');
    expect(at('mail.ts')?.text).toContain('const PARCEL_DESK_LIMIT = 4;');
    // At most the two lines on either side, which may complete the answer.
    for (const { text } of found) expect(text.split('\n').length).toBeLessThanOrEqual(5);
    expect(found.every(({ value }, i) => i === 0 || value <= found[0].value + 0.3)).toBe(true);
  });

  it('stays within its size, shows no text twice and no more files than asked for', async () => {
    const files = Object.fromEntries(
      Array.from({ length: 6 }, (_, f) => [
        `post${f}.ts`,
        ['// The parcel desk is here.', ...Array.from({ length: 40 }, (_, i) => desk(f * 40 + i))],
      ])
    );
    const ask = project(files);
    const found = await ask.short('parcel desk', 3);
    const texts = found.flatMap(({ text }) => text.split('\n'));
    expect(texts.length).toBeGreaterThan(3);
    expect(new Set(texts).size).toBe(texts.length);
    expect(texts.join('').length).toBeLessThanOrEqual(800);
    expect(new Set(found.map(({ file }) => file)).size).toBeLessThanOrEqual(3);
    expect((await ask('parcel desk', 3)).map(({ text }) => text).join('').length).toBeGreaterThan(
      1600
    );
  });

  it('joins lines that follow each other, each at its own place', async () => {
    const lines = [...walks(30), '// The parcel desk', 'const PARCEL_DESK = 4;', ...walks(30, 'b')];
    const ask = project({ 'post.ts': lines });
    const found = await ask.short('parcel desk');
    expect(found).toHaveLength(1);
    expect(found[0].text).toContain('// The parcel desk\nconst PARCEL_DESK = 4;');
    for (const { line, text } of found)
      expect(lines.slice(line - 1, line - 1 + text.split('\n').length).join('\n')).toBe(text);
  });

  it('shows where a near copy differs, but not the line they share twice', async () => {
    const shared = '// The parcel desk closes early.';
    const ask = project({
      'one.ts': [shared, 'const hour = 9;', ...walks(20)],
      'two.ts': [shared, 'const hour = 7;', ...walks(20)],
    });
    const texts = (await ask.short('when does the parcel desk close')).map(({ text }) => text);
    expect(texts.join('\n')).toContain('hour = 9');
    expect(texts.join('\n')).toContain('hour = 7');
    expect(texts.filter((text) => text.includes(shared))).toHaveLength(1);
    expect(await ask.short('when does the parcel desk close', 1)).toHaveLength(1);
  });

  it('shows a setting whose own passage fits worse than many others', async () => {
    const note = [
      'How a retry works: a retry is a second try, and each retry waits.',
      ...walks(11),
    ];
    const ask = project({
      'notes.md': Array.from({ length: 30 }, () => note).flat(),
      'mail.ts': [...walks(40), 'const RETRY_LIMIT = 4;', ...walks(40, 'lane')],
    });
    const found = await ask.short('how many times does it retry');
    expect(found.map(({ text }) => text).join('\n')).toContain('RETRY_LIMIT = 4');
  });

  it('keeps a heading with the text below it', async () => {
    const ask = project({ 'post.md': ['# Parcel desk', '', 'The desk opens at nine.'] });
    expect(await ask.short('when does the parcel desk open')).toMatchObject([
      { line: 1, text: '# Parcel desk\n\nThe desk opens at nine.' },
    ]);
  });

  it('cuts a very long line to the part that answers', async () => {
    const pad = 'the road goes on and on '.repeat(30);
    const line = `${pad}the parcel desk opens at nine ${pad}`.trim();
    const [found] = await project({ 'post.md': [line], 'a.ts': ['x;'] }).short(
      'when does the parcel desk open'
    );
    expect(found.text).toContain('parcel desk opens at nine');
    expect(found.text.length).toBeLessThanOrEqual(200);
    expect(line).toContain(found.text);
  });
});

it('of two equal lines, puts the one whose file fits the question first', async () => {
  // Not a definition: those have a rule of their own.
  const line = 'desk.parcelLimit = 4;';
  const ask = project({
    'aa.ts': [...walks(40), line, ...walks(40, 'lane')],
    'bb.ts': ['// The courier weighs every parcel.', ...walks(39), line, ...walks(40, 'lane')],
  });
  const found = await ask('parcel limit for the courier', 1);
  expect(found.filter(({ text }) => text === line).map(({ file }) => file)).toEqual([
    'bb.ts',
    'aa.ts',
  ]);
});

it('gives no answer when words match by chance, judged by the whole project if known', async () => {
  const ask = project({
    'desk.ts': [...walks(1600), '// parcel courier', ...walks(1600, 'lane')],
    'yard.ts': [...walks(20, 'road'), '// ledger stamp'],
  });
  const question = 'parcel courier ledger stamp';
  const words = (rare: string[]): ProjectWords => ({
    files: 5000,
    holding: (word) => (rare.includes(word) ? 2 : 4000),
  });
  expect(await ask(question, 10, false, words(['parcel', 'courier']))).not.toEqual([]);
  expect(await ask(question, 10, false, words(['parcel', 'stamp']))).toEqual([]);
  expect(await ask(question, 10, true, words(['parcel', 'stamp']))).not.toEqual([]);
  // Unknown: the files at hand stand in for the project.
  expect(await ask(question)).not.toEqual([]);
});

it('puts the place that defines a thing before places that speak of it', async () => {
  const talk = ['The `ParcelDesk` takes a parcel at the desk.', 'Ask the ParcelDesk about it.'];
  const desk = [...walks(40), 'class ParcelDesk(Counter):', '    # Opens at nine.', ...walks(40)];
  const ask = project({
    'a_desk_example.py': [...desk, '# A file.', ...walks(9)],
    'guide.md': [...talk, ...walks(40), ...talk],
    'desk.py': desk,
    'weigh.md': ['Weigh the parcel.', ...walks(40), 'A parcel to weigh.', 'Weigh it, a parcel.'],
    'yard.py': [...walks(40), 'def weigh_parcel(scale):', ...walks(40)],
  });
  const [first] = await ask.short('In which file is ParcelDesk defined?');
  expect(first.file).toBe('desk.py');
  expect(first.text).toContain('class ParcelDesk(Counter):');
  // The example holds the same line: it is named by that line, not by whatever else it has.
  const both = await project({ 'a_example.py': desk, 'desk.py': desk }).short('ParcelDesk defined');
  expect(both.map(({ file }) => file).sort()).toEqual(['a_example.py', 'desk.py']);
  for (const { text } of both) expect(text).toContain('class ParcelDesk(Counter):');
  // Its name spells out the question, though nothing around it does.
  const [weigh] = await ask.short('which function should weigh a parcel');
  expect(weigh.file).toBe('yard.py');
  expect(weigh.text).toContain('def weigh_parcel(scale):');
});

it('shows the line that defines a thing, whatever is said below it', async () => {
  const say = (i: number): string =>
    `    # The parcel desk: file ${i} is where a parcel desk is defined, ${'as said '.repeat(12)}`;
  const about = Array.from({ length: 9 }, (_, i) => say(i));
  const ask = project({ 'desk.py': [...walks(40), 'class ParcelDesk:', '    a = b', ...about] });
  const found = await ask.short('In which file is the parcel desk class ParcelDesk defined?');
  expect(found.map(({ text }) => text).join('\n')).toContain('class ParcelDesk:');
});

it('has an answer about a name defined here, unless something else asked is unknown', async () => {
  const crowd = Object.fromEntries(
    Array.from({ length: 12 }, (_, i) => [`c${i}.ts`, [...walks(200), '// file', '// defined']])
  );
  const ask = project({ ...crowd, 'desk.ts': [...walks(40), 'export class ParcelDesk {'] });
  // Common words that never stand near the name: without the name this is chance.
  const words: ProjectWords = { files: 5000, holding: () => 4000 };
  const found = await ask.short('In which file is ParcelDesk defined?', 5, false, words);
  expect(found[0].file).toBe('desk.ts');
  expect(found[0].text).toContain('export class ParcelDesk {');
  const rare: ProjectWords = { files: 5000, holding: (word) => (word === 'zeppelin' ? 0 : 4000) };
  expect(await ask.short('the zeppelin of ParcelDesk', 5, false, rare)).toEqual([]);
});

it('names each of the best files, even when one of them could fill the reply', async () => {
  const say = (i: number): string =>
    `The parcel courier rule number ${i} says ${'what must be done by hand '.repeat(5)}`;
  // Enough to be the best passages all by itself.
  const many = Array.from({ length: 300 }, (_, i) => say(i));
  const other = (name: string) => [...walks(40), `${name}: the courier ${say(99)}`, ...walks(40)];
  const files = {
    'y.ts': ['y;'],
    'z.ts': ['x;'],
    'a.md': many,
    'b.md': other('Bee'),
    'c.md': other('Sea'),
    'd.md': other('Dee'),
  };
  const found = await project(files).short('what must a parcel courier do', 5);
  expect([...new Set(found.map(({ file }) => file))].sort()).toEqual([
    'a.md',
    'b.md',
    'c.md',
    'd.md',
  ]);
  // And the line that names it is one about the question.
  for (const { text } of found) expect(text).toMatch(/parcel|courier/);
  // As the reply is written: each file's name once, and a few signs for every further place.
  const chars = found.reduce((sum, { text }) => sum + text.length + 8, 4 * (34 - 8));
  expect(chars).toBeLessThan(900);
  for (const { file, line, text } of found)
    text.split('\n').forEach((part, i) => {
      expect(files[file as keyof typeof files][line - 1 + i]).toContain(part);
    });
});

it('names no more files than asked for', async () => {
  const more = Array.from({ length: 4 }, (_, i) => `So retry number ${i} when it fails.`);
  const ask = project({
    'mail.ts': [...walks(40), 'const RETRY_LIMIT = 4;', ...walks(40, 'lane')],
    'notes.md': [...walks(3, 'road'), 'A retry is a second try.', ...more],
  });
  // The notes are the best passage, but the line that says it comes from the other file.
  const found = await ask.short('how many times does it retry', 1);
  expect(found.map(({ file }) => file)).toEqual(['mail.ts']);
});

it('shows no line of a file twice', async () => {
  const ask = project({
    'post.ts': [...walks(5), '// The parcel desk', 'const PARCEL_LIMIT = 4;', ...walks(60)],
  });
  const found = await ask('parcel limit at the desk');
  const at = found.flatMap(({ line, text }) => text.split('\n').map((_, i) => line + i));
  expect(at).toContain(7);
  expect(new Set(at).size).toBe(at.length);
});

it('keeps read files for the next question, but never a stale, unmasked or unbounded one', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-kept-'));
  made.push(root);
  const file = path.join(root, 'a.ts');
  const secret = 'sk' + '-ant-' + 'qz7k'.repeat(10);
  fs.writeFileSync(file, `parcel one\nconst key = '${secret}';`);
  const date = new Date(1_700_000_000_000);
  fs.utimesSync(file, date, date);
  const first = await readProjectLines(root, 'a.ts');
  expect(await readProjectLines(root, 'a.ts')).toBe(first);
  expect(first.join('')).not.toContain(secret);

  // Same length and same date: only the file system's own mark tells.
  fs.writeFileSync(file, `parcel two\nconst key = '${secret}';`);
  fs.utimesSync(file, date, date);
  const second = await readProjectLines(root, 'a.ts');
  expect(second[0]).toBe('parcel two');

  for (let i = 0; i < 10; i++) {
    fs.writeFileSync(path.join(root, `big${i}.ts`), 'x '.repeat(500_000));
    await readProjectLines(root, `big${i}.ts`);
  }
  const again = await readProjectLines(root, 'a.ts');
  expect(again).toEqual(second);
  expect(again).not.toBe(second);
  fs.rmSync(file);
  expect(await readProjectLines(root, 'a.ts')).toEqual([]);
});

it('names what the project never uses, and never a name it does', async () => {
  const files: Record<string, string> = {
    'src/app/run.ts': 'const show_args = 1; const lastFailed = 2; const GRPOConfig = 3;',
    'src/pkg/__init__.py': 'shardcount = 4',
    'src/OPLoRAConfig.ts': 'const max_2024_rows = 5;',
    'notes.md': 'Pass --dry-run first.',
    'data.csv': `${'parcel,1\n'.repeat(8000)}late_column,2\n`,
  };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-names-'));
  made.push(root);
  const symbols = Object.entries(files).flatMap(([filePath, text]) => {
    fs.mkdirSync(path.dirname(path.join(root, filePath)), { recursive: true });
    fs.writeFileSync(path.join(root, filePath), text);
    const node = { name: filePath, type: 'file', filePath, line: 1, column: 0 };
    if (/\.(ts|py)$/.test(filePath)) return [{ ...node, words: distinctWords(text) }];
    return (chunkText(text, filePath).textChunks ?? []).map((chunk) => ({ ...node, ...chunk }));
  });
  const words = new FilePicker(symbols as ExternalSymbolDefinition[]).words();
  const ask = (name: string) => unknownName(root, `what does ${name} do here`, words);

  for (const name of [
    'show_args',
    'ShowArgs',
    '--show-args',
    'last_failed',
    'shard_count',
    '--dry-run',
  ])
    expect(await ask(name), name).toBeUndefined();
  for (const name of ['src/pkg/__init__.py', 'src/OPLoRAConfig.ts', 'max_2024_rows'])
    expect(await ask(name), name).toBeUndefined();
  // Only the start of this long file is indexed, so the file itself is looked at.
  expect(await ask('late_column')).toBeUndefined();
  expect(await ask('your_table')).toBeUndefined();

  // Written like code, but common outside it; and a plural of capitals.
  for (const name of ['TypeScript', 'GitHub', 'URLs'])
    expect(await ask(name), name).toBeUndefined();

  for (const name of ['show_rows', '--last-args', 'src/app/walk.ts', 'args_show', 'EventBus'])
    expect(await ask(name), name).toBe(name);
  // Unknown without the project's words: say nothing.
  expect(await unknownName(root, 'what is show_rows', { files: 5, holding: () => 0 })).toBe(
    undefined
  );
});

describe('a folder of documents', () => {
  const filler = (about: string): string =>
    `The ${about} is looked after by the office, which answers letters on weekdays. `;

  it('finds and shows a paragraph that stands far into a run of very long lines', async () => {
    const lines = Array.from({ length: 12 }, (_, i) => filler(`hall${i}`).repeat(6));
    lines[9] = `Bicycles go in the cellar. ${filler('cellar')}The key hangs by the stairs.`;
    const ask = project({ 'house.md': lines });
    const [first] = await ask.short('where do bicycles go and where is the key');
    expect(first.text).toContain(lines[9]);

    // The same text beside code.
    const beside = project({ 'house.md': lines, 'a.ts': walks(9), 'b.ts': walks(9, 'way') });
    const places = await beside.short('where do bicycles go and where is the key');
    expect(places.map(({ text }) => text).join()).toContain('Bicycles go in the cellar.');
  });

  it('shows the whole section under its heading, and keeps to its size', async () => {
    const lines = [
      '# Lease',
      '',
      filler('garden'),
      '',
      '## Pets',
      '',
      'Ask the landlord in writing.',
      '',
      '- Cats: two at most',
      '- Dogs: not in the lift',
      '',
      '## Heating',
      '',
      filler('boiler'),
    ];
    const ask = project({ 'lease.md': lines, 'rules.txt': walks(40) });
    const [first] = await ask.short('what are the rules for pets');
    expect(first).toMatchObject({ line: 5, text: lines.slice(4, 10).join('\n') });

    const long = ['# Pets', ...Array.from({ length: 90 }, (_, i) => `Pets rule ${i}: no noise.`)];
    const places = await project({ 'long.md': long }).short('what are the rules for pets');
    const size = places.reduce((sum, { text }) => sum + text.length, 0);
    expect(size).toBeGreaterThan(1500);
    expect(size).toBeLessThanOrEqual(2500);
  });

  it('names the other documents that fit, with a part of their best line', async () => {
    const rules = Array.from({ length: 60 }, (_, i) => `Pets rule ${i}: pets make no noise.`);
    const other = `The hall is open late. Pets wait outside. ${filler('stairs')}`;
    const places = await project({ 'pets.md': rules, 'hall.md': [other] }).short('pets noise rule');
    expect(places.map(({ file }) => file)).toContain('hall.md');
    const named = places.find(({ file }) => file === 'hall.md');
    expect(named?.text).toContain('Pets wait');
    expect(named?.text.length).toBeLessThanOrEqual(80);
  });

  it('looks in the document a question names first, also for what stands deep inside it', async () => {
    const recipe = (title: string, steps: string): string[] => [
      `# ${title}`,
      '',
      `${title} is a family favourite.`,
      '',
      '## Serving',
      '',
      steps,
    ];
    const ask = project({
      'a.md': recipe('Potato gratin', 'Bake it in the oven, and bake the top in a hot oven again.'),
      'b.md': recipe('Banana bread', `Bake it for an hour. ${filler('kitchen')}`),
      'c.md': recipe('Plum cake', 'Serve cold.'),
    });
    const places = await ask.short('how do I bake banana bread in the oven');
    const [first] = places.filter(({ text }) => text.includes('## Serving'));
    expect(first.file).toBe('b.md');
  });

  it('gives a question that asks for two things more room', async () => {
    const files = Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [
        `hall${i}.md`,
        [`# Hall ${i}`, '', `The hall rent is ${i} dollars. ${filler('hall').repeat(11)}`],
      ])
    );
    const size = async (query: string): Promise<number> =>
      (await project(files).short(query)).reduce((sum, { text }) => sum + text.length, 0);
    const one = await size('what is the rent of the hall and the office');
    expect(one).toBeGreaterThan(2000);
    expect(one).toBeLessThanOrEqual(2900);
    const two = await size('what is the rent of the hall, and who answers letters');
    expect(two).toBeGreaterThan(one + 500);
    expect(two).toBeLessThanOrEqual(3900);
  });

  it('does not take a long document for the answer because it holds more words', async () => {
    const talk = (about: string): string[] => [`## The ${about}`, '', filler(about), ''];
    const many = ['parking', 'visitor', 'permit', 'weekend'].flatMap(talk);
    const ask = project({
      'long.md': [...many, ...walks(80).flatMap((line) => [line, ''])],
      'parking.md': ['## Cars', '', 'A visitor parks for free on a weekend.'],
      ...Object.fromEntries(walks(8).map((line, i) => [`n${i}.md`, [line]])),
    });
    const [first] = await ask.short('do I need a permit as a visitor on the weekend');
    expect(first.file).toBe('parking.md');
  });

  it('says when what it shows holds little of the question', async () => {
    const files = {
      'lease.md': ['# Lease', '', 'The rent is due on the first. Dogs are allowed.'],
    };
    const doubts = async (query: string): Promise<[number, boolean]> => {
      let isDoubtful = false;
      const found = await project(files)(query, 5, false, undefined, () => (isDoubtful = true));
      return [found.length, isDoubtful];
    };
    expect(await doubts('when is the rent due')).toEqual([1, false]);
    // One everyday word that stands nowhere is no reason for doubt.
    expect(await doubts('okay when is the rent due on the first')).toEqual([1, false]);
    expect(await doubts('who repairs a broken boiler or a leaking rent tap')).toEqual([1, true]);
  });

  it('reads a manual beside code as it reads code: in single lines', async () => {
    const manual = [
      '# Retries',
      '',
      'The retry limit is five.',
      ...Array.from({ length: 60 }, (_, i) => `A retry of job ${i} has its limit.`),
    ];
    const question = 'what is the retry limit';
    const beside = { 'manual.md': manual, 'a.ts': walks(30), 'b.ts': walks(30, 'way') };
    const size = (places: { text: string }[]): number =>
      places.reduce((sum, { text }) => sum + text.length, 0);
    const alone = await project({ 'manual.md': manual }).short(question);
    const places = await project(beside).short(question);
    expect(alone[0].text).toContain('# Retries\n\nThe retry limit is five.');
    expect(size(alone)).toBeGreaterThan(1200);
    expect(size(places)).toBeLessThanOrEqual(850);
  });
});
