/** The functions of a file, read from how the code is indented. */
import { CODE_FILE } from './telling-lines';

export interface CodeFunction {
  name: string;
  /** First and last line. */
  from: number;
  to: number;
  /** Its lines, without those of a function inside it. */
  own: string[];
}

const BEFORE =
  '(?:(?:export|default|async|public|private|protected|static|abstract|override|pub|final|get|set|unsafe)\\s+)*';
const STATED = new RegExp(
  `^\\s*${BEFORE}(?:def|function\\*?|func|fn|fun)\\s+(?:\\([^)]*\\)\\s*)?([\\w$]+)`
);
const ASSIGNED =
  /^\s*(?:(?:export|const|let|var)\s+)*(?:[\w$]+\.)*([\w$]+)\s*(?::[^=]+)?[=:]\s*(?:async\s*)?(?:function\b|(?:\([^)]*\)|[\w$]+)\s*(?::[^=]+)?=>)/;
const METHOD = new RegExp(
  `^\\s*${BEFORE}[#*]?([\\w$]+)\\s*(?:<[^>]*>)?\\([^;]*\\)\\s*(?::\\s*[^;]+)?\\{\\s*$`
);
const NOT_A_NAME = /^(?:if|for|while|switch|catch|return|function|with|else|do|match|foreach)$/;
/** A line this long is not written by hand, and slow to compare. */
const MAX_LINE = 300;

const depthOf = (line: string): number => line.replace(/\t/g, '    ').search(/\S/);

export function functionsIn(file: string, lines: readonly string[]): CodeFunction[] {
  if (!CODE_FILE.test(file)) return [];
  const all: CodeFunction[] = [];
  const open: Array<{ one: CodeFunction; depth: number }> = [];
  lines.forEach((line, i) => {
    const depth = depthOf(line);
    if (depth < 0) return;
    // A closing bracket as deep as the function itself still belongs to it.
    const closes = /^\s*[)\]}]/.test(line);
    while (open.length > 0) {
      const last = open[open.length - 1];
      if (depth > last.depth || (closes && depth === last.depth)) break;
      open.pop();
    }
    const found =
      line.length > MAX_LINE
        ? undefined
        : (STATED.exec(line) ?? ASSIGNED.exec(line) ?? METHOD.exec(line))?.[1];
    if (found && !NOT_A_NAME.test(found)) {
      const one = { name: found, from: i + 1, to: i + 1, own: [] };
      all.push(one);
      open.push({ one, depth });
    }
    for (const { one } of open) one.to = i + 1;
    open[open.length - 1]?.one.own.push(line);
  });
  return all;
}
