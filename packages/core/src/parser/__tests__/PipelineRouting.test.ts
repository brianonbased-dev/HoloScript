/**
 * Which records of a pipeline go to which sink, in each program that is made of it: the one that
 * `holoscript run` runs, the parser's, and Python's. Each is run, and what it wrote is read.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  compilePipelineSourceToNode,
  compilePipelineSourceToPython,
  compilePipelineToNode,
} from '../../compiler/PipelineNodeCompiler';
import { checkPipeline } from '../../validation/PipelineCheck';
import { readCondition } from '../PipelineConditions';
import { compilePipelineSourceToNode as compileWithParser } from '../PipelineCompiler';
import { parsePipeline } from '../PipelineParser';

let dir: string;
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'pipeline-routing-'))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run(program: string, args: string[]): string {
  const env = { ...process.env, PLANTED: 'canary' };
  const { status, stdout, stderr } = spawnSync(program, args, { cwd: dir, env, encoding: 'utf8' });
  expect(status, stderr).toBe(0);
  return stdout + stderr;
}
function node(made: { code?: string; errors?: string[] }): string {
  expect(made.errors).toBeUndefined();
  writeFileSync(join(dir, 'made.mjs'), made.code!);
  return run('node', [join(dir, 'made.mjs')]);
}
function python(made: { code?: string }): string {
  writeFileSync(join(dir, 'made.py'), made.code!.replace(/^from apscheduler.*$/gm, ''));
  return run('python3', ['-B', '-c', 'import asyncio, made; asyncio.run(made.run_pipeline())']);
}

const PYTHON = spawnSync('python3', ['--version']).status === 0;
const programs: [string, (source: string) => string][] = [
  ['holoscript run', (source) => node(compilePipelineSourceToNode(source))],
  ['the parser', (source) => node(compileWithParser(source))],
  ...(PYTHON
    ? ([['Python', (s) => python(compilePipelineSourceToPython(s))]] as [
        string,
        (source: string) => string,
      ][])
    : []),
];

const file = (name: string, more = '') =>
  `  sink ${name} {\n    type: "filesystem"\n    path: "${name}.jsonl"\n    format: "jsonl"\n${more}  }\n`;
const pipeline = (items: string, steps: string, sinks: string) =>
  `pipeline "Routes" {\n  source In {\n    type: "list"\n    items: ${items}\n  }\n${steps}\n${sinks}}\n`;
const wrote = (name: string): unknown[] | undefined =>
  existsSync(join(dir, `${name}.jsonl`))
    ? readFileSync(join(dir, `${name}.jsonl`), 'utf8')
        .split('\n')
        .slice(0, -1)
        .map((line) => JSON.parse(line))
    : undefined;
const ids = (name: string) => wrote(name)?.map((record) => (record as { id: number }).id);

const TICKETS = `[
      { id: 1, kind: "bug", urgent: true },
      { id: 2, kind: "question" },
      { id: 3, kind: "praise" },
      { id: 4, kind: "bug", urgent: false },
    ]`;

/** What a condition says of a record, the same in each program. */
const RECORD = `{ n: 5, minus: -2, half: 0.5, text: "abc", five: "5", empty: "", yes: true, no: false,
      nothing: null, deep: { in: { it: 7 } }, list: [{ at: 1 }, { at: 2 }], quote: "it's" }`;
const CONDITIONS: [string, boolean][] = [
  ['n == 5', true],
  ['n === 5', true],
  ['n != 5', false],
  ['n !== 4', true],
  ['n > 4', true],
  ['n > 5', false],
  ['n >= 5', true],
  ['n < 5', false],
  ['n <= 5', true],
  ['n <= 4.9', false],
  ['4 < n', true],
  ['minus < -1', true],
  ['half >= 0.5', true],
  ['text == "abc"', true],
  ["text == 'abc'", true],
  ['text != "abd"', true],
  ['text < "abd"', true],
  ['text > "abd"', false],
  ['text > 4', false],
  ['text < 4', false],
  ['quote == "it\'s"', true],
  ["quote == 'it\\'s'", true],
  ['five == 5', true],
  ['five > 4', true],
  ['empty == 0', false],
  ['empty', false],
  ['text', true],
  ['n', true],
  ['yes', true],
  ['!yes', false],
  ['yes == true', true],
  ['yes == 1', false],
  ['no == false', true],
  ['no == 0', false],
  ['yes > 0', false],
  ['no < 1', false],
  ['nothing == null', true],
  ['nothing == undefined', true],
  ['missing == null', true],
  ['missing != null', false],
  ['missing == false', false],
  ['missing != "x"', true],
  ['missing > -1', false],
  ['missing < 1', false],
  ['missing >= 0', false],
  ['missing.deep.er == null', true],
  ['missing', false],
  ['deep', true],
  ['deep.in.it == 7', true],
  ['list[1].at == 2', true],
  ['list[2].at == 2', false],
  ['list.length == 2', true],
  ['text.length == 3', true],
  ['n.length == null', true],
  ['constructor == null', true],
  ['text.constructor == null', true],
  ['list == list', false],
  ['n == 1 || n == 5', true],
  ['n == 5 && text == "x"', false],
  ['yes || no && no', true],
  ['(yes || no) && no', false],
  ['!(n == 5)', false],
  ['!no && !(n > 9)', true],
  ['missing == false || n > 4', true],
  ['"a || b" == text', false],
];

describe.each(programs)('in the program of %s', (_name, go) => {
  it('sends each record to the first route that fits it, and to no other sink', () => {
    const branch = `  branch Route {
    when kind == "bug" && urgent == true -> sink Now
    when kind == "bug"                   -> sink Bugs
    default                              -> sink Rest
  }`;
    go(pipeline(TICKETS, branch, file('Rest') + file('Now') + file('Bugs') + file('All')));
    expect(ids('Now')).toEqual([1]);
    expect(ids('Bugs')).toEqual([4]);
    expect(ids('Rest')).toEqual([2, 3]);
    // No route names it, so it gets every record.
    expect(ids('All')).toEqual([1, 2, 3, 4]);
  });

  it('takes default last, wherever it is written', () => {
    const branch = `  branch Route {
    default -> sink Rest
    when kind == "bug" -> sink Bugs
  }`;
    go(pipeline(TICKETS, branch, file('Bugs') + file('Rest')));
    expect(ids('Bugs')).toEqual([1, 4]);
    expect(ids('Rest')).toEqual([2, 3]);
  });

  it('says how many records fit no route, and gives them to no sink', () => {
    const branch = `  branch Route {\n    when kind == "bug" -> sink Bugs\n  }`;
    const said = go(pipeline(TICKETS, branch, file('Bugs')));
    expect(ids('Bugs')).toEqual([1, 4]);
    expect(said).toContain('[Route] 2 of 4 records fit no route');
  });

  it('gives a sink of two routes, or two branches, each record once and in order', () => {
    const branches = `  branch One {
    when id == 4 -> sink Out
    when id == 1 -> sink Out
  }
  branch Two {
    when kind == "bug" -> sink Out
    when id == 2 -> sink Out
    default -> sink Rest
  }`;
    go(pipeline(TICKETS, branches, file('Out') + file('Rest')));
    expect(ids('Out')).toEqual([1, 2, 4]);
    expect(ids('Rest')).toEqual([3]);
  });

  it('does not ask a sink that no record goes to, and empties a file that is written anew', () => {
    writeFileSync(join(dir, 'Anew.jsonl'), '{"id":9}\n');
    writeFileSync(join(dir, 'More.jsonl'), '{"id":9}\n');
    const branch = `  branch Route {
    when kind == "a" -> sink Alarm
    when kind == "b" -> sink Anew
    when kind == "c" -> sink More
    when kind == "d" -> sink Said
    default -> sink Rest
  }`;
    // Nothing answers there: a request would fail the run.
    const alarm =
      '  sink Alarm {\n    type: "webhook"\n    endpoint: "http://127.0.0.1:1/alarm"\n  }\n';
    const said = '  sink Said {\n    type: "stdout"\n  }\n';
    const more = file('More', '    append: true\n');
    const out = go(pipeline(TICKETS, branch, alarm + file('Anew') + more + said + file('Rest')));
    expect(wrote('Anew')).toEqual([]);
    expect(ids('More')).toEqual([9]);
    expect(ids('Rest')).toEqual([1, 2, 3, 4]);
    expect(out).not.toContain('[]');
  });

  it('answers each condition the same', () => {
    const branches = CONDITIONS.map(
      ([condition], at) => `  branch B${at} {\n    when ${condition} -> sink S${at}\n  }`
    ).join('\n');
    const sinks = CONDITIONS.map((_, at) => file(`S${at}`)).join('');
    go(pipeline(`[${RECORD}]`, branches, sinks));
    expect(CONDITIONS.map(([condition], at) => [condition, wrote(`S${at}`)!.length === 1])).toEqual(
      CONDITIONS
    );
  });

  it('answers the condition of a filter as that of a route', () => {
    go(
      pipeline(
        TICKETS,
        '  filter Bugs {\n    where: urgent == true || kind != "bug"\n  }',
        file('O')
      )
    );
    expect(ids('O')).toEqual([1, 2, 3]);
  });

  it('gives the program the list that is written in the file', () => {
    go(pipeline(`[\n${RECORD}\n{ id: 2, tags: ["a, b", 'c'] }, "x", 3]`, '', file('O')));
    expect(wrote('O')).toEqual([
      {
        n: 5,
        minus: -2,
        half: 0.5,
        text: 'abc',
        five: '5',
        empty: '',
        yes: true,
        no: false,
        nothing: null,
        deep: { in: { it: 7 } },
        list: [{ at: 1 }, { at: 2 }],
        quote: "it's",
      },
      { id: 2, tags: ['a, b', 'c'] },
      'x',
      3,
    ]);
  });
});

describe('a condition that is not read', () => {
  const UNREAD = [
    'process.env["PLANTED"] == "canary"',
    'this.constructor.constructor("return process")().env.PLANTED == "canary"',
    'items.any(p => p.ok)',
    'n + 1 > 2',
    'n = 5',
    'n ==',
    '== 5',
    '(n == 5',
    'n == 5)',
    'n == 5 or n == 6',
    'n == 5 n == 6',
    '1 < n < 9',
    'n == "a',
    '`n`',
    '5n == 5',
    `${'('.repeat(9000)}n${')'.repeat(9000)}`,
    `${'!'.repeat(9000)}n`,
  ];

  it.each(UNREAD)('%.60s', (condition) => expect(readCondition(condition)).toBeUndefined());

  it('is refused by its line, in a filter and in a route, and no program is made', () => {
    const filter = pipeline(TICKETS, '  filter F {\n    where: n + 1 > 2\n  }', file('O'));
    const route = pipeline(
      TICKETS,
      '  branch B {\n    default -> sink O\n    when n + 1 > 2 -> sink O\n  }',
      file('O')
    );
    for (const [source, line] of [
      [filter, 12],
      [route, 13],
    ] as const) {
      const said = 'The condition "n + 1 > 2" is not read.';
      expect(source.split('\n')[line - 1]).toContain('n + 1 > 2');
      expect(checkPipeline(source)).toEqual([
        expect.objectContaining({
          severity: 'error',
          line,
          message: expect.stringContaining(said),
        }),
      ]);
      for (const compile of [
        compilePipelineSourceToNode,
        compilePipelineSourceToPython,
        compileWithParser,
      ])
        expect(compile(source)).toEqual({
          success: false,
          errors: [expect.stringContaining(said)],
        });
    }
  });

  it('is not made into a program from a pipeline that was not checked', () => {
    const { pipeline: read } = parsePipeline(pipeline(TICKETS, '', file('O')));
    read!.filters.push({ kind: 'filter', name: 'F', where: 'run()' });
    expect(() => compilePipelineToNode(read!)).toThrow('The condition "run()" is not read');
  });

  it('cannot read what the person did not allow', () => {
    // A name is one of the record. That there is an environment is nothing to a condition.
    const source = pipeline(
      TICKETS,
      '  filter F {\n    where: process.env.PLANTED == "canary" || globalThis.process != null\n  }',
      file('O')
    );
    for (const [, go] of programs) {
      go(source);
      expect(wrote('O')).toEqual([]);
    }
  });
});

describe('what would lose records', () => {
  const errors = (steps: string, items = TICKETS) => {
    const source = pipeline(items, steps, file('O'));
    expect(compilePipelineSourceToNode(source).success).toBe(false);
    return checkPipeline(source).map(({ message }) => message);
  };

  it('is a route that is not read', () =>
    expect(errors('  branch B {\n    when n == 1 sink O\n  }')).toEqual([
      '"when n == 1 sink O" is not read',
    ]));
  it('is a route to a sink that is not there', () =>
    expect(errors('  branch B {\n    default -> sink Nope\n  }')).toEqual([
      'There is no sink "Nope"',
    ]));
  it('is a list that is not one', () =>
    expect(errors('', '"a, b"')).toEqual([
      expect.stringContaining('The items of source "In" are not a list'),
    ]));
});
