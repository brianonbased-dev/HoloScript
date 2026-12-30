/**
 * ingestObservedPage — fold one browser_session observe extract into HoloAbsorb.
 *
 * Accepts the live holoscript-local `browser_session` observe shape
 * (`dom.bodyText` and/or `markdown`) or a single URL's fetched text, then
 * returns the same ingest contracts already used by `holo_absorb_repo`
 * (inline `sourceFiles`) and `absorb_extract_knowledge` (a CodebaseGraph).
 */

import { CodebaseGraph } from '../engine/CodebaseGraph';
import type { ScanResult } from '../engine/types';
import { ingestHoloSource, type IngestHoloSourceResult } from './ingestHoloSource';
import {
  normalizeObservedPageExtract,
  normalizeObservedPageExtractSync,
  OBSERVED_PAGE_EXTRACT_KIND,
  OBSERVED_PAGE_HOLO_PATH,
  OBSERVED_PAGE_MARKDOWN_PATH,
  observedPageToScanResult,
  observedPageToSourceFiles,
  type NormalizedObservedPage,
  type ObservedPageExtractInput,
  type ObservedPageSourceFile,
} from './observed-page';
import type { IngestExtractedChunk, IngestExtractedDocument, IngestSourceRef } from './types';

export * from './observed-page';

export interface IngestObservedPageResult {
  kind: typeof OBSERVED_PAGE_EXTRACT_KIND;
  extract: NormalizedObservedPage;
  document: IngestExtractedDocument;
  sourceFiles: ObservedPageSourceFile[];
  holo: IngestHoloSourceResult;
  graph: CodebaseGraph;
  scanResult: ScanResult;
}

export function ingestObservedPageSync(input: ObservedPageExtractInput): IngestObservedPageResult {
  return buildObservedPageAbsorb(normalizeObservedPageExtractSync(input));
}

export async function ingestObservedPage(
  input: ObservedPageExtractInput
): Promise<IngestObservedPageResult> {
  return buildObservedPageAbsorb(await normalizeObservedPageExtract(input));
}

function buildObservedPageAbsorb(extract: NormalizedObservedPage): IngestObservedPageResult {
  const sourceFiles = observedPageToSourceFiles(extract);
  const holo = ingestHoloSource(sourceFiles[0].content, {
    filePath: OBSERVED_PAGE_HOLO_PATH,
    tolerant: true,
  });
  const scanResult = observedPageToScanResult(extract);
  const graph = new CodebaseGraph();
  graph.buildFromScanResult(scanResult);

  return {
    kind: OBSERVED_PAGE_EXTRACT_KIND,
    extract,
    document: observedPageToDocument(extract),
    sourceFiles,
    holo,
    graph,
    scanResult,
  };
}

function observedPageToDocument(extract: NormalizedObservedPage): IngestExtractedDocument {
  const source: IngestSourceRef = {
    uri: extract.url,
    fileName: OBSERVED_PAGE_MARKDOWN_PATH,
    mimeType: 'text/markdown',
    sizeBytes: Buffer.byteLength(extract.text, 'utf-8'),
    sha256: extract.sha256,
  };
  const chunk: IngestExtractedChunk = {
    id: `observed-page:${extract.sha256.slice(0, 12)}`,
    text: extract.text,
    kind: 'text',
    metadata: {
      title: extract.title,
      source: extract.source,
      fetched: extract.fetched,
    },
    provenance: { source },
  };
  return {
    formatId: 'markdown',
    title: extract.title,
    chunks: [chunk],
    metadata: {
      kind: OBSERVED_PAGE_EXTRACT_KIND,
      url: extract.url,
      sha256: extract.sha256,
      charCount: extract.charCount,
    },
    warnings: extract.fetched ? ['Text was fetched from a single URL, not a crawl.'] : [],
  };
}
