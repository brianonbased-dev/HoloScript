/** What docs/language/reference-hsplus-pipeline.md says a pipeline may say, and was dropped. */
import { describe, expect, it } from 'vitest';
import { parsePipeline } from '../PipelineParser';
import { compilePipelineSourceToNode } from '../PipelineCompiler';

const read = (stages: string, own = '') =>
  parsePipeline(
    `pipeline "X" {\n${own}\n  source A {\n    type: "list"\n  }\n${stages}\n  sink B {\n    type: "stdout"\n  }\n}`
  ).pipeline!;

describe('a pipeline is read as documented', () => {
  it('keeps every line of a condition', () => {
    const { filters } = read(
      '  filter F {\n    where: stock != 1\n        || cost != 2 &&\n        ok == true\n  }'
    );
    expect(filters[0].where).toBe('stock != 1 || cost != 2 && ok == true');
  });

  it('keeps an object over lines, with an object in it, under its own name', () => {
    const { sinks } = read(
      '  sink K {\n    type: "mcp"\n    args: {\n      type: "pattern"\n      n: 0.9,\n      meta: {\n        a: "x: y"\n      }\n    }\n  }'
    );
    expect(sinks[0].type).toBe('mcp');
    expect(sinks[0].args).toEqual({ type: 'pattern', n: 0.9, meta: { a: 'x: y' } });
  });

  it('reads settings written with a colon', () => {
    const { retry, params, sources, sinks, merges } = read(
      `  source S {
    type: "rest"
    auth: { type: "bearer", token: "t" }
    pagination: { type: "cursor", limit: 100 }
  }
  merge M {
    from: [A, S]
    dedup: { key: "id", window: "24h" }
  }
  sink K {
    type: "rest"
    batch: { size: 50 }
    on_error: { action: "log", continue: true }
  }`,
      '  retry: { max: 7, backoff: "linear" }\n  params: { a: "b" }'
    );
    expect(retry).toEqual({ max: 7, backoff: 'linear' });
    expect(params).toEqual({ a: 'b' });
    expect(sources[1].auth).toEqual({ type: 'bearer', token: 't' });
    expect(sources[1].pagination).toEqual({ type: 'cursor', limit: 100 });
    expect(merges[0].dedup).toEqual({ key: 'id', window: '24h' });
    expect(sinks[0].batch).toEqual({ size: 50 });
    expect(sinks[0].onError).toEqual({ action: 'log', continue: true });
  });

  it('does not take the time of a step for its own', () => {
    const { timeout, transforms } = read(
      '  transform T {\n    type: "http"\n    timeout: 5s\n  }',
      '  timeout: 15s'
    );
    expect(timeout).toEqual({ value: 15, unit: 's' });
    expect(transforms[0].timeout).toEqual({ value: 5, unit: 's' });
  });

  it('reads its own settings after a step whose text has an apostrophe', () => {
    const { pipeline } = parsePipeline(
      'pipeline "X" {\n  transform T {\n    type: "llm"\n    prompt: |\n      Don\'t\n  }\n  schedule: "* * * * *"\n}'
    );
    expect(pipeline!.schedule).toBe('* * * * *');
  });

  it('ends a text over lines where it ends', () => {
    const { transforms } = read(
      `  transform T {
    type: "llm"
    prompt: |
      Don't guess.
      Return JSON array: [{type}]

      input: this is still the text
    input: content
    output: entries
  }`
    );
    expect(transforms[0]).toMatchObject({
      prompt: "Don't guess.\nReturn JSON array: [{type}]\ninput: this is still the text",
      input: 'content',
      output: 'entries',
    });
  });

  it('keeps a rule for a name in a name, and a comma in brackets', () => {
    const { validates } = read(
      '  validate V {\n    disease.id : required, in ["a", "b"]\n    n : min(0)\n  }'
    );
    expect(validates[0].fields).toEqual([
      { field: 'disease.id', rules: ['required', 'in ["a", "b"]'] },
      { field: 'n', rules: ['min(0)'] },
    ]);
  });

  it('finds that name in a record, whole or in parts', async () => {
    const { code } = compilePipelineSourceToNode(
      'pipeline "X" {\n  source A {\n    type: "list"\n  }\n  validate V {\n    a.b : required\n  }\n  sink B {\n    type: "stdout"\n  }\n}'
    );
    const line = code!
      .split('\n')
      .find((text) => text.includes('== null) {') && text.includes('a.b'))!;
    const missing = new Function('r', `return ${line.trim().slice(3, -2).trim()}`);
    expect([{ 'a.b': 1 }, { a: { b: 1 } }, { a: {} }, {}].map((r) => missing(r))).toEqual([
      false,
      false,
      true,
      true,
    ]);
  });
});
