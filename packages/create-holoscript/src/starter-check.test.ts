/**
 * The starter's scene checker (templates/_starter-three/starter/check.js),
 * run with the real @holoscript/core parser and value checks.
 *
 * Each test plants one mistake a newcomer (or an AI) could make and requires
 * the checker to refuse it in plain words. Before this checker, every one of
 * these scenes was reported "valid" and then silently did nothing on screen.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';

interface Problem {
  line?: number;
  message: string;
}
interface Report {
  ok: boolean;
  errors: Problem[];
  warnings: Problem[];
  scene: {
    name: string;
    objects: { name: string; props: Record<string, unknown>; traits: Record<string, unknown> }[];
    handlers: Record<string, { param: string | null; body: unknown[] }>;
  } | null;
}
type Core = Record<string, unknown>;
interface CheckModule {
  checkScene(source: string, core: Core): Report;
}
interface ValidateModule {
  loadCore(): Promise<Core>;
}
interface LogicModule {
  runHandler(
    handler: { param: string | null; body: unknown[] } | undefined,
    event: { target: unknown },
    api: Record<string, (...args: unknown[]) => void>
  ): void;
}

const TEMPLATES = new URL('../templates/', import.meta.url);
const STARTER = new URL('_starter-three/', TEMPLATES);
const { checkScene } = (await import(new URL('starter/check.js', STARTER).href)) as CheckModule;
const { runHandler } = (await import(new URL('starter/logic.js', STARTER).href)) as LogicModule;
const { loadCore } = (await import(new URL('starter/core.js', STARTER).href)) as ValidateModule;
const core = await loadCore();

const scene = (name: string): string =>
  readFileSync(new URL(`${name}/src/scene.holo`, TEMPLATES), 'utf8');
const HELLO = scene('hello-world');

function check(source: string): Report {
  return checkScene(source, core);
}

/** Wrap objects (and an optional logic block) in a composition. */
function holo(body: string): string {
  return `composition "Test" {\n${body}\n}\n`;
}

const FLOOR = `
  object "Floor" {
    @collidable
    geometry: "plane"
    rotation: [-90, 0, 0]
    scale: [10, 10, 1]
  }`;

function expectRefused(source: string, ...fragments: string[]): Report {
  const report = check(source);
  expect(report.ok).toBe(false);
  expect(report.scene).toBeNull();
  const text = report.errors.map((e) => e.message).join('\n');
  for (const f of fragments) expect(text).toContain(f);
  return report;
}

describe('starter checker: the shipped scenes', () => {
  it.each(['hello-world', 'interactive-gallery', 'physics-playground'])(
    '%s passes with no problems and no warnings',
    (name) => {
      const report = check(scene(name));
      expect(report.errors).toEqual([]);
      expect(report.warnings).toEqual([]);
      expect(report.ok).toBe(true);
    }
  );

  it('hands the renderer the objects, their traits and the click handler', () => {
    const report = check(HELLO);
    const cube = report.scene!.objects.find((o) => o.name === 'MyCube')!;
    expect(cube.props.geometry).toBe('cube');
    expect(cube.traits.physics).toEqual({ mass: 1, restitution: 0.6 });
    expect(report.scene!.handlers.on_click.param).toBe('event');
    expect(JSON.stringify(report.scene!.handlers)).not.toContain('"loc"');
  });
});

describe('starter checker: traits', () => {
  it('refuses a misspelled trait and suggests the right one', () => {
    const report = expectRefused(
      HELLO.replace('@grabbable', '@grabbbable'),
      '@grabbbable is not a HoloScript trait. Did you mean @grabbable?'
    );
    // One mistake, one message: no extra "@throwable needs @grabbable".
    expect(report.errors).toHaveLength(1);
    expect(report.errors[0].line).toBeGreaterThan(0);
  });

  it('refuses a real HoloScript trait this starter does not run', () => {
    expectRefused(
      holo(`object "B" { @clickable @pointable geometry: "cube" }`),
      '@pointable is a real HoloScript trait, but this starter',
      'would do nothing on screen'
    );
  });

  it.each([
    ['-5', 'must be more than 0 kg'],
    ['0', 'must be more than 0 kg'],
  ])('refuses @physics(mass: %s)', (mass, message) => {
    expectRefused(
      HELLO.replace('mass: 1.0', `mass: ${mass}`),
      `@physics(mass: ${Number(mass)}) ${message}`
    );
  });

  it('refuses a bounciness above 1', () => {
    expectRefused(
      HELLO.replace('restitution: 0.6', 'restitution: 1.5'),
      'restitution: 1.5) must be at most 1'
    );
  });

  it('refuses a setting the starter does not read', () => {
    expectRefused(
      HELLO.replace(
        '@glowing(intensity: 2.0, color: "#00ffff")',
        '@glowing(intensity: 2.0, radius: 3)'
      ),
      '@glowing has no "radius" setting in this starter'
    );
  });

  it('refuses @physics without @collidable', () => {
    expectRefused(
      holo(`${FLOOR}\n object "Box" { @physics geometry: "cube" }`),
      '@physics needs @collidable on the same object',
      'fall through the floor forever'
    );
  });

  it('refuses a solid object tilted by anything but 90° steps', () => {
    expectRefused(
      holo(`object "Ramp" { @collidable geometry: "cube" rotation: [0, 0, 30] }`),
      'can only be turned in steps of 90°'
    );
  });

  it('refuses @physics on a plane', () => {
    expectRefused(
      holo(`object "Sheet" { @physics @collidable geometry: "plane" position: [0, 2, 0] }`),
      "a plane has no thickness, so it can't have @physics"
    );
  });
});

describe('starter checker: properties', () => {
  it('refuses a misspelled property and suggests the right one', () => {
    expectRefused(
      holo(`object "Box" { geometry: "cube" colour: "#ff0000" }`),
      '"colour" does nothing on a shape in this starter. Did you mean "color"?'
    );
  });

  it('refuses a shape the renderer cannot draw', () => {
    expectRefused(holo(`object "P" { geometry: "pyramid" }`), 'geometry: "pyramid" must be one of');
  });

  it('refuses an object that would not appear at all', () => {
    expectRefused(
      holo(`object "Ghost" { position: [0, 1, 0] }`),
      '"Ghost" has no geometry or type'
    );
  });

  it('refuses a color that is not a color', () => {
    expectRefused(
      holo(`object "Box" { geometry: "cube" color: "reddish" }`),
      'must be a color like "#ff4444"'
    );
  });

  it('refuses parts of HoloScript this starter does not draw', () => {
    expectRefused(
      holo(`object "Box" { geometry: "cube" }\n zone "Pad" { position: [0, 0, 0] }`),
      `This starter doesn't show "zones" yet`
    );
  });
});

describe('starter checker: click handlers', () => {
  it('refuses on_click written inside an object, which the parser skips', () => {
    expectRefused(
      holo(`object "Orb" { @clickable geometry: "sphere"\n on_click { toggle_trait "glowing" } }`),
      'is skipped by the HoloScript parser when it sits inside an object',
      'Move it into the logic block'
    );
  });

  it('refuses a function the starter cannot run', () => {
    expectRefused(
      HELLO.replace('spawn("MyCube", [1, 5, -3])', 'explode("MyCube")'),
      `this starter can't run "explode(...)" yet`
    );
  });

  it('refuses a click test on an object that does not exist', () => {
    expectRefused(
      HELLO.replace('"GlowOrb") {', '"GlowOrbb") {'),
      'there is no object named "GlowOrbb". Did you mean "GlowOrb"?'
    );
  });

  it('refuses a click test on an object that is not @clickable', () => {
    expectRefused(
      HELLO.replace('event.target == "Button"', 'event.target == "MyCube"'),
      `"MyCube" isn't @clickable, so this never happens`
    );
  });

  it('refuses switching a trait the starter cannot switch', () => {
    expectRefused(
      HELLO.replace(
        'toggle_trait(event.target, "glowing")',
        'toggle_trait(event.target, "physics")'
      ),
      'toggle_trait can switch glowing or hoverable in this starter, not "physics"'
    );
  });

  it('refuses spawn without a proper position', () => {
    expectRefused(
      HELLO.replace('[1, 5, -3]', '"up high"'),
      'spawn needs a position like [0, 5, -3]'
    );
  });

  it('refuses an event the starter never sends', () => {
    expectRefused(
      HELLO.replace('on_click(event) {', 'on_hover(event) {'),
      'this starter never sends "on_hover"'
    );
  });

  it('warns about a @clickable object nothing reacts to', () => {
    const report = check(HELLO.replace('event.target == "Button"', 'event.target == "GlowOrb"'));
    expect(report.ok).toBe(true);
    expect(report.warnings.map((w) => w.message)).toContain(
      '"Button" is @clickable, but no on_click handler mentions it, so clicking it does nothing.'
    );
  });
});

describe('starter checker: parser and core', () => {
  it('refuses a scene the parser cannot read', () => {
    expectRefused(HELLO.replace(/\}\s*$/, ''), 'Expected RBRACE');
  });

  it("refuses to pass a scene when core's value checks are missing", () => {
    const { ConfabulationValidator: _ignored, ...withoutValueChecks } = core;
    expect(_ignored).toBeTypeOf('function');
    const report = checkScene(HELLO, withoutValueChecks);
    expect(report.ok).toBe(false);
    expect(report.errors.map((e) => e.message).join('\n')).toContain('value checks were not found');
  });
});

describe('starter files', () => {
  const STARTER_FILES = [
    'main.js',
    'vite.config.js',
    'scripts/validate-scene.mjs',
    'starter/core.js',
    'starter/vocabulary.js',
    'starter/check.js',
    'starter/logic.js',
    'starter/physics.js',
    'starter/page.js',
  ];

  it('gives every Three.js template the shared starter, without a stale copy shadowing it', async () => {
    const scaffold = (await import('./scaffold.js')) as {
      TEMPLATES: { name: string; dir: string; shared?: string }[];
      STARTER_THREE: string;
    };
    const { STARTER_THREE } = scaffold;
    const three = scaffold.TEMPLATES.filter((t) => t.shared === STARTER_THREE).map((t) => t.name);
    expect(three.sort()).toEqual(['hello-world', 'interactive-gallery', 'physics-playground']);
    for (const file of STARTER_FILES) {
      expect(existsSync(new URL(file, STARTER)), file).toBe(true);
      for (const name of three) {
        // The template's own files are copied last, so a leftover copy would win.
        expect(existsSync(new URL(`${name}/${file}`, TEMPLATES)), `${name}/${file}`).toBe(false);
      }
    }
  });

  it('keeps every file vite.config.js loads readable by Vite 6 (no #! first line)', () => {
    // Vite 6 bundles vite.config.js with everything it imports and cannot read
    // a file that starts with `#!`: `npm run build` failed on a correct scene
    // when the config imported scripts/validate-scene.mjs. The repo's own Vite
    // is newer and does not fail, so this guards the cause directly.
    const seen = new Set<string>();
    const visit = (file: URL): void => {
      if (seen.has(file.href)) return;
      seen.add(file.href);
      const text = readFileSync(file, 'utf8');
      expect(text.startsWith('#!'), `${file.pathname} starts with #!`).toBe(false);
      for (const m of text.matchAll(/^import[^'"]*['"](\.{1,2}\/[^'"]+)['"]/gm)) {
        visit(new URL(m[1], file));
      }
    };
    visit(new URL('vite.config.js', STARTER));
    expect(seen.size).toBeGreaterThan(2);
  });

  it('has renderer code for every trait the vocabulary promises', async () => {
    const { STARTER_TRAITS } = (await import(new URL('starter/vocabulary.js', STARTER).href)) as {
      STARTER_TRAITS: Record<string, unknown>;
    };
    const main = readFileSync(new URL('main.js', STARTER), 'utf8');
    const behaviours = main.slice(
      main.indexOf('const BEHAVIOURS = {'),
      main.indexOf('};', main.indexOf('const BEHAVIOURS = {'))
    );
    for (const trait of Object.keys(STARTER_TRAITS)) {
      expect(behaviours, `main.js BEHAVIOURS lists @${trait}`).toMatch(
        new RegExp(`\\n\\s+${trait}:`)
      );
    }
  });
});

describe('starter logic: running the hello-world click handler', () => {
  const handlers = check(HELLO).scene!.handlers;

  function click(target: { id: string; name: string }): unknown[][] {
    const calls: unknown[][] = [];
    const api = {
      toggle_trait: (...args: unknown[]) => calls.push(['toggle_trait', ...args]),
      spawn: (...args: unknown[]) => calls.push(['spawn', ...args]),
    };
    runHandler(handlers.on_click, { target }, api);
    return calls;
  }

  it('toggles the glow of the orb that was clicked', () => {
    const orb = { id: 'GlowOrb', name: 'GlowOrb' };
    expect(click(orb)).toEqual([['toggle_trait', orb, 'glowing']]);
  });

  it('spawns a cube when the button is clicked', () => {
    expect(click({ id: 'Button', name: 'Button' })).toEqual([['spawn', 'MyCube', [1, 5, -3]]]);
  });

  it('does nothing for other objects', () => {
    expect(click({ id: 'MyCube', name: 'MyCube' })).toEqual([]);
  });

  it('treats a spawned copy as its original', () => {
    const copy = { id: 'GlowOrb#3', name: 'GlowOrb' };
    expect(click(copy)).toEqual([['toggle_trait', copy, 'glowing']]);
  });
});
