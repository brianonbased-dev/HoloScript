import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const events: string[] = [];

vi.mock('@huggingface/transformers', () => ({
  env: { cacheDir: '' },
  pipeline: vi.fn(async () => {
    events.push('pipeline');
    return async () => ({ data: new Float32Array([0.1, 0.2]) });
  }),
}));

import { XenovaEmbeddingProvider, xenovaFirstRunNotice, xenovaWeightsCached } from './XenovaEmbeddingProvider';

describe('Xenova first-run notice', () => {
  const cacheDirs: string[] = [];

  afterEach(() => {
    events.length = 0;
    vi.restoreAllMocks();
    delete process.env.HOLOABSORB_XENOVA_CACHE;
    for (const dir of cacheDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('names the approximate size and the destination directory', () => {
    const notice = xenovaFirstRunNotice('Xenova/all-MiniLM-L6-v2', '/tmp/holoabsorb-xenova');
    expect(notice).toContain('about 25 MB');
    expect(notice).toContain('/tmp/holoabsorb-xenova');
    expect(notice).toContain('Xenova/all-MiniLM-L6-v2');
  });

  it('treats an empty directory as not cached', () => {
    expect(xenovaWeightsCached('/tmp/holoabsorb-xenova-missing', 'Xenova/all-MiniLM-L6-v2')).toBe(
      false
    );
  });

  it('prints the notice before the weight download starts', async () => {
    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-xenova-notice-'));
    cacheDirs.push(cacheDir);
    process.env.HOLOABSORB_XENOVA_CACHE = cacheDir;
    const notices: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((message?: unknown) => {
      events.push('notice');
      notices.push(String(message));
    });

    const provider = new XenovaEmbeddingProvider();
    const vectors = await provider.getEmbeddings(['beacon']);

    expect(vectors).toHaveLength(1);
    expect(events.indexOf('notice')).toBeGreaterThanOrEqual(0);
    expect(events.indexOf('notice')).toBeLessThan(events.indexOf('pipeline'));
    expect(notices[0]).toContain('about 25 MB');
    expect(notices[0]).toContain(cacheDir);
  });
});
