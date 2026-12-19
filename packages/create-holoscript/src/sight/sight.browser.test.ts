/**
 * Sight check of the hello-world starter, fault first.
 *
 * Run with `pnpm test:sight` (needs Chromium; it fails, never skips, without
 * one). The correct starter must pass; each broken build below must fail, while
 * a receipt built from the simulation's record alone would still say pass: the
 * faults are ones only the picture shows.
 *
 * Every fault is a small change to one served file, made in memory. Each
 * change must match the file exactly once, so a fault can never pass by
 * failing to apply.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { launchBrowser, lookAtStarter, type SightReceipt } from './look';
import { derivePromises, type CheckedScene } from './promises';
import { serveStarter, STARTER_DIR } from './serve';
import { FROZEN } from './thresholds';

type Core = Record<string, unknown>;
const OUT = path.join(os.tmpdir(), 'holoscript-sight');

interface Fault {
  name: string;
  file: string;
  edits: { from: string; to: string }[];
  /** Promises this fault must break (others may break too). */
  breaks: string[];
}

const FAULTS: Fault[] = [
  {
    // The exact reverse of commit 1b02ea4d's click fix.
    name: "today's hover bug: the hover light hides the click's result",
    file: 'main.js',
    edits: [
      {
        from:
          "  const over = hit && hit.inst.traits.has('hoverable') ? hit.inst : null;\n" +
          '  if (resting && over !== resting) resting = null;\n' +
          '  setHovered(over === resting ? null : over);',
        to: "  setHovered(hit && hit.inst.traits.has('hoverable') ? hit.inst : null);",
      },
      {
        from:
          '    if (moved < 6 && hit && hit.inst === down.inst) {\n' +
          '      resting = down.inst;\n' +
          '      setHovered(null);\n' +
          "      fire('on_click', down.inst);\n" +
          '    }',
        to: "    if (moved < 6 && hit && hit.inst === down.inst) fire('on_click', down.inst);",
      },
    ],
    breaks: ['click-toggles:GlowOrb:GlowOrb'],
  },
  {
    name: 'the renderer ignores the glow colour and glows white',
    file: 'main.js',
    edits: [
      {
        from: "m.emissive.set(glow.color ?? inst.decl.props.color ?? '#ffffff');",
        to: "m.emissive.set('#ffffff');",
      },
    ],
    breaks: ['lands:GlowOrb'],
  },
  {
    name: 'the renderer draws glows at zero strength',
    file: 'main.js',
    edits: [
      {
        from: 'm.emissiveIntensity = Number(glow.intensity ?? STARTER_TRAITS.glowing.params.intensity.default);',
        to: 'm.emissiveIntensity = 0;',
      },
    ],
    breaks: ['glows:GlowOrb'],
  },
  {
    name: 'the renderer ignores object colours',
    file: 'main.js',
    edits: [{ from: "color: props.color ?? '#cccccc',", to: "color: '#cccccc'," }],
    breaks: ['seen:Ground', 'lands:MyCube', 'seen:Button'],
  },
  {
    name: 'a copy made by a click is never drawn',
    file: 'main.js',
    edits: [
      {
        from: '  node.name = id;\n  threeScene.add(node);',
        to: '  node.name = id;\n  threeScene.add(node);\n  if (copy) node.visible = false;',
      },
    ],
    breaks: ['click-spawns:Button:MyCube'],
  },
  {
    name: 'falling objects are drawn half a metre from where the simulation has them',
    file: 'main.js',
    edits: [
      {
        from: 'inst.mesh.position.set(p[0], p[1], p[2]);',
        to: 'inst.mesh.position.set(p[0] + 0.5, p[1], p[2]);',
      },
    ],
    breaks: ['lands:MyCube', 'lands:GlowOrb'],
  },
];

function applyFault(fault: Fault) {
  return (file: string, text: string) => {
    if (file !== fault.file) return text;
    for (const edit of fault.edits) {
      const found = text.split(edit.from).length - 1;
      if (found !== 1) {
        throw new Error(
          `Fault "${fault.name}" must match ${fault.file} once; it matched ${found} times.`
        );
      }
      text = text.replace(edit.from, edit.to);
    }
    return text;
  };
}

// Started by the first test that needs it. Each test waits for it, so without a
// browser every test fails with the reason (none is reported as skipped).
let started:
  Promise<{ core: Core; browser: Awaited<ReturnType<typeof launchBrowser>> }> | undefined;
const ready = () =>
  (started ??= (async () => {
    const { loadCore } = (await import(
      pathToFileURL(path.join(STARTER_DIR, 'starter/core.js')).href
    )) as {
      loadCore(): Promise<Core>;
    };
    return { core: await loadCore(), browser: await launchBrowser() };
  })());

afterAll(async () => {
  const done = await started?.catch(() => undefined);
  await done?.browser.browser.close();
});

async function receiptFor(
  name: string,
  patch?: (file: string, text: string) => string
): Promise<SightReceipt> {
  const { core, browser } = await ready();
  const site = await serveStarter({ template: 'hello-world', core, patch });
  try {
    const dir = path.join(OUT, name.replace(/[^a-z0-9]+/gi, '-').toLowerCase());
    const receipt = await lookAtStarter(browser, site, derivePromises(site.scene as CheckedScene), {
      thresholds: FROZEN,
      photosDir: path.join(dir, 'photos'),
    });
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'receipt.json'), JSON.stringify(receipt, null, 2));
    console.log(
      `\n${name} → ${receipt.verdict} (record alone: ${receipt.recordOnlyVerdict})\n  ${receipt.plain.join('\n  ')}\n  receipt: ${dir}`
    );
    return receipt;
  } finally {
    await site.close();
  }
}

const failing = (r: SightReceipt) =>
  r.promises.filter((p) => p.verdict === 'fail').map((p) => p.id);

describe('sight check: hello-world starter', () => {
  it('the correct starter: everything the scene promises is seen', async () => {
    const r = await receiptFor('correct');
    expect(r.pageErrors).toEqual([]);
    expect(failing(r)).toEqual([]);
    expect(r.promises.map((p) => [p.id, p.verdict])).toEqual([
      ['seen:Ground', 'pass'],
      ['lands:MyCube', 'pass'],
      ['lands:GlowOrb', 'pass'],
      ['glows:GlowOrb', 'pass'],
      ['seen:Button', 'pass'],
      ['click-toggles:GlowOrb:GlowOrb', 'pass'],
      ['click-spawns:Button:MyCube', 'pass'],
    ]);
    expect(r.verdict).toBe('pass');
    expect(r.recordOnlyVerdict).toBe('pass');
    expect(r.thresholds.provenance.frozen).toBe('2026-12-18');
  });

  for (const fault of FAULTS) {
    it(`fault: ${fault.name}`, async () => {
      const r = await receiptFor(fault.name, applyFault(fault));
      expect(r.recordOnlyVerdict, 'the record alone cannot see this fault').toBe('pass');
      expect(r.verdict).toBe('fail');
      expect(failing(r)).toEqual(expect.arrayContaining(fault.breaks));
    });
  }
});
