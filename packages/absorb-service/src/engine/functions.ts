/** The functions of a file with their first and last line, as the parser of its language found them. */
import type { CodebaseGraph } from './CodebaseGraph';

export interface CodeFunction {
  /** With the class it belongs to: `StaticFiles.lookup_path`. */
  name: string;
  /** First and last line. */
  from: number;
  to: number;
}

const FUNCTION_TYPES = new Set(['function', 'method']);

/** A line that says nothing: a comment below a Python function is parsed as part of it. */
const NOTHING = /^\s*(?:#|$)/;

export function functionsIn(
  graph: Pick<CodebaseGraph, 'getSymbolsInFile'>,
  file: string,
  lines: readonly string[]
): CodeFunction[] {
  const symbols = graph.getSymbolsInFile(file);
  return symbols.flatMap((symbol) => {
    const { type, owner, name, line: from, lineCount = 0 } = symbol;
    if (!FUNCTION_TYPES.has(type) || !lineCount) return [];
    // Names made in one statement all carry the lines of the whole statement: wrong for each.
    const shared = symbols.some(
      (other) => other !== symbol && other.line === from && other.lineCount === lineCount
    );
    if (shared && lineCount > 1) return [];
    let to = from + lineCount - 1;
    while (to > from && NOTHING.test(lines[to - 1] ?? '')) to--;
    return [{ name: owner ? `${owner}.${name}` : name, from, to }];
  });
}
