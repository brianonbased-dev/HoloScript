/**
 * What a change to the local door drags in: every file it reaches in any house package, types and
 * lazy imports included. The plan's budget is 250 files and 5 MB; it stood at 2,249 files.
 */
import * as fs from 'fs';
import * as path from 'path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const packages = path.resolve(__dirname, '../..');

function weigh(doors: string[]) {
  const reached = new Set<string>();
  const find = (base: string) =>
    [base, `${base}.ts`, path.join(base, 'index.ts')].find(
      (file) => fs.existsSync(file) && fs.statSync(file).isFile()
    );
  const visit = (file: string): void => {
    if (reached.has(file)) return;
    reached.add(file);
    for (const { fileName } of ts.preProcessFile(fs.readFileSync(file, 'utf-8')).importedFiles) {
      const house = /^@holoscript\/([^/]+)(?:\/(.+))?$/.exec(fileName);
      if (!house && !fileName.startsWith('.')) continue;
      const base = house
        ? path.join(packages, house[1], 'src', house[2] ?? 'index')
        : path.resolve(path.dirname(file), fileName);
      const found = find(base.replace(/\.js$/, ''));
      if (!found) throw new Error(`${file} imports ${fileName}, which this check cannot follow`);
      visit(found);
    }
  };
  for (const door of doors) visit(path.join(__dirname, door));
  const files = [...reached];
  return {
    files: files.length,
    megabytes: files.reduce((sum, file) => sum + fs.statSync(file).size, 0) / 1e6,
    packages: [...new Set(files.map((f) => path.relative(packages, f).split(path.sep)[0]))].sort(),
  };
}

it('keeps the local door light enough to work on alone', () => {
  const { files, megabytes, packages: reached } = weigh(['local.ts']);
  expect(reached).toEqual(['absorb-service', 'agent-protocol', 'core', 'holoembed', 'snn-webgpu']);
  expect(files).toBeLessThanOrEqual(250);
  expect(megabytes).toBeLessThan(5);
});
