/** The local model is optional: a server that takes the call and says nothing must not hold the answer. */
import * as http from 'http';
import type { AddressInfo } from 'net';
import { afterEach, expect, it } from 'vitest';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from './codebase-tools';
import { handleGraphRagTool } from './graph-rag-tools';

process.env.ABSORB_MIN_SYSTEM_FREE_MB ??= '64';
const configured = process.env.HOLOLLAMA_ENDPOINT;
let server: http.Server | undefined;

/** Starts a model server and points the tool at it. */
async function serve(reply: http.RequestListener): Promise<string[]> {
  const asked: string[] = [];
  server = http.createServer((req, res) => {
    asked.push(String(req.url));
    reply(req, res);
  });
  await new Promise<void>((ready) => server!.listen(0, '127.0.0.1', ready));
  process.env.HOLOLLAMA_ENDPOINT = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return asked;
}
async function ask() {
  await handleCodebaseTool('holo_absorb_repo', {
    sourceFiles: [
      {
        path: 'gravy.ts',
        content: 'export function mixGravy(flour: number) { return flour * 2; }\n',
      },
    ],
  });
  return (await handleGraphRagTool('holo_ask_codebase', { question: 'how is gravy mixed?' })) as {
    answer?: string;
    fallbackReason?: string;
  };
}

afterEach(() => {
  server?.closeAllConnections();
  server?.close();
  if (configured === undefined) delete process.env.HOLOLLAMA_ENDPOINT;
  else process.env.HOLOLLAMA_ENDPOINT = configured;
  resetCodebaseToolStateForTests();
});

it('answers from the code when the model server never replies', async () => {
  const asked = await serve(() => {});
  const { answer, fallbackReason } = await ask();
  expect(fallbackReason).toBe('the HoloLlama server did not answer within 5 seconds');
  expect(answer).toContain('gravy.ts');
  expect(asked).toEqual(['/v1/models']);
});

it('still waits for a slow answer from a server that is there', async () => {
  await serve((req, res) => {
    if (req.url === '/v1/models') return void res.writeHead(404).end();
    setTimeout(
      () => res.end(JSON.stringify({ choices: [{ message: { content: 'Double the flour.' } }] })),
      6_000
    );
  });
  const { answer, fallbackReason } = await ask();
  expect(fallbackReason).toBeUndefined();
  expect(answer).toBe('Double the flour.');
});
