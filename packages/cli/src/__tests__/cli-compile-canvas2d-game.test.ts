import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// holoscript compile --target canvas2d-game must reach the native Canvas2DGameCompiler,
// the same compiler the MCP tool compile_to_canvas2d_game drives through ExportManager.
// Before the fix the CLI rejects the target: exit 1, 'Unknown target "canvas2d-game"'.
const execFileAsync = promisify(execFile);
const testDir = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(testDir, '../..');
const repoRoot = path.resolve(packageRoot, '../..');
const cliSource = path.join(packageRoot, 'src/cli.ts');
const tsxCli = path.join(repoRoot, 'node_modules/tsx/dist/cli.mjs');
const goldGame = path.join(repoRoot, 'examples/gold-game/gold-vault-game.holo');

async function runCli(args: string[]) {
  try {
    const { stdout, stderr } = await execFileAsync(
      process.execPath,
      [tsxCli, '--no-cache', cliSource, ...args],
      { cwd: repoRoot, maxBuffer: 4 * 1024 * 1024, timeout: 90_000 }
    );
    return { code: 0, stdout, stderr };
  } catch (error) {
    const result = error as Error & { code?: number | string; stdout?: string; stderr?: string };
    return {
      code: typeof result.code === 'number' ? result.code : 1,
      stdout: result.stdout ?? '',
      stderr: [result.stderr ?? '', result.message].join('\n'),
    };
  }
}

describe('CLI compile --target canvas2d-game', () => {
  it('compiles examples/gold-game/gold-vault-game.holo to a playable HTML canvas game', async () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'holoscript-cli-canvas2d-game-'));

    try {
      const outputPath = path.join(tempDir, 'out', 'index.html');
      const result = await runCli([
        'compile',
        goldGame,
        '--target',
        'canvas2d-game',
        '-o',
        outputPath,
      ]);
      const all = [result.stdout, result.stderr].join('\n');

      expect(all).not.toContain('Unknown target');
      expect(result.code).toBe(0);
      expect(existsSync(outputPath)).toBe(true);

      // Must be the canvas game, not the Three.js fallback that generateTargetCode
      // returns for targets it does not know.
      const html = readFileSync(outputPath, 'utf8');
      expect(html).toMatch(/<canvas/);
      expect(html).toMatch(/const GAME =/);
      expect(html).not.toMatch(/WebGLRenderer/);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }, 120_000);
});
