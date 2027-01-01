/** As an agent sees it: ask about a Word file, and be told which files could not be read. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import { afterEach, expect, it } from 'vitest';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from './codebase-tools';
import { handleGraphRagTool } from './graph-rag-tools';

const saved = { ...process.env };
const made: string[] = [];
afterEach(() => {
  resetCodebaseToolStateForTests();
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const tmp = (name: string): string => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  made.push(dir);
  return dir;
};

function pdf(drawing: string): Buffer {
  const data = zlib.deflateSync(drawing);
  return Buffer.concat([
    Buffer.from(
      '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n' +
        '2 0 obj\n<< /Type /Pages /Kids [3 0 R] >>\nendobj\n' +
        '3 0 obj\n<< /Type /Page /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n' +
        '5 0 obj\n<< /Type /Font /Subtype /Type1 >>\nendobj\n' +
        `4 0 obj\n<< /Filter /FlateDecode /Length ${data.length} >>\nstream\n`
    ),
    data,
    Buffer.from('\nendstream\nendobj\n'),
  ]);
}

it('answers from a PDF, masks keys in it, and names the documents it could not read', async () => {
  const secret = 'sk' + '-ant-' + 'Q7'.repeat(20);
  const repo = tmp('holoabsorb-documents-');
  fs.writeFileSync(path.join(repo, 'notes.md'), '# Garden\n\nTomatoes are planted in May.\n');
  fs.writeFileSync(
    path.join(repo, 'lease.pdf'),
    pdf(
      'BT /F1 12 Tf 72 700 Td (The late fee for rent is 45 dollars.) Tj ' +
        `0 -14 Td (The door key is ${secret}) Tj ET`
    )
  );
  fs.writeFileSync(path.join(repo, 'scan.pdf'), pdf('q /Im0 Do Q'));
  Object.assign(process.env, {
    HOLOSCRIPT_CACHE_DIR: tmp('holoabsorb-documents-cache-'),
    HOLOSCRIPT_WORKSPACE_ROOT: repo,
    ABSORB_AUTO_BACKGROUND: '0',
    ABSORB_REQUIRE_ISOLATION: '0',
    ABSORB_MIN_SYSTEM_FREE_MB: '64',
  });
  resetCodebaseToolStateForTests();
  const absorb = () =>
    handleCodebaseTool('holo_absorb_repo', { rootDir: repo, force: true, outputFormat: 'graph' });
  const ask = (query: string) =>
    handleGraphRagTool('holo_semantic_search', { query, useCachedAbsorbIndex: true });
  await absorb();

  const found = JSON.stringify(await ask('how much is the late fee for rent'));
  expect(found).toContain('lease.pdf');
  expect(found).toContain('45 dollars');
  expect(JSON.stringify(await ask('what is the door key'))).not.toContain(secret);

  // Something close is shown, and the reply says which word of the question is nowhere.
  expect(await ask('when are tomatoes and aubergines planted')).toMatchObject({
    results: [{ file: 'notes.md' }],
    hint: expect.stringMatching(/No indexed file holds the word aubergines.*may not answer/),
  });

  // An everyday word that is nowhere is named, but does not put a good answer in doubt.
  const plain = (await ask('okay how much is the late fee for rent')) as { hint?: string };
  expect(plain.hint).toMatch(/holds the word okay/);
  expect(plain.hint).not.toContain('may not answer');

  const unsure = (await ask(
    'okay is the late rent fee 45 dollars, and the door key, this fortnight'
  )) as { hint?: string };
  expect(unsure.hint).toMatch(/okay or fortnight.*may not answer/);

  // Two things in one question: the asker is told to ask again, and only then.
  const advice = /asks for two things: if one is not answered here/;
  const twice = 'how much is the late fee for rent, and when are tomatoes planted';
  expect(await ask(twice)).toMatchObject({ hint: expect.stringMatching(advice) });
  expect(plain.hint).not.toMatch(advice);
  expect(await ask('okay how much is the late fee for rent, and who pays')).toMatchObject({
    hint: expect.stringMatching(/holds the word okay.*asks for two things/),
  });

  const name = 'where is getZebraMarmalade defined';
  expect(await ask(name)).toMatchObject({
    verdict: 'not found',
    hint: expect.stringMatching(/No text could be read from scan\.pdf: it may be in there/),
  });

  // Once every document is readable, "not here" may be said again.
  fs.rmSync(path.join(repo, 'scan.pdf'));
  await absorb();
  const sure = (await ask(name)) as { verdict?: string; hint?: string };
  expect(sure.verdict).toBe('not here');
  expect(sure.hint).not.toContain('No text could be read');
});

it('still answers when a file grows over the size limit as it is read', async () => {
  const repo = tmp('holoabsorb-grows-');
  fs.writeFileSync(path.join(repo, 'pay.ts'), 'export function pay() {\n  return 1;\n}\n');
  // Not UTF-8, as old text and unknown pictures are: each byte becomes a sign of three.
  fs.writeFileSync(path.join(repo, 'old.txt'), Buffer.alloc(600_000, 0xe9));
  const word = Buffer.from(`BT /F1 12 Tf 72 700 Td (${'rent '.repeat(250_000)}) Tj ET`);
  fs.writeFileSync(path.join(repo, 'long.pdf'), pdf(word.toString()));
  Object.assign(process.env, {
    HOLOSCRIPT_CACHE_DIR: tmp('holoabsorb-grows-cache-'),
    HOLOSCRIPT_WORKSPACE_ROOT: repo,
    ABSORB_AUTO_BACKGROUND: '0',
    ABSORB_REQUIRE_ISOLATION: '0',
    ABSORB_MIN_SYSTEM_FREE_MB: '64',
  });
  resetCodebaseToolStateForTests();
  const { execFileSync } = await import('node:child_process');
  execFileSync('git', ['init', '-q'], { cwd: repo });
  await handleCodebaseTool('holo_absorb_repo', {
    rootDir: repo,
    force: true,
    outputFormat: 'graph',
  });
  const reply = await handleCodebaseTool('holo_impact_analysis', { changedSymbol: 'pay' });
  expect(reply).not.toHaveProperty('error');
  expect(reply).toMatchObject({ changedSymbol: 'pay' });
});
