import { HoloCompositionParser } from '../parser/HoloCompositionParser';
import type { AmountReader } from '../parser/HoloCompositionTypes';
import {
  HoloScriptPlusParser,
  preprocessAgentBrainSource,
  type AgentBrainSourceHeader,
} from '../parser/HoloScriptPlusParser';
import { numberBehind } from '../parser/lostAfterNumber';
import { checkPipeline, isDataPipeline } from './PipelineCheck';
import { checkLikeness, LIKENESS_CODE, type ConsentRules } from './LikenessCheck';
import { ASK_FIRST_CODE, checkAskFirst } from './AskFirstCheck';
import { WAY_CODE, checkWays } from './WayCheck';
import { VAULT_CODE, checkVaults } from './VaultCheck';
import { BORROW_CODE, REVOKE_CODE, checkBorrows, checkRevokes } from './BorrowCheck';
import { PASTED_KEY_CODE, findPastedKeys } from './PastedKeyCheck';
import { CUSTODY_CODE, checkCustody, custodyPosition } from './CustodyCheck';
import { checkPictureLimits, listAmounts } from './SceneAmounts';
import { findUnknownTraits, isKnownTrait, UNKNOWN_TRAIT_CODE } from './KnownTraits';
import {
  checkImpossibleValues,
  impossibleValuePosition,
  IMPOSSIBLE_VALUE_CODE,
} from './ImpossibleValueCheck';

export type CanonicalSourceSurface = 'holo' | 'hsplus' | 'hs';

/**
 * Which authority produced the verdict. `empty-source-check` means the source
 * was empty or whitespace-only and was refused before any parser ran, so no
 * parser (and no Rust/WASM build) can be credited with the answer.
 */
export type CanonicalValidator =
  'holo-parser' | 'typescript-hsplus' | 'rust-wasm' | 'pipeline-check' | 'empty-source-check';

/** Error code for a source that is empty or contains only whitespace. */
const EMPTY_SOURCE_CODE = 'HS1001';
const EMPTY_SOURCE_MESSAGE = 'Source is empty. A HoloScript file needs at least one item.';

export interface CanonicalDiagnostic {
  severity: 'error' | 'warning';
  message: string;
  line?: number;
  column?: number;
  code?: string;
  suggestion?: string;
}

export interface CanonicalSourceValidationRequest {
  source: string;
  /**
   * A path, URI, or bare filename ending in `.holo`, `.hsplus`, or `.hs`.
   * Ignored when `surface` is explicit.
   */
  fileName?: string;
  surface?: CanonicalSourceSurface | `.${CanonicalSourceSurface}`;
  /**
   * Accept a source that is empty or whitespace-only. Default `false`.
   *
   * Editors pass `true`, so a brand-new file that has nothing in it yet shows
   * no error while the author starts typing. The CLI (`holoscript validate`),
   * the MCP `validate_holoscript` tool and CI leave it unset: there an empty
   * file is a failed write or an empty generation, and calling it valid would
   * report success for nothing. Unset, empty source is refused with `HS1001`
   * on every surface, before any parser or Rust/WASM authority runs.
   */
  allowEmpty?: boolean;
  /**
   * The caller's `.hs` `render_likeness` result: for each grant, the likeness sources (face,
   * voice, body) the rule said yes to. `.holo` only. Unset or empty, every likeness source
   * (`@face_mesh`, `@voice_print`, `@body_scan`) is refused with `HS1011`: fail closed.
   * See `LikenessCheck.ts` and strict/ERROR_CONTRACT.md.
   */
  consentRules?: ConsentRules | null;
  /**
   * Extra trait names known to this caller (a plugin's or host's vocabulary), for the HS1006
   * unknown-trait check. See `KnownTraits.ts`.
   */
  knownTraits?: Iterable<string>;
  /** `.holo` only. What reads numbers with units, or `false` for none. Unset, the reader's own default. */
  readAmounts?: AmountReader | false;
}

export type CanonicalHsDetailedValidator = (source: string) => string | unknown;

export interface CanonicalSourceValidationDependencies {
  /**
   * The canonical Rust/WASM `validate_detailed` export.
   *
   * It is injected so `@holoscript/core` does not acquire a dependency cycle
   * on `@holoscript/wasm`. Consumers validating `.hs` must provide it; the
   * adapter fails closed when they do not.
   */
  validateHsDetailed?: CanonicalHsDetailedValidator;
}

export interface CanonicalSourceValidationResult {
  valid: boolean;
  surface: CanonicalSourceSurface;
  validator: CanonicalValidator;
  errors: CanonicalDiagnostic[];
  warnings: CanonicalDiagnostic[];
  ast?: unknown;
  /** The amounts in a valid scene, a line of text each (`SceneAmounts.ts`). Absent when there are none. */
  amounts?: string[];
  preprocessedAgentBrain?: boolean;
  agentBrainHeader?: AgentBrainSourceHeader;
}

interface UnknownRecord {
  [key: string]: unknown;
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function positiveNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function normalizeDiagnostic(
  value: unknown,
  severity: CanonicalDiagnostic['severity']
): CanonicalDiagnostic {
  if (typeof value === 'string') {
    return { severity, message: value };
  }

  if (!isRecord(value)) {
    return { severity, message: 'Unknown validation diagnostic' };
  }

  const location = isRecord(value.loc) ? value.loc : undefined;
  const message =
    optionalString(value.message) ?? optionalString(value.error) ?? 'Unknown validation diagnostic';

  return {
    severity,
    message,
    line: positiveNumber(value.line) ?? positiveNumber(location?.line),
    column: positiveNumber(value.column) ?? positiveNumber(location?.column),
    code: optionalString(value.code),
    suggestion: optionalString(value.suggestion),
  };
}

function normalizeDiagnosticList(
  value: unknown,
  severity: CanonicalDiagnostic['severity']
): CanonicalDiagnostic[] {
  return Array.isArray(value)
    ? value.map((diagnostic) => normalizeDiagnostic(diagnostic, severity))
    : [];
}

function remapAgentBrainDiagnostic(
  diagnostic: CanonicalDiagnostic,
  locationMap: Array<{ authoredLine: number; columnOffset: number }>
): CanonicalDiagnostic {
  if (diagnostic.line === undefined) return diagnostic;
  const mapped = locationMap[diagnostic.line - 1];
  if (!mapped) return diagnostic;
  return {
    ...diagnostic,
    line: mapped.authoredLine,
    column:
      diagnostic.column === undefined
        ? undefined
        : Math.max(1, diagnostic.column - mapped.columnOffset),
  };
}

function normalizeSurface(surface: string): CanonicalSourceSurface | undefined {
  const normalized = surface.trim().toLowerCase().replace(/^\./, '');
  if (normalized === 'holo' || normalized === 'hsplus' || normalized === 'hs') {
    return normalized;
  }
  return undefined;
}

/**
 * Resolve the language surface from an explicit value or a filename/URI.
 * `.hsplus` is checked before `.hs` to keep the routing unambiguous.
 */
export function resolveCanonicalSourceSurface(
  request: Pick<CanonicalSourceValidationRequest, 'fileName' | 'surface'>
): CanonicalSourceSurface {
  if (request.surface) {
    const explicit = normalizeSurface(request.surface);
    if (explicit) return explicit;
  }

  const fileName = request.fileName?.toLowerCase();
  if (fileName && /\.hsplus(?:$|[?#])/.test(fileName)) return 'hsplus';
  if (fileName && /\.holo(?:$|[?#])/.test(fileName)) return 'holo';
  if (fileName && /\.hs(?:$|[?#])/.test(fileName)) return 'hs';

  const target = request.surface ?? request.fileName ?? '<missing filename>';
  throw new Error(
    `Cannot resolve canonical HoloScript surface from "${target}". Expected .holo, .hsplus, or .hs.`
  );
}

/**
 * Where the k-th written `@name` (outside comments) is in `source`, else the owner's `loc`.
 * Trait nodes carry no position of their own; every layer places the k-th use of X at the k-th `@X`.
 */
function traitPosition(
  source: string,
  name: string,
  k: number,
  owner: unknown
): { line?: number; column?: number } {
  const re = new RegExp(`@${name.toLowerCase().replace(/[^a-z0-9_]/g, '')}(?![A-Za-z0-9_])`, 'gi');
  const inComment = (index: number) => {
    const lineStart = source.lastIndexOf('\n', index - 1) + 1;
    if (source.slice(lineStart, index).includes('//')) return true;
    return source.lastIndexOf('/*', index) > source.lastIndexOf('*/', index);
  };
  let match: RegExpExecArray | null = null;
  for (let i = 0; i <= k;) {
    match = re.exec(source);
    if (!match) break;
    if (!inComment(match.index)) i++;
  }
  if (match) {
    const before = source.slice(0, match.index).split(/\r\n|\n|\r/);
    return { line: before.length, column: before[before.length - 1].length + 1 };
  }
  const start = (owner as { loc?: { start?: { line?: number; column?: number } } })?.loc?.start;
  return { line: start?.line, column: start?.column };
}

/**
 * HS1006 (warning, never an error here): each trait use that is not a known trait
 * (KnownTraits.ts, the one check every surface uses), at the k-th written `@name`.
 */
function unknownTraitDiagnostics(
  source: string,
  ast: unknown,
  knownTraits: Iterable<string> | undefined
): CanonicalDiagnostic[] {
  const used = new Map<string, number>();
  return findUnknownTraits(ast, { knownTraits }).map((use) => {
    const key = use.name.toLowerCase();
    const k = used.get(key) ?? 0;
    used.set(key, k + 1);
    const where = traitPosition(source, use.name, k, use.owner);
    return {
      severity: 'warning' as const,
      code: UNKNOWN_TRAIT_CODE,
      message: `Unknown trait "@${use.name}".`,
      line: where.line,
      column: where.column,
      suggestion: 'Check the trait registry, or register it before use.',
    };
  });
}

/**
 * `.hsplus`: HS1006 is authoritative over the parser's HSP001 "Unknown directive @x", and each
 * `@` is reported once. An HSP001 whose name is known (core's set, a name the source declares
 * with `trait X { ... }` / `trait @X { ... }`, or the caller's) is dropped. One that HS1006
 * already reports on the same line is dropped. One the AST does not carry (the parser warned,
 * then recovered without keeping the trait) becomes the HS1006 for that `@`, at the written `@x`.
 */
function reconcileHsp001(
  source: string,
  warnings: CanonicalDiagnostic[],
  unknown: CanonicalDiagnostic[],
  known: string[]
): { warnings: CanonicalDiagnostic[]; unknown: CanonicalDiagnostic[] } {
  const nameIn = (d: CanonicalDiagnostic) => d.message.match(/"@([^"]+)"/)?.[1]?.toLowerCase();
  const reported = new Set(unknown.map((d) => `${d.line}|${nameIn(d)}`));
  const lines = source.split(/\r\n|\n|\r/);
  const kept: CanonicalDiagnostic[] = [];
  const added: CanonicalDiagnostic[] = [];
  for (const d of warnings) {
    const m = /Unknown directive @([A-Za-z0-9_]+)/.exec(d.message);
    if (!m) {
      kept.push(d);
      continue;
    }
    const name = m[1];
    if (name.toLowerCase() === 'trait' || isKnownTrait(name, { knownTraits: known })) continue;
    const key = `${d.line}|${name.toLowerCase()}`;
    if (reported.has(key)) continue;
    reported.add(key);
    const text = d.line !== undefined ? lines[d.line - 1] : undefined;
    const at = text ? new RegExp(`@${name}(?![A-Za-z0-9_])`).exec(text) : null;
    added.push({
      severity: 'warning',
      code: UNKNOWN_TRAIT_CODE,
      message: `Unknown trait "@${name}".`,
      line: d.line,
      column: at ? at.index + 1 : d.column,
      suggestion: 'Check the trait registry, or register it before use.',
    });
  }
  return { warnings: kept, unknown: [...unknown, ...added] };
}

/** Names a `.hsplus` source declares itself: `trait X { ... }` or `trait @X { ... }`. */
function hsplusDeclaredTraits(source: string): string[] {
  return [...source.matchAll(/(?:^|[^\w@])trait\s+@?([A-Za-z_]\w*)\s*\{/g)].map((m) => m[1]);
}

/**
 * HS1014 diagnostics of one severity, at the property that holds the number: `error` for a value no
 * real thing could have, `warning` for one that is only outside the usual range.
 */
function impossibleValueDiagnostics(
  source: string,
  ast: unknown,
  severity: 'error' | 'warning'
): CanonicalDiagnostic[] {
  const findings = checkImpossibleValues(ast).filter((finding) => finding.severity === severity);
  return findings.map((finding) => {
    const { line, column } = impossibleValuePosition(source, finding);
    return {
      severity,
      code: IMPOSSIBLE_VALUE_CODE,
      message: finding.message,
      line,
      column,
      suggestion: finding.hint,
    };
  });
}

/** HS1020 diagnostics, each at the `ask_first` that names a kind of change there is none of. */
function askFirstDiagnostics(ast: unknown): CanonicalDiagnostic[] {
  return checkAskFirst(ast).map(({ message, hint, loc }) => ({
    severity: 'error' as const,
    code: ASK_FIRST_CODE,
    message,
    line: loc?.line,
    column: loc?.column,
    suggestion: hint,
  }));
}

/** HS1015 diagnostics, each at the setting that is not a pointer, then HS1017 at its vault, HS1018 at its loan, HS1019. */
function custodyDiagnostics(source: string, ast: unknown): CanonicalDiagnostic[] {
  const vaults = checkVaults(ast, source).map(({ hint, ...finding }) => ({
    severity: 'error' as const,
    code: VAULT_CODE,
    ...finding,
    suggestion: hint,
  }));
  const needs = checkCustody(ast, source).map((finding) => ({
    severity: 'error' as const,
    code: CUSTODY_CODE,
    message: finding.message,
    ...custodyPosition(source, finding),
    suggestion: finding.hint,
  }));
  const borrows = checkBorrows(ast, source).map(({ hint, ...finding }) => ({
    severity: 'error' as const,
    code: BORROW_CODE,
    ...finding,
    suggestion: hint,
  }));
  const revokes = checkRevokes(ast, source).map(({ hint, ...finding }) => ({
    severity: 'error' as const,
    code: REVOKE_CODE,
    ...finding,
    suggestion: hint,
  }));
  return [...needs, ...vaults, ...borrows, ...revokes];
}

/** HS1011 diagnostics, each at the k-th written `@name` of its trait, else at its object. */
function likenessDiagnostics(
  source: string,
  ast: unknown,
  consentRules: ConsentRules | null | undefined
): CanonicalDiagnostic[] {
  const findings = checkLikeness(ast, consentRules);
  const used = new Map<string, number>();
  return findings.map((finding) => {
    const key = finding.traitName.toLowerCase();
    const k = used.get(key) ?? 0;
    used.set(key, k + 1);
    const { line, column } = traitPosition(source, key, k, finding.owner);
    return {
      severity: 'error' as const,
      code: LIKENESS_CODE,
      message: finding.message,
      line,
      column,
      suggestion: finding.hint,
    };
  });
}

function validateHolo(
  source: string,
  allowEmpty = false,
  consentRules?: ConsentRules | null,
  knownTraits?: Iterable<string>,
  readAmounts?: AmountReader | false
): CanonicalSourceValidationResult {
  try {
    const result = new HoloCompositionParser(
      readAmounts === undefined ? {} : { readAmounts }
    ).parse(source);
    // The parser refuses blank source with HS1001. An editor that passed allowEmpty keeps the
    // empty composition as valid, as before.
    if (allowEmpty) {
      result.errors = result.errors.filter((error) => error.code !== 'HS1001');
      if (result.ast && result.errors.length === 0) result.success = true;
    }
    const errors = [
      ...normalizeDiagnosticList(result.errors, 'error'),
      ...likenessDiagnostics(source, result.ast, consentRules),
      ...impossibleValueDiagnostics(source, result.ast, 'error'),
      ...custodyDiagnostics(source, result.ast),
      ...checkWays(result.ast).map(({ message, hint, loc }) => ({
        severity: 'error' as const,
        code: WAY_CODE,
        message,
        line: loc?.line,
        column: loc?.column,
        suggestion: hint,
      })),
      ...askFirstDiagnostics(result.ast),
    ];
    const warnings = [
      ...normalizeDiagnosticList(result.warnings, 'warning'),
      ...unknownTraitDiagnostics(source, result.ast, knownTraits),
      ...impossibleValueDiagnostics(source, result.ast, 'warning'),
      ...(result.ast ? checkPictureLimits(result.ast) : []).map(({ loc, ...finding }) => ({
        severity: 'warning' as const,
        ...finding,
        ...loc,
      })),
    ];
    const valid = result.success === true && errors.length === 0;
    const amounts = valid && result.ast ? listAmounts(result.ast) : [];
    return {
      valid,
      surface: 'holo',
      validator: 'holo-parser',
      errors,
      warnings,
      ast: result.ast,
      ...(amounts.length > 0 && { amounts }),
    };
  } catch (error) {
    return {
      valid: false,
      surface: 'holo',
      validator: 'holo-parser',
      errors: [
        {
          severity: 'error',
          code: 'HOLO-PARSER-THREW',
          message: error instanceof Error ? error.message : String(error),
        },
      ],
      warnings: [],
    };
  }
}

function validateHsplus(
  source: string,
  knownTraits?: Iterable<string>
): CanonicalSourceValidationResult {
  let parserSource = source;
  let agentBrainHeader: AgentBrainSourceHeader | undefined;
  let agentBrainLocationMap: Array<{ authoredLine: number; columnOffset: number }> | undefined;
  const preprocessedAgentBrain = /^\s*#brain\s+/m.test(source);

  try {
    if (preprocessedAgentBrain) {
      const prepared = preprocessAgentBrainSource(source);
      parserSource = prepared.source;
      agentBrainHeader = prepared.header;
      agentBrainLocationMap = prepared.locationMap;
    }

    const result = new HoloScriptPlusParser({ strict: preprocessedAgentBrain }).parse(parserSource);
    let errors = [
      ...normalizeDiagnosticList(result.errors, 'error'),
      ...impossibleValueDiagnostics(parserSource, result.ast, 'error'),
      ...custodyDiagnostics(parserSource, result.ast),
      ...askFirstDiagnostics(result.ast?.root),
    ];
    const known = [...(knownTraits ?? []), ...hsplusDeclaredTraits(parserSource)];
    const reconciled = reconcileHsp001(
      parserSource,
      normalizeDiagnosticList(result.warnings, 'warning'),
      unknownTraitDiagnostics(parserSource, result.ast, known),
      known
    );
    let warnings = [
      ...reconciled.warnings,
      ...reconciled.unknown,
      ...impossibleValueDiagnostics(parserSource, result.ast, 'warning'),
    ];
    if (agentBrainLocationMap) {
      const locationMap = agentBrainLocationMap;
      errors = errors.map((diagnostic) => remapAgentBrainDiagnostic(diagnostic, locationMap));
      warnings = warnings.map((diagnostic) => remapAgentBrainDiagnostic(diagnostic, locationMap));
    }
    return {
      valid: result.success === true && errors.length === 0,
      surface: 'hsplus',
      validator: 'typescript-hsplus',
      errors,
      warnings,
      ast: result.ast,
      preprocessedAgentBrain,
      agentBrainHeader,
    };
  } catch (error) {
    return {
      valid: false,
      surface: 'hsplus',
      validator: 'typescript-hsplus',
      errors: [
        {
          severity: 'error',
          code: preprocessedAgentBrain ? 'HSPLUS-BRAIN-PREPROCESS' : 'HSPLUS-PARSER-THREW',
          message: error instanceof Error ? error.message : String(error),
        },
      ],
      warnings: [],
      preprocessedAgentBrain,
      agentBrainHeader,
    };
  }
}

/** The Rust reader met a pipeline, a word it does not have (docs/FORMATS.md). */
const isPipeline = ({ message }: CanonicalDiagnostic) =>
  /^Unexpected identifier: pipeline\b/.test(message);

/** Where the Rust reader only says what it met, say what is wrong and what to write. */
function explain(source: string, diagnostic: CanonicalDiagnostic): CanonicalDiagnostic {
  const { line, column, message } = diagnostic;
  if (!line || !column || !/^(?:Expected|Unexpected)/.test(message)) return diagnostic;
  if (isPipeline(diagnostic))
    return {
      ...diagnostic,
      message: 'A pipeline does not go in a .hs file',
      suggestion: 'Give the file a name that ends in .hsplus: a pipeline is read there.',
    };
  const lines = source.split('\n');
  const offsetOf = (l: number, c: number) =>
    lines.slice(0, l - 1).reduce((sum, text) => sum + text.length + 1, 0) + c - 1;
  const lost = numberBehind(source, offsetOf(line, column));
  if (!lost) return diagnostic;
  const before = source.slice(0, lost.at).split('\n');
  return {
    ...diagnostic,
    message: lost.message,
    line: before.length,
    column: before[before.length - 1].length + 1,
    suggestion: lost.suggestion,
  };
}

/**
 * What `checkPipeline` finds in a file that opens with a pipeline of data. Both readers pass over a
 * step they do not know, and what `parsePipeline` cannot read.
 */
function withPipelineCheck(
  source: string,
  result: CanonicalSourceValidationResult
): CanonicalSourceValidationResult {
  if (!isDataPipeline(source)) return result;
  const found = checkPipeline(source);
  const wrong = found.filter(({ severity }) => severity === 'error');
  // On a line that both refuse, the check says what to write.
  const lines = new Set(wrong.map(({ line }) => line));
  const errors = [...result.errors.filter(({ line }) => !line || !lines.has(line)), ...wrong];
  return {
    ...result,
    valid: result.valid && errors.length === 0,
    errors,
    warnings: [...result.warnings, ...found.filter(({ severity }) => severity === 'warning')],
  };
}

function validateHs(
  source: string,
  validateHsDetailed: CanonicalSourceValidationDependencies['validateHsDetailed']
): CanonicalSourceValidationResult {
  if (!validateHsDetailed) {
    return {
      valid: false,
      surface: 'hs',
      validator: 'rust-wasm',
      errors: [
        {
          severity: 'error',
          code: 'HS-VALIDATOR-UNAVAILABLE',
          message: 'Canonical .hs validation requires the Rust/WASM validate_detailed authority.',
        },
      ],
      warnings: [],
    };
  }

  try {
    const rawResult = validateHsDetailed(source);
    const parsed = typeof rawResult === 'string' ? (JSON.parse(rawResult) as unknown) : rawResult;

    if (!isRecord(parsed) || typeof parsed.valid !== 'boolean') {
      throw new Error('Rust/WASM validate_detailed returned an invalid result contract');
    }

    const said = normalizeDiagnosticList(parsed.errors, 'error');
    // Past a word it does not have, the reader says things that lead nowhere.
    const pipeline = said.find(isPipeline);
    const errors = (pipeline ? [pipeline] : said).map((diagnostic) => explain(source, diagnostic));
    const warnings = normalizeDiagnosticList(parsed.warnings, 'warning');
    if (parsed.valid === false && errors.length === 0) {
      errors.push({
        severity: 'error',
        code: 'HS-VALIDATOR-REJECTED',
        message: 'Rust/WASM rejected the .hs source without a diagnostic.',
      });
    }

    return {
      valid: parsed.valid === true && errors.length === 0,
      surface: 'hs',
      validator: 'rust-wasm',
      errors,
      warnings,
    };
  } catch (error) {
    return {
      valid: false,
      surface: 'hs',
      validator: 'rust-wasm',
      errors: [
        {
          severity: 'error',
          code: 'HS-VALIDATOR-CONTRACT',
          message: error instanceof Error ? error.message : String(error),
        },
      ],
      warnings: [],
    };
  }
}

function refuseEmptySource(surface: CanonicalSourceSurface): CanonicalSourceValidationResult {
  return {
    valid: false,
    surface,
    validator: 'empty-source-check',
    errors: [
      {
        severity: 'error',
        code: EMPTY_SOURCE_CODE,
        message: EMPTY_SOURCE_MESSAGE,
        line: 1,
        column: 1,
      },
    ],
    warnings: [],
  };
}

/**
 * Validate one HoloScript source with the authority assigned to its extension:
 *
 * - `.holo` -> `HoloCompositionParser`
 * - `.hsplus` -> `HoloScriptPlusParser` (with explicit `#brain` preprocessing)
 * - `.hs` -> Rust/WASM `validate_detailed`
 * - `.holo` and `.hsplus` that open with a pipeline of data -> `checkPipeline` as well
 *
 * Empty or whitespace-only source is refused with `HS1001` on every surface
 * before routing, unless the caller passes `allowEmpty: true` (editors do).
 * Comment-only source is not caught here; it routes to the parser, which refuses it on the
 * `.holo` surface with the same HS1001 (also waived by `allowEmpty: true`).
 */
/** HS1016 on every surface: a key in the text is a key given away, whatever reads the program. */
export function validateCanonicalSource(
  request: CanonicalSourceValidationRequest,
  dependencies: CanonicalSourceValidationDependencies = {}
): CanonicalSourceValidationResult {
  const result = validateSurface(request, dependencies);
  if (typeof request.source !== 'string') return result;
  const keys = findPastedKeys(request.source).map(({ hint, ...finding }) => ({
    severity: 'error' as const,
    code: PASTED_KEY_CODE,
    ...finding,
    suggestion: hint,
  }));
  return keys.length === 0
    ? result
    : { ...result, valid: false, errors: [...result.errors, ...keys] };
}

function validateSurface(
  request: CanonicalSourceValidationRequest,
  dependencies: CanonicalSourceValidationDependencies
): CanonicalSourceValidationResult {
  const surface = resolveCanonicalSourceSurface(request);
  if (
    request.allowEmpty !== true &&
    typeof request.source === 'string' &&
    request.source.trim() === ''
  ) {
    return refuseEmptySource(surface);
  }
  if (surface === 'holo')
    return withPipelineCheck(
      request.source,
      validateHolo(
        request.source,
        request.allowEmpty === true,
        request.consentRules,
        request.knownTraits,
        request.readAmounts
      )
    );
  if (surface === 'hsplus')
    return withPipelineCheck(request.source, validateHsplus(request.source, request.knownTraits));
  return validateHs(request.source, dependencies.validateHsDetailed);
}
