/**
 * HoloScript Composition Parser — Lexer
 *
 * Extracted from HoloCompositionParser.ts (W1-T2: split by rule-family).
 * Self-contained lexer that tokenizes .holo source into Token[].
 *
 * @version 1.0.0
 */

import { type EmbeddedSource, type Token, type TokenType, KEYWORDS } from './tokens';

export { HoloLexer };

/** What a `\` and a letter are in a text in backticks. One at the end of a line joins the next to it. */
const TEMPLATE_ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\n': '' };

/** Letters that stand for a unit when a space parts them from the number: `5 kg`. Other words there are read as before. */
const UNITS =
  'kg|g|mg|lb|lbs|oz|km|m|cm|mm|nm|um|ft|in|inch|inches|mi|s|ms|us|ns|sec|secs|second|seconds|min|mins|minute|minutes|h|hr|hrs|hour|hours|day|days|' +
  'meter|meters|metre|metres|Hz|hz|kHz|MHz|GHz|N|kN|Pa|kPa|MPa|GPa|bar|psi|J|kJ|W|kW|V|mV|A|mA|K|C|F|deg|degree|degrees|rad|rpm|fps|mph|kph|px|em|rem|pt|dB|db|lux|lm|KB|MB|GB|TB|percent';

/** A letter of a word, or a sign no word of the language has: `°`, `±`, `µ`. */
const LETTER = '(?:[\\w$~]|[^\\x00-\\x7f\\s])';

/** What can stand after a number and would be lost. The first that fits is the one that is named. */
const AFTER_A_NUMBER: { what: RegExp; suggestion: (number: string, after: string) => string }[] = [
  {
    // 5 ± 0.1, 5 +/- 0.1
    what: /[ \t]*(?:±|\+\/-)[ \t]*[\w.]*/y,
    suggestion: (number) => `Write ${number}, and give how far it can be off a name of its own.`,
  },
  {
    // 4..6, 4...6
    what: /[ \t]*(?:\.\.(?!\.)=?|\.\.\.(?=[ \t]*-?\d))[ \t]*-?[\w.]*/y,
    suggestion: () => 'Write one number, or give the lowest and the highest a name each.',
  },
  {
    // 0xFF. The number read so far is its 0.
    what: /[xXbBoO][0-9a-fA-F]+(?!\w)/y,
    suggestion: (number, after) =>
      number === '0' && Number.isFinite(Number(number + after))
        ? `Write it as ${Number(number + after)}.`
        : 'Write it as a plain number.',
  },
  {
    // 86_400_000
    what: /(?:_\d+)+(?!\w)/y,
    suggestion: (number, after) => `Write ${number}${after.replace(/_/g, '')}.`,
  },
  {
    // 2^19
    what: /[ \t]*\^[ \t]*-?[\w.]*/y,
    suggestion: () => 'Write the number it comes to.',
  },
  {
    // 50%, but not the remainder in 5 % 2
    what: /[ \t]*%(?=[ \t]*(?:$|[\r\n,;)\]}]|\/[/*])|[ \t]+\w+[ \t]*:)/y,
    suggestion: (number) => `Write ${number}, or ${Number(number) / 100} if a whole is 1.`,
  },
  {
    // 5kg, 9.8m/s^2, 195°F
    what: new RegExp(`${LETTER}+(?:[/^*]-?${LETTER}+)*`, 'y'),
    suggestion: (number) => `Write ${number}. A unit can go in the name, as in mass_kg, or in a comment.`,
  },
  {
    // 5 kg, 195 °F
    what: new RegExp(`[ \\t]+(?:[^\\x00-\\x7f\\s]${LETTER}*|(?:${UNITS})(?!${LETTER}|[ \\t]*[:=({.\\["']))(?:[/^*]-?${LETTER}+)*`, 'y'),
    suggestion: (number) => `Write ${number}. A unit can go in the name, as in mass_kg, or in a comment.`,
  },
];

/**
 * Lexer for .holo composition syntax.
 * Converts source text into a flat Token[] stream consumed by HoloCompositionParser.
 */
class HoloLexer {
  private source: string;
  private pos: number = 0;
  private line: number = 1;
  private column: number = 1;
  private tokens: Token[] = [];

  constructor(source: string) {
    this.source = source;
  }

  tokenize(): Token[] {
    while (this.pos < this.source.length) {
      const char = this.current();

      // Skip whitespace (except newlines)
      if (char === ' ' || char === '\t') {
        this.advance();
        continue;
      }

      // Comments
      if (char === '/' && this.peek(1) === '/') {
        this.skipLineComment();
        continue;
      }
      if (char === '/' && this.peek(1) === '*') {
        this.skipBlockComment();
        continue;
      }

      // Newlines
      if (char === '\n') {
        this.addToken('NEWLINE', '\n');
        this.advance();
        this.line++;
        this.column = 1;
        continue;
      }
      if (char === '\r') {
        this.advance();
        if (this.current() === '\n') {
          this.advance();
        }
        this.addToken('NEWLINE', '\n');
        this.line++;
        this.column = 1;
        continue;
      }

      // Symbols
      if (this.trySymbol()) continue;

      // Strings
      if (char === '"' || char === "'") {
        this.readString(char);
        continue;
      }

      // Texts in backticks
      if (char === '`') {
        if (this.endOfTemplate(this.pos) >= 0) this.readTemplate();
        else this.readUnendedTemplate();
        continue;
      }

      // Numbers
      if (this.isDigit(char) || (char === '-' && this.isDigit(this.peek(1)))) {
        this.readNumber();
        continue;
      }

      // Identifiers and keywords
      if (this.isIdentifierStart(char)) {
        this.readIdentifier();
        continue;
      }

      // Unknown character - skip
      this.advance();
    }

    this.addToken('EOF', '');
    return this.tokens;
  }

  private trySymbol(): boolean {
    const char = this.current();
    const next = this.peek(1);

    // Triple-character operators
    if (char === '=' && next === '=' && this.peek(2) === '=') {
      this.tokens.push({
        type: 'EQUALS_EQUALS',
        value: '===',
        line: this.line,
        column: this.column,
      });
      this.advance();
      this.advance();
      this.advance();
      return true;
    }
    if (char === '!' && next === '=' && this.peek(2) === '=') {
      this.tokens.push({
        type: 'BANG_EQUALS',
        value: '!==',
        line: this.line,
        column: this.column,
      });
      this.advance();
      this.advance();
      this.advance();
      return true;
    }

    // Two-character operators
    if (char === '=' && next === '=') {
      this.addToken('EQUALS_EQUALS', '==');
      this.advance();
      this.advance();
      return true;
    }
    if (char === '!' && next === '=') {
      this.addToken('BANG_EQUALS', '!=');
      this.advance();
      this.advance();
      return true;
    }
    if (char === '<' && next === '=') {
      this.addToken('LESS_EQUALS', '<=');
      this.advance();
      this.advance();
      return true;
    }
    if (char === '>' && next === '=') {
      this.addToken('GREATER_EQUALS', '>=');
      this.advance();
      this.advance();
      return true;
    }
    if (char === '+' && next === '=') {
      this.addToken('PLUS_EQUALS', '+=');
      this.advance();
      this.advance();
      return true;
    }
    if (char === '-' && next === '=') {
      this.addToken('MINUS_EQUALS', '-=');
      this.advance();
      this.advance();
      return true;
    }
    if (char === '*' && next === '=') {
      this.addToken('STAR_EQUALS', '*=');
      this.advance();
      this.advance();
      return true;
    }
    if (char === '/' && next === '=') {
      this.addToken('SLASH_EQUALS', '/=');
      this.advance();
      this.advance();
      return true;
    }
    if (char === '=' && next === '>') {
      this.addToken('ARROW', '=>');
      this.advance();
      this.advance();
      return true;
    }
    if (char === '+' && next === '+') {
      this.addToken('INC', '++');
      this.advance();
      this.advance();
      return true;
    }
    if (char === '-' && next === '-') {
      this.addToken('DEC', '--');
      this.advance();
      this.advance();
      return true;
    }
    if (char === '&' && next === '&') {
      this.addToken('AND', '&&');
      this.advance();
      this.advance();
      return true;
    }
    if (char === '|' && next === '|') {
      this.addToken('OR', '||');
      this.advance();
      this.advance();
      return true;
    }
    if (char === '?' && next === '?') {
      this.addToken('NULL_COALESCE', '??');
      this.advance();
      this.advance();
      return true;
    }

    // Single-character operators
    const singleChar: Record<string, TokenType> = {
      '{': 'LBRACE',
      '}': 'RBRACE',
      '[': 'LBRACKET',
      ']': 'RBRACKET',
      '(': 'LPAREN',
      ')': 'RPAREN',
      ':': 'COLON',
      ',': 'COMMA',
      '.': 'DOT',
      '=': 'EQUALS',
      '+': 'PLUS',
      '-': 'MINUS',
      '*': 'STAR',
      '/': 'SLASH',
      '%': 'PERCENT',
      '<': 'LESS',
      '>': 'GREATER',
      '!': 'BANG',
      '@': 'AT',
      '#': 'HASH',
      ';': 'SEMICOLON',
      '?': 'QUESTION',
    };

    if (singleChar[char]) {
      this.addToken(singleChar[char], char);
      this.advance();
      return true;
    }

    return false;
  }

  private current(): string {
    return this.pos < this.source.length ? this.source[this.pos] : '';
  }

  private peek(offset: number): string {
    const pos = this.pos + offset;
    return pos < this.source.length ? this.source[pos] : '';
  }

  private advance(): string {
    const char = this.source[this.pos];
    this.pos++;
    this.column++;
    return char;
  }

  private addToken(type: TokenType, value: string): void {
    this.tokens.push({
      type,
      value,
      line: this.line,
      column: this.column - value.length,
    });
  }

  private skipLineComment(): void {
    while (this.current() !== '\n' && this.pos < this.source.length) {
      this.advance();
    }
  }

  private skipBlockComment(): void {
    this.advance(); // /
    this.advance(); // *
    while (this.pos < this.source.length) {
      if (this.current() === '*' && this.peek(1) === '/') {
        this.advance();
        this.advance();
        return;
      }
      if (this.current() === '\n') {
        this.line++;
        this.column = 0;
      }
      this.advance();
    }
  }

  private readString(quote: string): void {
    const startLine = this.line;
    const startCol = this.column;
    this.advance(); // opening quote
    let value = '';
    while (this.current() !== quote && this.pos < this.source.length) {
      if (this.current() === '\\') {
        this.advance();
        const escaped = this.current();
        switch (escaped) {
          case 'n':
            value += '\n';
            break;
          case 't':
            value += '\t';
            break;
          case 'r':
            value += '\r';
            break;
          case '\\':
            value += '\\';
            break;
          case '"':
            value += '"';
            break;
          case "'":
            value += "'";
            break;
          default:
            value += escaped;
        }
        this.countLine();
        this.advance();
      } else {
        this.countLine();
        value += this.advance();
      }
    }
    this.advance(); // closing quote
    this.tokens.push({
      type: 'STRING',
      value,
      line: startLine,
      column: startCol,
    });
  }

  /** Reads `text ${value}` in backticks: one STRING, which keeps its values apart in `parts`. */
  private readTemplate(): void {
    const { line, column } = this;
    const end = this.endOfTemplate(this.pos);
    const parts: (string | EmbeddedSource)[] = [''];
    const add = (text: string) => {
      if (typeof parts[parts.length - 1] === 'string') parts[parts.length - 1] += text;
      else parts.push(text);
    };
    this.advance(); // opening backtick
    const start = this.pos;
    while (this.pos < end) {
      if (this.current() === '$' && this.peek(1) === '{') {
        const close = this.endOfValue(this.pos + 2);
        this.advance();
        this.advance();
        const at = { line: this.line, column: this.column };
        const source = this.source.slice(this.pos, close);
        while (this.pos <= close) this.advanceLine();
        parts.push({ source, ...at });
      } else if (this.current() === '\\') {
        this.advance();
        const escaped = this.advanceLine();
        add(TEMPLATE_ESCAPES[escaped] ?? escaped);
      } else {
        add(this.advanceLine());
      }
    }
    this.advance(); // closing backtick
    const hasValues = parts.some((part) => typeof part !== 'string');
    this.tokens.push({
      type: 'STRING',
      value: hasValues ? this.source.slice(start, end) : (parts[0] as string),
      line,
      column,
      ...(hasValues ? { parts } : {}),
    });
  }

  /** One that never ends is read to the end of its line, and marked for the parser to refuse. */
  private readUnendedTemplate(): void {
    const { line, column } = this;
    this.advance(); // opening backtick
    let value = '';
    while (this.pos < this.source.length && !'\r\n'.includes(this.current())) {
      value += this.advance();
    }
    this.tokens.push({ type: 'STRING', value, line, column, unended: true });
  }

  /** Counts the line that the character here ends, in a text that keeps it. */
  private countLine(): void {
    if (this.current() !== '\n') return;
    this.line++;
    this.column = 0;
  }

  /** Advances over one character, and counts the line it may end, which is `\n` on Windows too. */
  private advanceLine(): string {
    if (this.current() === '\r' && this.peek(1) === '\n') this.advance();
    const char = this.advance();
    if (char === '\n') {
      this.line++;
      this.column = 1;
    }
    return char;
  }

  /** Where the text that opens with the backtick at `at` closes, or -1. */
  private endOfTemplate(at: number): number {
    for (let i = at + 1; i < this.source.length; i++) {
      if (this.source[i] === '\\') i++;
      else if (this.source[i] === '`') return i;
      else if (this.source[i] === '$' && this.source[i + 1] === '{') {
        i = this.endOfValue(i + 2);
        if (i < 0) return -1;
      }
    }
    return -1;
  }

  /** Where the `}` stands that closes the value starting at `at`, or -1. */
  private endOfValue(at: number): number {
    let open = 0;
    for (let i = at; i < this.source.length; i++) {
      const char = this.source[i];
      const comment = char === '/' && { '/': '\n', '*': '*/' }[this.source[i + 1]];
      if (comment) {
        const end = this.source.indexOf(comment, i + 2);
        if (end < 0) return -1;
        i = end + comment.length - 1;
        continue;
      }
      if (char === '}' && open-- === 0) return i;
      if (char === '{') open++;
      if (char === '`') {
        i = this.endOfTemplate(i);
        if (i < 0) return -1;
      }
      if (char === '"' || char === "'") {
        for (i++; i < this.source.length && this.source[i] !== char; i++) {
          if (this.source[i] === '\\') i++;
        }
      }
    }
    return -1;
  }

  private readNumber(): void {
    const startCol = this.column;
    // The digits of a colour (#00e5ff) or of a trait's name (@2d_canvas) are no number.
    const inWord = this.pos > 0 && '#@'.includes(this.source[this.pos - 1]);
    let value = '';
    if (this.current() === '-') {
      value += this.advance();
    }
    while (this.isDigit(this.current())) {
      value += this.advance();
    }
    if (this.current() === '.' && this.isDigit(this.peek(1))) {
      value += this.advance(); // .
      while (this.isDigit(this.current())) {
        value += this.advance();
      }
    }
    if (!inWord && /[eE]/.test(this.current())) {
      const signed = /[+-]/.test(this.peek(1)) ? 2 : 1;
      if (this.isDigit(this.peek(signed))) {
        for (let i = 0; i < signed; i++) value += this.advance();
        while (this.isDigit(this.current())) value += this.advance();
      }
    }
    const refused = inWord ? undefined : this.refuseAfter(value);
    this.tokens.push({
      type: 'NUMBER',
      value,
      line: this.line,
      column: startCol,
      ...(refused && { refused }),
    });
  }

  /** Reads over what stands after a number and would be lost, and says so. */
  private refuseAfter(number: string): Token['refused'] {
    if (!Number.isFinite(Number(number)))
      return { message: `${number} is too large a number`, suggestion: 'The largest is about 1.8e308.' };
    for (const { what, suggestion } of AFTER_A_NUMBER) {
      what.lastIndex = this.pos;
      const after = what.exec(this.source)?.[0];
      if (!after) continue;
      for (let i = 0; i < after.length; i++) this.advance();
      return {
        message: `"${number}${after}" is not a number: "${after.trim()}" would be lost`,
        suggestion: suggestion(number, after),
      };
    }
    return undefined;
  }

  private readIdentifier(): void {
    const startCol = this.column;
    let value = '';
    while (this.isIdentifierPart(this.current())) {
      value += this.advance();
    }
    const type = KEYWORDS[value.toLowerCase()] || 'IDENTIFIER';
    this.tokens.push({
      type,
      value: type === 'BOOLEAN' ? value.toLowerCase() : value,
      line: this.line,
      column: startCol,
    });
  }

  private isDigit(char: string): boolean {
    return char >= '0' && char <= '9';
  }

  private isIdentifierStart(char: string): boolean {
    return (char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z') || char === '_';
  }

  private isIdentifierPart(char: string): boolean {
    return this.isIdentifierStart(char) || this.isDigit(char);
  }
}
