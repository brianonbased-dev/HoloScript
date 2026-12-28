import type { SearchResult } from './EmbeddingIndex';
import type { ProjectWords } from './is-it-here';

export interface SymbolSearchFilters {
  language?: string;
  type?: string;
  file?: string;
}

/**
 * Search-only contract consumed by GraphRAGEngine.
 *
 * EmbeddingIndex satisfies this interface for symmetric indexes. Two-tower
 * indexes can satisfy it by embedding the query with one model and searching a
 * precomputed symbol/node embedding matrix from another model.
 */
export interface SymbolSearchIndex {
  search(query: string, topK?: number): Promise<SearchResult[]>;
  searchWithFilters(
    query: string,
    topK: number,
    filters?: SymbolSearchFilters
  ): Promise<SearchResult[]>;
  /** Optional exact-name/path + vector fusion used by HoloAbsorb retrieval. */
  searchHybrid?(query: string, topK?: number): Promise<SearchResult[]>;
  /** Filtered counterpart to searchHybrid(). */
  searchHybridWithFilters?(
    query: string,
    topK: number,
    filters?: SymbolSearchFilters,
    options?: HybridSearchOptions
  ): Promise<SearchResult[]>;
  /** The files most worth reading for a question, best first, one result each. */
  pickFiles?(query: string, max: number, filters?: SymbolSearchFilters): SearchResult[];
  /** In how many files of the whole project each word stands, to tell chance matches from answers. */
  projectWords?(): ProjectWords;
}

export interface HybridSearchOptions {
  /** Also return results that share too few of the question's words */
  includeWeak?: boolean;
  /** Told how many results were held back for that reason */
  onWeak?: (count: number) => void;
}
