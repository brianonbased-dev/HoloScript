/**
 * A step the program would leave out stops the build. Each of these used to build and run, leave
 * the step out, and say "Pipeline completed".
 */
import { describe, expect, it } from 'vitest';
import {
  compilePipelineSourceToNode,
  compilePipelineSourceToPython,
  compilePipelineToNode,
  compilePipelineToPython,
} from '../../compiler/PipelineNodeCompiler';
import { checkPipeline } from '../../validation/PipelineCheck';
import { compilePipelineSourceToNode as compileWithParserTarget } from '../PipelineCompiler';
import { parsePipeline } from '../PipelineParser';

const pipeline = (steps: string, sink = 'type: "stdout"') => `pipeline "Job" {
  source In {
    type: "list"
    items: [{ a: 1 }]
  }
${steps}
  sink Out {
    ${sink}
  }
}`;

const TARGETS = {
  node: compilePipelineSourceToNode,
  python: compilePipelineSourceToPython,
  parser: compileWithParserTarget,
};
type Target = keyof typeof TARGETS;
const all = Object.keys(TARGETS) as Target[];
const wrong = (source: string, target: Target) => {
  const made = TARGETS[target](source);
  expect(made.success).toBe(!made.errors?.length);
  expect(made.code === undefined).toBe(!made.success);
  return made.errors ?? [];
};

describe.each(all)('the %s target', (target) => {
  it.each([
    ['lock', 'lock Locked {\n    from: In\n    to: "age1"\n  }'],
    ['send', 'send Copy { to: "folder:/mnt" }'],
    ['encrypt', 'encrypt "Files" { key: "x" }'],
  ])('refuses a step it does not know: %s', (word, step) => {
    expect(wrong(pipeline(`  ${step}`), target)).toEqual([
      expect.stringContaining(
        `"${word}" is not a step a pipeline knows, so nothing would do it (line 6)`
      ),
    ]);
  });

  it.each([
    ['in a step', 'filter F {\n    where: a > 0\n    notify Me { to: "x" }\n  }', 'notify'],
    ['with a name that is nearly right', 'filtr F {\n    where: a > 5\n  }', '"filter"'],
    ['with its name in quotes', 'filter "F" {\n    where: a > 5\n  }', 'Write filter F {'],
  ])('refuses a step that is not read, %s', (_what, step, said) => {
    expect(wrong(pipeline(`  ${step}`), target).join()).toContain(said);
  });

  it('refuses a merge that would not take out what comes twice, or not put together as said', () => {
    const merge = (more: string) => pipeline(`  merge M {\n    from: [In]\n    ${more}\n  }`);
    expect(wrong(merge('dedup: { key: "a", window: "1h" }'), target).join()).toContain(
      'would not do merge "M"'
    );
    expect(wrong(merge('strategy: "latest"'), target).join()).toContain('strategy "latest"');
    expect(wrong(merge('strategy: "concat"'), target)).toEqual([]);
    expect(wrong(merge(''), target)).toEqual([]);
  });

  it('leaves what is wrong with a setting to the check', () => {
    const source = pipeline('  retry: { max: 2, backoff: "fixed" }');
    expect(wrong(source, target)).toEqual([]);
    expect(checkPipeline(source)).toEqual([
      expect.objectContaining({ severity: 'error', setting: true }),
    ]);
  });

  it('still takes a note, and names every step at once', () => {
    expect(wrong(pipeline('  owner: "me"\n  receipt {\n    a: 1\n  }'), target)).toEqual([]);
    expect(wrong(pipeline('  lock A { b: 1 }\n  send B { c: 1 }'), target)).toHaveLength(2);
  });
});

describe('a step of a type without code', () => {
  const mcp = 'type: "mcp"\n    tool: "t"';
  const transform = (type: string) => pipeline(`  transform T {\n    type: "${type}"\n  }`);
  const source = (type: string) =>
    `pipeline "Job" {\n  source S {\n    type: "${type}"\n  }\n  sink Out {\n    type: "stdout"\n  }\n}`;

  it.each([
    ['an AI tool sink', pipeline('', mcp), 'sink "Out"', ['node', 'python']],
    ['a database sink', pipeline('', 'type: "database"'), 'sink "Out"', ['node', 'python']],
    ['an AI tool transform', transform('mcp'), 'transform "T"', ['node', 'python']],
    ['an LLM transform', transform('llm'), 'transform "T"', ['node', 'python']],
    ['an HTTP transform', transform('http'), 'transform "T"', ['python']],
    ['a database source', source('database'), 'source "S"', ['node', 'python']],
    ['an input by hand', source('user_input'), 'source "S"', ['node', 'python', 'parser']],
  ] as [string, string, string, Target[]][])(
    '%s is refused where it is',
    (_what, text, step, by) => {
      for (const target of all)
        if (by.includes(target)) expect(wrong(text, target).join()).toContain(`not do ${step}`);
        else expect(wrong(text, target)).toEqual([]);
    }
  );

  it('is refused for a pipeline that was parsed already', () => {
    const read = parsePipeline(pipeline('', mcp)).pipeline!;
    expect(() => compilePipelineToNode(read)).toThrow('would not do sink "Out"');
    expect(() => compilePipelineToPython(read)).toThrow('would not do sink "Out"');
  });
});

it('the check calls a step nobody does an error, and a note a warning', () => {
  const found = checkPipeline(pipeline('  lock A { b: 1 }\n  receipt {\n    a: 1\n  }'));
  expect(found.map(({ severity, line }) => [severity, line])).toEqual([
    ['error', 6],
    ['warning', 7],
  ]);
});
