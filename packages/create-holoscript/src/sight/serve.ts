/**
 * Serves one Three.js starter page from memory, for a sight check.
 *
 * The page is assembled the way a scaffolded project serves it: the shared
 * starter (templates/_starter-three) plus a template's index.html and scene,
 * with the checked scene put into the page by the starter's own injectScene
 * (the function the Vite plugin uses). An import map stands in for Vite's
 * resolution of `three`. A `patch` can change any served file in memory, which
 * is how the sight tests inject faults without touching the repository.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const TEMPLATES_DIR = fileURLToPath(new URL('../../templates/', import.meta.url));
export const STARTER_DIR = path.join(TEMPLATES_DIR, '_starter-three');

type Core = Record<string, unknown>;
interface Report {
  ok: boolean;
  errors: { line?: number; message: string }[];
  scene: unknown;
}

export interface ServeOptions {
  template: string;
  core: Core;
  /** Replace the template's scene source. */
  scene?: string;
  /** Change a served file's text (key: path such as "main.js" or "starter/physics.js"). */
  patch?: (file: string, text: string) => string;
}

export interface StarterSite {
  url: string;
  /** The checked scene the page was given. */
  scene: unknown;
  /** sha256 of every file served from the starter and template, as served. */
  files: Record<string, string>;
  sceneSha256: string;
  close(): Promise<void>;
}

const sha256 = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
};

const IMPORT_MAP =
  '<script type="importmap">{"imports":{"three":"/@three/build/three.module.js",' +
  '"three/addons/":"/@three/examples/jsm/"}}</script>';

export async function serveStarter(options: ServeOptions): Promise<StarterSite> {
  const patch = options.patch ?? ((_file: string, text: string) => text);
  const read = (file: string, dir: string) =>
    patch(file, readFileSync(path.join(dir, file), 'utf8'));

  const { checkScene } = (await import(
    pathToFileURL(path.join(STARTER_DIR, 'starter/check.js')).href
  )) as {
    checkScene(source: string, core: Core): Report;
  };
  const { injectScene } = (await import(
    pathToFileURL(path.join(STARTER_DIR, 'starter/page.js')).href
  )) as {
    injectScene(html: string, report: Report): string;
  };

  const templateDir = path.join(TEMPLATES_DIR, options.template);
  const sceneSource =
    options.scene ?? readFileSync(path.join(templateDir, 'src/scene.holo'), 'utf8');
  const report = checkScene(sceneSource, options.core);
  if (!report.ok) {
    throw new Error(
      `The ${options.template} scene does not pass the starter's checker, so there is nothing to look at:\n` +
        report.errors.map((e) => `  - ${e.line ? `line ${e.line}: ` : ''}${e.message}`).join('\n')
    );
  }

  const files = new Map<string, string>();
  files.set('main.js', read('main.js', STARTER_DIR));
  for (const f of readdirSync(path.join(STARTER_DIR, 'starter'))) {
    if (f.endsWith('.js')) files.set(`starter/${f}`, read(`starter/${f}`, STARTER_DIR));
  }
  const html = injectScene(read('index.html', templateDir), report).replace(
    /<head>/i,
    `<head>\n${IMPORT_MAP}`
  );
  files.set('index.html', html);

  const require = createRequire(import.meta.url);
  const threeRoot = path.dirname(path.dirname(require.resolve('three')));

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let body: string | Buffer | undefined;
    const file = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    if (file.startsWith('@three/')) {
      const full = path.resolve(threeRoot, file.slice('@three/'.length));
      if (full.startsWith(threeRoot + path.sep)) {
        try {
          body = readFileSync(full);
        } catch {
          body = undefined;
        }
      }
    } else {
      body = files.get(file);
    }
    if (file === 'favicon.ico') {
      // Browsers ask for one on their own; the starter has none, and that is not a page error.
      res.writeHead(204).end();
      return;
    }
    if (body === undefined) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}/`,
    scene: report.scene,
    files: Object.fromEntries([...files].map(([name, text]) => [name, sha256(text)])),
    sceneSha256: sha256(sceneSource),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
