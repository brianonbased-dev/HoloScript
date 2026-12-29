#!/usr/bin/env node
/**
 * Real-GPU memory harness for snn-webgpu readbacks. Not run as part of staging.
 *
 * Runs the same 3-layer network shape used when the leak was observed:
 * 3 layers (2048, 4096, 4096), 2 connections with STDP, then for each step
 * network.step(), spike and membrane readbacks for every layer, and both
 * weight-matrix readbacks. Nothing read back is kept.
 *
 * Logs VmRSS, JS heap, external memory and the network's reported GPU bytes
 * after each step, then calls network.destroy() and ctx.destroy() and lets the
 * process exit on its own, so the exit code shows whether teardown ends cleanly.
 *
 * Usage (on a host with a GPU and the `webgpu` package installed):
 *   node readback-memory-harness.mjs --package <path to built snn-webgpu dist/index.js> --steps 20 --out result.json
 *
 * Run it once against a build of the base commit and once against a build of
 * the fix, and compare the per-step VmRSS growth.
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const pkg = arg('package', null);
const steps = Number(arg('steps', '20'));
const out = arg('out', 'readback-memory-result.json');
if (!pkg) {
  console.error('usage: node readback-memory-harness.mjs --package <dist/index.js> [--steps N] [--out file]');
  process.exit(2);
}

const LAYERS = [
  ['input', 2048],
  ['hidden', 4096],
  ['output', 4096],
];
const CONNECTIONS = [
  ['input', 'hidden'],
  ['hidden', 'output'],
];

const vmRssKb = () =>
  Number((fs.readFileSync('/proc/self/status', 'utf8').match(/^VmRSS:\s+(\d+)/m) || [])[1]);

const result = {
  package: path.resolve(pkg),
  node: process.version,
  arch: process.arch,
  steps,
  samples: [],
  error: null,
};
const snap = (what, network) => {
  const m = process.memoryUsage();
  const s = {
    what,
    vm_rss_kb: vmRssKb(),
    js_heap_used_kb: Math.round(m.heapUsed / 1024),
    external_kb: Math.round(m.external / 1024),
    array_buffers_kb: Math.round(m.arrayBuffers / 1024),
    gpu_memory_bytes: network ? network.gpuMemoryBytes : null,
  };
  result.samples.push(s);
  console.log(what, 'VmRSS', s.vm_rss_kb, 'kB external', s.external_kb, 'kB gpu', s.gpu_memory_bytes);
};

let exitCode = 0;
let network = null;
let ctx = null;
try {
  const snn = await import(pathToFileURL(path.resolve(pkg)).href);
  ctx = new snn.GPUContext();
  await ctx.initialize();
  snap('context open', null);

  network = new snn.SNNNetwork(ctx, {
    layers: LAYERS.map(([name, neuronCount]) => ({ name, neuronCount })),
    connections: CONNECTIONS.map(([from, to]) => ({ from, to, weightInit: 'random', stdpEnabled: true })),
  });
  await network.initialize();
  snap('initialize', network);

  const size = LAYERS[0][1];
  const pattern = Float32Array.from({ length: size }, (_, i) => (i % 3 === 0 ? 1 : 0));
  const current = new Float32Array(size).fill(20);

  for (let s = 1; s <= steps; s++) {
    network.setInputSpikes('input', pattern);
    network.setSynapticInput('input', current);
    await network.step();
    for (const [name] of LAYERS) {
      await network.readLayerSpikes(name);
      await network.readLayerMembrane(name);
    }
    for (const [from, to] of CONNECTIONS) await network.readConnectionWeights(from, to);
    snap('step ' + s, network);
  }
} catch (e) {
  result.error = { name: e?.name ?? null, message: e?.message ?? String(e) };
  console.error('ERROR', result.error.name, result.error.message);
  exitCode = 1;
} finally {
  try {
    network?.destroy();
    snap('network.destroy()', null);
    ctx?.destroy();
    snap('ctx.destroy()', null);
  } catch (e) {
    console.error('TEARDOWN ERROR', e?.message ?? String(e));
    exitCode = exitCode || 1;
  }
}

const first = result.samples.find((s) => s.what === 'step 1');
const last = result.samples.find((s) => s.what === 'step ' + steps);
if (first && last && steps > 1) {
  result.rss_growth_kb_per_step = Math.round((last.vm_rss_kb - first.vm_rss_kb) / (steps - 1));
  console.log('VmRSS growth per step', result.rss_growth_kb_per_step, 'kB');
}
fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
console.log('written', out, '(exit code is the process exit code after teardown)');
process.exitCode = exitCode;
