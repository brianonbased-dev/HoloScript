/**
 * Splits HoloScript source into coloured pieces for the wizard's code box.
 *
 * One pass over the source, and the pieces always join back to exactly the source. The code
 * box used to chain regex replaces over an HTML string, so the later rules matched the markup
 * the earlier ones had just written, and visitors read `400">"text-purple-400 ...>object`.
 */
export type TokenKind = 'comment' | 'string' | 'trait' | 'number' | 'keyword' | 'property' | 'plain';

export interface Token {
  kind: TokenKind;
  text: string;
}

const KEYWORDS = new Set(['object', 'world', 'npc', 'trait', 'composition', 'scene']);

export function highlightHoloScript(source: string): Token[] {
  const pattern = /(\/\/[^\n]*)|("(?:[^"\\\n]|\\.)*"?)|(@\w+)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)/g;
  const tokens: Token[] = [];
  let end = 0;
  for (const match of source.matchAll(pattern)) {
    const [text, comment, string, trait, number] = match;
    if (match.index > end) tokens.push({ kind: 'plain', text: source.slice(end, match.index) });
    end = match.index + text.length;
    let kind: TokenKind = 'plain';
    if (comment !== undefined) kind = 'comment';
    else if (string !== undefined) kind = 'string';
    else if (trait !== undefined) kind = 'trait';
    else if (number !== undefined) kind = 'number';
    else if (/^\s*:/.test(source.slice(end))) kind = 'property';
    else if (KEYWORDS.has(text)) kind = 'keyword';
    tokens.push({ kind, text });
  }
  if (end < source.length) tokens.push({ kind: 'plain', text: source.slice(end) });
  return tokens;
}
