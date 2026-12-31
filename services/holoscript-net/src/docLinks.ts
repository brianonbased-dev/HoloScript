/**
 * Where the home page sends a visitor for documentation.
 *
 * The generated docs site is retired: server.ts answers /docs with 410, and it answers every other
 * address it does not know with the home page itself. So a link such as /guides/quick-start only
 * showed the home page again. The docs are the Markdown files in the repository, and these links
 * open them there. src/components/__tests__/page-links-lead-somewhere.test.ts fails when one of
 * these files is moved or removed.
 */
export const REPO_DOCS = 'https://github.com/brianonbased-dev/HoloScript/blob/main/docs';

export const DOC_LINKS = {
  docs: `${REPO_DOCS}/guides/index.md`,
  quickStart: `${REPO_DOCS}/guides/quick-start.md`,
  examples: `${REPO_DOCS}/examples/index.md`,
  traits: `${REPO_DOCS}/traits/index.md`,
  absorb: `${REPO_DOCS}/guides/codebase-intelligence.md`,
  provenance: `${REPO_DOCS}/provenance.md`,
  papersStatus: `${REPO_DOCS}/papers/status.md`,
} as const;
