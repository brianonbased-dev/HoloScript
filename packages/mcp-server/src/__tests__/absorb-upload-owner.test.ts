/**
 * Files one caller sends to HoloAbsorb answer that caller only, through both ways into this
 * server: the dispatcher and handleTool.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const saved = { ...process.env };
let base: string;
beforeAll(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'holo-mcp-upload-')));
  delete process.env.HOLOSCRIPT_MCP_TRANSPORT;
  Object.assign(process.env, {
    HOLOSCRIPT_CACHE_DIR: path.join(base, 'cache'),
    HOLOSCRIPT_WORKSPACE_ROOT: base,
    ABSORB_ALLOWED_ROOTS: base,
    ABSORB_MIN_SYSTEM_FREE_MB: '64',
  });
});
afterAll(() => {
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
  fs.rmSync(base, { recursive: true, force: true });
});

const as = (signer: string | null, more = {}) => ({
  signedRequest: false,
  signingValid: true,
  signer,
  scopes: ['tools:codebase'],
  ...more,
});
const sourceFiles = [
  { path: 'gravy.ts', content: '/** Mixes the gravy. */\nexport function mixSecretGravy() {}\n' },
];
const search = { query: 'gravy', useCachedAbsorbIndex: true };

it.each(['dispatcher', 'handleTool'])(
  '%s',
  async (door) => {
    const { _handleSingleToolLogic, handleTool } = await import('../index');
    const use = async (who: ReturnType<typeof as> | undefined, name: string, args: object) =>
      JSON.stringify(
        door === 'dispatcher'
          ? await _handleSingleToolLogic(name, { ...args }, who)
          : await handleTool(name, { ...args }, who)
      );
    const send = (who: ReturnType<typeof as> | undefined, more = {}) =>
      use(who, 'holo_absorb_repo', { sourceFiles, ...more });

    await send(as('ann'));
    expect(await use(as('ann'), 'holo_semantic_search', search)).toContain('mixSecretGravy');
    expect(await use(as('bob'), 'holo_semantic_search', search)).not.toContain('mixSecretGravy');

    await send(as(null));
    expect(await use(as(null), 'holo_semantic_search', search)).not.toContain('mixSecretGravy');
  },
  120_000
);

it('decides who may tie files to a folder', async () => {
  const { absorbCaller } = await import('../security/absorb-caller');
  expect(absorbCaller(as('ann')).mayNameFolders).toBe(false);
  expect(absorbCaller(as('ann', { scopes: ['admin:*'] })).mayNameFolders).toBe(true);
  expect(absorbCaller(as('loop', { localCustody: true })).mayNameFolders).toBe(true);
  expect(absorbCaller(undefined)).toEqual({ mayNameFolders: false });
  process.env.HOLOSCRIPT_MCP_TRANSPORT = 'stdio';
  expect(absorbCaller(undefined)).toMatchObject({ mayNameFolders: true });
  expect(absorbCaller(undefined).principal).toBeDefined();
  delete process.env.HOLOSCRIPT_MCP_TRANSPORT;
});
