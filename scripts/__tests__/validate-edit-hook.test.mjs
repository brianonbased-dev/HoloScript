#!/usr/bin/env node
/**
 * The check that runs after every Edit or Write (.claude/hooks/validate-edit.mjs),
 * run the way Claude Code runs it: a JSON payload on stdin, the verdict in the exit code.
 *
 * Paths are this machine's own, so on Windows they carry backslashes. That is the case
 * that crashed the check, and only a Windows run of this file covers it. The ./ path
 * holds no backslash and crashed it the same way.
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const hook = join(root, '.claude', 'hooks', 'validate-edit.mjs');
const dir = mkdtempSync(join(tmpdir(), 'validate-edit-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const BROKEN = '{ "compilerOptions": ';
const WITH_COMMENT = '{\n  // tsconfig files may hold comments\n  "compilerOptions": { "strict": true, },\n}\n';

/** Writes a file, tells the check it was edited, and returns what the check said. */
function edit(name, text, filePath = join(dir, name)) {
  const full = join(dir, name);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
  const r = spawnSync(process.execPath, [hook], {
    cwd: dir,
    encoding: 'utf8',
    input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: filePath } }),
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

for (const name of ['tsconfig.json', 'jsconfig.json', join('.vscode', 'settings.json')]) {
  test(`a broken ${name.replace(/\\/g, '/')} is refused, not crashed on`, () => {
    const { code, err } = edit(name, BROKEN);
    assert.match(err, /\[Quality Gate\] FAIL {2}jsonc/);
    assert.equal(code, 2);
  });
}

test('a broken tsconfig.json named with ./ is refused too', () => {
  const { code, err } = edit('tsconfig.json', BROKEN, './tsconfig.json');
  assert.match(err, /\[Quality Gate\] FAIL {2}jsonc/);
  assert.equal(code, 2);
});

test('a tsconfig.json with comments passes', () => {
  const { code, out } = edit('tsconfig.json', WITH_COMMENT);
  assert.match(out, /\[Quality Gate\] PASS {2}jsonc/);
  assert.equal(code, 0);
});

test('ordinary JSON with comments is still refused', () => {
  const { code, err } = edit('plain.json', WITH_COMMENT);
  assert.match(err, /\[Quality Gate\] FAIL {2}json /);
  assert.equal(code, 2);
});

test('TypeScript that does not parse is refused', () => {
  const { code, err } = edit('broken.ts', 'export const x = (;\n');
  assert.match(err, /\[Quality Gate\] FAIL {2}typescript-syntax/);
  assert.equal(code, 2);
});
