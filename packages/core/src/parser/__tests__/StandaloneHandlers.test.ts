import { describe, expect, it } from 'vitest';
import { parseHolo } from '../HoloCompositionParser';
import { UaalBehaviorCompiler } from '../../compiler/UaalBehaviorCompiler';

const inComposition = (text: string) =>
  parseHolo(`composition "T" {\n${text}\nobject "After" { }\n}`);
const inScene = (text: string) => parseHolo(`scene "T" {\n${text}\nobject "After" { }\n}`);

describe('a handler that stands on its own is kept', () => {
  const forms: [string, string, string][] = [
    ['on(Door, "open") { log("a") }', 'Door.open', 'event'],
    ['on(Door, "door:open") { log("a") }', 'Door.door:open', 'event'],
    ['on Door.hinge.turned -> (e) { log("a") }', 'Door.hinge.turned', 'e'],
    ['on Door.open => (e) { log("a") }', 'Door.open', 'e'],
    ['on "open" (e) { log("a") }', 'open', 'e'],
    ['on open(e) { log("a") }', 'open', 'e'],
    ['on open { log("a") }', 'open', 'event'],
    ["on('open', (e) => { log('a') })", 'open', 'e'],
    ["on('open', () => {\n log('a')\n})", 'open', 'event'],
  ];

  it.each(forms)('%s', (text, event, parameter) => {
    for (const [read, of] of [
      [inComposition, (r: ReturnType<typeof parseHolo>) => r.ast],
      [inScene, (r: ReturnType<typeof parseHolo>) => r.ast?.scenes?.[0]],
    ] as const) {
      const result = read(text);
      const part = of(result);
      expect(result.errors).toEqual([]);
      expect(result.warnings).toEqual([]);
      expect(part?.eventHandlers).toMatchObject([
        { event, parameters: [{ name: parameter }], body: [{ type: 'ExpressionStatement' }] },
      ]);
      expect(part?.objects.map(({ name }) => name)).toEqual(['After']);
    }
  });

  it('two that hear the same event are both kept, in order', () => {
    const { ast } = inScene(
      'on(Door, "open") { log("a") }\non(Door, "open") { log("b")\nlog("c") }'
    );
    expect(ast?.scenes?.[0].eventHandlers?.map(({ body }) => body.length)).toEqual([1, 2]);
  });
});

it.each([
  ['steps it does not know', 'on(Door, "open") { const x = new Map() }'],
  ['an amount where a name belongs', 'on timer(5) { log("a") }'],
  ['steps in brackets it does not know', "on('open', (e) => { const x = new Map() })"],
])('one with %s is skipped, a warning says so, and what comes after is read', (_, text) => {
  for (const result of [inComposition(text), inScene(text)]) {
    expect(result.errors).toEqual([]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0].message).toMatch(/^The steps of this "on" are skipped, .*: \S/s);
    expect(result.warnings[0].loc?.line).toBe(2);
    const part = result.ast?.scenes?.[0] ?? result.ast;
    expect(part?.eventHandlers).toBeUndefined();
    expect(part?.objects.map(({ name }) => name)).toEqual(['After']);
  }
});

it('one with a unit where a name belongs is skipped too, and the unit is refused', () => {
  for (const { ast, errors, warnings } of [inComposition, inScene].map((read) =>
    read('on timer(5s) { log("a") }')
  )) {
    expect(errors.map(({ message, loc }) => [message, loc?.line])).toEqual([
      ['"5s" is not a number: "s" would be lost', 2],
    ]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toMatch(/^The steps of this "on" are skipped, .*: \S/s);
    expect((ast?.scenes?.[0] ?? ast)?.objects.map(({ name }) => name)).toEqual(['After']);
  }
});

it('a scene property called on is no handler', () => {
  const { ast } = inScene('on: true');
  expect(ast?.scenes?.[0].objects.map(({ name }) => name)).toEqual(['After']);
});

const steps = (text: string) => {
  const { ast, errors } = parseHolo(`composition "T" { logic { action go() {\n${text}\n} } }`);
  return { errors, body: ast?.logic?.actions[0]?.body };
};

it('emit to a thing says the name its handler is kept under', () => {
  expect(steps('emit(Door, "open", { by: 1 })\nemit(Door, "shut")\nemit("open", 1)')).toMatchObject(
    {
      errors: [],
      body: [
        { type: 'EmitStatement', event: 'Door.open', data: { type: 'ObjectExpression' } },
        { type: 'EmitStatement', event: 'Door.shut', data: undefined },
        { type: 'EmitStatement', event: 'open', data: { value: 1 } },
      ],
    }
  );
});

it.each([
  ['for (const x of xs) { log(x) }', 'ForStatement'],
  ['for (let x of xs) { log(x) }', 'ForStatement'],
  ['for (x of xs) { log(x) }', 'ForStatement'],
  ['for (const x in xs) { log(x) }', 'ForStatement'],
  ['for x in xs { log(x) }', 'ForStatement'],
  ['for (let x = 0; x < 3; x++) { log(x) }', 'ClassicForStatement'],
  ['for (x = 0; x < 3; x++) { log(x) }', 'ClassicForStatement'],
])('%s is a %s', (text, type) => {
  const { errors, body } = steps(text);
  expect(errors).toEqual([]);
  expect(body).toMatchObject([{ type, body: [{}] }]);
  if (type === 'ForStatement') expect(body).toMatchObject([{ variable: 'x' }]);
});

it('for x of xs, without the brackets, is still refused', () => {
  expect(steps('for x of xs { log(x) }').errors).not.toEqual([]);
});

it('the bytecode exporter counts what waits for an event, and starts none of it', () => {
  const { ast } = inComposition('on(Door, "open") { log("a") }\non(Door, "open") { log("b") }');
  const { stats, bytecode } = new UaalBehaviorCompiler().compile(ast!);
  expect(stats.unhandled).toEqual({ EventHandler: 2 });
  expect(stats.handlers).toBe(0);
  expect(JSON.stringify(bytecode)).not.toContain('log');
});
