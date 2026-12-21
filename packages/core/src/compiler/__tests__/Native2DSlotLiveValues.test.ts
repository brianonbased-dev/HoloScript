/**
 * A page slot can take live values from the page and obeys @when.
 *
 * 2026-12-21 (Studio start-over, Job 1 "see it"): the build screen mounts the compiler-made 3D
 * window in a @slot. Two gaps stopped that: slot props were static JSON only, so the scene the
 * house AI just wrote could not reach the window; and the slot branch returned before @when was
 * read, so `@when` on a slot was silently ignored and the slot always showed.
 *
 * **See**: packages/core/src/compiler/Native2DCompiler.ts (generateReactNode, @slot)
 */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { Native2DCompiler } from '../Native2DCompiler';

function page(slotBody: string, extra = ''): string {
  const src = `composition "SlotProbe" {
  object "Root" {
    @hook { name: "useBuild", import: "../lib/useBuild", returns: "status, scene, build" }
    object "Window" {
      ${extra}
      @slot { ${slotBody} }
    }
  }
}`;
  const parsed = parseHolo(src);
  expect(parsed.errors ?? []).toEqual([]);
  const out = new Native2DCompiler().compile(parsed.ast!, '', undefined, { format: 'react' });
  return typeof out === 'string' ? out : JSON.stringify(out);
}

const SLOT = 'name: "SceneWindow", import: "../lib/SceneWindow"';

describe('Native2D @slot live values (bind)', () => {
  it('passes a bound page value to the slot component under the same name', () => {
    const tsx = page(`${SLOT}, bind: "scene"`);
    expect(tsx).toContain('<SceneWindow scene={scene} />');
    expect(tsx).toContain("import { SceneWindow } from '../lib/SceneWindow';");
  });

  it('passes several bound values, in the order written', () => {
    const tsx = page(`${SLOT}, bind: "scene, status"`);
    expect(tsx).toContain('<SceneWindow scene={scene} status={status} />');
  });

  it('does not pass `bind` itself as a static prop', () => {
    const tsx = page(`${SLOT}, bind: "scene"`);
    expect(tsx).not.toContain('"bind"');
  });

  it('keeps static props alongside bound values', () => {
    const tsx = page(`${SLOT}, bind: "scene", label: "Your scene"`);
    expect(tsx).toContain('<SceneWindow {...{"label":"Your scene"}} scene={scene} />');
  });

  it('refuses a bound name that is not a plain identifier, so no code can be injected', () => {
    expect(() => page(`${SLOT}, bind: "scene} onClick={alert(1)"`)).toThrow(/@slot bind/);
    expect(() => page(`${SLOT}, bind: "scene, 1x"`)).toThrow(/@slot bind/);
  });
});

describe('Native2D @slot obeys @when', () => {
  it('shows the slot only while the condition holds', () => {
    const tsx = page(`${SLOT}, bind: "scene"`, '@when { state: "status", eq: "built" }');
    const at = tsx.indexOf('data-holo-slot="SceneWindow"');
    expect(at).toBeGreaterThan(0);
    const gate = tsx.lastIndexOf('{(status) === "built" && (', at);
    expect(gate).toBeGreaterThan(0);
    expect(tsx.slice(gate, at)).not.toContain('</');
  });

  it('leaves a slot without @when exactly as before', () => {
    const tsx = page(SLOT);
    expect(tsx).toContain(`<div data-holo-slot="SceneWindow">
        <SceneWindow />
      </div>`);
    expect(tsx).not.toContain('&& (');
  });
});
