#!/usr/bin/env node
/**
 * Shows both prices from a reader you run, on a page on this computer.
 *
 *   node show-prices.mjs http://127.0.0.1:8080            page at http://127.0.0.1:8090
 *   node show-prices.mjs http://127.0.0.1:8080 --once     print both and stop
 *
 * The labels, the checks and the UNKNOWN reasons all come from
 * @holoscript/core. This file only asks the address you name and hands the
 * answer over, fresh each time. It keeps no last price.
 */
import { createServer } from 'node:http';
import { houseTapeDisplayBlock } from '@holoscript/core/traits';

const readerUrl = process.argv[2];
const once = process.argv.includes('--once');
const port = Number(process.env.SHOW_PORT || 8090);

const block = (asset, payload) =>
  houseTapeDisplayBlock(payload, {
    asset,
    field: 'reader_value',
    readerUrl,
    nowS: Date.now() / 1000,
  });

async function ask() {
  // An address the display refuses is never contacted.
  if (block('BTC', null).reading.reasonCode !== 'no_data') return null;
  try {
    const res = await fetch(readerUrl, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

async function both() {
  const payload = await ask();
  return [
    ['Bitcoin', block('BTC', payload)],
    ['Ethereum', block('ETH', payload)],
  ];
}

if (!readerUrl) {
  console.error('Give the address of your reader: node show-prices.mjs http://127.0.0.1:8080');
  process.exit(2);
}

if (once) {
  const shown = await both();
  for (const [name, b] of shown) console.log(`${name}: ${b.text}`);
  process.exitCode = shown.every(([, b]) => b.status === 'ok') ? 0 : 1;
} else {
  createServer(async (_req, res) => {
    const shown = await both();
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(
      `<!doctype html><html lang="en"><meta charset="utf-8">` +
        `<meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="5">` +
        `<title>House price reader</title>` +
        `<body style="font:20px/1.5 system-ui;max-width:40rem;margin:2rem auto;padding:0 1rem">` +
        shown.map(([name, b]) => `<h2>${name}</h2>${b.html}`).join('') +
        `</body></html>`
    );
  }).listen(port, '127.0.0.1', () => console.log(`Both prices: http://127.0.0.1:${port}`));
}
