import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { checkScene, formatProblems } from './starter/check.js';
import { loadCore } from './starter/core.js';

/**
 * HoloScript Vite plugin
 *
 * Parses src/scene.holo with @holoscript/core (the real HoloScript parser,
 * never a regex shim; F.014), checks it against what this starter runs
 * (starter/check.js), and injects the result for main.js.
 *
 * - `npm run dev`: a scene with problems shows the list of problems on the
 *   page instead of a half-working scene. Save the file and it reloads.
 * - `npm run build`: a scene with problems stops the build, so it never ships.
 */
function holoscriptPlugin() {
  let isBuild = false;
  let corePromise;

  return {
    name: 'vite-plugin-holoscript',

    configResolved(config) {
      isBuild = config.command === 'build';
    },

    transformIndexHtml: {
      order: 'pre',
      async handler(html) {
        const scenePath = path.resolve('src/scene.holo');
        let report;
        if (!fs.existsSync(scenePath)) {
          report = {
            ok: false,
            errors: [{ message: 'src/scene.holo was not found.' }],
            warnings: [],
          };
        } else {
          corePromise ??= loadCore();
          report = checkScene(fs.readFileSync(scenePath, 'utf-8'), await corePromise);
        }

        for (const line of formatProblems(report.warnings)) console.warn(`[holoscript] ⚠ ${line}`);
        if (!report.ok) {
          const lines = formatProblems(report.errors);
          if (isBuild) {
            throw new Error(
              `src/scene.holo has ${lines.length} problem(s):\n  - ${lines.join('\n  - ')}`
            );
          }
          console.error('[holoscript] src/scene.holo has problems:');
          for (const line of lines) console.error(`  - ${line}`);
        }

        // Escape "<" so scene text can never close the script tag early.
        const json = JSON.stringify(report).replace(/</g, '\\u003c');
        return html.replace(
          '</head>',
          `<script>window.__HOLOSCRIPT_SCENE__ = ${json};</script>\n</head>`
        );
      },
    },

    handleHotUpdate({ file, server }) {
      if (file.endsWith('.holo')) {
        server.ws.send({ type: 'full-reload' });
        return [];
      }
    },
  };
}

export default defineConfig({
  plugins: [holoscriptPlugin()],
  server: {
    open: true,
  },
});
