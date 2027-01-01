/**
 * Every rule a state is written with is kept, in all three places where a state can stand. What
 * can not be read is named, and a rule that is only half read is refused.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { lowerCompositionToHSIIR } from '../../compiler/HSIIRCompiler';
import { HoloCompositionParser } from '../HoloCompositionParser';
import type { HoloState_Machine, HoloStateMachine } from '../HoloCompositionTypes';

const bare = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value, (key, v) => (key === 'loc' ? undefined : v)));

const read = (machine: string, tolerant = true) => {
  const { ast, success, errors, warnings } = new HoloCompositionParser({ tolerant }).parse(
    `composition "S" {\n${machine}\nobject "Next" { geometry: "box" }\n}`
  );
  return {
    machine: ast!.stateMachines[0] as HoloStateMachine,
    success,
    next: ast!.objects.map(({ name }) => name),
    errors: errors.map(({ message, loc }) => `${loc?.line}:${loc?.column} ${message}`),
    warnings: (warnings ?? []).map(({ message, loc }) => `${loc?.line}:${loc?.column} ${message}`),
  };
};

/** The state "a" stands on line 4 in each, so what is written in it starts on line 5. */
const places: [string, (body: string) => string][] = [
  [
    'state_machine',
    (body) => `state_machine "M" {\ninitial: "a"\nstate "a" {\n${body}\n}\nstate "b" { }\n}`,
  ],
  [
    '@state_machine',
    (body) => `@state_machine {\ninitial: "a"\nstate "a" {\n${body}\n}\nstate "b" { }\n}`,
  ],
  [
    'states: { }',
    (body) => `state_machine "M" { initial: "a"\nstates: {\n"a": {\n${body}\n}\n"b": { }\n}\n}`,
  ],
];

const on = (event: string, target = 'b') => ({
  type: 'StateTransition',
  target,
  event,
  conditions: [
    { type: 'AnimationTransitionCondition', parameter: event, operator: '==', value: true },
  ],
});

describe.each(places)('a state in %s', (_, place) => {
  const state = (body: string) => {
    const { machine, ...rest } = read(place(body));
    expect(Object.keys(machine.states)).toEqual(['a', 'b']);
    expect(rest.next).toEqual(['Next']);
    return {
      ...rest,
      a: machine.states.a as HoloState_Machine,
      rules: bare(machine.states.a.transitions),
    };
  };
  const clean = { success: true, errors: [], warnings: [] };

  it.each([
    ['on_tap: transition("b")', 'on_tap'],
    ['on_tap: transition(b)', 'on_tap'],
    ['onTap: transition("b")', 'onTap'],
    ['tapped: transition("b")', 'tapped'],
    ['on: { open: "b" }', 'open'],
    ['on: { open: b }', 'open'],
    ['on: {\nopen: "b"\n}', 'open'],
    ['on { open: "b" }', 'open'],
    ['on: { open: { target: "b" } }', 'open'],
    ['on: { open: {\nto: "b"\n} }', 'open'],
    ['on: { open: transition("b") }', 'open'],
    ['on: { open -> "b" }', 'open'],
    ['on: { "door open": "b" }', 'door open'],
    ['on: { door.open: "b" }', 'door.open'],
    ['on open -> "b"', 'open'],
    ['on open -> b', 'open'],
    ['on "door open" -> "b"', 'door open'],
    ['on door.open -> "b"', 'door.open'],
    // Words the language uses
    ['on: { light: "b" }', 'light'],
    ['on: { state.light: "b" }', 'state.light'],
    ['on light -> "b"', 'light'],
    ['on state -> "b"', 'state'],
  ])('keeps %s, as the long form does', (rule, event) => {
    const short = state(rule);
    expect(short).toMatchObject(clean);
    expect(short.rules).toEqual([on(event)]);
    const long = state(`transitions: [{ target: "b" event: "${event}" }]`);
    expect(short.rules).toEqual(long.rules);
  });

  it('says where a rule stands', () => {
    const [{ loc, conditions }] = state('\n  on_tap: transition("b")').a.transitions;
    expect(loc).toMatchObject({ start: { line: 6, column: 3 }, end: { line: 6 } });
    expect(conditions![0].loc).toEqual(loc);
  });

  it('keeps them all, before, between and after transitions, in the order they are written', () => {
    const { rules, ...rest } = state(
      [
        'on_tap: transition("b")',
        'transitions: [{ target: "b" event: "one" }]',
        'on: { open: "b", close: "a" }',
        'transitions: [{ target: "b" event: "two" }]',
        'on shut -> "a"',
      ].join('\n')
    );
    expect(rest).toMatchObject(clean);
    expect(rules).toEqual([
      on('on_tap'),
      on('one'),
      on('open'),
      on('close', 'a'),
      on('two'),
      on('shut', 'a'),
    ]);
  });

  it('keeps them on one line, with or without commas', () => {
    const line = 'on_tap: transition("b") on: { open: "b" close: "a" } on shut -> "a"';
    for (const body of [
      line,
      `${line} description: "d"`,
      line.replace(') on', '), on').replace('} on', '}, on'),
    ]) {
      const { rules, ...rest } = state(body);
      expect(rest).toMatchObject(clean);
      expect(rules).toEqual([on('on_tap'), on('open'), on('close', 'a'), on('shut', 'a')]);
    }
  });

  it.each([
    ['on: { open: { target: "b", guard: "ready" } }', 'open', 'guard'],
    ['on: { open: { guard: "ready", target: "b" } }', 'open', 'guard'],
    ['on: { open: { target: "b" actions: "beep" } }', 'open', 'actions'],
    ['on: { open: { target: "b", to: "a" } }', 'open', 'to'],
    ['on: { open: { } }', 'open', '}'],
    ['on: { open: "b" when ready }', 'open', 'when'],
    ['on: { open: "b", guard: "ready" }', 'guard', 'guard'],
    ['on: { open: ["b"] }', 'open', '['],
    ['on: { open: 1 }', 'open', '1'],
    ['on: { open: "" }', 'open', 'STRING'],
    ['on: { open: }', 'open', '}'],
    ['on: { open }', 'open', 'open'],
    ['on: { 5: "b" }', '5', '5'],
    ['on: { "": "b" }', '', 'STRING'],
    ['on_tap: transition("b", 1)', 'on_tap', ','],
    ['on_tap: transition()', 'on_tap', ')'],
    ['on_tap: transition("b") when ready', 'on_tap', 'when'],
    ['on_tap: transition("b") guard(ready)', 'on_tap', 'guard'],
    ['on_tap: transition("b") guard: ready', 'on_tap', 'guard'],
    ['on_tap: transition("b") { guard: ready }', 'on_tap', '{'],
    ['on_tap: transition("b") && ready', 'on_tap', '&&'],
    ['on open -> "b" when ready', 'open', 'when'],
    ['on open -> "b" if ready', 'open', 'if'],
    ['on open -> 1', 'open', '1'],
  ])('refuses %s, and keeps the rules round it', (rule, event, what) => {
    const { rules, success, errors, a } = state(`on first -> "b"\n${rule}\non last -> "b"`);
    expect(success).toBe(false);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^6:/);
    expect(errors[0]).toContain(`The rule for "${event}" is not read, because of "${what}"`);
    // Another event in the same on: { } may stand; the rule itself may not.
    expect(rules.filter((r) => r.event === event)).toEqual([]);
    expect([rules[0], rules[rules.length - 1]]).toEqual([on('first'), on('last')]);
    expect(a.properties).toBeUndefined();
    expect(() => read(place(rule), false).machine.states.a).toThrow();
  });

  it.each(['on: 1', 'on: "b"', 'on: ["b"]'])('refuses %s', (rule) => {
    const { rules, errors } = state(`${rule}\non last -> "b"`);
    expect(errors).toEqual([expect.stringMatching(/^5:\d+ Expected \{ after "on"/)]);
    expect(rules).toEqual([on('last')]);
  });

  it('keeps its settings', () => {
    const { a, ...rest } = state(
      'description: "waits"\nlimit: 3\nphysics: { mass: 2 }\nlook { tint: "red" }\nempty { }'
    );
    expect(rest).toMatchObject(clean);
    expect(a.properties!.map(({ key, value }) => [key, value])).toEqual([
      ['description', 'waits'],
      ['limit', 3],
      ['physics', { mass: 2 }],
      ['look', { tint: 'red' }],
      ['empty', {}],
    ]);
    expect(a.properties![1].loc?.start).toEqual({ line: 6, column: 1 });
  });

  it('keeps what it does on an event', () => {
    const { a, rules, ...rest } = state(
      'on_tap { emit "x" }\non_hold: { emit "y" }\non_hit(force, by: hand) { emit "z" }\nonDrop() { }'
    );
    expect(rest).toMatchObject(clean);
    expect(rules).toEqual([]);
    expect(
      a.handlers!.map(({ event, parameters, body }) => [
        event,
        parameters.map(({ name }) => name),
        body.map((step) => (step as { event?: string }).event),
      ])
    ).toEqual([
      ['on_tap', [], ['x']],
      ['on_hold', [], ['y']],
      ['on_hit', ['force', 'by'], ['z']],
      ['onDrop', [], []],
    ]);
  });

  it.each([
    ['wait 5', 'wait 5'],
    ['transition "go" -> "b" { guard: ready }', 'transition go - > b { guard : ...'],
    ['idle -> walk', 'idle - > walk'],
    ['on tap { emit "x" }', 'on tap { emit x }'],
    ['on_tap(hand)', 'on_tap ( hand )'],
    ['on_tap { ? }', 'on_tap { ? }'],
    ['lifecycle { emit "x" }', 'lifecycle { emit x }'],
    ['lifecycle: { emit "x" }', 'lifecycle : { emit x }'],
    ['on tap { speed: 1 }', 'on tap { speed : 1 }'],
    ['limit: 3 < 60', '< 60'],
  ])('names %s, which it does not read', (body, named) => {
    const { rules, ...rest } = state(`on first -> "b"\n${body}\non last -> "b"`);
    expect(rest).toMatchObject({ success: true, errors: [] });
    expect(rest.warnings).toEqual([expect.stringMatching(/^6:\d+ /)]);
    expect(rest.warnings[0]).toContain(`"${named}" is not read`);
    expect(rules).toEqual([on('first'), on('last')]);
  });

  it('goes on behind what it does not read, on the same line too', () => {
    const { rules, warnings } = state(
      'wait 5 on_tap: transition("b") limit: 3 < 60 on open -> "b"'
    );
    expect(warnings.map((w) => w.replace(/^\S+ /, ''))).toEqual([
      '"wait 5" is not read',
      '"< 60" is not read',
    ]);
    expect(rules).toEqual([on('on_tap'), on('open')]);
  });

  it('does not lose a transitions block without a colon that it can not read', () => {
    const { rules, success, errors, warnings } = state(
      'on_tap: transition("b")\ntransitions { a -> b: go }'
    );
    expect(rules[0]).toEqual(on('on_tap'));
    // The decorator has always read this block, and refuses a mistake in it.
    if (place === places[1][1]) expect(errors[0]).toContain('Expected animation transition');
    else
      expect({ success, warnings }).toEqual({
        success: true,
        warnings: ['6:1 "transitions { a - > b : go ..." is not read'],
      });
  });

  it('reads the idle -> walk form of transitions without a colon', () => {
    const { rules, warnings } = state('on_tap: transition("b")\ntransitions { a -> b on go }');
    expect(warnings).toEqual([]);
    expect(rules).toEqual([on('on_tap'), { ...on('go'), from: 'a' }]);
  });
});

describe.each([
  ['state_machine', 'state_machine "M"'],
  ['@state_machine', '@state_machine'],
])('on the machine itself, in %s', (_, head) => {
  const machine = (body: string) => read(`${head} {\ninitial: "a"\n${body}\n}`);

  it('a rule holds in every state', () => {
    const {
      machine: m,
      success,
      warnings,
    } = machine(
      'on_reset: transition("a")\nstate "a" { }\ntransitions: [{ target: "a" event: "stop" }]\non: { home: "a" }'
    );
    expect({ success, warnings }).toEqual({ success: true, warnings: [] });
    expect(bare(m.transitions)).toEqual([on('on_reset', 'a'), on('stop', 'a'), on('home', 'a')]);
  });

  it('on open -> "b" is a rule for the event, not one from a state called open', () => {
    const { machine: m } = machine('state "a" { }\nstate "b" { }\non open -> "b"\na -> b on go');
    expect(bare(m.transitions)).toEqual([on('open'), { ...on('go'), from: 'a' }]);
  });

  it('keeps settings, what it does on an event, and every state', () => {
    const { machine: m, warnings } = machine(
      'state "a" { }\ndescription: "d"\non_start { emit "x" }\nstates: { "b": { } }\nwait 5 state "c" { }'
    );
    expect(m.properties!.map(({ key, value }) => [key, value])).toEqual([['description', 'd']]);
    expect(m.handlers!.map(({ event }) => event)).toEqual(['on_start']);
    expect(Object.keys(m.states)).toEqual(['a', 'b', 'c']);
    expect(warnings).toEqual(['8:1 "wait 5" is not read']);
  });
});

describe('the example files', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
  const files = readdirSync(join(root, 'examples'), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.holo'))
    .map((file) => ({ file, source: readFileSync(join(root, 'examples', file), 'utf8') }))
    .filter(({ source }) => /^\s*state_machine "/m.test(source));

  it('keep every rule that is written in them, and each goes to a state that is there', () => {
    let kept = 0;
    for (const { file, source } of files) {
      const written = [...source.matchAll(/\b(on_\w+): transition\("([^"]+)"\)/g)];
      const { ast, success } = new HoloCompositionParser({ tolerant: true }).parse(source);
      expect(success, file).toBe(true);
      const states = ast!.stateMachines.flatMap((m) => Object.values(m.states));
      const rules = states.flatMap((s) => s.transitions);
      expect(
        rules.map(({ event, target }) => [event, target]),
        file
      ).toEqual(written.map(([, event, target]) => [event, target]));
      const names = states.map(({ name }) => name);
      for (const { target } of rules) expect(names, file).toContain(target);
      kept += rules.length;
    }
    expect(kept).toBeGreaterThanOrEqual(50);
  });
});

describe('lowered to HSI-IR', () => {
  const lower = (inputs: string) => {
    const { ast } = new HoloCompositionParser({ tolerant: false }).parse(
      `composition "W" {\nstate { lit: false }\nstate_machine "Lamp" {\ninitial: "dark"\n${inputs}\nstate "dark" { on_dusk: transition("lit") }\nstate "lit" { on: { dawn: "dark" } }\n}\n}`
    );
    return lowerCompositionToHSIIR(ast!).machines[0];
  };

  it('a short rule is lowered when its event is an input', () => {
    const { transitions } = lower('input on_dusk: trigger\ninput dawn: trigger');
    expect(
      transitions.map(({ from, target, event, reads }) => ({ from, target, event, reads }))
    ).toEqual([
      { from: 'dark', target: 'lit', event: 'on_dusk', reads: ['on_dusk'] },
      { from: 'lit', target: 'dark', event: 'dawn', reads: ['dawn'] },
    ]);
  });

  it('and is refused by name when it is not, where it was lowered to a machine without rules', () => {
    expect(() => lower('input on_dusk: trigger')).toThrow(/undeclared slot "dawn"/);
  });
});
