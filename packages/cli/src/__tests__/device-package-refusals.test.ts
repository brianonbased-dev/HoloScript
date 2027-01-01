import { describe, expect, it } from 'vitest';

import { HoloCompositionParser } from '@holoscript/core';
import { materializeDevicePackage } from '../device-package-materialization';
import { findDroppedParts } from '../dropped-parts';

const WORKING_ENDPOINT = `object "Status" {
    @http { method: "GET", path: "/status" }
    @handler { name: "status", body: "res.json({ ready: true });" }
  }`;

const inComposition = (body: string): string => `composition "Node" {
  metadata { version: "0.1.0" }
  ${body}
}`;

const build = (body: string, device = 'jetson-orin') =>
  materializeDevicePackage({
    sourcePath: 'node.holo',
    source: inComposition(body),
    device: device as 'jetson-orin',
    compilerVersion: '8.10.0',
  });

/** Each one used to build, and the built program answered "ok". */
const PLANTED: ReadonlyArray<readonly [what: string, body: string, named: string]> = [
  [
    'an unknown trait',
    'object "A" { @backup_status { maxAgeHours: 26 } }',
    '@backup_status in object "A"',
  ],
  ['a button', 'object "A" { @button { label: "Go" } }', '@button in object "A"'],
  ['an action on an object', 'object "A" { action run() { emit("x") } }', 'action "run"'],
  ['a click handler', 'object "A" { on_click() { emit("x") } }', 'on_click()'],
  ['an action of the composition', 'action run() { emit("x") }', 'actions "run"'],
  ['a logic block', 'logic { on_start() { run() } }', 'logic in composition "Node"'],
  [
    'a part inside an object',
    'object "A" { object "B" { @button { label: "x" } } }',
    'children "B"',
  ],
  ['a group', 'spatial_group "G" { object "B" { @button { label: "x" } } }', 'spatial groups "G"'],
  [
    'a template',
    'template "T" { @button { label: "x" } } object "A" using "T" { }',
    'templates "T"',
  ],
  [
    'a block the compiler has never heard of',
    'backup "Nightly" { every: "1d" }',
    'backup "Nightly"',
  ],
  [
    'such a block inside an object',
    'object "A" { backup "Nightly" { every: "1d" } }',
    'backup "Nightly"',
  ],
  ['a schedule', 'schedule "Nightly" { every: "1d" }', 'schedule "Nightly"'],
  ['a timeline', 'timeline "t" { 0: animate "A" { x: 1 } }', 'timelines "t"'],
  ['a panel', 'ui { panel "p" { button "Go" { on_click: "run" } } }', 'panels'],
  ['a state machine', 'state_machine "s" { initial: "a" state "a" { } }', 'state machines "s"'],
  ['state nothing keeps', 'state { opened: 0 }', 'state in composition "Node"'],
  [
    'a login check that checks nothing',
    'object "A" { @http { method: "POST", path: "/go" } @auth @handler { body: "res.json({});" } }',
    '@auth in object "A"',
  ],
  [
    'an endpoint with no steps',
    'object "A" { @http { method: "POST", path: "/go" } }',
    'endpoint "a"',
  ],
  [
    'a handler step the build cannot write out',
    'object "A" { @http { path: "/go" } @handler { name: "go" } action go() { emit("x") } }',
    'EmitStatement',
  ],
  [
    'a setting the build does not read',
    'object "A" { @http { path: "/go", timeout: 5 } @handler { body: "res.json({});" } }',
    '@http { timeout }',
  ],
  [
    'a port the program will not use',
    'service "S" { port: 8080 object "H" { @http { path: "/go" } @handler { body: "res.json({});" } } }',
    'port: 8080',
  ],
  [
    'an unknown trait inside a service',
    'service "S" { object "H" { @http { path: "/go" } @handler { body: "res.json({});" } @retry } }',
    '@retry',
  ],
  [
    'a method in @http that is none',
    'object "A" { @http { method: "FETCH", path: "/go" } @handler { body: "res.json({});" } }',
    'method: "FETCH"',
  ],
  [
    'a method of an object that is none',
    'object "A" { @http method: "FETCH" path: "/go" @handler { body: "res.json({});" } }',
    'method: "FETCH"',
  ],
  [
    'two objects with one name',
    'object "A" { @http { path: "/one" } @handler { body: "res.json(1);" } } object "A" { @http { path: "/two" } @handler { body: "res.json(2);" } }',
    'gets the same file in the program',
  ],
  [
    'two names that make one name in the program',
    'object "StatusCard" { @http { path: "/one" } @handler { body: "res.json(1);" } } object "Statuscard" { @http { path: "/two" } @handler { body: "res.json(2);" } }',
    'object "StatusCard" gets the same file',
  ],
  [
    'a name that makes none in the program',
    'object "1" { @http { path: "/go" } @handler { body: "res.json(1);" } }',
    'start with a letter',
  ],
  [
    'a second handler',
    'object "A" { @http { path: "/go" } @handler { body: "res.json(1);" } @handler { body: "res.json(2);" } }',
    'only the @handler before it is read',
  ],
  [
    'an @http and a @route',
    'object "A" { @http { path: "/one" } @route { path: "/two" } @handler { body: "res.json(1);" } }',
    'only the @http before it is read',
  ],
  [
    'two paths on one object',
    'object "A" { path: "/one" @http { path: "/two" } @handler { body: "res.json(1);" } }',
    'the object has another path',
  ],
  [
    'two sets of steps',
    'object "A" { body: "res.json(1);" @http { path: "/go" } @handler { body: "res.json(2);" } }',
    'already has the steps of body',
  ],
  [
    'an endpoint behind another at its place',
    'object "A" { @http { path: "/go/:id" } @handler { body: "res.json(1);" } } object "B" { @http { path: "/Go/:name/" } @handler { body: "res.json(2);" } }',
    'object "A" answers there first',
  ],
  [
    'an endpoint behind the one a service gets by itself',
    'object "A" { @env env_name: "X" } object "B" { @http { path: "/health" } @handler { body: "res.json(2);" } }',
    'object "A" (by itself) answers there first',
  ],
  [
    'a path without its slash',
    'object "A" { @http { path: "go" } @handler { body: "res.json(1);" } }',
    'Write "/go"',
  ],
  ['a connector nobody knows', 'object "A" { @connector connector_name: "nope" }', '@connector'],
  ['a variable with no name', 'object "A" { @env }', '@env'],
];

describe('a device package refuses what it cannot carry out', () => {
  it.each(PLANTED)('stops on %s', (_what, body, named) => {
    expect(() => build(body)).toThrow(named);
  });

  it.each(PLANTED)('stops on %s next to a working endpoint', (_what, body, named) => {
    expect(() => build(`${WORKING_ENDPOINT}\n  ${body}`)).toThrow(named);
  });

  it('names every missing part at once, with its line', () => {
    let message = '';
    try {
      build('object "A" {\n    @button { label: "Go" }\n  }\n  schedule "Nightly" { every: "1d" }');
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("can't carry out 2 parts");
    expect(message).toMatch(/@button in object "A" \(line \d+\)/);
    expect(message).toMatch(/schedule "Nightly" in composition "Node" \(line \d+\)/);
  });

  it.each([
    ['an unknown trait', 'object "A" { @backup_status { maxAgeHours: 26 } }', '@backup_status'],
    ['a button', 'object "A" { @button { label: "Go" } }', '@button'],
    ['an action', 'object "A" { action run() { emit("x") } }', 'action "run"'],
    ['a click handler', 'object "A" { on_click() { emit("x") } }', 'on_click()'],
    ['a schedule', 'schedule "Nightly" { every: "1d" }', 'schedule "Nightly"'],
    [
      'a setting it does not read',
      'object "A" { @haptic_intensity { intensity: 0.9 } }',
      '@haptic_intensity { intensity }',
    ],
    [
      'a button inside a part',
      'object "A" { object "B" { @button } }',
      '@button in object "B" of "A"',
    ],
  ])('stops the phone build on %s', (_what, body, named) => {
    expect(() => build(body, 'android-arm64')).toThrow(named);
  });

  it('says why an empty login check is refused', () => {
    expect(() =>
      build('object "A" { @http { path: "/go" } @auth @handler { body: "res.json({});" } }')
    ).toThrow('it would protect nothing');
  });

  it('refuses on every node profile', () => {
    for (const device of ['linux-arm64', 'linux-x64']) {
      expect(() => build('object "A" { @button }', device)).toThrow('@button');
    }
  });
});

describe('a device package still builds what it can carry out', () => {
  it('builds an endpoint at the method and path written in @http', () => {
    const { files, receipt } = build(
      'object "Go" { @http { method: "POST", path: "/go" } @handler { body: "res.json({ a: 1 });" } }'
    );
    expect(files['app/routes/Go.ts']).toContain("router.post('/go'");
    expect(files['app/routes/Go.ts']).toContain('res.json({ a: 1 });');
    expect(receipt.notCarried).toEqual([]);
  });

  it('builds a service, its endpoints and an action behind one', () => {
    const { files } = build(`service "S" {
    object "H" { @http { path: "/a" } @handler { name: "go" } action go() { return 1 } }
  }`);
    expect(files['app/routes/S.ts']).toContain("router.get('/a'");
    expect(files['app/routes/S.ts']).toContain('return 1;');
  });

  it('builds phone parts the phone compiler knows, also two that share a feature', () => {
    const { files } = build('object "A" { @haptic_enable @haptic_intensity }', 'android-arm64');
    expect(JSON.stringify(files)).toContain('Vibrator');
  });

  it('keeps two parts that ask for the same feature, and drops one only in a comment', () => {
    const { ast } = new HoloCompositionParser().parse(
      inComposition('object "A" { @scan @photo @noted }')
    );
    const dropped = findDroppedParts(ast!, (composition) => {
      const names = composition.objects[0].traits.map((trait: { name: string }) => trait.name);
      const camera = names.includes('scan') || names.includes('photo');
      return {
        'a.kt': `${names.includes('noted') ? '// noted' : ''}\n${camera ? 'camera()' : ''}`,
      };
    });
    expect(dropped.unsupported.map((part) => part.name)).toEqual(['@noted']);
  });

  it('builds endpoints that differ by method, or by path', () => {
    const on = (name: string, method: string, path: string) =>
      `object "${name}" { @http { method: "${method}", path: "${path}" } @handler { body: "res.json(1);" } }`;
    const { receipt } = build(
      [on('A', 'GET', '/go'), on('B', 'POST', '/go'), on('C', 'GET', '/go/:id')].join('\n')
    );
    expect(receipt.onlyHealth).toBe(false);
  });

  it('says when the program will only answer /health', () => {
    expect(build('object "A" { role: "owned_edge_agent" }').receipt.onlyHealth).toBe(true);
  });

  it('keeps a setting that is read, also one that changes nothing now', () => {
    const { ast } = new HoloCompositionParser().parse(
      inComposition('object "A" { @torch { on: true, color: "red", note: "x" } }')
    );
    const dropped = findDroppedParts(ast!, (composition) => {
      const torch = composition.objects[0].traits.find(
        (trait: { name: string }) => trait.name === 'torch'
      );
      const { on = true, color } = (torch?.config ?? {}) as { on?: boolean; color?: string };
      return { 'a.kt': torch ? `torch(${on}, ${color})` : '' };
    });
    expect(dropped.unsupported.map((part) => part.name)).toEqual(['@torch { note }']);
  });

  it('reports the plain properties that have no effect', () => {
    const { receipt } = build('object "A" { role: "owned_edge_agent" }');
    expect(receipt.notCarried).toEqual(['object "A": role']);
  });
});
