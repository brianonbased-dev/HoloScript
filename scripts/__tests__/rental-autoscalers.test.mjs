#!/usr/bin/env node
// Both autoscalers rent machines by the hour. These tests run the real scripts and
// the real spend ledger against a pretend rental company, and check that a machine
// is never forgotten while it is still rented. No network, no account, no spending.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';

const DEPLOY = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'mesh-deploy');
const LEDGER = join(DEPLOY, 'vast-spend-ledger.py');
const IDLE_MS = 400;

// The pretend company. Loaded into the script for fetch, and run as the vastai CLI.
const WORLD = `
import fs from 'node:fs';
const dir = process.env.FAKE_DIR;
const flag = (n) => fs.existsSync(dir + '/' + n);
const file = dir + '/world.json';
const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
const save = (w) => { fs.writeFileSync(file + '.tmp', JSON.stringify(w)); fs.renameSync(file + '.tmp', file); };
const cli = process.argv[1].endsWith('vastai');
export function vast(op, arg) {
  const w = read();
  w.calls.push(op);
  if (op === 'create') {
    const id = 700 + w.machines.length;
    w.machines.push({ id, label: arg, dph_total: 0.4, gpu_name: 'g', actual_status: 'running', public_ipaddr: '127.0.0.1' });
    save(w);
    if (flag('lose-create')) { fs.rmSync(dir + '/lose-create'); throw new Error('answer lost'); }
    // The machine exists before its answer arrives.
    if (cli && flag('slow-create')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
    return { new_contract: id };
  }
  if (op === 'destroy') {
    w.destroyed.push(arg);
    const refuse = w.refuse > 0, ignore = w.ignore > 0;
    if (refuse) w.refuse--; else if (ignore) w.ignore--;
    else w.machines = w.machines.filter((m) => m.id !== arg);
    save(w);
    if (cli && flag('slow-destroy')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
    if (refuse) throw new Error('refused');
    return {};
  }
  save(w);
  if (op === 'list' && flag('list-down')) throw new Error('list down');
  if (op === 'show') return w.machines.find((m) => m.id === arg);
  return w.machines;
}
if (cli) {
  const [verb, noun, id] = process.argv.slice(2);
  const label = process.argv[process.argv.indexOf('--label') + 1];
  try {
    const out = verb === 'create' ? vast('create', label)
      : verb === 'destroy' ? vast('destroy', Number(id))
      : noun === 'instances' ? vast('list') : vast('show', Number(id));
    console.log(JSON.stringify(out));
  } catch (e) { console.error(e.message); process.exit(1); }
} else {
  const later = globalThis.setTimeout;
  globalThis.setTimeout = (f, ms, ...a) => later(f, Math.min(ms, ms === 2000 ? 400 : 40), ...a);
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
  globalThis.fetch = async (url, { method = 'GET', body } = {}) => {
    const { hostname, pathname } = new URL(url);
    const sent = body ? JSON.parse(body) : {};
    if (hostname === 'console.vast.ai') {
      try {
        if (method === 'PUT') {
          const made = vast('create', sent.label);
          if (flag('slow-create')) await new Promise((r) => later(r, 400));
          return reply(made);
        }
        if (method === 'DELETE') {
          const done = vast('destroy', Number(pathname.split('/').at(-2)));
          if (flag('slow-destroy')) await new Promise((r) => later(r, 400));
          return reply(done);
        }
        if (pathname.endsWith('/bundles/')) return reply({ offers: [{ id: 7, gpu_name: 'g', gpu_ram: 1, dph_total: 0.4 }] });
        return reply({ instances: vast('list') });
      } catch (e) { return reply({ error: e.message }, 500); }
    }
    if (hostname === '127.0.0.1') return flag('unhealthy') ? reply({}, 503) : reply({});
    if (hostname !== 'control.invalid') throw new Error('unexpected host ' + hostname);
    const w = read();
    if (pathname === '/serve/status') {
      if (flag('status-down')) return reply({}, 503);
      const last = Date.now();
      const wanted = flag('wanted');
      const map = process.env.DEMAND_SHAPE === 'map';
      const demand = map ? (wanted ? { 'brittney-v0': { last_want_at: last } } : {})
        : (wanted ? [{ model: 'brittney-v0', last_want_at: last }] : []);
      return reply({ endpoints: w.endpoints, demand });
    }
    if (pathname === '/serve/register') w.endpoints.push({ id: sent.id, model: sent.model, status: 'warm' });
    if (pathname === '/serve/deregister') w.endpoints = w.endpoints.filter((e) => e.id !== sent.id);
    save(w);
    return reply({});
  };
}
`;

const SCRIPTS = {
  vllm: { file: 'vllm-autoscaler.mjs', shape: 'list', label: 'holoscript-vllm-vast-brittney-v0-' },
  serving: { file: 'serving-autoscaler.mjs', shape: 'map', label: 'brittney-serving-brittney-v0-' },
};

function company(script, world = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'rental-'));
  const start = { machines: [], endpoints: [], calls: [], destroyed: [], refuse: 0, ignore: 0 };
  writeFileSync(join(dir, 'world.json'), JSON.stringify({ ...start, ...world }));
  writeFileSync(join(dir, 'world.mjs'), WORLD);
  writeFileSync(
    join(dir, 'vastai'),
    `#!/bin/sh\nexec "${process.execPath}" --input-type=module -e "process.argv.splice(1,0,'vastai');await import('${pathToFileURL(join(dir, 'world.mjs')).href}')" -- "$@"\n`
  );
  chmodSync(join(dir, 'vastai'), 0o755);
  writeFileSync(
    join(dir, 'picker.py'),
    `print('{"candidates":[{"id":7,"gpu_name":"g","gpu_ram":1,"dph_total":0.4}]}')`
  );
  const env = {
    PATH: process.env.PATH,
    HOME: dir,
    USERPROFILE: dir,
    FAKE_DIR: dir,
    DEMAND_SHAPE: script.shape,
    VASTAI_CLI: join(dir, 'vastai'),
    PICKER_SCRIPT: join(dir, 'picker.py'),
    ORCHESTRATOR_URL: 'http://control.invalid',
    FLEET_REGISTRY_URL: 'http://control.invalid',
    ORCHESTRATOR_API_KEY: 'fake',
    HOLOSCRIPT_API_KEY: 'fake',
    VASTAI_API_KEY: 'fake',
    AUTOSCALER_TICK_MS: '40',
    AUTOSCALER_INTERVAL_MS: '40',
    AUTOSCALER_IDLE_TTL_MS: String(IDLE_MS),
    SERVE_IDLE_TTL_MS: String(IDLE_MS),
  };
  const children = [];
  const self = {
    dir,
    log: '',
    world: () => JSON.parse(readFileSync(join(dir, 'world.json'), 'utf8')),
    set: (name) => writeFileSync(join(dir, name), ''),
    clear: (name) => rmSync(join(dir, name), { force: true }),
    ledger(...args) {
      const r = spawnSync('python3', [LEDGER, ...args], { env, encoding: 'utf8' });
      return JSON.parse(r.stdout);
    },
    openRentals: () => self.ledger('check-cap').active_rentals.map((r) => r.instance_id),
    start() {
      const child = spawn(
        process.execPath,
        ['--import', pathToFileURL(join(dir, 'world.mjs')).href, join(DEPLOY, script.file)],
        { env }
      );
      for (const out of [child.stdout, child.stderr]) out.on('data', (d) => (self.log += d));
      child.ended = new Promise((done) => child.on('exit', done));
      children.push(child);
      return child;
    },
    async until(what, check) {
      for (const end = Date.now() + 20_000; Date.now() < end;) {
        if (check()) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.fail(`never happened: ${what}\n${self.log}`);
    },
    async rentWarm() {
      self.set('wanted');
      const child = self.start();
      await self.until('warm', () => self.world().endpoints.length === 1);
      return child;
    },
    async close() {
      for (const c of children) c.kill('SIGKILL');
      await Promise.all(children.map((c) => c.ended));
      rmSync(dir, { recursive: true, force: true });
    },
  };
  return self;
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const count = (list, item) => list.filter((x) => x === item).length;

for (const [name, script] of Object.entries(SCRIPTS)) {
  const check = (title, world, body) =>
    test(title, { timeout: 60_000 }, async () => {
      const c = company(script, world);
      try {
        await body(c);
      } finally {
        await c.close();
      }
    });
  const gone = (c) =>
    c.until('machine gone and ledger closed', () => {
      return c.world().machines.length === 0 && c.openRentals().length === 0;
    });

  describe(`${name}-autoscaler`, { concurrency: 3 }, () => {
    check('shuts an idle machine down once', {}, async (c) => {
      await c.rentWarm();
      assert.deepEqual(c.openRentals(), [700]);
      c.clear('wanted');
      await gone(c);
      await pause(300);
      assert.deepEqual(c.world().destroyed, [700]);
    });

    check('tries again when the company refuses', { refuse: 2 }, async (c) => {
      await c.rentWarm();
      c.clear('wanted');
      await gone(c);
      assert.deepEqual(c.world().destroyed, [700, 700, 700]);
      await c.until('two alarms', () => c.log.match(/STILL RENTED/g)?.length === 2);
    });

    check('does not believe a yes while the machine is listed', { ignore: 1 }, async (c) => {
      await c.rentWarm();
      c.clear('wanted');
      await gone(c);
      assert.deepEqual(c.world().destroyed, [700, 700]);
    });

    check(
      'keeps the ledger open and rents nothing while one is stuck',
      { refuse: 1e9 },
      async (c) => {
        await c.rentWarm();
        c.clear('wanted');
        await c.until('refused', () => c.world().destroyed.length > 0);
        c.set('wanted');
        await c.until('several more tries', () => c.world().destroyed.length > 4);
        assert.equal(count(c.world().calls, 'create'), 1);
        assert.deepEqual(c.openRentals(), [700]);
      }
    );

    check('does not call a machine gone when the list fails', {}, async (c) => {
      await c.rentWarm();
      c.set('list-down');
      c.clear('wanted');
      await c.until('several tries', () => c.world().destroyed.length > 2);
      assert.deepEqual(c.openRentals(), [700]);
      c.clear('list-down');
      await gone(c);
    });

    check('finds its warm machine after a crash, keeps it, then shuts it down', {}, async (c) => {
      const first = await c.rentWarm();
      await c.until('recorded', () => c.openRentals().length === 1);
      first.kill('SIGKILL');
      await first.ended;
      c.start();
      await c.until('found again', () => /watching it again/.test(c.log));
      await pause(IDLE_MS * 2);
      assert.deepEqual(c.world().destroyed, []);
      assert.equal(count(c.world().calls, 'create'), 1);
      c.clear('wanted');
      await gone(c);
    });

    check('shuts down a machine a crash left half started', {}, async (c) => {
      c.set('wanted');
      c.set('unhealthy');
      const first = c.start();
      await c.until('recorded', () => c.openRentals().length === 1);
      first.kill('SIGKILL');
      await first.ended;
      c.clear('wanted');
      const before = c.world().destroyed.length;
      assert.equal(before, 0);
      c.start();
      await gone(c);
    });

    check('finds a machine when the answer to the rent request is lost', {}, async (c) => {
      c.set('lose-create');
      c.set('wanted');
      c.start();
      await c.until('stray gone', () => c.world().destroyed.includes(700));
      c.clear('wanted');
      await gone(c);
    });

    const strangers = [
      { id: 1, label: 'training-box', actual_status: 'running', dph_total: 1 },
      { id: 2, label: null, actual_status: 'running', dph_total: 1 },
      { id: 3, label: `${script.label}1798249959652`, actual_status: 'running', dph_total: 1 },
      {
        id: 4,
        label: 'brittney-serving-other-1798249959652',
        actual_status: 'running',
        dph_total: 1,
      },
    ];
    check(
      'never touches a machine it cannot prove is its own',
      { machines: strangers },
      async (c) => {
        c.ledger('rent', '--instance-id', '1', '--handle', 'training-box', '--dph', '1');
        c.ledger('rent', '--instance-id', '4', '--handle', strangers[3].label, '--dph', '1');
        c.start();
        await c.until('looked', () => /UNKNOWN MACHINE: 3 /.test(c.log));
        await pause(500);
        assert.deepEqual(c.world().destroyed, []);
        assert.ok(!/UNKNOWN MACHINE: [124] /.test(c.log), 'no alarm about machines of other work');
        assert.deepEqual(c.openRentals(), [1, 4]);
      }
    );

    check('shuts an idle machine down while the control plane is away', {}, async (c) => {
      await c.rentWarm();
      c.set('status-down');
      await gone(c);
      assert.equal(count(c.world().calls, 'create'), 1);
    });

    check(
      'takes its machine down when told to stop, and rents no more',
      { refuse: 1 },
      async (c) => {
        const child = await c.rentWarm();
        child.kill('SIGTERM');
        await child.ended;
        assert.deepEqual(c.world().machines, []);
        assert.deepEqual(c.openRentals(), []);
        assert.equal(count(c.world().calls, 'create'), 1);
      }
    );

    check('told to stop during a shutdown, it finishes that one', {}, async (c) => {
      const child = await c.rentWarm();
      c.set('slow-destroy');
      c.clear('wanted');
      await c.until('shutdown asked', () => c.world().destroyed.length === 1);
      child.kill('SIGTERM');
      await child.ended;
      assert.deepEqual(c.world().destroyed, [700]);
      assert.deepEqual(c.openRentals(), []);
    });

    check('told to stop while a rent request is on its way', {}, async (c) => {
      c.set('slow-create');
      c.set('wanted');
      const child = c.start();
      await c.until('asked to rent', () => c.world().calls.includes('create'));
      child.kill('SIGTERM');
      await child.ended;
      assert.deepEqual(c.world().machines, []);
      assert.deepEqual(c.openRentals(), []);
    });
  });
}
