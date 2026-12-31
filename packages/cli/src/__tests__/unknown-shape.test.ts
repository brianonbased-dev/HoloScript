/** `validate`, `parse` and `compile` each say when a scene names a shape nothing draws (HS1020), and still do their work. */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const packageRoot = path.resolve(__dirname, '../..');
const tsxCli = path.resolve(packageRoot, '../../node_modules/tsx/dist/cli.mjs');
const dir = mkdtempSync(path.join(os.tmpdir(), 'hs1020-'));
const made = path.join(dir, 'out.js');

const cli = (command: string, shape: string) => {
  const file = path.join(dir, `${shape}.holo`);
  writeFileSync(file, `composition "T" {\n  object "Ball" {\n    geometry: "${shape}"\n  }\n}\n`);
  const more = command === 'compile' ? ['--target', 'threejs', '-o', made] : [];
  const ran = spawnSync(process.execPath, [tsxCli, 'src/cli.ts', command, file, ...more], { cwd: packageRoot, encoding: 'utf8' });
  return { code: ran.status, out: ran.stdout + ran.stderr };
};

describe('holoscript: a shape nothing draws', { timeout: 180_000 }, () => {
  it.each(['validate', 'parse', 'compile'])('%s says so, and what it may have been', (command) => {
    const { code, out } = cli(command, 'spear');
    expect(code).toBe(0);
    expect(out).toContain('Line 3:5: There is no shape called "spear"');
    expect(out).toContain('Did you mean "sphere" or "star"?');
    expect(cli(command, 'sphere').out).not.toContain('no shape');
  });

  it('compile still writes its file', () => {
    expect(cli('compile', 'spear').code).toBe(0);
    expect(readFileSync(made, 'utf8')).toContain('SphereGeometry');
  });
});
