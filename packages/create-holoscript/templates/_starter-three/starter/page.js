/**
 * Puts the checked scene into the page, for main.js to read.
 *
 * Used by the Vite plugin (vite.config.js) and by the sight checks that test
 * this starter, so both serve the same page.
 */
export function injectScene(html, report) {
  // Escape "<" so scene text can never close the script tag early.
  const json = JSON.stringify(report).replace(/</g, '\\u003c');
  return html.replace(
    '</head>',
    `<script>window.__HOLOSCRIPT_SCENE__ = ${json};</script>\n</head>`
  );
}
