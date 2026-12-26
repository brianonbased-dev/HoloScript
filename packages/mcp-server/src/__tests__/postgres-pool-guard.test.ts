import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { Pool } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { guardPostgresPool } from '../postgres-pool-options';

const SRC = join(__dirname, '..');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path);
    return entry.name.endsWith('.ts') ? [path] : [];
  });
}

describe('a lost idle database connection', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is logged by a guarded pool, and thrown by an unguarded one', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const lost = new Error('Connection terminated unexpectedly');
    const bare = new Pool();
    const guarded = guardPostgresPool(new Pool(), 'Test');
    expect(() => bare.emit('error', lost, undefined as never)).toThrow(lost);
    expect(() => guarded.emit('error', lost, undefined as never)).not.toThrow();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('[Test]'));
    await Promise.all([bare.end(), guarded.end()]);
  });

  it('cannot end the server: every pool in the source is guarded', () => {
    const found: string[] = [];
    const unguarded: string[] = [];
    for (const file of sources(SRC)) {
      const code = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      for (const match of code.matchAll(/new\s+(?:\w+\.)?Pool\s*\(/g)) {
        found.push(file);
        if (!/guardPostgresPool\(\s*$/.test(code.slice(0, match.index))) {
          unguarded.push(relative(SRC, file));
        }
      }
    }
    expect(found.length).toBeGreaterThanOrEqual(13);
    expect(unguarded).toEqual([]);
  });
});
