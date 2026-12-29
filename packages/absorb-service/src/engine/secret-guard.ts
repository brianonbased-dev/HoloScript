/**
 * Masks keys, tokens and passwords in file text before it is parsed.
 *
 * The scanner copies signatures and comments into the graph, the graph into
 * vectors and cache files, and (when a mesh is configured) over the network. So
 * the text is masked once, at the read, and nothing downstream has to remember.
 *
 * A masked value keeps its length and line breaks, so symbol lines and columns
 * do not move. Findings name the rule and line, never the value.
 *
 * Limits: this knows common key shapes and secret-looking assignments. A secret
 * with neither (a bare word in a comment, a key split across strings) passes.
 *
 * When a rule changes, bump GRAPH_EXTRACTOR_VERSION so saved graphs are rebuilt.
 */
import type { SecretRedaction } from './types';

interface SecretRule {
  rule: string;
  pattern: RegExp;
  /** Capture group holding the secret; the whole match when absent. */
  group?: number;
  /** False leaves the match alone (placeholders, variable names). */
  accept?: (value: string) => boolean;
  mask?: (value: string) => string;
}

export interface SecretFinding {
  rule: string;
  /** 1-based line where the secret starts. */
  line: number;
}

const SECRET_NAME =
  '(?:api[_-]?key|secret|secret[_-]?key|(?:access|auth|refresh|aws[_-]?session)[_-]?token|private[_-]?key|password|passwd)';

/** `aws_secret_access_key`, `secretAccessKey`, `AWS_SECRET_KEY`, `aws_secret`. */
const AWS_SECRET_NAME = '(?:secret[_-]?access[_-]?key|aws[_-]?secret(?:[_-]?key)?)';

/**
 * Amazon's own keys are exactly 40 characters without `=`. Other storage services use its names
 * for secrets of their own, which may hold `=`, so one that does may have another length.
 */
const AWS_SECRET_VALUE = '(?:[A-Za-z0-9/+]{40}|(?=[A-Za-z0-9/+]{1,128}=)[A-Za-z0-9/+=]{20,128})';

const PLACEHOLDER =
  /example|placeholder|changeme|your[_-]|xxx|redacted|dummy|sample|\$\{|env\.|environ|^[<{[]|^(?:vault|infra):/i;
/** A variable's name, not its value: worth keeping searchable. */
const VARIABLE_NAME = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;

const isRealValue = (value: string): boolean =>
  !PLACEHOLDER.test(value) && !VARIABLE_NAME.test(value);

/** Same length as the input; line breaks stay. */
function maskValue(value: string): string {
  const filler = 'REDACTED'.padEnd(value.length, 'x');
  return value.replace(/[^\r\n]/g, (_char, offset: number) => filler[offset]);
}

/**
 * Masks a key body but keeps what makes the surrounding source parse: comment
 * markers at the start of a line, and escaped line breaks inside a string.
 */
function maskKeyBody(body: string): string {
  return body.replace(/\n[ \t]*(?:\/\/+|\*|#|--)?|\\[nrt]|[A-Za-z0-9+/=]+/g, (match) =>
    /^[\n\\]/.test(match) ? match : maskValue(match)
  );
}

const KEY_HEADER = '-----BEGIN (?:[A-Z]{2,10} ){0,2}PRIVATE KEY(?: BLOCK)?-----';
const hasKeyText = (body: string): boolean => /[A-Za-z0-9+/=]{32}/.test(body);

const RULES: SecretRule[] = [
  {
    // Header to footer. The body must hold a real run of key text, so code that
    // only names the markers (a scanner's own pattern) is left alone.
    rule: 'private-key',
    pattern: new RegExp(`${KEY_HEADER}((?:(?!-----)[\\s\\S]){0,16384})(?=-----END )`, 'g'),
    group: 1,
    accept: hasKeyText,
    mask: maskKeyBody,
  },
  {
    // Footer cut off: take only the key text that follows the header directly.
    rule: 'private-key',
    pattern: new RegExp(`${KEY_HEADER}((?:[A-Za-z0-9+/=\\s*#]|\\\\[nrt]){32,16384})(?!-----)`, 'g'),
    group: 1,
    accept: hasKeyText,
    mask: maskKeyBody,
  },
  {
    rule: 'github-token',
    pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}|\bgithub_pat_[A-Za-z0-9_]{22,}/g,
  },
  { rule: 'gitlab-token', pattern: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { rule: 'npm-token', pattern: /\bnpm_[A-Za-z0-9]{36,}/g },
  { rule: 'huggingface-token', pattern: /\bhf_[A-Za-z0-9]{30,}/g },
  { rule: 'aws-access-key', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  {
    // Its value has no shape of its own, only a fixed length, so the name has to lead to it:
    // in code, JSON, an XML tag, an .env file or a command line.
    rule: 'aws-secret-key',
    pattern: new RegExp(
      `${AWS_SECRET_NAME}["'\`]?\\]?(?:\\s{0,8}(?::\\s{0,4}string\\s{0,8}=|=>|[:=,>])|\\s)\\s{0,8}["'\`]?(${AWS_SECRET_VALUE})(?![A-Za-z0-9/+=_])`,
      'gi'
    ),
    group: 1,
    accept: (value) => isRealValue(value) && /[a-z]/.test(value) && /[A-Z]/.test(value),
  },
  {
    rule: 'stripe-secret',
    pattern: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}|\bwhsec_[A-Za-z0-9]{16,}/g,
  },
  { rule: 'llm-api-key', pattern: /\bsk-[A-Za-z0-9_-]{32,}/g },
  { rule: 'slack-token', pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g },
  { rule: 'google-api-key', pattern: /\bAIza[0-9A-Za-z_-]{35}/g },
  {
    rule: 'jwt',
    pattern: /\beyJ[A-Za-z0-9_-]{10,4096}\.eyJ[A-Za-z0-9_-]{10,8192}\.[A-Za-z0-9_-]{10,2048}/g,
  },
  {
    rule: 'bearer-token',
    pattern: /\bauthorization["']?\s{0,4}[:=]\s{0,4}["'`]?bearer\s{1,4}([A-Za-z0-9._=/+-]{16,})/gi,
    group: 1,
    accept: isRealValue,
  },
  {
    rule: 'url-password',
    pattern: /\b[a-z][a-z0-9+]{1,20}:\/\/[^\s:@/"'`]{0,64}:([^\s@/"'`]{3,128})@/gi,
    group: 1,
    accept: isRealValue,
  },
  {
    rule: 'secret-assignment',
    pattern: new RegExp(
      `(?:${SECRET_NAME}|${AWS_SECRET_NAME})["']?\\]?\\s{0,8}(?::\\s{0,4}string\\s{0,8})?[:=]\\s{0,8}["'\`]([^"'\`\\s]{8,512})["'\`]`,
      'gi'
    ),
    group: 1,
    accept: isRealValue,
  },
  {
    rule: 'unquoted-secret-assignment',
    pattern: new RegExp(
      `(?:${SECRET_NAME}|${AWS_SECRET_NAME})\\s{0,4}[:=]\\s{0,4}([A-Za-z0-9+/=_-]{20,512})(?![A-Za-z0-9+/=_.([-])`,
      'gi'
    ),
    group: 1,
    // Unquoted text is usually code; only long values with several digits look like a key.
    accept: (value) => isRealValue(value) && (value.match(/\d/g)?.length ?? 0) >= 4,
  },
];

export function maskSecrets(content: string): { content: string; findings: SecretFinding[] } {
  const found: Array<{ rule: string; offset: number }> = [];
  let masked = content;

  for (const { rule, pattern, group = 0, accept, mask = maskValue } of RULES) {
    masked = masked.replace(pattern, (...args: unknown[]) => {
      const match = args[0] as string;
      const value = args[group] as string;
      if (accept && !accept(value)) return match;
      // Every captured value sits at the end of its match, before at most a delimiter.
      const start = match.lastIndexOf(value);
      // replace() passes (match, ...groups, offset, text); a rule has at most one group.
      const offset = args[group + 1] as number;
      found.push({ rule, offset: offset + start });
      return match.slice(0, start) + mask(value) + match.slice(start + value.length);
    });
  }

  if (found.length === 0) return { content, findings: [] };
  found.sort((a, b) => a.offset - b.offset);
  let line = 1;
  let cursor = 0;
  const findings = found.map(({ rule, offset }) => {
    for (; cursor < offset; cursor++) if (content.charCodeAt(cursor) === 10) line++;
    return { rule, line };
  });
  return { content: masked, findings };
}

/** Wraps a file reader so callers only ever see masked text. */
export function guardedReader(
  readFile: (filePath: string) => Promise<string>,
  redactions: SecretRedaction[],
  toRelative: (filePath: string) => string
): (filePath: string) => Promise<string> {
  return async (filePath) => {
    const { content, findings } = maskSecrets(await readFile(filePath));
    if (findings.length > 0) {
      const file = toRelative(filePath);
      for (const finding of findings) redactions.push({ file, ...finding });
    }
    return content;
  };
}

/** Files are read in parallel, so fix the order before reporting. */
export function sortRedactions(redactions: SecretRedaction[]): SecretRedaction[] {
  return [...redactions].sort(
    (a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) || a.line - b.line
  );
}
