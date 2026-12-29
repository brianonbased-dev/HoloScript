/**
 * Keys must be masked before anything reaches the graph, the vectors or the
 * mesh (modularization plan step 4a: "secret scan before graph and embedding").
 * Every fake key is assembled at run time so this file holds no key-shaped text.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CodebaseScanner } from '../CodebaseScanner';
import type { ScanResult } from '../types';
import { maskSecrets } from '../secret-guard';
import { ingestObservedPageSync } from '../../ingest/ingestObservedPage';

const alnum = (n: number, seed = 7): string => {
  const set = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let state = seed;
  let out = '';
  for (let i = 0; i < n; i++) {
    state = (state * 1103515245 + 12345) % 2147483648;
    out += set[Math.floor(state / 65536) % set.length];
  }
  return out;
};
const PEM_BODY = alnum(64, 3);

/** rule -> [text containing the secret, the secret itself]. One per rule. */
const CASES: Record<string, [string, string]> = {
  'private-key': [
    `-----BEGIN ${'PRIVATE'} KEY-----\\n${PEM_BODY}\\n-----END ${'PRIVATE'} KEY-----`,
    PEM_BODY,
  ],
  'github-token': ((s) => [s, s] as [string, string])('gh' + 'p_' + alnum(36)),
  'gitlab-token': ((s) => [s, s] as [string, string])('gl' + 'pat-' + alnum(20)),
  'npm-token': ((s) => [s, s] as [string, string])('np' + 'm_' + alnum(36)),
  'huggingface-token': ((s) => [s, s] as [string, string])('h' + 'f_' + alnum(34)),
  'aws-access-key': ((s) => [s, s] as [string, string])('AK' + 'IA' + 'ABCDEFGH23456789'),
  'aws-secret-key': ((s) => [`aws_secret_access_key = ${s}`, s] as [string, string])(
    alnum(19, 43) + '/' + alnum(20, 47)
  ),
  'stripe-secret': ((s) => [s, s] as [string, string])('sk' + '_live_' + alnum(24)),
  'llm-api-key': ((s) => [s, s] as [string, string])('sk' + '-ant-' + alnum(40)),
  'slack-token': ((s) => [s, s] as [string, string])('xo' + 'xb-' + alnum(24)),
  'google-api-key': ((s) => [s, s] as [string, string])('AI' + 'za' + alnum(35)),
  jwt: ((s) => [s, s] as [string, string])(
    'ey' + 'J' + alnum(20) + '.ey' + 'J' + alnum(20, 9) + '.' + alnum(20, 11)
  ),
  'bearer-token': ((s) => [`Authorization: Bearer ${s}`, s] as [string, string])(alnum(30, 13)),
  'url-password': ((s) => [`postgres://admin:${s}@db.internal/app`, s] as [string, string])(
    alnum(14, 17)
  ),
  'secret-assignment': ((s) => [`MY_SERVICE_API_KEY="${s}"`, s] as [string, string])(alnum(18, 19)),
  'unquoted-secret-assignment': ((s) => [`api_key=${s}`, s] as [string, string])(
    alnum(20, 23) + '4821'
  ),
};

describe('maskSecrets', () => {
  it.each(Object.entries(CASES))('masks %s', (rule, [text, secret]) => {
    const { content, findings } = maskSecrets(`line one\n// ${text}\nlast`);
    expect(content).not.toContain(secret);
    expect(content).toContain('REDACTED');
    expect(findings).toContainEqual({ rule, line: 2 });
    expect(JSON.stringify(findings)).not.toContain(secret);
  });

  it('keeps length, line breaks and columns, so symbol positions do not move', () => {
    const text = Object.values(CASES)
      .map(([value]) => `const v = \`${value}\`;`)
      .join('\n');
    const { content } = maskSecrets(text);
    expect(content.length).toBe(text.length);
    expect(content.split('\n').map((l) => l.length)).toEqual(text.split('\n').map((l) => l.length));
  });

  it('masks a multi-line private key but keeps the comment markers around it', () => {
    const body = [alnum(64, 31), alnum(64, 37), alnum(20, 41) + '=='];
    const pem = [
      `// -----BEGIN RSA ${'PRIVATE'} KEY-----`,
      ...body.map((line) => `// ${line}`),
      `// -----END RSA ${'PRIVATE'} KEY-----`,
    ].join('\n');
    const { content } = maskSecrets(pem);
    for (const line of body) expect(content).not.toContain(line);
    for (const line of content.split('\n')) expect(line.startsWith('// ')).toBe(true);
  });

  it('masks a private key kept as quoted lines, and one with encryption headers', () => {
    const quoted = [
      `'-----BEGIN ${'PRIVATE'} KEY-----',`,
      `'${PEM_BODY}',`,
      `'-----END ${'PRIVATE'} KEY-----',`,
    ].join('\n');
    const encrypted = `-----BEGIN RSA ${'PRIVATE'} KEY-----\nProc-Type: 4,ENCRYPTED\n\n${PEM_BODY}\n-----END RSA ${'PRIVATE'} KEY-----`;
    for (const text of [quoted, encrypted])
      expect(maskSecrets(text).content).not.toContain(PEM_BODY);
    // Still three quoted strings, so the file around them still parses.
    expect(maskSecrets(quoted).content).toMatch(/^'[^']+',\n'[^']+',\n'[^']+',$/);
  });

  it('masks a private key whose closing line was cut off', () => {
    const { content } = maskSecrets(`-----BEGIN ${'PRIVATE'} KEY-----\n${PEM_BODY}\n`);
    expect(content).not.toContain(PEM_BODY);
  });

  it('masks an Amazon secret key however the file writes it', () => {
    const key = `${alnum(12, 53)}/${alnum(13, 59)}+${alnum(13, 61)}`;
    const forms = [
      `aws_secret_access_key = "${key}"`,
      `aws_secret_access_key = ${key}`,
      `export AWS_SECRET_ACCESS_KEY=${key}`,
      `AWS_SECRET_ACCESS_KEY: ${key}`,
      `{ "SecretAccessKey": "${key}" }`,
      `const secretAccessKey: string = '${key}';`,
      `os.environ.setdefault("AWS_SECRET_ACCESS_KEY", "${key}")`,
      `ENV['AWS_SECRET_KEY'] => '${key}'`,
      `<SecretAccessKey>${key}</SecretAccessKey>`,
      `aws configure set aws_secret_access_key ${key}`,
      `aws_secret = "${key}"`,
    ];
    for (const text of forms) expect(maskSecrets(text).content, text).not.toContain(key);
  });

  it('masks a secret holding = under an Amazon name, as other storage services write it', () => {
    const middle = `${alnum(12, 53)}=${alnum(13, 59)}+${alnum(13, 61)}`;
    const padded = [`${alnum(39, 43)}=`, `${alnum(43, 47)}=`, `${alnum(86, 53)}==`];
    const early = `${alnum(2, 71)}=${alnum(37, 73)}`;
    const short = `${alnum(22, 43)}==`;
    for (const key of [middle, ...padded, early, short]) {
      const forms = [
        `aws_secret_access_key = "${key}"`,
        `AWS_SECRET_ACCESS_KEY=${key}`,
        `AWS_SECRET_ACCESS_KEY=${key} # rotated`,
        `{ "SecretAccessKey": "${key}" }`,
        `os.environ.setdefault("AWS_SECRET_ACCESS_KEY", "${key}")`,
        `<SecretAccessKey>${key}</SecretAccessKey>`,
        `aws configure set aws_secret_access_key ${key}`,
      ];
      for (const text of forms) {
        const { content } = maskSecrets(text);
        expect(content, text).toHaveLength(text.length);
        // Not even a part of it: a rule that stops at the = would leave the rest.
        for (let at = 0; at + 6 <= key.length; at++)
          expect(content, text).not.toContain(key.slice(at, at + 6));
      }
    }
  });

  it('masks an unquoted value of any other length under an Amazon name', () => {
    // Unquoted text needs four digits to count as a key, else code names would be hidden.
    const lower = (alnum(64, 43) + alnum(64, 47)).toLowerCase();
    for (const key of [
      lower.slice(0, 64),
      lower.slice(0, 40),
      `${alnum(20, 53)}2468`,
      `${alnum(39, 59)}1357`,
    ])
      for (const text of [
        `AWS_SECRET_ACCESS_KEY=${key}`,
        `secret_access_key: ${key}`,
        `aws_secret_access_key = ${key}`,
      ])
        expect(maskSecrets(text).content, text).not.toContain(key.slice(0, 12));
  });

  it('masks a quoted value of any length under an Amazon name', () => {
    const key = alnum(16, 43);
    expect(maskSecrets(`secretAccessKey: '${key}'`).content).not.toContain(key);
  });

  it.each(['aws_secret', 'jwtSecret', 'webhook_secret', 'SECRET', 'AWS_SESSION_TOKEN'])(
    'masks a quoted value named %s',
    (name) => {
      const value = alnum(18, 67);
      for (const text of [`${name} = "${value}"`, `os.environ["${name}"] = "${value}"`])
        expect(maskSecrets(text).content, text).not.toContain(value);
    }
  );

  it('leaves 40 characters alone when no secret name leads to them', () => {
    const run = alnum(40, 71);
    const plain = [
      `const digest = "${run}";`,
      `aws_secret_access_key = load("${run}")`,
      `aws_secret_access_key = os.environ["AWS_SECRET_ACCESS_KEY"]`,
      `const secretName = "${run}";`,
      `aws_secret_access_key=getSecretFromVault(accountName)`,
      `run(aws_secret_access_key=storageSettingsOfTheProject, region=mainRegionOfTheProject2)`,
      `if (aws_secret_access_key == previousSecretAccessKeyOfTheAccount2) return;`,
      `INTERNAL_RESET_SESSION_TOKEN = "_password_reset_token"`,
    ].join('\n');
    expect(maskSecrets(plain)).toEqual({ content: plain, findings: [] });
  });

  it('leaves ordinary code alone', () => {
    const plain = [
      `const API_KEY_ENV = 'HOLOSCRIPT_MCP_API_KEY';`,
      `const apiKey = process.env.MY_API_KEY;`,
      `const settings = { apiKey: 'MY_SERVICE_TOKEN' };`,
      `const password = 'your-password-here';`,
      `const apiKey = resolveKeyFromVault2(name);`,
      `const re = /-----BEGIN ${'PRIVATE'} KEY-----/;`,
      `import { signJwt } from './sk-helpers';`,
      `const url = 'https://example.com:8080/path';`,
      `const sha = 'f042b947c8602014fa8f17724a4ad6497bdde6b8';`,
      `const clientSecret = "vault:holoscript/client";`,
    ].join('\n');
    expect(maskSecrets(plain)).toEqual({ content: plain, findings: [] });
  });

  it('stays fast on long hostile lines', () => {
    const hostile = [
      'a.'.repeat(150_000),
      'eyJ'.repeat(100_000),
      `-----BEGIN ${'PRIVATE'} KEY-----`.repeat(5_000),
      'password'.repeat(40_000),
      'aws_secret'.repeat(40_000),
      'secret_access_key = '.repeat(20_000),
      'x://a:'.repeat(50_000),
    ];
    for (const text of hostile) {
      const started = performance.now();
      maskSecrets(text);
      expect(performance.now() - started, text.slice(0, 20)).toBeLessThan(1_500);
    }
  });
});

describe('scanner output never carries a planted key', () => {
  let dir = '';
  let files: string[] = [];
  const secrets = Object.values(CASES).map(([, secret]) => secret);
  const values = Object.values(CASES).map(([text]) => text);

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-secret-guard-'));
    const comment = values.map((v) => ` * ${v}`).join('\n');
    const consts = values.map((v, i) => `export const planted${i} = \`${v}\`;`).join('\n');
    const write = (name: string, text: string) => {
      fs.writeFileSync(path.join(dir, name), text);
      files.push(path.join(dir, name));
    };
    write('a.ts', `/**\n${comment}\n */\nexport function connect(): void {}\n${consts}\n`);
    write(
      'b.py',
      values.map((v) => `# ${v}`).join('\n') +
        `\ndef connect_b(key='''${values.join(' ')}'''):\n    """${values.join('\n')}"""\n    return key\n`
    );
    write(
      'c.holo',
      `composition "Keys" {\n${values
        .map(
          (v, i) => `  object "K${i}" {\n    note: ${JSON.stringify(v.replace(/["\\]/g, ' '))}\n  }`
        )
        .join('\n')}\n}\n`
    );
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  const check = (result: ScanResult) => {
    const names = result.files.flatMap((f) => f.symbols.map((s) => s.name));
    expect(names).toContain('connect');
    expect(names).toContain('connect_b');
    const serialized = JSON.stringify(result);
    for (const secret of secrets) expect(serialized).not.toContain(secret);
    const redactions = result.stats.secretRedactions ?? [];
    expect(new Set(redactions.map((r) => r.file))).toEqual(new Set(['a.ts', 'b.py', 'c.holo']));
  };

  it('scan()', async () => {
    check(
      await new CodebaseScanner(undefined, false).scan({ rootDir: dir, includeUntracked: true })
    );
  });
  it('scan() with parse workers', async () => {
    check(await new CodebaseScanner().scan({ rootDir: dir, includeUntracked: true }));
  });
  it('scanFiles()', async () => {
    check(await new CodebaseScanner(undefined, false).scanFiles(dir, files));
  });
  it('scanInBatches(), and a caller-supplied reader', async () => {
    check(
      await new CodebaseScanner(undefined, false).scanInBatches({
        rootDir: dir,
        scanBatchSize: 1,
        readFile: (p) => fs.promises.readFile(p, 'utf-8'),
      })
    );
  });

  it('observed pages', () => {
    const page = ingestObservedPageSync({
      markdown: values.map((v) => `# heading ${v}`).join('\n'),
      title: `Page ${values[1]}`,
      url: 'https://example.test/page',
    });
    const serialized = JSON.stringify([
      page.extract,
      page.document,
      page.sourceFiles,
      page.scanResult,
      page.graph.serialize(),
    ]);
    for (const secret of secrets) expect(serialized).not.toContain(secret);
  });
});
