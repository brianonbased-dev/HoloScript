import * as esbuild from 'esbuild';
import autoprefixer from 'autoprefixer';
import fs from 'fs';
import _path from 'path';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import { fileURLToPath } from 'url';

const __dirname = _path.dirname(fileURLToPath(import.meta.url));

function publicLiveEvidenceManifest(source) {
  const manifest = JSON.parse(source);
  const commit = manifest?.tiles?.commit || {};
  return {
    schemaVersion: manifest.schemaVersion,
    generatedAt: manifest.generatedAt,
    notes: 'Public verification summary. Source paths and private process state are excluded.',
    tiles: {
      fleet: manifest?.tiles?.fleet || {},
      anchor: manifest?.tiles?.anchor || {},
      commit: {
        ...commit,
        repo: commit.repo === 'ai-ecosystem' ? 'HoloScript ecosystem' : commit.repo,
      },
    },
  };
}

const nodeShimModules = [
  '@aztec/bb.js',
  'puppeteer-core',
  'ioredis',
  'jsonwebtoken',
  'jws',
  'cosmiconfig',
  '@holoscript/mcp-server',
  '@holoscript/snn-webgpu',
  '@modelcontextprotocol/sdk',
  // Node-only ONNX inference backend (native .node binaries). Reached statically
  // through @holoscript/core's traits barrel (R3FCompiler -> traits/visual ->
  // engines/onnx-adapter) as DEAD CODE — the actual `await import('onnxruntime-node')`
  // is runtime-guarded and never runs in the browser, so shimming it is safe.
  'onnxruntime-node',
  'playwright',
  'playwright-core',
  'crypto',
  'fs',
  'fs/promises',
  'path',
  'zlib',
  'net',
  'tls',
  'dns',
  'stream',
  'os',
  'buffer',
  'punycode',
  'url',
  'child_process',
  'readline',
  'http',
  'https',
  'http2',
  'util',
  'assert',
  'events',
  'tty',
  'perf_hooks',
  'worker_threads',
  'inspector',
  'diagnostics_channel',
  'trace_events',
  'wasi',
  'v8',
  'vm',
  'string_decoder',
  'sys',
  'module',
  'constants',
  'async_hooks',
  'dgram',
  'process',
  'node:fs/promises',
  'node:readline/promises',
  'node:timers',
  'node:timers/promises',
];

const nodeProtocolShimModules = nodeShimModules
  .filter((moduleName) => !moduleName.startsWith('@') && !moduleName.startsWith('node:') && !moduleName.includes('/'))
  .map((moduleName) => `node:${moduleName}`);

const workspaceShimPatterns = [
  '@holoscript/platform/*',
  '@holoscript/mcp-server/*',
  '@holoscript/snn-webgpu/*',
  '@modelcontextprotocol/sdk/*',
  'playwright/*',
  'playwright-core/*',
  'node:*',
];

const browserExternalModules = [
  'react',
  'react-dom',
  'react-dom/client',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  'three',
  'three/*',
  'three-stdlib',
  '@react-three/fiber',
  '@react-three/drei',
  '@react-three/rapier',
  '@react-three/postprocessing',
  'postprocessing',
  'lucide-react',
  'zustand',
  'tunnel-rat',
];

const nodeShimUrl = '/native/assets/node-fs-shim.js';
const shimImportMapEntries = [...nodeShimModules, ...nodeProtocolShimModules]
  .map((moduleName) => `        "${moduleName}": "${nodeShimUrl}"`)
  .join(',\n');

// A browser links the page script before it runs any of it. Every bare name the script imports at
// load must be in the module map, and every name it asks of a Node-only module must be exported by
// the stand-in those modules are mapped to (src/empty-module.ts, which is served as it is written,
// so it must stay plain JavaScript). One miss and the visitor gets a blank page, while this build
// still reports success. So link the built script here and fail instead.
// Not checked: the names asked of the libraries the map takes from a CDN. Their pinned versions are
// not the ones installed here, so only a browser, or a copy of those versions, can tell.
async function assertPageLinks(html) {
  const mapSource = html.match(/<script type="importmap"[^>]*>([\s\S]*?)<\/script>/);
  if (!mapSource) throw new Error('[build] index.html has no module map');
  let mapImports;
  try {
    mapImports = JSON.parse(mapSource[1]).imports ?? {};
  } catch (error) {
    throw new Error(`[build] The module map in index.html is not valid JSON, so the page would be blank in a browser: ${error.message}`);
  }
  const mapKeys = Object.keys(mapImports);
  const mapTarget = (name) => {
    if (Object.hasOwn(mapImports, name)) return mapImports[name];
    const prefix = mapKeys.find((key) => key.endsWith('/') && name.startsWith(key));
    return prefix === undefined ? undefined : mapImports[prefix] + name.slice(prefix.length);
  };
  const standIn = _path.resolve(__dirname, 'src/empty-module.ts');
  const problems = new Set();

  try {
    await esbuild.build({
      entryPoints: ['dist/client/main.js'],
      bundle: true,
      write: false,
      format: 'esm',
      logLevel: 'silent',
      // The stand-in reaches the browser as it is written, so read it as plain JavaScript here too.
      loader: { '.ts': 'js' },
      plugins: [
        {
          name: 'page-link-check',
          setup(pluginBuild) {
            pluginBuild.onResolve({ filter: /.*/ }, (args) => {
              if (args.kind === 'entry-point') return undefined;
              // Only imports made at load are linked up front; an import() is resolved when it runs.
              if (args.kind !== 'import-statement') return { path: args.path, external: true };
              // A file beside the page script: esbuild looks for it on disk, where the server serves it from.
              if (args.path.startsWith('./') || args.path.startsWith('../')) return undefined;
              // A served path or a full address: the browser fetches these without the module map.
              if (args.path.startsWith('/') || /^(?:https?|data|blob):/.test(args.path)) return { path: args.path, external: true };
              const target = mapTarget(args.path);
              if (target === undefined) problems.add(`"${args.path}" is imported by the page script but is not in the module map`);
              else if (target === nodeShimUrl) return { path: standIn };
              return { path: args.path, external: true };
            });
          },
        },
      ],
    });
  } catch (error) {
    if (!Array.isArray(error?.errors)) throw error;
    for (const failure of error.errors) {
      const inStandIn = failure.location && _path.resolve(failure.location.file) === standIn;
      problems.add((inStandIn ? `src/empty-module.ts:${failure.location.line}: ` : '') + failure.text);
    }
  }

  if (problems.size > 0) {
    throw new Error(
      `[build] The page would be blank in a browser. ${problems.size} problem(s) in what the page script imports at load:\n` +
        [...problems].map((problem) => `  - ${problem}`).join('\n') +
        '\nAdd the missing entry to the module map in build-client.mjs, or the missing export to src/empty-module.ts, which must stay plain JavaScript.',
    );
  }
  console.log(`[build] page script links: ${mapKeys.length} module map entries, stand-in exports complete (names asked of CDN libraries are not checked)`);
}

async function build() {
  console.log('Building spatial client with esbuild...');
  
  // Ensure dist directory exists
  if (!fs.existsSync('dist/client')) {
    fs.mkdirSync('dist/client', { recursive: true });
  }

  await esbuild.build({
    entryPoints: ['src/main.tsx'],
    bundle: true,
    outfile: 'dist/client/main.js',
    format: 'esm',
    target: ['es2022'],
    jsx: 'automatic',
    jsxImportSource: 'react',
    banner: {
      js: 'globalThis.process ??= { env: {}, browser: true, version: "", versions: {}, cwd: () => "/", nextTick: (fn, ...args) => queueMicrotask(() => fn(...args)) };',
    },
    define: {
      'process.env.NODE_ENV': '"production"',
    },
    external: [
      ...browserExternalModules,
      ...nodeShimModules,
      ...nodeProtocolShimModules,
      ...workspaceShimPatterns,
    ],
    loader: {
      '.tsx': 'tsx',
      '.ts': 'ts',
      '.svg': 'file',
      '.wasm': 'file',
      '.wgsl': 'text'
    },
    minify: true,
    sourcemap: true,
    logLevel: 'info',
    logOverride: {
      'ignored-bare-import': 'silent',
    },
  });

  if (fs.existsSync('dist/client/main.css')) {
    const cssPath = 'dist/client/main.css';
    const css = fs.readFileSync(cssPath, 'utf-8');
    const result = await postcss([
      tailwindcss({
        content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
        theme: { extend: {} },
        plugins: [],
      }),
      autoprefixer,
    ]).process(css, { from: 'src/custom.css', to: cssPath });
    fs.writeFileSync(cssPath, result.css);
    console.log('[build] processed Tailwind CSS -> dist/client/main.css');
  }

  // Copy and transform index.html
  let html = fs.readFileSync('index.html', 'utf-8');
  
  // Add import map to head if not exists
  if (!html.includes('importmap')) {
    const importMap = `
    <script async src="https://ga.jspm.io/npm:es-module-shims@1.10.0/dist/es-module-shims.js"></script>
    <script type="importmap">
    {
      "imports": {
        "react": "https://esm.sh/react@18.2.0",
        "react/jsx-runtime": "https://esm.sh/react@18.2.0/jsx-runtime",
        "react/jsx-dev-runtime": "https://esm.sh/react@18.2.0/jsx-dev-runtime",
        "react-dom": "https://esm.sh/react-dom@18.2.0",
        "react-dom/client": "https://esm.sh/react-dom@18.2.0/client",
        "three": "https://esm.sh/three@0.160.0",
        "three/": "https://esm.sh/three@0.160.0/",
        "three-stdlib": "https://esm.sh/three-stdlib@2.29.4?deps=three@0.160.0",
        "@react-three/fiber": "https://esm.sh/@react-three/fiber@8.15.11?deps=three@0.160.0,react@18.2.0",
        "@react-three/drei": "https://esm.sh/@react-three/drei@9.89.0?deps=three@0.160.0,react@18.2.0,@react-three/fiber@8.15.11",
        "@react-three/rapier": "https://esm.sh/@react-three/rapier@1.2.1?deps=three@0.160.0,react@18.2.0,@react-three/fiber@8.15.11",
        "@react-three/postprocessing": "https://esm.sh/@react-three/postprocessing@3.0.4?deps=three@0.160.0,react@18.2.0,@react-three/fiber@8.15.11",
        "postprocessing": "https://esm.sh/postprocessing@6.39.1?deps=three@0.160.0",
        "lucide-react": "https://esm.sh/lucide-react@0.314.0?deps=react@18.2.0",
        "zustand": "https://esm.sh/zustand@4.5.0?deps=react@18.2.0",
        "zustand/middleware": "https://esm.sh/zustand@4.5.0/middleware?deps=react@18.2.0",
        "tunnel-rat": "https://esm.sh/tunnel-rat@0.1.2?deps=react@18.2.0",
${shimImportMapEntries}
      }
    }
    </script>
`;
    html = html.replace('</head>', importMap + '</head>');
  }

  // Inject bundled CSS file if esbuild generated one
  if (fs.existsSync('dist/client/main.css')) {
    html = html.replace('</head>', '<link rel="stylesheet" href="/main.css">\n</head>');
  }

  // Update script src from /src/main.tsx to /main.js
  html = html.replace('src="/src/main.tsx"', 'src="/main.js"');
  
  await assertPageLinks(html);

  fs.writeFileSync('dist/client/index.html', html);

  const shimDir = _path.join('dist/client', 'native/assets');
  fs.mkdirSync(shimDir, { recursive: true });
  fs.copyFileSync('src/empty-module.ts', _path.join(shimDir, 'node-fs-shim.js'));
  
  // Copy static assets
  if (fs.existsSync('public')) {
    fs.cpSync('public', 'dist/client', { recursive: true });
  }

  // Live evidence strip: copy the committed manifest into the native client build.
  const docManifest = _path.resolve(__dirname, '../../docs/public/live-evidence.json');
  if (fs.existsSync(docManifest)) {
    const publicManifest = publicLiveEvidenceManifest(fs.readFileSync(docManifest, 'utf8'));
    fs.writeFileSync(
      _path.join('dist/client', 'live-evidence.json'),
      `${JSON.stringify(publicManifest, null, 2)}\n`,
      'utf8',
    );
    console.log('[build] projected public live evidence -> dist/client/live-evidence.json');
  } else {
    console.warn('[build] docs/public/live-evidence.json missing — run: node scripts/build-live-evidence-manifest.mjs');
  }

  console.log('Build completed successfully.');
}

build().catch(err => {
  console.error(err);
  process.exit(1);
});
