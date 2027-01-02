/**
 * `holoscript validate` prints the amounts in a scene, after its verdict.
 * The reader of amounts is off until the release, so a small file loaded first hands it in.
 */
import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(__dirname, '../../../..');
const packageRoot = path.resolve(__dirname, '../..');
const tsxCli = path.join(repoRoot, 'node_modules/tsx/dist/cli.mjs');
const run = promisify(execFile);
const dir = mkdtempSync(path.join(os.tmpdir(), 'amounts-'));
const core = createRequire(path.join(packageRoot, 'package.json')).resolve('@holoscript/core');

const on = path.join(dir, 'on.mjs');
writeFileSync(
  on,
  `import { createRequire } from 'node:module';
const amounts = await import(${JSON.stringify(pathToFileURL(path.join(repoRoot, 'packages/meaning/dist/amounts.js')).href)});
const file = ${JSON.stringify(core)};
for (const { HoloCompositionParser: Reader } of [await import(${JSON.stringify(pathToFileURL(core).href.replace(/\.cjs$/, '.js'))}), createRequire(file)(file)]) {
  const { parse } = Reader.prototype;
  Reader.prototype.parse = function (source) {
    this.amountReader = amounts;
    return parse.call(this, source);
  };
}
`
);
const validate = async (inside: string) => {
  const file = path.join(dir, 'scene.holo');
  writeFileSync(file, `composition "C" {\n${inside}\n}\n`);
  const args = [tsxCli, '--import', pathToFileURL(on).href, path.join(packageRoot, 'src/cli.ts'), 'validate', file];
  return run(process.execPath, args, { cwd: packageRoot }).then(
    ({ stdout }) => ({ code: 0, out: stdout }),
    ({ code, stdout, stderr }) => ({ code, out: `${stdout}${stderr}` })
  );
};

describe('holoscript validate: amounts', { timeout: 180_000 }, () => {
  it('prints the list for a right scene, and only the error for a wrong one', async () => {
    const right = await validate('object "A" { mass: 520 lb source "weigh tape" amounts { calves: 0 } }');
    expect(right.code).toBe(0);
    expect(right.out).toContain(
      `Validation successful!\u001b[0m

Amounts in this scene: 1
  A mass  520 lb  read as 235.868 kg; used by exports, not by the picture
    how far off: not stated   source: weigh tape
Plain numbers, no unit: A calves 0
`
    );
    const wrong = await validate('object "A" { mass: 520 pounds amounts { calves: 0 } }');
    expect(wrong.code).toBe(1);
    expect(wrong.out).toContain('pounds');
    expect(wrong.out).not.toMatch(/Amounts in this scene|Plain numbers/);
  });
});
