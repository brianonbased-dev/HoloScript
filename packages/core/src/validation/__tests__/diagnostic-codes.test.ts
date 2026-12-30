/**
 * One code, one meaning. Two checks written on separate branches once both took HS1012, each side
 * of the merge was kept, and every test still passed: tools that read the code could not tell a
 * broken `way` from an impossible value. This reads the declarations, so a new check is covered.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const folder = join(__dirname, '..');
const contract = readFileSync(join(folder, '../../strict/ERROR_CONTRACT.md'), 'utf8');

const declared = readdirSync(folder)
  .filter((file) => file.endsWith('.ts'))
  .flatMap((file) =>
    [
      ...readFileSync(join(folder, file), 'utf8').matchAll(
        /^(?:export )?const ([A-Z_]+_CODE) = '(HS\d{4})'/gm
      ),
    ].map(([, name, code]) => ({ file, name, code }))
  );

describe('diagnostic codes', () => {
  it('finds the checks that declare one', () => {
    expect(declared.map((one) => one.file)).toEqual(
      expect.arrayContaining(['ImpossibleValueCheck.ts', 'WayCheck.ts', 'LikenessCheck.ts'])
    );
  });

  it('no two checks share a code', () => {
    const byCode = new Map<string, string[]>();
    for (const { file, name, code } of declared) {
      byCode.set(code, [...(byCode.get(code) ?? []), `${file} ${name}`]);
    }
    expect([...byCode].filter(([, owners]) => owners.length > 1)).toEqual([]);
  });

  it.each(declared)('$code ($name) has one row in the error contract', ({ code }) => {
    expect(contract.split('\n').filter((line) => line.startsWith(`| \`${code}\` |`))).toHaveLength(1);
  });
});
