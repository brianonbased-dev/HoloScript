/**
 * HoloScript Pipeline Parser
 *
 * Parses .hs pipeline definitions into a structured AST.
 * Pipelines describe declarative data flows: source → transform → filter → sink.
 *
 * Compilation targets: Node.js, Python, Lambda, Cloudflare Worker, Docker, K8s CronJob.
 *
 * @module PipelineParser
 */

import { readCondition, unreadCondition } from './PipelineConditions';
import { readMapping } from './PipelineMapping';
import { readSchedule } from './PipelineSchedule';

// =============================================================================
// TYPES
// =============================================================================

export interface PipelineDuration {
  value: number;
  unit: 's' | 'm' | 'h' | 'd';
}

export interface PipelineRetry {
  max: number;
  backoff: 'none' | 'linear' | 'exponential';
}

export interface PipelineAuth {
  type: 'bearer' | 'oauth2' | 'api_key' | 'basic';
  token?: string;
  key?: string;
  header?: string;
}

export interface PipelinePagination {
  type: 'cursor' | 'offset';
  param: string;
  limit: number;
}

export interface PipelineBatch {
  size: number;
  parallel?: number;
}

export interface PipelineOnError {
  action: 'log' | 'retry' | 'dead_letter';
  continue: boolean;
}

// --- Block types ---

export interface PipelineSource {
  kind: 'source';
  name: string;
  type:
    | 'rest'
    | 'webhook'
    | 'stream'
    | 'filesystem'
    | 'database'
    | 'mcp'
    | 'list'
    | 'stdout'
    | 'user_input';
  endpoint?: string;
  path?: string;
  pattern?: string;
  since?: string;
  method?: string;
  auth?: PipelineAuth;
  pagination?: PipelinePagination;
  items?: Record<string, unknown>[];
  properties: Record<string, unknown>;
}

export interface FieldMapping {
  from: string;
  to: string;
  transforms: string[]; // e.g. ['multiply(100)', 'trim()', 'titleCase()']
}

export interface PipelineTransform {
  kind: 'transform';
  name: string;
  type?: 'llm' | 'mcp' | 'http' | 'field_mapping';
  mappings?: FieldMapping[];
  model?: string;
  prompt?: string;
  input?: string;
  output?: string | Record<string, unknown>;
  server?: string;
  tool?: string;
  args?: Record<string, unknown>;
  method?: string;
  url?: string;
  timeout?: PipelineDuration;
  where?: string;
  properties: Record<string, unknown>;
}

export interface PipelineFilter {
  kind: 'filter';
  name: string;
  where: string;
}

export interface PipelineValidateField {
  field: string;
  rules: string[]; // e.g. ['required', 'string', 'minLength(3)']
}

export interface PipelineValidate {
  kind: 'validate';
  name: string;
  fields: PipelineValidateField[];
}

export interface PipelineMerge {
  kind: 'merge';
  name: string;
  from: string[];
  dedup?: { key: string; window: string };
  strategy?: 'concat' | 'zip' | 'latest';
}

export interface BranchRoute {
  condition: string | 'default';
  sinkName: string;
}

export interface PipelineBranch {
  kind: 'branch';
  name: string;
  routes: BranchRoute[];
}

export interface PipelineSink {
  kind: 'sink';
  name: string;
  type: 'rest' | 'webhook' | 'mcp' | 'filesystem' | 'database' | 'stdout' | 'holo';
  endpoint?: string;
  path?: string;
  method?: string;
  auth?: PipelineAuth;
  body?: Record<string, unknown>;
  batch?: PipelineBatch;
  onError?: PipelineOnError;
  format?: 'json' | 'jsonl' | 'csv';
  append?: boolean;
  server?: string;
  tool?: string;
  args?: Record<string, unknown>;
  then?: PipelineSink;
  template?: string;
  hash?: string;
  properties: Record<string, unknown>;
}

export type PipelineStep =
  | PipelineSource
  | PipelineTransform
  | PipelineFilter
  | PipelineValidate
  | PipelineMerge
  | PipelineBranch
  | PipelineSink;

export interface Pipeline {
  name: string;
  schedule?: string;
  timeout?: PipelineDuration;
  retry?: PipelineRetry;
  params?: Record<string, string>;
  steps: PipelineStep[];
  sources: PipelineSource[];
  transforms: PipelineTransform[];
  filters: PipelineFilter[];
  validates: PipelineValidate[];
  merges: PipelineMerge[];
  branches: PipelineBranch[];
  sinks: PipelineSink[];
}

export interface PipelineParseResult {
  success: boolean;
  pipeline?: Pipeline;
  errors: PipelineParseError[];
}

export interface PipelineParseError {
  message: string;
  line?: number;
  block?: string;
}

const VALID_SOURCE_TYPES = new Set<PipelineSource['type']>([
  'rest',
  'stream',
  'filesystem',
  'database',
  'mcp',
  'list',
  'user_input',
  'stdout',
  'webhook',
]);

const VALID_TRANSFORM_TYPES = new Set<NonNullable<PipelineTransform['type']>>([
  'llm',
  'mcp',
  'http',
  'field_mapping',
]);

const VALID_SINK_TYPES = new Set<PipelineSink['type']>([
  'rest',
  'webhook',
  'mcp',
  'filesystem',
  'database',
  'stdout',
  'holo',
]);

// =============================================================================
// UTILITIES
// =============================================================================

function stripComments(source: string): string {
  // Remove // line comments while preserving // inside quoted strings
  const lines = source.split('\n');
  return lines
    .map((line) => {
      let inString: string | null = null;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (inString) {
          if (ch === inString && line[i - 1] !== '\\') inString = null;
        } else if (ch === '"' || ch === "'") {
          inString = ch;
        } else if (ch === '/' && line[i + 1] === '/') {
          return line.substring(0, i);
        }
      }
      return line;
    })
    .join('\n');
}

function parseDuration(value: string): PipelineDuration | undefined {
  const match = value.match(/^(\d+)(s|m|h|d)$/);
  if (!match) return undefined;
  return { value: parseInt(match[1], 10), unit: match[2] as PipelineDuration['unit'] };
}

function lineOf(source: string, index: number): number {
  return source.substring(0, index).split('\n').length;
}

function extractBlock(
  source: string,
  keyword: string,
  name?: string
): { content: string; name: string; startLine: number; contentLine: number }[] {
  const results: ReturnType<typeof extractBlock> = [];
  const namePattern = name ? name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '(\\w+)';
  const regex = new RegExp(`${keyword}\\s+${namePattern}\\s*\\{`, 'g');
  let match;

  while ((match = regex.exec(source)) !== null) {
    const blockName = name || match[1];
    const startLine = lineOf(source, match.index);
    const startIdx = source.indexOf('{', match.index);
    let depth = 1;
    let i = startIdx + 1;

    while (i < source.length && depth > 0) {
      if (source[i] === '{') depth++;
      if (source[i] === '}') depth--;
      i++;
    }

    results.push({
      content: source.substring(startIdx + 1, i - 1),
      name: blockName,
      startLine,
      contentLine: lineOf(source, startIdx),
    });
  }

  return results;
}

/**
 * Explain a missing pipeline stage in terms the author can act on.
 *
 * A stage is declared as a named block:  `source POS { type: "rest" }`.
 * Authors reasonably reach for a call form instead — `source csv("in.csv")` —
 * and used to get back only "Pipeline has no sources", which reads as a parser
 * fault rather than a syntax correction. When the keyword IS present but no
 * block was extracted, say so and show the shape that works.
 */
function unrecognisedStageMessage(content: string, keyword: 'source' | 'sink'): string {
  const plural = `${keyword}s`;
  // The keyword appears at the start of a statement but extractBlock found nothing,
  // so whatever follows it is not `<Name> {`.
  const nearMiss = new RegExp(`(?:^|\\n)\\s*${keyword}\\b(?!\\s+\\w+\\s*\\{)([^\\n]*)`).exec(
    content
  );
  if (!nearMiss) {
    return `Pipeline has no ${plural}`;
  }
  const written = `${keyword}${nearMiss[1] ?? ''}`.trim();
  const example =
    keyword === 'source'
      ? 'source POS {\n    type: "rest"\n    endpoint: "https://example.com/items"\n  }'
      : 'sink Warehouse {\n    type: "filesystem"\n    path: "out.json"\n  }';
  return (
    `Pipeline has no ${plural}. Found \`${written}\`, which is not a ${keyword} declaration — ` +
    `a ${keyword} is a NAMED BLOCK, not a call. Write it as:\n  ${example}`
  );
}

/** A value as it is written: a text, a number, `{ … }`, `[ … ]`. Anything else is its own text. */
function readValue(raw: string): unknown {
  if (raw.length > 1 && /^(["'])[^]*\1$/.test(raw)) return raw.slice(1, -1);
  if (raw === 'true' || raw === 'false') return raw === 'true';
  if (raw === 'null') return null;
  if (/^-?\d+(?:\.\d+)?$/.test(raw)) return Number(raw);
  if (raw.startsWith('[') && raw.endsWith(']')) return readList(raw);
  return parseInlineObjectLiteral(raw) ?? raw;
}

const readList = (raw: string): unknown[] =>
  splitOutside(raw.trim().slice(1, -1), ',\n').map(readValue);

function parseInlineObjectLiteral(value: string): Record<string, unknown> | undefined {
  const trimmed = value.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return undefined;

  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return {};

  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let inQuote: '"' | "'" | null = null;

  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    const prev = i > 0 ? inner[i - 1] : '';

    if (inQuote) {
      current += ch;
      if (ch === inQuote && prev !== '\\') inQuote = null;
      continue;
    }

    if (ch === '"' || ch === "'") {
      inQuote = ch;
      current += ch;
      continue;
    }

    if (ch === '{' || ch === '[') depth++;
    if (ch === '}' || ch === ']') depth--;

    if ((ch === ',' || ch === '\n') && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
      continue;
    }

    current += ch;
  }

  if (current.trim()) parts.push(current.trim());

  const out: Record<string, unknown> = {};
  for (const part of parts) {
    const idx = part.indexOf(':');
    if (idx <= 0) return undefined;

    const key = part
      .slice(0, idx)
      .trim()
      .replace(/^['"]|['"]$/g, '');
    const rawVal = part.slice(idx + 1).trim();

    out[key] = readValue(rawVal);
  }

  return out;
}

/**
 * Where a `key: |` text ends that starts at `start`: at the first line that is not indented more
 * than the line of its key. So `input:` and `output:` may come after a `prompt: |`.
 */
export function endOfText(content: string, key: number, start: number): number {
  const indentOf = (line: string) => line.length - line.trimStart().length;
  const lineStart = content.lastIndexOf('\n', key - 1) + 1;
  const indent = indentOf(content.slice(lineStart, start));
  let at = content.indexOf('\n', start);
  while (at >= 0) {
    const next = content.indexOf('\n', at + 1);
    const line = content.slice(at + 1, next < 0 ? undefined : next);
    if (line.trim() && indentOf(line) <= indent) return at;
    at = next;
  }
  return content.length;
}

/** The content without its `key: |` texts, which are for the output and not for the reader. */
function withoutTexts(content: string): string {
  let rest = content;
  for (const { 0: line, index } of [...content.matchAll(/^[ \t]*\w+\s*:\s*\|.*$/gm)].reverse())
    rest =
      rest.slice(0, index) +
      rest.slice(endOfText(content, index + line.length, index + line.length));
  return rest;
}

/** The properties of a block, each whole: a value in brackets, or a condition, may take lines. */
function splitPropertyLines(content: string): string[] {
  const lines: string[] = [];
  let current = '';
  let depth = 0;
  let inQuote: '"' | "'" | '`' | null = null;

  const flush = () => {
    const trimmed = current.trim();
    if (trimmed) lines.push(trimmed);
    current = '';
  };

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    const prev = i > 0 ? content[i - 1] : '';

    if (inQuote) {
      current += ch;
      if (ch === inQuote && prev !== '\\') inQuote = null;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      inQuote = ch;
      current += ch;
      continue;
    }

    if (ch === '{' || ch === '[' || ch === '(') depth++;
    if (ch === '}' || ch === ']' || ch === ')') depth = Math.max(0, depth - 1);

    if (depth === 0 && ch === '|' && /^\s*\w+\s*:\s+$/.test(current)) {
      const end = endOfText(content, i, i);
      current += content.slice(i, end);
      flush();
      i = end;
      continue;
    }

    if ((ch === '\n' || ch === '\r') && depth === 0) {
      if (/(?:\|\||&&)\s*$/.test(current) || /^\s*(?:\|\||&&)/.test(content.slice(i))) {
        current = current.trimEnd() + ' ';
        while (/\s/.test(content[i + 1] ?? '')) i++;
      } else flush();
      continue;
    }

    if (depth === 0 && /\s/.test(ch) && current.trim() && /^\w+\s*:/.test(content.slice(i + 1))) {
      flush();
      continue;
    }

    current += ch;
  }

  flush();
  return lines;
}

function parseProperties(content: string): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  const lines = splitPropertyLines(content);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//')) continue;

    const kvMatch = trimmed.match(/^(\w+)\s*:\s+([^]+)$/);
    if (kvMatch) {
      const key = kvMatch[1];
      let val: unknown = kvMatch[2].trim();

      if (typeof val === 'string' && val.startsWith('|')) {
        // `splitPropertyLines` gives the lines of the text after the one that opens it.
        props[key] = val
          .split('\n')
          .slice(1)
          .map((text) => text.trim())
          .filter(Boolean)
          .join('\n');
        continue;
      }

      // Remove trailing comma
      if (typeof val === 'string' && val.endsWith(',')) {
        val = (val as string).slice(0, -1).trim();
      }

      // Parse typed values
      if (typeof val === 'string') {
        const strVal = val as string;
        const inlineObject = parseInlineObjectLiteral(strVal);
        if (inlineObject) {
          val = inlineObject;
        } else if (strVal.startsWith('"') && strVal.endsWith('"')) {
          val = strVal.slice(1, -1);
        } else if (strVal.startsWith("'") && strVal.endsWith("'")) {
          val = strVal.slice(1, -1);
        } else if (strVal === 'true') {
          val = true;
        } else if (strVal === 'false') {
          val = false;
        } else if (/^\d+$/.test(strVal)) {
          val = parseInt(strVal, 10);
        } else if (/^\d+\.\d+$/.test(strVal)) {
          val = parseFloat(strVal);
        }
      }

      props[key] = val;
    }
  }

  return props;
}

function parseNestedBlock(content: string, keyword: string): Record<string, unknown> | undefined {
  // First try named form: `keyword NAME { ... }` (extractBlock requires a name)
  const blocks = extractBlock(content, keyword);
  if (blocks.length > 0) {
    return parseProperties(blocks[0].content);
  }
  // Fallback: anonymous block form `keyword { ... }` — used by `params`, `retry`,
  // and other config-style sub-blocks that don't have a named identifier.
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const anonRegex = new RegExp(`(?:^|[^\\w.])${escaped}\\s*\\{`);
  const match = anonRegex.exec(content);
  if (!match) return undefined;
  const startIdx = content.indexOf('{', match.index);
  if (startIdx < 0) return undefined;
  let depth = 1;
  let i = startIdx + 1;
  while (i < content.length && depth > 0) {
    if (content[i] === '{') depth++;
    if (content[i] === '}') depth--;
    i++;
  }
  return parseProperties(content.substring(startIdx + 1, i - 1));
}

/** `text` cut at each of the `separators` that is in no text and no bracket. */
function splitOutside(text: string, separators: string): string[] {
  const parts = [''];
  let depth = 0;
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote && text[i - 1] !== '\\') quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if ('{[('.includes(ch)) depth++;
    else if ('}])'.includes(ch)) depth--;
    else if (separators.includes(ch) && depth === 0) {
      parts.push('');
      continue;
    }
    parts[parts.length - 1] += ch;
  }
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** A setting written `retry: { … }` or `retry { … }`. */
function setting(
  content: string,
  props: Record<string, unknown>,
  key: string
): Record<string, unknown> | undefined {
  const value = props[key];
  if (value && typeof value === 'object') return value as Record<string, unknown>;
  return parseNestedBlock(content, key);
}

function parseFieldMappings(content: string): FieldMapping[] {
  const mappings: FieldMapping[] = [];
  const lines = splitOutside(content, '\n');

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//')) continue;

    const mapping = readMapping(trimmed);
    if (mapping)
      mappings.push({
        from: mapping.from,
        to: mapping.to,
        transforms: splitOutside(mapping.changes, ':'),
      });
  }

  return mappings;
}

function parseValidateFields(content: string): PipelineValidateField[] {
  const fields: PipelineValidateField[] = [];
  const lines = content.split('\n');

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//')) continue;

    // Match: fieldName : rule1, rule2, rule3(arg)
    const vMatch = trimmed.match(/^(\w+(?:\.\w+)*)\s*:\s*(.+)$/);
    if (vMatch) {
      const rules = splitOutside(vMatch[2], ',');
      fields.push({ field: vMatch[1], rules });
    }
  }

  return fields;
}

function parseBranchRoutes(
  block: ReturnType<typeof extractBlock>[number],
  sinks: Set<string>
): {
  routes: BranchRoute[];
  errors: PipelineParseResult['errors'];
} {
  const routes: BranchRoute[] = [];
  const errors: PipelineParseResult['errors'] = [];
  block.content.split('\n').forEach((line, at) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//')) return;
    const say = (message: string) =>
      errors.push({ message, line: block.contentLine + at, block: block.name });

    // when <condition> -> sink <Name>, or default -> sink <Name>
    const [, when, sinkName] = /^(?:when\s+(.+?)|default)\s*->\s*sink\s+(\w+)$/.exec(trimmed) ?? [];
    if (!sinkName) return void say(`"${trimmed}" is not read`);
    if (when && !readCondition(when)) say(unreadCondition(when));
    if (!sinks.has(sinkName)) say(`There is no sink "${sinkName}"`);
    routes.push({ condition: when ?? 'default', sinkName });
  });
  return { routes, errors };
}

function parseStringArray(content: string): string[] {
  const match = content.match(/\[([\s\S]*?)\]/);
  if (!match) return [];
  return match[1]
    .split(',')
    .map((s) => s.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
}

// =============================================================================
// PARSER
// =============================================================================

/**
 * Parse a .hs pipeline source string into a structured Pipeline AST.
 */
export function parsePipeline(source: string): PipelineParseResult {
  const errors: PipelineParseError[] = [];
  const clean = stripComments(source);

  // Find the pipeline block
  const pipelineBlocks = extractBlock(clean, 'pipeline');
  if (pipelineBlocks.length === 0) {
    // Try with quoted name: pipeline "Name" { }
    const quotedMatch = clean.match(/pipeline\s+["']([^"']+)["']\s*\{/);
    if (!quotedMatch) {
      return { success: false, errors: [{ message: 'No pipeline block found' }] };
    }

    const startIdx = clean.indexOf('{', quotedMatch.index!);
    let depth = 1;
    let i = startIdx + 1;
    while (i < clean.length && depth > 0) {
      if (clean[i] === '{') depth++;
      if (clean[i] === '}') depth--;
      i++;
    }

    const pipelineContent = clean.substring(startIdx + 1, i - 1);
    return parsePipelineContent(quotedMatch[1], pipelineContent, lineOf(clean, startIdx), errors);
  }

  // Unquoted name
  const { name, content, contentLine } = pipelineBlocks[0];
  return parsePipelineContent(name, content, contentLine, errors);
}

function parsePipelineContent(
  name: string,
  content: string,
  firstLine: number,
  errors: PipelineParseError[]
): PipelineParseResult {
  // Strict format boundaries: Pipeline context cannot contain .holo spatial
  // or .hsplus behavior keywords. Emit SyntaxError directing to correct format.
  // NOTE: 'template' is deliberately NOT in this list — it's a legitimate
  // sink property (`template: "..."`) used by `sink type: "holo"` to specify
  // the emitted .holo composition body. The other entries below are spatial
  // (.holo) and behavior (.hsplus) keywords that do not belong in pipelines.
  const invalidKeywords = [
    'environment',
    'spatial_group',
    'object',
    'orb',
    'theme',
    'light',
    'camera',
    'audio',
    'zone',
    'timeline',
    'particle_system',
    'effects',
    'ui',
    'npc',
    'quest',
    'dialogue',
    'ability',
    'achievement',
    'talent_tree',
    'behavior',
    'state_machine',
    'shape',
    'terrain',
    'waypoints',
    'spawn_group',
    'composition',
    'constraint',
    'sub_orb',
    'norm',
    'metanorm',
  ];

  // Strip quoted strings + pipe-heredoc blocks before the invalid-keyword check.
  // Templates inside sinks (e.g. sink type: "holo", template: "composition X { ... }")
  // are user-provided output payloads, not pipeline keywords, so they must not
  // trigger the .holo/.hsplus-keyword errors.
  const contentForKeywordCheck = withoutTexts(content)
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/`(?:\\.|[^`\\])*`/g, '``');

  for (const keyword of invalidKeywords) {
    if (new RegExp(`\\b${keyword}\\b`).test(contentForKeywordCheck)) {
      errors.push({
        message: `SyntaxError: '${keyword}' is not valid in a pipeline context. Use .holo for spatial compositions or .hsplus for behaviors.`,
      });
    }
  }

  // `template` must be rejected when used as a block keyword, but allowed as
  // a sink property (e.g. `template: "..."` for `sink type: "holo"`).
  if (/\btemplate\s+\w+\s*\{/.test(contentForKeywordCheck)) {
    errors.push({
      message:
        "SyntaxError: 'template' is not valid in a pipeline context. Use .holo for spatial compositions or .hsplus for behaviors.",
    });
  }

  // What the pipeline itself says. A `timeout:` in one of its stages is for that stage.
  let own = content;
  for (const stage of ['source', 'merge', 'transform', 'filter', 'validate', 'branch', 'sink'])
    for (const block of extractBlock(content, stage)) own = own.replace(block.content, () => '');
  const props = parseProperties(own);

  // Parse top-level pipeline properties
  const schedule = typeof props.schedule === 'string' ? props.schedule : undefined;
  const times = props.schedule === undefined ? undefined : readSchedule(props.schedule);
  if (times && 'error' in times)
    errors.push({
      message: times.error,
      line: firstLine + lineOf(content, content.search(/\bschedule\s*:/)) - 1,
    });
  const timeout =
    typeof props.timeout === 'string' ? parseDuration(props.timeout as string) : undefined;

  let retry: PipelineRetry | undefined;
  const retryBlock = setting(own, props, 'retry');
  if (retryBlock) {
    retry = {
      max: typeof retryBlock.max === 'number' ? retryBlock.max : 3,
      backoff: (retryBlock.backoff as PipelineRetry['backoff']) || 'exponential',
    };
  }

  const paramsBlock = setting(own, props, 'params');
  const params = paramsBlock as Record<string, string> | undefined;

  // Parse sources
  const sources: PipelineSource[] = [];
  for (const block of extractBlock(content, 'source')) {
    const p = parseProperties(block.content);
    const type = typeof p.type === 'string' ? p.type : 'rest';
    if (!VALID_SOURCE_TYPES.has(type as PipelineSource['type'])) {
      errors.push({
        message: `Source "${block.name}" has unsupported type "${type}"`,
        line: block.startLine,
        block: block.name,
      });
    }
    const items = type === 'list' ? p.items : undefined;
    const isList = typeof items === 'string' && items.startsWith('[') && items.endsWith(']');
    if (items !== undefined && !isList)
      errors.push({
        message: `The items of source "${block.name}" are not a list: write items: [ { … }, { … } ]`,
        line: block.startLine,
        block: block.name,
      });
    sources.push({
      kind: 'source',
      name: block.name,
      type: type as PipelineSource['type'],
      endpoint: p.endpoint as string | undefined,
      path: p.path as string | undefined,
      pattern: p.pattern as string | undefined,
      since: p.since as string | undefined,
      method: p.method as string | undefined,
      auth: setting(block.content, p, 'auth') as unknown as PipelineAuth | undefined,
      pagination: setting(block.content, p, 'pagination') as unknown as
        PipelinePagination | undefined,
      items: isList ? (readList(items) as Record<string, unknown>[]) : undefined,
      properties: p,
    });
  }

  // Parse transforms
  const transforms: PipelineTransform[] = [];
  for (const block of extractBlock(content, 'transform')) {
    const p = parseProperties(block.content);
    const mappings = parseFieldMappings(block.content);
    const hasType = p.type !== undefined;
    const type = hasType ? String(p.type) : mappings.length > 0 ? 'field_mapping' : undefined;

    if (!type) {
      errors.push({
        message: `Transform "${block.name}" missing type or field mappings`,
        line: block.startLine,
        block: block.name,
      });
    } else if (!VALID_TRANSFORM_TYPES.has(type as NonNullable<PipelineTransform['type']>)) {
      errors.push({
        message: `Transform "${block.name}" has unsupported type "${type}"`,
        line: block.startLine,
        block: block.name,
      });
    }

    transforms.push({
      kind: 'transform',
      name: block.name,
      type: type as PipelineTransform['type'],
      mappings: mappings.length > 0 ? mappings : undefined,
      model: p.model as string | undefined,
      prompt: p.prompt as string | undefined,
      input: p.input as string | undefined,
      output: p.output as string | Record<string, unknown> | undefined,
      server: p.server as string | undefined,
      tool: p.tool as string | undefined,
      args: p.args as Record<string, unknown> | undefined,
      method: p.method as string | undefined,
      url: p.url as string | undefined,
      timeout: typeof p.timeout === 'string' ? parseDuration(p.timeout as string) : undefined,
      where: p.where as string | undefined,
      properties: p,
    });
  }

  // Parse filters
  const filters: PipelineFilter[] = [];
  for (const block of extractBlock(content, 'filter')) {
    const p = parseProperties(block.content);
    if (p.where !== undefined && !readCondition(String(p.where)))
      errors.push({
        message: unreadCondition(String(p.where)),
        line: block.contentLine + lineOf(block.content, block.content.search(/\bwhere\s*:/)) - 1,
        block: block.name,
      });
    if (!p.where) {
      errors.push({
        message: `Filter "${block.name}" missing 'where' clause`,
        line: block.startLine,
        block: block.name,
      });
    }
    filters.push({
      kind: 'filter',
      name: block.name,
      where: String(p.where ?? ''),
    });
  }

  // Parse validates
  const validates: PipelineValidate[] = [];
  for (const block of extractBlock(content, 'validate')) {
    validates.push({
      kind: 'validate',
      name: block.name,
      fields: parseValidateFields(block.content),
    });
  }

  // Parse merges
  const merges: PipelineMerge[] = [];
  for (const block of extractBlock(content, 'merge')) {
    const p = parseProperties(block.content);
    const fromArr = typeof p.from === 'string' ? parseStringArray(p.from as string) : [];

    merges.push({
      kind: 'merge',
      name: block.name,
      from: fromArr,
      dedup: setting(block.content, p, 'dedup') as unknown as PipelineMerge['dedup'],
      strategy: p.strategy as PipelineMerge['strategy'],
    });
  }

  // Parse branches
  const branches: PipelineBranch[] = [];
  const sinkNames = new Set(extractBlock(content, 'sink').map((block) => block.name));
  for (const block of extractBlock(content, 'branch')) {
    const read = parseBranchRoutes(block, sinkNames);
    errors.push(...read.errors);
    branches.push({ kind: 'branch', name: block.name, routes: read.routes });
  }

  // Parse sinks
  const sinks: PipelineSink[] = [];
  for (const block of extractBlock(content, 'sink')) {
    const p = parseProperties(block.content);
    const type = typeof p.type === 'string' ? p.type : 'rest';
    if (!VALID_SINK_TYPES.has(type as PipelineSink['type'])) {
      errors.push({
        message: `Sink "${block.name}" has unsupported type "${type}"`,
        line: block.startLine,
        block: block.name,
      });
    }
    sinks.push({
      kind: 'sink',
      name: block.name,
      type: type as PipelineSink['type'],
      endpoint: p.endpoint as string | undefined,
      path: p.path as string | undefined,
      method: p.method as string | undefined,
      auth: setting(block.content, p, 'auth') as unknown as PipelineAuth | undefined,
      batch: setting(block.content, p, 'batch') as unknown as PipelineBatch | undefined,
      onError: setting(block.content, p, 'on_error') as unknown as PipelineOnError | undefined,
      format: p.format as PipelineSink['format'],
      append: p.append as boolean | undefined,
      server: p.server as string | undefined,
      tool: p.tool as string | undefined,
      args: p.args as Record<string, unknown> | undefined,
      template: p.template as string | undefined,
      hash: p.hash as string | undefined,
      properties: p,
    });
  }

  // Build ordered step list
  const steps: PipelineStep[] = [
    ...sources,
    ...merges,
    ...transforms,
    ...filters,
    ...validates,
    ...branches,
    ...sinks,
  ];

  // Validation
  //
  // "Pipeline has no sources" is true but useless when the author DID write a
  // source and used a shape the parser does not accept — they read it as "the
  // parser lost my source" and have nothing to correct. Distinguish the two:
  // an absent stage and a stage written in an unrecognised form are different
  // problems and only one of them is fixable from the message.
  if (sources.length === 0) {
    errors.push({ message: unrecognisedStageMessage(content, 'source') });
  }
  if (sinks.length === 0) {
    errors.push({ message: unrecognisedStageMessage(content, 'sink') });
  }

  const pipeline: Pipeline = {
    name,
    schedule,
    timeout,
    retry,
    params,
    steps,
    sources,
    transforms,
    filters,
    validates,
    merges,
    branches,
    sinks,
  };

  // The stages were found in the content of the pipeline. Their lines are said in the file.
  for (const error of errors) if (error.line) error.line += firstLine - 1;

  return { success: errors.length === 0, pipeline, errors };
}

/**
 * Check if source content contains a pipeline definition.
 */
export function isPipelineSource(source: string): boolean {
  return /pipeline\s+["']?\w/.test(source);
}
