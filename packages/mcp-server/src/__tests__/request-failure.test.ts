import { readFileSync } from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerRequestFailures } from '../request-failure';

describe('a request whose handler fails', () => {
  let server: http.Server;
  let base = '';
  const log = vi.fn();

  beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(log);
    server = http.createServer(
      answerRequestFailures(async (req, res) => {
        if (req.url?.startsWith('/ok')) return void res.end('fine');
        if (req.url?.startsWith('/partial')) {
          res.writeHead(200);
          res.write('half');
        }
        throw new Error('postgres unavailable');
      })
    );
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    log.mockReset();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it('gets an error answer without the cause, and the server goes on', async () => {
    const failed = await fetch(`${base}/board?key=secret-value`);
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain('postgres');
    expect(JSON.stringify(log.mock.calls)).toContain('/board failed');
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret-value');
    expect(await (await fetch(`${base}/ok`)).text()).toBe('fine');
  });

  it('is cut off when part of the answer was already sent', async () => {
    const partial = fetch(`${base}/partial`).then((res) => res.text());
    await expect(partial).rejects.toThrow();
    expect(await (await fetch(`${base}/ok`)).text()).toBe('fine');
  });

  it('is handled this way by the real server', () => {
    const source = readFileSync(join(__dirname, '../http-server.ts'), 'utf8');
    const servers = source.match(/http\.createServer\([^\n]*/g);
    expect(servers).toEqual(['http.createServer(answerRequestFailures(handleHttpRequest));']);
  });
});
