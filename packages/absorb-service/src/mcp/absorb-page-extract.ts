/**
 * Fold one browser_session observe extract into the existing holo_absorb_repo
 * sourceFiles path. Kept outside codebase-tools.ts so the caller can be tested
 * without loading the full absorb scan pipeline.
 */

import { parseHolo } from '@holoscript/core/parser/read';
import { CodebaseGraph } from '../engine/CodebaseGraph';
import {
  hasObservedPageExtractInput,
  normalizeObservedPageExtract,
  OBSERVED_PAGE_EXTRACT_KIND,
  observedPageToScanResult,
  observedPageToSourceFiles,
  type NormalizedObservedPage,
  type ObservedPageExtractInput,
} from '../ingest/observed-page';

/** The graph `absorb_extract_knowledge` reads. Kept here so that reading a page does not load that tool. */
let activeGraph: CodebaseGraph | null = null;

/**
 * Set the active graph for knowledge extraction.
 * Called by the absorb pipeline after building the graph.
 */
export function setKnowledgeExtractionGraph(graph: CodebaseGraph | null): void {
  activeGraph = graph;
}

export function getActiveGraph(): CodebaseGraph | null {
  return activeGraph;
}

export interface AbsorbPageExtractReceipt {
  kind: typeof OBSERVED_PAGE_EXTRACT_KIND;
  url: string;
  title: string;
  charCount: number;
  sha256: string;
  source: NormalizedObservedPage['source'];
  fetched: boolean;
  sourceFiles: string[];
  formatId: string;
  holoPartial: boolean;
}

export function absorbArgsHavePageExtract(args: Record<string, unknown>): boolean {
  return hasObservedPageExtractInput(pageExtractInputFromAbsorbArgs(args));
}

export async function foldObservedPageIntoAbsorbArgs(
  args: Record<string, unknown>
): Promise<
  | { ok: true; args: Record<string, unknown>; pageExtract?: AbsorbPageExtractReceipt }
  | { ok: false; error: string; message: string }
> {
  const pageExtractInput = pageExtractInputFromAbsorbArgs(args);
  if (!hasObservedPageExtractInput(pageExtractInput)) {
    return { ok: true, args };
  }

  const hasRepoInput =
    (typeof args.rootDir === 'string' && args.rootDir.trim().length > 0) ||
    (Array.isArray(args.rootDirs) && args.rootDirs.length > 0) ||
    (Array.isArray(args.sourceFiles) && args.sourceFiles.length > 0) ||
    args.localCodebaseSnapshotReceipt != null ||
    args.snapshotReceipt != null;
  if (hasRepoInput) {
    return {
      ok: false,
      error: 'page_extract_exclusive',
      message:
        'Page extract (observe/markdown/bodyText/url) is exclusive with rootDir, sourceFiles, and snapshot receipts. Absorb one observed page or one repo, not both.',
    };
  }

  try {
    const extract = await normalizeObservedPageExtract(pageExtractInput);
    const sourceFiles = observedPageToSourceFiles(extract);
    const { errors } = parseHolo(sourceFiles[0].content, { locations: true, tolerant: true });
    const graph = new CodebaseGraph();
    graph.buildFromScanResult(observedPageToScanResult(extract));
    setKnowledgeExtractionGraph(graph);
    return {
      ok: true,
      args: {
        ...args,
        sourceFiles,
      },
      pageExtract: {
        kind: OBSERVED_PAGE_EXTRACT_KIND,
        url: extract.url,
        title: extract.title,
        charCount: extract.charCount,
        sha256: extract.sha256,
        source: extract.source,
        fetched: extract.fetched,
        sourceFiles: sourceFiles.map((file) => file.path),
        formatId: 'markdown',
        holoPartial: errors.length > 0,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === URL_FETCH_REFUSED) {
      return {
        ok: false,
        error: URL_FETCH_REFUSED,
        message:
          'holo_absorb_repo does not fetch URLs. Pass the page text (markdown, bodyText or observe); url is only a label.',
      };
    }
    return {
      ok: false,
      error: 'page_extract_failed',
      message,
    };
  }
}

/**
 * The server never fetches a caller-supplied URL (SSRF: metadata, loopback,
 * private ranges, redirects). ingestObservedPage only calls fetchImpl when the
 * input has no page text, so url-only input is refused with no network call and
 * a url sent with text stays a label. Callers fetch pages themselves (Studio
 * does it behind its SSRF guard) and pass the text.
 */
const URL_FETCH_REFUSED = 'url_fetch_refused';
const refuseFetch = (async () => {
  throw new Error(URL_FETCH_REFUSED);
}) as unknown as typeof fetch;

function pageExtractInputFromAbsorbArgs(args: Record<string, unknown>): ObservedPageExtractInput {
  return {
    observe: args.observe,
    pageExtract: args.pageExtract,
    markdown: typeof args.markdown === 'string' ? args.markdown : undefined,
    bodyText: typeof args.bodyText === 'string' ? args.bodyText : undefined,
    url: typeof args.url === 'string' ? args.url : undefined,
    title: typeof args.title === 'string' ? args.title : undefined,
    fetchImpl: refuseFetch,
  };
}
