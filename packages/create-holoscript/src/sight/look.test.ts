import { afterEach, describe, expect, it } from 'vitest';
import { launchBrowser } from './look';

describe('sight check browser', () => {
  const saved = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  afterEach(() => {
    if (saved === undefined) delete process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
    else process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = saved;
  });

  it('fails loudly, never skips, when the browser it is pointed at is not there', async () => {
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = '/nowhere/chromium';
    await expect(launchBrowser()).rejects.toThrow(
      /PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=\/nowhere\/chromium: no browser there/
    );
  });
});
