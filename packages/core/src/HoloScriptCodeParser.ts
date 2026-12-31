/**
 * HoloScript Code Parser
 *
 * Parses HoloScript code strings into AST nodes that can be executed
 * by the HoloScriptRuntime.
 *
 * Syntax Reference:
 * - orb <name> { properties }
 * - function <name>(<params>): <return> { body }
 * - connect <from> to <to> [as <type>]
 * - gate <name> { condition, true_path, false_path }
 * - stream <name> from <source> { transformations }
 */

import { lostAfter } from './parser/lostAfterNumber';
import { logger } from './logger';
import type {
  ASTNode,
  OrbNode,
  MethodNode,
  ParameterNode,
  ConnectionNode,
  GateNode,
  StreamNode,
  SpatialPosition,
  HologramProperties,
  ForLoopNode,
  WhileLoopNode,
  ForEachLoopNode,
  ImportNode,
  ExportNode,
  VariableDeclarationNode,
  ScaleNode,
  FocusNode,
  EnvironmentNode,
  TemplateNode,
  MigrationNode,
  HoloScriptValue,
  HSPlusDirective,
  TypeGuardExpression,
  ZoneNode,
  HologramShape,
  CompositionNode,
  SystemNode,
  ComponentNode,
  MemoryNode,
  SemanticMemoryNode,
  EpisodicMemoryNode,
  ProceduralMemoryNode,
  // Game-logic AST node types
  GameAbilityNode,
  DamageFormula,
  MovementStatementNode,
  ActionDeclNode,
  ActionClause,
  ReactionCategory,
  GameLootTableNode,
  GameSpawnNode,
  GameAuthorityNode,
  GameEventBlockNode,
} from './types';
import type {
  HSPlusStateDirective,
  HSPlusBindingsDirective,
  HSPlusLifecycleDirective,
  HSPlusTraitDirective,
  HSPlusVersionDirective,
} from './types/AdvancedTypeSystem';
import { HoloScriptPersistenceParser } from './HoloScriptPersistenceParser';
import {
  isLocomotionReactionTrigger,
  LOCOMOTION_REACTION_TRIGGERS,
} from './traits/locomotion/LocomotionActions';

// =============================================================================
// OBJECT POOL - Reduces GC pressure by reusing objects
// =============================================================================

/**
 * Simple object pool for reducing garbage collection pressure
 * on frequently created/destroyed objects during parsing.
 */
class ObjectPool<T extends object> {
  private pool: T[] = [];
  private createFn: () => T;
  private resetFn: (obj: T) => void;
  private maxSize: number;

  constructor(createFn: () => T, resetFn: (obj: T) => void, maxSize = 100) {
    this.createFn = createFn;
    this.resetFn = resetFn;
    this.maxSize = maxSize;
  }

  /** Get an object from pool or create new one */
  acquire(): T {
    if (this.pool.length > 0) {
      return this.pool.pop()!;
    }
    return this.createFn();
  }

  /** Return object to pool for reuse */
  release(obj: T): void {
    if (this.pool.length < this.maxSize) {
      this.resetFn(obj);
      this.pool.push(obj);
    }
  }

  /** Clear the pool */
  clear(): void {
    this.pool.length = 0;
  }

  /** Get pool statistics */
  get stats(): { pooled: number; maxSize: number } {
    return { pooled: this.pool.length, maxSize: this.maxSize };
  }
}

// Token pool for reusing token objects
const tokenPool = new ObjectPool<{ type: string; value: string; line: number; column: number }>(
  () => ({ type: '', value: '', line: 0, column: 0 }),
  (t) => {
    t.type = '';
    t.value = '';
    t.line = 0;
    t.column = 0;
  }
);

// Array pool for reusing arrays
const arrayPool = new ObjectPool<unknown[]>(
  () => [],
  (arr) => {
    arr.length = 0;
  },
  50
);

/** Export pool utilities for advanced usage */
export const ParserPools = {
  token: tokenPool,
  array: arrayPool,
  clearAll: () => {
    tokenPool.clear();
    arrayPool.clear();
  },
  getStats: () => ({
    token: tokenPool.stats,
    array: arrayPool.stats,
  }),
};

// Security configuration
const CODE_SECURITY_CONFIG = {
  maxCodeLength: 50000,
  maxBlocks: 100,
  maxNestingDepth: 10,
  suspiciousKeywords: [
    'process',
    'require',
    'eval',
    'constructor',
    'prototype',
    '__proto__',
    'fs',
    'child_process',
    'exec',
    // NOTE: 'spawn' is intentionally excluded — it is a valid .hs game-logic keyword
    // (MMO entity spawn rules). The security gate uses word-boundary regex, so
    // node-API 'spawn' from child_process cannot slip through via game code anyway.
  ],
};

/**
 * Strip comments and strings from code before security checks.
 * This prevents false positives when keywords appear in documentation or string literals.
 */
function stripCommentsAndStrings(code: string): string {
  let result = '';
  let i = 0;

  while (i < code.length) {
    // Single-line comment
    if (code[i] === '/' && code[i + 1] === '/') {
      while (i < code.length && code[i] !== '\n') i++;
      continue;
    }

    // Multi-line comment
    if (code[i] === '/' && code[i + 1] === '*') {
      i += 2;
      while (i < code.length - 1 && !(code[i] === '*' && code[i + 1] === '/')) i++;
      i += 2;
      continue;
    }

    // Double-quoted string
    if (code[i] === '"') {
      i++;
      while (i < code.length && code[i] !== '"') {
        if (code[i] === '\\' && i + 1 < code.length) i++; // Skip escaped char
        i++;
      }
      i++; // Skip closing quote
      continue;
    }

    // Single-quoted string
    if (code[i] === "'") {
      i++;
      while (i < code.length && code[i] !== "'") {
        if (code[i] === '\\' && i + 1 < code.length) i++; // Skip escaped char
        i++;
      }
      i++; // Skip closing quote
      continue;
    }

    result += code[i];
    i++;
  }

  return result;
}

export interface ParseResult {
  success: boolean;
  ast: ASTNode[];
  errors: ParseError[];
  warnings: string[];
}

export interface ParseError {
  line: number;
  column: number;
  message: string;
  /** Error code for documentation reference (e.g., HS001) */
  code?: string;
  /** The source snippet around the error */
  context?: string;
  /** Suggested fix (e.g., "Did you mean 'object'?") */
  suggestion?: string;
  /** Severity of the error */
  severity?: 'error' | 'warning' | 'info';
  /** End position for range highlighting */
  endLine?: number;
  endColumn?: number;
}

/** Error codes with descriptions */
export const ERROR_CODES = {
  HS001: 'Expected keyword - a required keyword is missing',
  HS002: 'Expected identifier - a name is required here',
  HS003: 'Expected operator - an operator like = or : is required',
  HS004: 'Unexpected token - this token is not valid in this context',
  HS005: 'Unclosed block - missing closing brace }',
  HS006: 'Unclosed string - missing closing quote',
  HS007: 'Invalid number - numeric literal is malformed',
  HS008: 'Unknown keyword - this keyword is not recognized',
  HS009: 'Too many items - limit exceeded for performance',
  HS010: 'Security violation - blocked for security reasons',
} as const;

interface Token {
  type: 'keyword' | 'identifier' | 'number' | 'string' | 'operator' | 'punctuation' | 'newline';
  value: string;
  line: number;
  column: number;
  /** A number with something after it that would be lost, as in `5kg`, and how many tokens that is. */
  refused?: { message: string; suggestion: string; covers: number };
}

const PLAIN_NUMBER = /^-?\d+(?:\.\d+)?/;
const EXPONENT = /[eE][+-]?\d+/y;

/** Brackets and `@`: input made only of these and other symbols is not a program. */
const STRAY_PUNCTUATION = new Set(['{', '}', '[', ']', '(', ')', '@']);

export class HoloScriptCodeParser {
  private errors: ParseError[] = [];
  private warnings: string[] = [];
  public tokens: Token[] = [];
  public position: number = 0;
  private keywordSet: Set<string>;
  private persistenceParser: HoloScriptPersistenceParser;

  constructor() {
    this.persistenceParser = new HoloScriptPersistenceParser(this);
    // Pre-compute keyword set for O(1) lookup instead of O(n) array search
    this.keywordSet = new Set([
      'orb',
      'function',
      'connect',
      'to',
      'as',
      'gate',
      'stream',
      'from',
      'through',
      'return',
      'if',
      'else',
      'nexus',
      'building',
      'pillar',
      'foundation',
      'for',
      'while',
      'forEach',
      'in',
      'of',
      'break',
      'continue',
      'import',
      'export',
      'module',
      'use',
      'type',
      'interface',
      'extends',
      'implements',
      'is',
      'async',
      'await',
      'spawn',
      'parallel',
      'class',
      'new',
      'this',
      'super',
      'static',
      'private',
      'public',
      'try',
      'catch',
      'finally',
      'throw',
      'const',
      'let',
      'var',
      'animate',
      'modify',
      'pulse',
      'move',
      'show',
      'hide',
      'scale',
      'focus',
      'environment',
      'composition',
      'template',
      'settings',
      'chat',
      'migrate',
      // Shape keywords for 3D objects
      'cube',
      'sphere',
      'plane',
      'cylinder',
      'cone',
      'torus',
      'pyramid',
      'box',
      'mesh',
      'model',
      'object',
      'light',
      'camera',
      // System and component keywords (Phase 0: Hololand Bootstrap)
      'system',
      'component',
      'action',
      'props',
      // Additional scene keywords
      'npc',
      'player',
      'entity',
      'trigger',
      'zone',
      'portal',
      'spatial_group',
      'interactive',
      'traits',
      'on_interact',
      'on_collision',
      'on_enter',
      'on_exit',
      // Domain-neutral interaction / lifecycle reaction triggers
      'on_grab',
      'on_release',
      'on_use',
      'on_hover',
      'on_proximity',
      'on_signal',
      'on_input',
      'on_tick',
      // Movement statement clause keywords (`move x to [..] over 2 via glide`)
      'over',
      'via',
      'easing',
      // Movement reaction triggers (routes to ReactionCategory 'movement').
      // Sourced from the locomotion SSOT so the keyword set and reactionCategory()
      // share exactly one list — never edit these names in two places.
      ...LOCOMOTION_REACTION_TRIGGERS,
      'using',
      'memory',
      'semantic',
      'episodic',
      'procedural',
      'pcg_graph',
      'density_filter',
      'slope_mask',
      'snap_to_terrain',
      // MMO / game-logic keywords (Phase: game-logic constructs)
      'ability',
      'loot_table',
      'authority',
      'on_combat',
      'on_death',
      'on_spawn',
      'on_cast',
      // 'spawn' already present above (line ~304); Set deduplicates, listed here for readability
    ]);
  }

  /** Source code lines for error context */
  private sourceLines: string[] = [];

  /**
   * Create a rich error with context and suggestions
   */
  public createError(
    code: keyof typeof ERROR_CODES,
    message: string,
    token?: Token | null,
    suggestion?: string
  ): ParseError {
    const line = token?.line || 0;
    const column = token?.column || 0;

    // Get source context (line before, current, line after)
    let context = '';
    if (this.sourceLines.length > 0 && line > 0) {
      const lines = [];
      if (line > 1) lines.push(`${line - 1} | ${this.sourceLines[line - 2] || ''}`);
      lines.push(`${line} | ${this.sourceLines[line - 1] || ''}`);
      lines.push(`    ${' '.repeat(column)}^`);
      if (line < this.sourceLines.length)
        lines.push(`${line + 1} | ${this.sourceLines[line] || ''}`);
      context = lines.join('\n');
    }

    return {
      line,
      column,
      message,
      code,
      context,
      suggestion,
      severity: 'error',
    };
  }

  /**
   * Find similar keywords for "did you mean" suggestions
   */
  private findSimilarKeyword(word: string): string | undefined {
    if (!word) return undefined;
    const lower = word.toLowerCase();
    let bestMatch: string | undefined;
    let bestScore = 0;

    for (const keyword of this.keywordSet) {
      const score = this.similarity(lower, keyword);
      if (score > bestScore && score > 0.6) {
        bestScore = score;
        bestMatch = keyword;
      }
    }
    return bestMatch;
  }

  /**
   * Simple Levenshtein-based similarity (0-1)
   */
  private similarity(a: string, b: string): number {
    if (a === b) return 1;
    if (a.length === 0 || b.length === 0) return 0;

    const len = Math.max(a.length, b.length);
    let matches = 0;
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (a[i] === b[i]) matches++;
    }
    // Also check if one starts with the other
    if (a.startsWith(b) || b.startsWith(a)) {
      matches = Math.max(matches, Math.min(a.length, b.length));
    }
    return matches / len;
  }

  /**
   * Add error and continue parsing (error recovery)
   */
  public addError(error: ParseError): void {
    // Avoid duplicate errors on same line
    if (!this.errors.some((e) => e.line === error.line && e.message === error.message)) {
      this.errors.push(error);
    }
  }

  /**
   * Recover from error by skipping to next statement boundary
   */
  private synchronize(): void {
    while (this.position < this.tokens.length) {
      const token = this.currentToken();
      if (!token) break;

      // Stop at statement boundaries
      if (token.type === 'newline') {
        this.advance();
        break;
      }
      if (
        token.type === 'keyword' &&
        [
          'orb',
          'function',
          'gate',
          'for',
          'while',
          'if',
          'return',
          'object',
          'template',
          'composition',
          'spatial_group',
          'logic',
        ].includes(token.value)
      ) {
        break;
      }
      if (token.type === 'punctuation' && ['}', ';'].includes(token.value)) {
        this.advance();
        break;
      }
      this.advance();
    }
  }

  /**
   * Parse HoloScript code string into AST
   */
  parse(code: string): ParseResult {
    this.errors = [];
    this.warnings = [];
    this.tokens = [];
    this.position = 0;
    this.sourceLines = code.split('\n'); // Store for error context

    // Security: Check code length
    if (code.length > CODE_SECURITY_CONFIG.maxCodeLength) {
      return {
        success: false,
        ast: [],
        errors: [
          {
            line: 0,
            column: 0,
            message: `Code exceeds max length (${CODE_SECURITY_CONFIG.maxCodeLength})`,
            code: 'HS009',
            severity: 'error',
          },
        ],
        warnings: [],
      };
    }

    // Security: Check for suspicious keywords (only in actual code, not comments/strings)
    const strippedCode = stripCommentsAndStrings(code).toLowerCase();
    for (const keyword of CODE_SECURITY_CONFIG.suspiciousKeywords) {
      // Use word boundary check to avoid false positives like "spawn" in "respawn"
      const regex = new RegExp(`\\b${keyword}\\b`, 'i');
      if (regex.test(strippedCode)) {
        logger.warn('Suspicious keyword detected', { keyword });
        return {
          success: false,
          ast: [],
          errors: [
            {
              line: 0,
              column: 0,
              message: `Suspicious keyword detected: ${keyword}`,
              code: 'HS010',
              severity: 'error',
            },
          ],
          warnings: [],
        };
      }
    }

    try {
      // Tokenize
      this.tokens = this.tokenize(code);

      // Parse tokens into AST with error recovery
      const ast = this.parseProgram();

      return {
        success: this.errors.length === 0,
        ast,
        errors: this.errors,
        warnings: this.warnings,
      };
    } catch (error) {
      // Don't lose previous errors on exception
      this.addError({
        line: 0,
        column: 0,
        message: String(error),
        code: 'HS004',
        severity: 'error',
      });
      return {
        success: false,
        ast: [],
        errors: this.errors,
        warnings: this.warnings,
      };
    }
  }

  /**
   * Tokenize code into tokens
   */
  private tokenize(code: string): Token[] {
    const tokens: Token[] = [];
    let line = 1;
    let column = 1;
    let i = 0;
    // Where the text ends that the last refused number would lose, and which token that number is.
    let tail: { end: number; index: number } | null = null;
    const closeTail = () => {
      if (tail) tokens[tail.index].refused!.covers = tokens.length - 1 - tail.index;
      tail = null;
    };

    while (i < code.length) {
      if (tail && i >= tail.end) closeTail();
      const char = code[i];

      // Skip whitespace (except newlines)
      if (char === ' ' || char === '\t' || char === '\r') {
        i++;
        column++;
        continue;
      }

      // Newline
      if (char === '\n') {
        tokens.push({ type: 'newline', value: '\n', line, column });
        line++;
        column = 1;
        i++;
        continue;
      }

      // Comments (skip)
      if (char === '/' && code[i + 1] === '/') {
        while (i < code.length && code[i] !== '\n') {
          i++;
        }
        continue;
      }

      // String
      if (char === '"' || char === "'") {
        const quote = char;
        let str = '';
        const startCol = column;
        const startLine = line;
        i++;
        column++;

        while (i < code.length && code[i] !== quote) {
          if (code[i] === '\\' && i + 1 < code.length) {
            str += code[i + 1];
            i += 2;
            column += 2;
          } else {
            str += code[i];
            if (code[i] === '\n') {
              line++;
              column = 0;
            }
            i++;
            column++;
          }
        }

        i++; // Skip closing quote
        column++;

        tokens.push({ type: 'string', value: str, line: startLine, column: startCol });
        continue;
      }

      // Number
      if (/[0-9]/.test(char) || (char === '-' && /[0-9]/.test(code[i + 1]))) {
        let num = '';
        const startCol = column;
        const start = i;

        while (i < code.length && /[0-9.\-]/.test(code[i])) {
          num += code[i];
          i++;
          column++;
        }
        // 1e9, 6.67e-11
        EXPONENT.lastIndex = i;
        const exponent = PLAIN_NUMBER.exec(num)?.[0] === num && EXPONENT.exec(code)?.[0];
        if (exponent) {
          num += exponent;
          i += exponent.length;
          column += exponent.length;
        }

        // In `4..6` the dots were read with the number.
        const plain = exponent ? num : (PLAIN_NUMBER.exec(num)?.[0] ?? num);
        const lost = lostAfter(code, start + plain.length, plain);
        tokens.push({ type: 'number', value: num, line, column: startCol });
        if (lost) {
          const { message, suggestion, after } = lost;
          tokens[tokens.length - 1].refused = { message, suggestion, covers: 0 };
          tail = { end: start + plain.length + after.length, index: tokens.length - 1 };
        }
        continue;
      }

      // Identifier or keyword
      if (/[a-zA-Z_]/.test(char)) {
        let ident = '';
        const startCol = column;

        while (i < code.length && /[a-zA-Z0-9_]/.test(code[i])) {
          ident += code[i];
          i++;
          column++;
        }

        const isKeyword = this.keywordSet.has(ident.toLowerCase());
        tokens.push({
          type: isKeyword ? 'keyword' : 'identifier',
          value: ident,
          line,
          column: startCol,
        });
        continue;
      }

      // Multi-character operators (must check before single-char)
      const multiCharOps = [
        '===',
        '!==',
        '==',
        '!=',
        '>=',
        '<=',
        '&&',
        '||',
        '??',
        '?.',
        '++',
        '--',
        '+=',
        '-=',
        '*=',
        '/=',
        '%=',
        '=>',
        '->',
      ];
      let foundMultiOp = false;
      for (const op of multiCharOps) {
        if (code.substring(i, i + op.length) === op) {
          tokens.push({ type: 'operator', value: op, line, column });
          i += op.length;
          column += op.length;
          foundMultiOp = true;
          break;
        }
      }
      if (foundMultiOp) continue;

      // Operators and punctuation
      const punctuation = [
        '{',
        '}',
        '(',
        ')',
        '[',
        ']',
        ':',
        ',',
        '.',
        ';',
        '=',
        '<',
        '>',
        '+',
        '-',
        '*',
        '/',
        '%',
        '!',
        '&',
        '|',
        '?',
        '#',
        '@',
      ];
      if (punctuation.includes(char)) {
        tokens.push({ type: 'punctuation', value: char, line, column });
        i++;
        column++;
        continue;
      }

      // Unknown character - skip
      i++;
      column++;
    }

    closeTail();
    return tokens;
  }

  /**
   * Parse program (list of declarations)
   */
  private parseProgram(): ASTNode[] {
    const nodes: ASTNode[] = [];
    let blockCount = 0;
    const maxErrors = 50; // Stop after too many errors

    while (this.position < this.tokens.length) {
      // Stop if too many errors
      if (this.errors.length >= maxErrors) {
        this.addError({
          line: 0,
          column: 0,
          message: `Too many errors (${maxErrors}+), stopping parse`,
          code: 'HS009',
          severity: 'error',
        });
        break;
      }

      // Skip newlines
      while (this.currentToken()?.type === 'newline') {
        this.advance();
      }

      if (this.position >= this.tokens.length) break;

      // Security: limit blocks
      blockCount++;
      if (blockCount > CODE_SECURITY_CONFIG.maxBlocks) {
        this.addError({
          line: 0,
          column: 0,
          message: 'Too many blocks in program',
          code: 'HS009',
          severity: 'error',
        });
        break;
      }

      const errorCountBefore = this.errors.length;
      const node = this.parseDeclaration();

      if (node) {
        nodes.push(node);
      } else if (this.errors.length > errorCountBefore) {
        // Error occurred - try to recover
        this.synchronize();
      }
    }

    // parseDeclaration() silently skips tokens it cannot start a declaration with, so input
    // made only of brackets and symbols (e.g. `{{{@@@`) parsed to nothing with no error and
    // validated clean. Input holding any word, string or number is left to the grammar.
    const stray = this.tokens.find(
      (token) => token.type === 'punctuation' && STRAY_PUNCTUATION.has(token.value)
    );
    if (
      this.errors.length === 0 &&
      stray &&
      this.tokens.every(
        (token) =>
          token.type === 'newline' || token.type === 'punctuation' || token.type === 'operator'
      )
    ) {
      this.addError({
        line: stray.line,
        column: stray.column,
        message: `Unexpected '${stray.value}': source holds only symbols, no declaration`,
        code: 'HS011',
        severity: 'error',
      });
    }

    return nodes;
  }

  /**
   * Parse a single declaration
   */
  private parseDeclaration(): ASTNode | null {
    const token = this.currentToken();
    if (!token) return null;

    if (token.type === 'keyword') {
      switch (token.value.toLowerCase()) {
        case 'orb':
        case 'object':
          return this.parseOrb();
        case 'function':
          return this.parseFunction();
        case 'connect':
          return this.parseConnection();
        case 'gate':
        case 'if':
          return this.parseGate();
        case 'return':
          return this.parseReturn();
        case 'stream':
          return this.parseStream();
        case 'nexus':
          return this.parseNexus();
        case 'building':
        case 'class':
          return this.parseBuilding();
        // Phase 2: Loop constructs
        case 'for':
          return this.parseForLoop();
        case 'while':
          return this.parseWhileLoop();
        case 'foreach':
          return this.parseForEachLoop();
        // Phase 2: Module system
        case 'import':
          return this.parseImport();
        case 'export':
          return this.parseExport();
        // Phase 2: Variable declarations
        // UI Extensions
        case 'ui2d':
        case 'card':
        case 'metric':
        case 'button':
        case 'row':
        case 'col':
        case 'text':
          return this.parseUIElement();
        case 'const':
        case 'let':
        case 'var':
          return this.parseVariableDeclaration();
        // DSL-first commands (Phase 54)
        case 'animate':
          return this.parseAnimate();
        case 'modify':
          return this.parseModify();
        case 'scale':
          return this.parseScale();
        case 'focus':
          return this.parseFocus();
        case 'environment':
          return this.parseEnvironment();
        case 'composition':
          return this.parseComposition();
        case 'template':
          return this.parseTemplate();
        case 'system':
          return this.parseSystem();
        case 'component':
          return this.parseComponent();
        case 'migrate':
          return this.parseMigration();
        case 'settings':
          return this.parseSettings();
        case 'chat':
          return this.parseChat();
        // Primitive 3D shapes (Phase 55)
        case 'cube':
        case 'sphere':
        case 'plane':
        case 'cylinder':
        case 'cone':
        case 'torus':
        case 'pyramid':
        case 'box':
        case 'mesh':
        case 'model':
        case 'light':
        case 'camera':
          return this.parsePrimitive();
        case 'zone':
          return this.parseZone();
        case 'memory':
          return this.parseMemory();
        // MMO / game-logic constructs
        case 'ability':
          return this.parseAbility();
        case 'loot_table':
          return this.parseLootTable();
        case 'spawn':
          return this.parseSpawnRule();
        case 'authority':
          return this.parseAuthorityBlock();
        // Reactions — domain-neutral event blocks. Combat triggers kept for
        // back-compat; interaction & lifecycle triggers generalize the layer.
        case 'on_combat':
        case 'on_death':
        case 'on_spawn':
        case 'on_cast':
        case 'on_interact':
        case 'on_collision':
        case 'on_proximity':
        case 'on_grab':
        case 'on_release':
        case 'on_use':
        case 'on_hover':
        case 'on_enter':
        case 'on_exit':
        case 'on_signal':
        case 'on_input':
        case 'on_tick':
        // Movement reactions
        case 'on_move':
        case 'on_walk':
        case 'on_run':
        case 'on_jump':
        case 'on_land':
        case 'on_strafe':
        case 'on_teleport':
          return this.parseGameEventBlock();
        // Movements — first-class movement statement (serves F.118 VR locomotion)
        case 'move':
          return this.parseMove();
        // Actions — domain-neutral verb declaration (general form of `ability`)
        case 'action':
          return this.parseActionDecl();
        default:
          return this.parseExpressionStatement();
      }
    }

    // Skip unrecognized tokens
    this.advance();
    return null;
  }

  /**
   * Parse for loop: for (init; condition; update) { body }
   */
  private parseForLoop(): ForLoopNode | null {
    this.expect('keyword', 'for');

    if (!this.check('punctuation', '(')) {
      this.errors.push({ line: 0, column: 0, message: 'Expected ( after for' });
      return null;
    }
    this.advance();

    // Parse init, condition, update (simplified - collect as strings)
    let init = '',
      condition = '',
      update = '';
    let depth = 0;

    // Parse init (until first ;)
    while (this.position < this.tokens.length) {
      const t = this.currentToken();
      if (!t) break;
      if (t.value === ';' && depth === 0) {
        this.advance();
        break;
      }
      if (t.value === '(') depth++;
      if (t.value === ')') depth--;
      init += t.value + ' ';
      this.advance();
    }

    // Parse condition (until second ;)
    depth = 0;
    while (this.position < this.tokens.length) {
      const t = this.currentToken();
      if (!t) break;
      if (t.value === ';' && depth === 0) {
        this.advance();
        break;
      }
      if (t.value === '(') depth++;
      if (t.value === ')') depth--;
      condition += t.value + ' ';
      this.advance();
    }

    // Parse update (until ))
    depth = 0;
    while (this.position < this.tokens.length) {
      const t = this.currentToken();
      if (!t) break;
      if (t.value === ')' && depth === 0) {
        this.advance();
        break;
      }
      if (t.value === '(') depth++;
      if (t.value === ')') depth--;
      update += t.value + ' ';
      this.advance();
    }

    // Parse body
    const body: ASTNode[] = [];
    if (this.check('punctuation', '{')) {
      this.advance();
      let braceDepth = 1;
      while (braceDepth > 0 && this.position < this.tokens.length) {
        if (this.check('punctuation', '{')) braceDepth++;
        if (this.check('punctuation', '}')) braceDepth--;
        this.advance();
      }
    }

    return {
      type: 'for-loop',
      init: init.trim(),
      condition: this.parseConditionExpression(condition.trim()),
      update: update.trim(),
      body,
      position: [0, 0, 0],
    };
  }

  /**
   * Parse while loop: while (condition) { body }
   */
  private parseWhileLoop(): WhileLoopNode | null {
    this.expect('keyword', 'while');

    let condition = '';
    if (this.check('punctuation', '(')) {
      this.advance();
      let depth = 1;
      while (depth > 0 && this.position < this.tokens.length) {
        const t = this.currentToken();
        if (!t) break;
        if (t.value === '(') depth++;
        if (t.value === ')') {
          depth--;
          if (depth === 0) {
            this.advance();
            break;
          }
        }
        condition += t.value + ' ';
        this.advance();
      }
    }

    // Parse body
    if (this.check('punctuation', '{')) {
      this.advance();
      let braceDepth = 1;
      while (braceDepth > 0 && this.position < this.tokens.length) {
        if (this.check('punctuation', '{')) braceDepth++;
        if (this.check('punctuation', '}')) braceDepth--;
        this.advance();
      }
    }

    return {
      type: 'while-loop',
      condition: this.parseConditionExpression(condition.trim()),
      body: [],
      position: [0, 0, 0],
    };
  }

  /**
   * Parse forEach loop: forEach item in collection { body }
   */
  private parseForEachLoop(): ForEachLoopNode | null {
    this.expect('keyword', 'forEach');

    const variable = this.expectIdentifier();
    this.expect('keyword', 'in');
    const collection = this.expectIdentifier();

    // Parse body
    if (this.check('punctuation', '{')) {
      this.advance();
      let braceDepth = 1;
      while (braceDepth > 0 && this.position < this.tokens.length) {
        if (this.check('punctuation', '{')) braceDepth++;
        if (this.check('punctuation', '}')) braceDepth--;
        this.advance();
      }
    }

    return {
      type: 'foreach-loop',
      variable: variable || 'item',
      collection: collection || 'items',
      body: [],
      position: [0, 0, 0],
    };
  }

  /**
   * Parse import: import { x, y } from "module"
   */
  private parseImport(): ImportNode | null {
    this.expect('keyword', 'import');

    const imports: string[] = [];
    let modulePath = '';
    let defaultImport: string | undefined;

    // Check for bare import (string) or default/named imports
    const current = this.currentToken();
    if (current?.type === 'string') {
      modulePath = current.value;
      this.advance();
      return {
        type: 'import',
        imports: [],
        modulePath,
        position: [0, 0, 0],
      };
    }

    if (this.check('punctuation', '{')) {
      this.advance();
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        const name = this.expectIdentifier();
        if (name) imports.push(name);
        if (this.check('punctuation', ',')) this.advance();
      }
      this.expect('punctuation', '}');
    } else {
      // Default import
      defaultImport = this.expectIdentifier() || undefined;
    }

    // from "module"
    if (this.check('keyword', 'from')) {
      this.advance();
      const pathToken = this.currentToken();
      if (pathToken?.type === 'string') {
        modulePath = pathToken.value;
        this.advance();
      }
    }

    return {
      type: 'import',
      imports,
      defaultImport,
      modulePath,
      position: [0, 0, 0],
    };
  }

  /**
   * Parse export: export { x, y } or export function/orb
   */
  private parseExport(): ExportNode | null {
    this.expect('keyword', 'export');

    // Check if exporting a declaration
    const next = this.currentToken();
    if (next?.type === 'keyword') {
      const declaration = this.parseDeclaration();
      return {
        type: 'export',
        declaration: declaration || undefined,
        position: [0, 0, 0],
      };
    }

    // Named exports
    const exports: string[] = [];
    if (this.check('punctuation', '{')) {
      this.advance();
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        const name = this.expectIdentifier();
        if (name) exports.push(name);
        if (this.check('punctuation', ',')) this.advance();
      }
      this.expect('punctuation', '}');
    }

    return {
      type: 'export',
      exports,
      position: [0, 0, 0],
    };
  }

  /**
   * Parse variable declaration: const/let/var name = value
   */
  private parseVariableDeclaration(): VariableDeclarationNode | null {
    const kindToken = this.currentToken()?.value.toLowerCase();
    const kind: 'const' | 'let' | 'var' =
      kindToken === 'let' ? 'let' : kindToken === 'var' ? 'var' : 'const';
    this.advance();

    const name = this.expectIdentifier();
    if (!name) return null;

    let dataType: string | undefined;
    if (this.check('punctuation', ':')) {
      this.advance();
      dataType = this.expectIdentifier() || undefined;
    }

    const result: VariableDeclarationNode = {
      type: 'variable-declaration',
      kind,
      name,
      dataType,
      value: undefined,
      position: [0, 0, 0],
    };

    if (this.check('punctuation', '=')) {
      this.advance();

      const valueToken = this.currentToken();
      if (valueToken?.type === 'string') {
        result.value = valueToken.value;
        this.advance();
      } else if (valueToken?.type === 'number') {
        result.value = this.takeNumber(valueToken);
      } else if (this.check('punctuation', '[')) {
        result.value = this.parseArray() as HoloScriptValue;
      } else if (this.check('punctuation', '{')) {
        result.value = this.parseObject() as HoloScriptValue;
      } else if (valueToken?.type === 'identifier') {
        if (valueToken.value === 'true') {
          result.value = true;
          this.advance();
        } else if (valueToken.value === 'false') {
          result.value = false;
          this.advance();
        } else {
          // It's an expression (assignment from variable or call)
          let expression = '';
          while (this.position < this.tokens.length) {
            const t = this.currentToken();
            if (!t || t.type === 'newline' || (t.type === 'punctuation' && t.value === ';')) break;
            expression += t.value + ' ';
            this.advance();
          }
          result.value = expression.trim();
          result.isExpression = true;
        }
      }
    }

    return result;
  }

  /**
   * Parse orb declaration
   */
  private parseOrb(): OrbNode | null {
    const startToken = this.currentToken(); // Capture start token for line info

    // Support both 'orb' and 'object' keywords
    if (this.check('keyword', 'orb') || this.check('keyword', 'object')) {
      this.advance();
    } else {
      this.expect('keyword', 'orb'); // Fallback to standard error
    }

    let name = '';
    // Check for ID syntax: orb#id
    if (this.check('punctuation', '#')) {
      this.advance(); // #
      name = this.expectName() || `orb_${Date.now()}`;
    } else {
      name = this.expectName() || `orb_${Date.now()}`;
    }

    let template: string | undefined;
    if (this.check('keyword', 'using')) {
      this.advance();
      template = this.expectName() || undefined;
    }

    const properties: Record<string, HoloScriptValue> = {};
    const directives: HSPlusDirective[] = [];
    let position: SpatialPosition | undefined;
    let hologram: HologramProperties | undefined;

    if (this.check('punctuation', '{')) {
      this.advance(); // {

      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        this.skipNewlines();
        if (this.check('punctuation', '}')) break;

        if (this.check('punctuation', ',') || this.check('punctuation', ';')) {
          this.advance();
          continue;
        }

        const token = this.currentToken();
        if (token?.type === 'punctuation' && token.value === '@') {
          const directive = this.parseDirective();
          if (directive) directives.push(directive);
        } else {
          const prop = this.parseProperty();
          if (prop) {
            // Handle special properties
            if (prop.key === 'position' || prop.key === 'at') {
              position = this.parsePosition(prop.value);
            } else if (prop.key === 'color' || prop.key === 'glow' || prop.key === 'size') {
              hologram = hologram || {
                shape: 'orb',
                color: '#00ffff',
                size: 0.5,
                glow: true,
                interactive: true,
              };
              if (prop.key === 'color') hologram.color = String(prop.value);
              if (prop.key === 'glow') hologram.glow = Boolean(prop.value);
              if (prop.key === 'size') hologram.size = Number(prop.value);
            } else {
              properties[prop.key] = prop.value;
            }
          } else {
            // Fix: Advance if parseProperty failed to consume anything
            this.advance();
          }
        }

        this.skipNewlines();
      }

      this.expect('punctuation', '}');
    }

    return {
      type: 'orb',
      name,
      position: position || [0, 0, 0],
      hologram: hologram || {
        shape: 'orb',
        color: '#00ffff',
        size: 0.5,
        glow: true,
        interactive: true,
      },
      properties,
      directives: directives as unknown as HSPlusDirective[],
      template,
      methods: [],
      children: [],
      line: startToken?.line || 0,
    };
  }

  /**
   * Parse HoloScript+ directive: @name(...) or @name { ... }
   */
  private parseDirective(): HSPlusDirective | null {
    this.expect('punctuation', '@');
    const name = this.expectIdentifier();
    if (!name) return null;

    // Handle @state { ... }
    if (name === 'state') {
      const body = this.parseObject() as Record<string, HoloScriptValue>;
      return { type: 'state' as const, body } as HSPlusStateDirective;
    }

    // Handle @bindings { ... }
    if (name === 'bindings') {
      const bindings = this.parseBindingsBlock();
      return { type: 'bindings' as const, bindings } as HSPlusBindingsDirective;
    }

    // Handle game-logic authority-scope annotations (@server_side, @client_side, @replicated)
    // and stat annotations (@cooldown, @mana_cost, @damage_type, @drop_chance).
    // These carry an optional inline value token (e.g. `@cooldown 5s`, `@drop_chance 0.15`).
    const GAME_LOGIC_ANNOTATIONS = new Set([
      'server_side',
      'client_side',
      'replicated',
      'cooldown',
      'mana_cost',
      'damage_type',
      'drop_chance',
      // Ability-stat annotations carrying an inline value (e.g. `@range 30`,
      // `@gcd 1.5s`, `@cast_time 2s`, `@authority server`).
      'range',
      'gcd',
      'cast_time',
      'authority',
      'authority_envelope',
    ]);
    if (GAME_LOGIC_ANNOTATIONS.has(name)) {
      let value: string | undefined;
      const next = this.currentToken();
      // Consume an inline value if it is on the same line and is not a block/newline
      if (next && next.type !== 'newline' && next.value !== '{' && next.value !== '}') {
        // Collect tokens until newline or ; or { — handles "5s", "30", "fire", "0.15"
        let raw = '';
        while (this.position < this.tokens.length) {
          const t = this.currentToken();
          if (!t || t.type === 'newline' || t.value === ';' || t.value === '{') break;
          raw += t.value;
          this.advance();
        }
        value = raw.trim() || undefined;
      }
      return {
        type: 'trait' as const,
        name,
        config: value !== undefined ? { value } : {},
      } as HSPlusTraitDirective;
    }

    // Handle @on_... hooks
    if (name.startsWith('on_')) {
      let body = '';
      if (this.check('punctuation', '{')) {
        this.advance(); // {
        let braceDepth = 1;
        while (braceDepth > 0 && this.position < this.tokens.length) {
          const t = this.advance()!;
          if (t.value === '{') braceDepth++;
          if (t.value === '}') braceDepth--;
          if (braceDepth > 0) {
            const val = t.type === 'string' ? JSON.stringify(t.value) : t.value;
            body += val + ' ';
          } else if (braceDepth < 0) break; // Should not happen with valid syntax
        }
      } else {
        const t = this.advance();
        if (t) body = t.value;
      }
      return { type: 'lifecycle' as const, hook: name, body } as HSPlusLifecycleDirective;
    }

    // Default: handle as trait
    let config: Record<string, HoloScriptValue> = {};
    if (this.check('punctuation', '(')) {
      this.advance(); // (
      while (!this.check('punctuation', ')') && this.position < this.tokens.length) {
        const start = this.position;
        const prop = this.parseProperty();
        if (prop) {
          config[prop.key] = prop.value;
        }
        if (this.check('punctuation', ',')) {
          this.advance();
        } else if (this.position === start) {
          // parseProperty reported the bad token without consuming it; skip it
          // so the loop cannot spin forever on e.g. `@t(1)`.
          this.advance();
        }
      }
      this.expect('punctuation', ')');
    } else if (this.check('punctuation', '{')) {
      config = this.parseObject() as Record<string, HoloScriptValue>;
    }

    return { type: 'trait' as const, name, config } as HSPlusTraitDirective;
  }

  /**
   * Parse @bindings { bind(expr) -> target.prop, ... }
   */
  private parseBindingsBlock(): Array<{ expression: string; target: string; property: string }> {
    const bindings: Array<{ expression: string; target: string; property: string }> = [];

    if (!this.check('punctuation', '{')) {
      return bindings;
    }
    this.advance(); // {

    while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
      this.skipNewlines();

      // Expect 'bind' keyword
      if (this.check('identifier') && this.currentToken()?.value === 'bind') {
        this.advance(); // bind

        // Parse expression in parentheses
        let expression = '';
        if (this.check('punctuation', '(')) {
          this.advance(); // (
          let parenDepth = 1;
          while (parenDepth > 0 && this.position < this.tokens.length) {
            const t = this.advance()!;
            if (t.value === '(') parenDepth++;
            if (t.value === ')') parenDepth--;
            if (parenDepth > 0) {
              expression += t.value + ' ';
            }
          }
          expression = expression.trim();
        }

        // Expect '->' arrow
        if (this.check('punctuation', '-')) {
          this.advance(); // -
          if (this.check('punctuation', '>')) {
            this.advance(); // >
          }
        }

        // Parse target.property
        const target = this.expectIdentifier() || '';
        let property = '';
        if (this.check('punctuation', '.')) {
          this.advance(); // .
          property = this.expectIdentifier() || '';
        }

        if (expression && target && property) {
          bindings.push({ expression, target, property });
        }
      } else {
        // Skip unknown token
        this.advance();
      }

      this.skipNewlines();
    }

    this.expect('punctuation', '}');
    return bindings;
  }

  // ============================================================================
  // Phase 7: AI Persistence Memory Syntax
  // ============================================================================

  /**
   * Parse memory primitive block
   * memory <Name> { semantic: SemanticMemory { ... }, episodic: EpisodicMemory { ... }, procedural: ProceduralMemory { ... } }
   *
   * Defers to the modular HoloScriptPersistenceParser
   */
  private parseMemory(): MemoryNode | null {
    return this.persistenceParser.parseMemory();
  }

  /**
   * Parse function declaration
   */
  private parseFunction(): MethodNode | null {
    this.expect('keyword', 'function');
    const name = this.expectIdentifier();
    if (!name) return null;

    const parameters: ParameterNode[] = [];
    let returnType: string | undefined;

    // Parse parameters
    if (this.check('punctuation', '(')) {
      this.advance(); // (

      while (!this.check('punctuation', ')') && this.position < this.tokens.length) {
        const paramName = this.expectIdentifier();
        if (!paramName) break;

        let paramType = 'any';
        if (this.check('punctuation', ':')) {
          this.advance(); // :
          paramType = this.expectIdentifier() || 'any';
        }

        parameters.push({
          type: 'parameter',
          name: paramName,
          dataType: paramType,
        });

        if (this.check('punctuation', ',')) {
          this.advance();
        }
      }

      this.expect('punctuation', ')');
    }

    // Parse return type
    if (this.check('punctuation', ':')) {
      this.advance();
      returnType = this.expectIdentifier() || undefined;
    }

    // Parse body
    const body: ASTNode[] = [];
    if (this.check('punctuation', '{')) {
      this.advance(); // {
      // Skip body parsing for now - just find closing brace
      let depth = 1;
      while (depth > 0 && this.position < this.tokens.length) {
        if (this.check('punctuation', '{')) depth++;
        if (this.check('punctuation', '}')) depth--;
        this.advance();
      }
    }

    return {
      type: 'method',
      name,
      parameters,
      body,
      returnType,
      position: [0, 0, 0],
      hologram: { shape: 'cube', color: '#ff6b35', size: 1.5, glow: true, interactive: true },
    };
  }

  /**
   * Parse connection
   */
  private parseConnection(): ConnectionNode | null {
    this.expect('keyword', 'connect');
    const from = this.expectIdentifier();
    if (!from) return null;

    this.expect('keyword', 'to');
    const to = this.expectIdentifier();
    if (!to) return null;

    let dataType = 'any';
    if (this.check('keyword', 'as')) {
      this.advance();
      const typeStr = this.currentToken();
      if (typeStr?.type === 'string' || typeStr?.type === 'identifier') {
        dataType = typeStr.value;
        this.advance();
      }
    }

    return {
      type: 'connection',
      from,
      to,
      dataType,
      bidirectional: false,
    };
  }

  /**
   * Parse scale block: scale <magnitude> { body }
   */
  private parseScale(): ScaleNode | null {
    this.expect('keyword', 'scale');
    const magnitude = this.expectIdentifier() || 'standard';

    const multipliers: Record<string, number> = {
      galactic: 1000000,
      macro: 1000,
      standard: 1,
      micro: 0.001,
      atomic: 0.000001,
    };

    const body: ASTNode[] = [];
    if (this.check('punctuation', '{')) {
      this.advance();
      let lastPosition = -1;
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        if (this.stepPastIfStuck(lastPosition)) continue;
        lastPosition = this.position;
        this.skipNewlines();
        const node = this.parseDeclaration();
        if (node) body.push(node);
        this.skipNewlines();
      }
      this.expect('punctuation', '}');
    }

    return {
      type: 'scale',
      magnitude,
      multiplier: multipliers[magnitude] || 1,
      body,
      position: [0, 0, 0],
    };
  }

  /**
   * Parse focus block: focus <target> { body }
   */
  private parseFocus(): FocusNode | null {
    this.expect('keyword', 'focus');
    const target = this.expectIdentifier() || 'origin';

    const body: ASTNode[] = [];
    if (this.check('punctuation', '{')) {
      this.advance();
      let lastPosition = -1;
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        if (this.stepPastIfStuck(lastPosition)) continue;
        lastPosition = this.position;
        this.skipNewlines();
        const node = this.parseDeclaration();
        if (node) body.push(node);
        this.skipNewlines();
      }
      this.expect('punctuation', '}');
    }

    return {
      type: 'focus',
      target,
      body,
      position: [0, 0, 0],
    };
  }

  /**
   * Parse environment declaration
   * Supports: environment { ... } or environment #id { ... }
   */
  private parseEnvironment(): EnvironmentNode | null {
    this.expect('keyword', 'environment');
    const settings: Record<string, HoloScriptValue> = {};
    let envId: string | undefined;

    // Check for #id syntax: environment #mainEnv { ... }
    if (this.check('punctuation', '#')) {
      this.advance(); // consume #
      envId = this.expectIdentifier() || undefined;
    }

    // Parse settings block { ... }
    if (this.check('punctuation', '{')) {
      this.advance(); // consume {

      let lastPosition = -1;
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        if (this.stepPastIfStuck(lastPosition)) continue;
        lastPosition = this.position;
        this.skipNewlines();
        if (this.check('punctuation', '}')) break;

        // Handle @directive syntax
        if (this.check('punctuation', '@')) {
          const directive = this.parseDirective();
          if (directive) {
            const dir = directive as {
              type: string;
              args?: unknown[];
              config?: Record<string, unknown>;
            };
            settings[`@${directive.type}`] = (dir.args || dir.config || []) as HoloScriptValue;
          }
          continue;
        }

        // A ; or , between environment settings is not part of the language.
        // Say so in plain words, step past it, and keep reading.
        if (this.check('punctuation', ';') || this.check('punctuation', ',')) {
          const sep = this.currentToken();
          const line = sep?.line || 0;
          this.addError(
            this.createError(
              'HS004',
              `Line ${line}: remove the "${sep?.value}" here. Settings inside environment { } do not need a ; or , between them. Put each setting on its own line.`,
              sep,
              `Delete the "${sep?.value}" on line ${line}.`
            )
          );
          this.advance();
          continue;
        }

        const prop = this.parseProperty();
        if (prop) {
          settings[prop.key] = prop.value;
        }
        this.skipNewlines();
      }

      this.expect('punctuation', '}');
    } else {
      // Legacy inline syntax: environment key value
      while (
        this.position < this.tokens.length &&
        this.currentToken()?.type !== 'newline' &&
        !this.check('punctuation', '}')
      ) {
        const key = this.expectIdentifier();
        if (!key) break;
        settings[key] = this.parseLiteral() as HoloScriptValue;
      }
    }

    if (envId) {
      settings['id'] = envId;
    }

    return {
      type: 'environment',
      settings,
    };
  }

  /**
   * Parse primitive 3D shape declaration
   * Supports: cylinder #id { ... }, sphere "name" { ... }, etc.
   */
  private parsePrimitive(): OrbNode | null {
    const startToken = this.currentToken();
    const primitiveType = startToken?.value || 'object';
    this.advance(); // consume the primitive keyword

    let name = '';
    let elementId: string | undefined;

    // Check for #id syntax: cylinder #platform { ... }
    if (this.check('punctuation', '#')) {
      this.advance(); // consume #
      elementId = this.expectIdentifier() || undefined;
      name = elementId || `${primitiveType}_${Date.now()}`;
    } else {
      // Check for string name: sphere "Ball" { ... }
      name = this.expectName() || `${primitiveType}_${Date.now()}`;
    }

    let template: string | undefined;
    if (this.check('keyword', 'using')) {
      this.advance();
      template = this.expectName() || undefined;
    }

    const properties: Record<string, HoloScriptValue> = {};
    const directives: HSPlusDirective[] = [];
    let position: SpatialPosition | undefined;

    // Parse properties block { ... }
    if (this.check('punctuation', '{')) {
      this.advance(); // consume {

      let lastPosition = -1;
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        if (this.stepPastIfStuck(lastPosition)) continue;
        lastPosition = this.position;
        this.skipNewlines();
        if (this.check('punctuation', '}')) break;

        if (this.check('punctuation', ',') || this.check('punctuation', ';')) {
          this.advance();
          continue;
        }

        const token = this.currentToken();
        if (token?.type === 'punctuation' && token.value === '@') {
          const directive = this.parseDirective();
          if (directive) directives.push(directive);
        } else {
          const prop = this.parseProperty();
          if (prop) {
            if (prop.key === 'position' || prop.key === 'at') {
              position = this.parsePosition(prop.value);
            } else {
              properties[prop.key] = prop.value;
            }
          } else {
            this.advance(); // skip unrecognized token
          }
        }

        this.skipNewlines();
      }

      this.expect('punctuation', '}');
    }

    // Store primitive type in properties
    properties['_primitiveType'] = primitiveType;
    if (elementId) {
      properties['id'] = elementId;
    }

    return {
      type: 'orb',
      name,
      position: position || [0, 0, 0],
      hologram: {
        shape: primitiveType as HologramShape,
        color: '#00d4ff',
        size: 1,
        glow: false,
        interactive: true,
      },
      properties,
      directives: directives as unknown as HSPlusDirective[],
      template,
      methods: [],
      children: [],
      line: startToken?.line || 0,
    };
  }

  /**
   * Parse zone declaration: zone "Name" { ... } or zone #id { ... }
   */
  private parseZone(): ZoneNode | null {
    this.expect('keyword', 'zone');

    let name = '';
    let zoneId: string | undefined;

    if (this.check('punctuation', '#')) {
      this.advance();
      zoneId = this.expectIdentifier() || undefined;
      name = zoneId || `zone_${Date.now()}`;
    } else {
      name = this.expectName() || `zone_${Date.now()}`;
    }

    const properties: Record<string, HoloScriptValue> = {};
    let position: SpatialPosition | undefined;

    if (this.check('punctuation', '{')) {
      this.advance();
      let lastPosition = -1;
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        if (this.stepPastIfStuck(lastPosition)) continue;
        lastPosition = this.position;
        this.skipNewlines();
        if (this.check('punctuation', '}')) break;

        const prop = this.parseProperty();
        if (prop) {
          if (prop.key === 'position') {
            position = this.parsePosition(prop.value);
            // Also store in properties
            properties['position'] = prop.value;
          } else {
            properties[prop.key] = prop.value;
          }
        } else {
          // Fix: Advance if parseProperty failed to consume anything
          const token = this.currentToken();
          this.addError(
            this.createError(
              'HS004',
              `Unexpected token in zone: ${token?.type || 'unknown'}`,
              token
            )
          );
          this.advance();
        }

        this.skipNewlines();
      }
      this.expect('punctuation', '}');
    }

    return {
      type: 'zone',
      name,
      id: zoneId,
      position,
      events: {}, // Events are stored in properties for now
      properties,
    };
  }

  /**
   * Parse composition block
   */
  private parseComposition(): CompositionNode | null {
    this.expect('keyword', 'composition');
    const name = this.expectName() || 'unnamed';

    const children: ASTNode[] = [];
    if (this.check('punctuation', '{')) {
      this.advance();
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        this.skipNewlines();
        const node = this.parseDeclaration();
        if (node) children.push(node);
        this.skipNewlines();
      }
      this.expect('punctuation', '}');
    }

    return {
      type: 'composition',
      name,
      children,
    };
  }

  /**
   * Parse template declaration
   */
  private parseTemplate(): TemplateNode | null {
    this.expect('keyword', 'template');
    const name = this.expectName() || 'template';

    let version: number | undefined;
    const params: string[] = this.check('punctuation', '(') ? this.parseParamNames() : [];

    const children: ASTNode[] = [];
    const migrations: MigrationNode[] = [];
    const directives: HSPlusDirective[] = [];
    const properties: Record<string, HoloScriptValue> = {};

    if (this.check('punctuation', '{')) {
      this.advance();
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        this.skipNewlines();

        // Check for directives
        const token = this.currentToken();
        if (token?.type === 'punctuation' && token.value === '@') {
          // Special handling for @version to assign it to the node
          // But also keep it as a directive if needed
          const startPos = this.position;
          this.advance(); // @
          const dirName = this.expectIdentifier();

          if (dirName === 'version') {
            this.expect('punctuation', '(');
            const vStr = this.currentToken();
            if (vStr?.type === 'number') {
              version = parseInt(vStr.value, 10);
              this.advance();
            }
            this.expect('punctuation', ')');
            // Also add as a directive for completeness
            directives.push({ type: 'version' as const, version } as HSPlusVersionDirective);
            this.skipNewlines();
            continue;
          } else {
            // Backtrack and parse as standard directive
            this.position = startPos;
            const dir = this.parseDirective();
            if (dir) directives.push(dir);
            this.skipNewlines();
            continue;
          }
        }

        // Try parsing as a declaration (nested nodes)
        // Save position and error count so we can backtrack if parseDeclaration
        // consumes tokens without producing a useful node
        const startPos = this.position;
        const errorCount = this.errors.length;
        const node = this.parseDeclaration();
        if (node && node.type !== 'expression') {
          if (node.type === 'migration') {
            migrations.push(node as MigrationNode);
          } else {
            children.push(node);
          }
          this.skipNewlines();
          continue;
        }
        // Reset position and errors if parseDeclaration didn't produce a useful node
        this.position = startPos;
        this.errors.length = errorCount;

        // Try parsing as a property
        const prop = this.parseProperty();
        if (prop) {
          properties[prop.key] = prop.value;
          this.skipNewlines();
          continue;
        }

        // If we get here, valid token but unknown structure
        this.advance();
      }
      this.expect('punctuation', '}');
    }

    return {
      type: 'template',
      name,
      parameters: params,
      children,
      properties,
      directives: directives as unknown as HSPlusDirective[],
      version,
      migrations,
    };
  }

  /**
   * Parse system declaration: system Name { state {}, on_start {}, action name() {}, ui {} }
   *
   * Systems are named trait+logic containers that auto-initialize within a composition.
   * They encapsulate state, lifecycle hooks, actions, and optional UI.
   *
   * Syntax:
   *   system TutorialSystem {
   *     state { currentStep: 0, completed: false }
   *     on_start { ... }
   *     on_update { ... }
   *     action next() { ... }
   *     action skip() { ... }
   *     ui { ... }
   *   }
   */
  private parseSystem(): SystemNode | null {
    this.expect('keyword', 'system');
    const name = this.expectName() || 'unnamed_system';

    const state: Record<string, HoloScriptValue> = {};
    const actions: Array<{ name: string; params: string[]; body: string }> = [];
    const hooks: Array<{ name: string; body: string }> = [];
    const directives: HSPlusDirective[] = [];
    const properties: Record<string, HoloScriptValue> = {};
    const children: ASTNode[] = [];
    const uiNodes: ASTNode[] = [];

    if (this.check('punctuation', '{')) {
      this.advance(); // {
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        this.skipNewlines();
        if (this.check('punctuation', '}')) break;

        const token = this.currentToken();

        // Handle directives (@grabbable, @networked, etc.)
        if (token?.type === 'punctuation' && token.value === '@') {
          const directive = this.parseDirective();
          if (directive) directives.push(directive);
          this.skipNewlines();
          continue;
        }

        if (token?.type === 'keyword' || token?.type === 'identifier') {
          const val = token.value.toLowerCase();

          // state { ... }
          if (val === 'state') {
            this.advance();
            if (this.check('punctuation', '{')) {
              const stateObj = this.parseObject() as Record<string, HoloScriptValue>;
              Object.assign(state, stateObj);
            }
            this.skipNewlines();
            continue;
          }

          // action name(params) { body }
          if (val === 'action') {
            this.advance();
            const actionName = this.expectIdentifier();
            if (actionName) {
              const params: string[] = this.check('punctuation', '(') ? this.parseParamNames() : [];
              const body = this.parseBlockBody();
              actions.push({ name: actionName, params, body });
            }
            this.skipNewlines();
            continue;
          }

          // on_start, on_update, on_destroy, on_event(...) — lifecycle hooks
          if (val.startsWith('on_')) {
            this.advance();
            const body = this.parseBlockBody();
            hooks.push({ name: val, body });
            this.skipNewlines();
            continue;
          }

          // ui { ... } — embedded UI block
          if (val === 'ui') {
            this.advance();
            if (this.check('punctuation', '{')) {
              this.advance();
              while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
                this.skipNewlines();
                const node = this.parseDeclaration();
                if (node) uiNodes.push(node);
                this.skipNewlines();
              }
              this.expect('punctuation', '}');
            }
            this.skipNewlines();
            continue;
          }

          // steps: [...], or other array/object properties
          // Try nested declaration first
          const startPos = this.position;
          const errorCount = this.errors.length;
          const node = this.parseDeclaration();
          if (node && node.type !== 'expression') {
            children.push(node);
            this.skipNewlines();
            continue;
          }
          // Reset position and errors if parseDeclaration didn't produce a useful node
          this.position = startPos;
          this.errors.length = errorCount;

          // Try as property
          const prop = this.parseProperty();
          if (prop) {
            properties[prop.key] = prop.value;
            this.skipNewlines();
            continue;
          }
        }

        // Skip unknown tokens to avoid infinite loop
        this.advance();
      }
      this.expect('punctuation', '}');
    }

    return {
      type: 'system',
      id: name,
      properties,
      state: Object.keys(state).length > 0 ? state : undefined,
      actions: actions.length > 0 ? actions : undefined,
      hooks: hooks.length > 0 ? hooks : undefined,
      ui: uiNodes.length > 0 ? uiNodes : undefined,
      children: children.length > 0 ? children : undefined,
      directives: directives.length > 0 ? (directives as unknown as HSPlusDirective[]) : undefined,
    };
  }

  /**
   * Parse component declaration: component Name { props {}, state {}, ui {}, action name() {} }
   *
   * Components are UI-focused declarations with props, state, and render/ui blocks.
   *
   * Syntax:
   *   component MobileControls {
   *     props { visible: true, joystickSize: 120 }
   *     state { isMoving: false }
   *     ui { ... }
   *   }
   */
  private parseComponent(): ComponentNode | null {
    this.expect('keyword', 'component');
    const name = this.expectName() || 'unnamed_component';

    const props: Record<string, HoloScriptValue> = {};
    const state: Record<string, HoloScriptValue> = {};
    const actions: Array<{ name: string; params: string[]; body: string }> = [];
    const hooks: Array<{ name: string; body: string }> = [];
    const directives: HSPlusDirective[] = [];
    const properties: Record<string, HoloScriptValue> = {};
    const children: ASTNode[] = [];
    const uiNodes: ASTNode[] = [];

    if (this.check('punctuation', '{')) {
      this.advance(); // {
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        this.skipNewlines();
        if (this.check('punctuation', '}')) break;

        const token = this.currentToken();

        // Handle directives
        if (token?.type === 'punctuation' && token.value === '@') {
          const directive = this.parseDirective();
          if (directive) directives.push(directive);
          this.skipNewlines();
          continue;
        }

        if (token?.type === 'keyword' || token?.type === 'identifier') {
          const val = token.value.toLowerCase();

          // props { ... }
          if (val === 'props') {
            this.advance();
            if (this.check('punctuation', '{')) {
              const propsObj = this.parseObject() as Record<string, HoloScriptValue>;
              Object.assign(props, propsObj);
            }
            this.skipNewlines();
            continue;
          }

          // state { ... }
          if (val === 'state') {
            this.advance();
            if (this.check('punctuation', '{')) {
              const stateObj = this.parseObject() as Record<string, HoloScriptValue>;
              Object.assign(state, stateObj);
            }
            this.skipNewlines();
            continue;
          }

          // action name(params) { body }
          if (val === 'action') {
            this.advance();
            const actionName = this.expectIdentifier();
            if (actionName) {
              const params: string[] = this.check('punctuation', '(') ? this.parseParamNames() : [];
              const body = this.parseBlockBody();
              actions.push({ name: actionName, params, body });
            }
            this.skipNewlines();
            continue;
          }

          // on_* lifecycle hooks
          if (val.startsWith('on_')) {
            this.advance();
            const body = this.parseBlockBody();
            hooks.push({ name: val, body });
            this.skipNewlines();
            continue;
          }

          // ui { ... }
          if (val === 'ui') {
            this.advance();
            if (this.check('punctuation', '{')) {
              this.advance();
              while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
                this.skipNewlines();
                const node = this.parseDeclaration();
                if (node) uiNodes.push(node);
                this.skipNewlines();
              }
              this.expect('punctuation', '}');
            }
            this.skipNewlines();
            continue;
          }

          // Try nested declarations
          const startPos = this.position;
          const errorCount = this.errors.length;
          const node = this.parseDeclaration();
          if (node && node.type !== 'expression') {
            children.push(node);
            this.skipNewlines();
            continue;
          }
          // Reset position and errors if parseDeclaration didn't produce a useful node
          this.position = startPos;
          this.errors.length = errorCount;

          // Try as property
          const prop = this.parseProperty();
          if (prop) {
            properties[prop.key] = prop.value;
            this.skipNewlines();
            continue;
          }
        }

        this.advance();
      }
      this.expect('punctuation', '}');
    }

    return {
      type: 'component',
      name,
      props: Object.keys(props).length > 0 ? props : undefined,
      state: Object.keys(state).length > 0 ? state : undefined,
      actions: actions.length > 0 ? actions : undefined,
      hooks: hooks.length > 0 ? hooks : undefined,
      ui: uiNodes.length > 0 ? uiNodes : undefined,
      children: children.length > 0 ? children : undefined,
      directives: directives.length > 0 ? (directives as unknown as HSPlusDirective[]) : undefined,
      properties: Object.keys(properties).length > 0 ? properties : undefined,
    };
  }

  /**
   * Parse a block body { ... } — captures everything between braces as a string.
   * Used for action bodies and lifecycle hooks where we capture the raw body.
   */
  private parseBlockBody(): string {
    let body = '';
    if (this.check('punctuation', '{')) {
      this.advance(); // {
      let braceDepth = 1;
      while (braceDepth > 0 && this.position < this.tokens.length) {
        const t = this.advance()!;
        if (t.value === '{') braceDepth++;
        if (t.value === '}') braceDepth--;
        if (braceDepth > 0) {
          const val = t.type === 'string' ? JSON.stringify(t.value) : t.value;
          body += val + ' ';
        }
      }
    }
    return body.trim();
  }

  /**
   * Parse migration block: migrate from(n) { body }
   */
  private parseMigration(): MigrationNode | null {
    this.expect('keyword', 'migrate');
    this.expect('keyword', 'from');
    this.expect('punctuation', '(');

    let fromVersion = 0;
    const vStr = this.currentToken();
    if (vStr?.type === 'number') {
      fromVersion = parseInt(vStr.value, 10);
      this.advance();
    }
    this.expect('punctuation', ')');

    let body = '';
    if (this.check('punctuation', '{')) {
      this.advance(); // {
      let braceDepth = 1;
      const _startPos = this.position;

      while (braceDepth > 0 && this.position < this.tokens.length) {
        const t = this.advance()!;
        if (t.value === '{') braceDepth++;
        if (t.value === '}') braceDepth--;
        if (braceDepth > 0) {
          const val = t.type === 'string' ? JSON.stringify(t.value) : t.value;
          body += val + ' ';
        }
      }
      // Note: closing } is consumed
    }

    return {
      type: 'migration',
      fromVersion,
      body: body.trim(),
      position: [0, 0, 0],
    };
  }

  /**
   * Parse gate (conditional)
   */
  private parseGate(): GateNode | null {
    const isIf = this.check('keyword', 'if');
    if (isIf) {
      this.advance();
    } else {
      this.expect('keyword', 'gate');
      this.expectIdentifier(); // Gate name (consumed but not currently stored)
    }

    let condition = '';
    if (this.check('punctuation', '(')) {
      this.advance();
      // Parse condition expression
      while (!this.check('punctuation', ')') && this.position < this.tokens.length) {
        const token = this.currentToken();
        if (token) condition += token.value + ' ';
        this.advance();
      }
      this.expect('punctuation', ')');
    }

    // Parse body if present
    const truePath: ASTNode[] = [];
    if (this.check('punctuation', '{')) {
      this.advance(); // {

      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        const node = this.parseDeclaration();
        if (node) truePath.push(node);
        else this.advance();
      }

      this.expect('punctuation', '}');
    }

    // Parse else body if present
    const falsePath: ASTNode[] = [];
    if (this.check('keyword', 'else')) {
      this.advance();
      if (this.check('punctuation', '{')) {
        this.advance();
        while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
          const node = this.parseDeclaration();
          if (node) falsePath.push(node);
          else this.advance();
        }
        this.expect('punctuation', '}');
      } else {
        // Single statement else
        const node = this.parseDeclaration();
        if (node) falsePath.push(node);
      }
    }

    return {
      type: 'gate',
      condition: this.parseConditionExpression(condition.trim()),
      truePath: truePath,
      falsePath: falsePath,
      position: [0, 0, 0],
      hologram: { shape: 'pyramid', color: '#4ecdc4', size: 1, glow: true, interactive: true },
    };
  }

  /**
   * Parse return statement
   */
  private parseReturn(): ASTNode | null {
    this.expect('keyword', 'return');

    let expression = '';
    let parenDepth = 0;
    let braceDepth = 0;
    let bracketDepth = 0;

    // Collect until end of statement, respecting nesting
    while (this.position < this.tokens.length) {
      const t = this.currentToken();
      if (!t) break;

      if (t.type === 'newline' && parenDepth === 0 && braceDepth === 0 && bracketDepth === 0) break;
      if (
        t.type === 'punctuation' &&
        t.value === ';' &&
        parenDepth === 0 &&
        braceDepth === 0 &&
        bracketDepth === 0
      )
        break;

      if (t.type === 'punctuation') {
        if (t.value === '(') parenDepth++;
        else if (t.value === ')') parenDepth--;
        else if (t.value === '{') braceDepth++;
        else if (t.value === '}') braceDepth--;
        else if (t.value === '[') bracketDepth++;
        else if (t.value === ']') bracketDepth--;
      }

      expression += t.value + ' ';
      this.advance();
    }

    return {
      type: 'return',
      value: expression.trim(), // Use 'value' to match runtime's executeReturn
      position: [0, 0, 0],
    } as unknown as ASTNode;
  }

  /**
   * Parse generic expression statement (e.g. function call or assignment)
   */
  // ===========================================================================
  // MMO / GAME-LOGIC PARSERS
  // ===========================================================================

  /**
   * Parse ability declaration.
   *
   * Syntax:
   *   ability <name> {
   *     @cooldown 5s
   *     @mana_cost 30
   *     @damage_type fire
   *     @range 30
   *     on_cast(target) { ... }
   *     on_hit { ... }
   *     on_miss { ... }
   *     <key>: <value>
   *   }
   *
   * Compiles to a generic `game-ability` AST node. The downstream compiler maps
   * this to CombatAbilityTrait handler entries.
   */
  private parseAbility(): ASTNode | null {
    this.expect('keyword', 'ability');
    const name = this.expectName() || `ability_${Date.now()}`;

    const properties: Record<string, HoloScriptValue> = {};
    const directives: HSPlusDirective[] = [];
    const eventBlocks: Array<{ event: string; params: string[]; body: string }> = [];
    let damageFormula: DamageFormula | undefined;

    if (this.check('punctuation', '{')) {
      this.advance(); // {

      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        this.skipNewlines();
        if (this.check('punctuation', '}')) break;

        const token = this.currentToken();

        // Annotations: @cooldown, @mana_cost, @damage_type, @server_side, @replicated, …
        if (token?.type === 'punctuation' && token.value === '@') {
          const dir = this.parseDirective();
          if (dir) directives.push(dir);
          this.skipNewlines();
          continue;
        }

        // damage_formula { base: N, scaling: expr, crit_multiplier: M, … } — P1.8
        if (
          (token?.type === 'keyword' || token?.type === 'identifier') &&
          token.value === 'damage_formula'
        ) {
          damageFormula = this.parseDamageFormula();
          this.skipNewlines();
          continue;
        }

        // Other named sub-blocks that use `keyword_or_ident { ... }` form but
        // are NOT damage_formula: consume them as raw body strings stored in
        // properties so the compiler can inspect if needed (forward-compat).
        const nextAfterIdent =
          (token?.type === 'keyword' || token?.type === 'identifier') &&
          this.tokens[this.position + 1]?.value === '{';
        if (nextAfterIdent) {
          const blockKey = token!.value;
          this.advance(); // consume key
          let raw = '';
          if (this.check('punctuation', '{')) {
            this.advance();
            let depth = 1;
            while (depth > 0 && this.position < this.tokens.length) {
              const t = this.advance()!;
              if (t.value === '{') depth++;
              else if (t.value === '}') {
                depth--;
                if (depth === 0) break;
              }
              raw += (t.type === 'string' ? JSON.stringify(t.value) : t.value) + ' ';
            }
          }
          properties[blockKey] = raw.trim();
          this.skipNewlines();
          continue;
        }

        // Event sub-blocks: on_cast, on_hit, on_miss, on_combat, on_death, on_spawn.
        // `on_hit`/`on_miss` are not reserved keywords, so accept identifier
        // tokens that follow the on_* convention as well.
        if (
          (token?.type === 'keyword' || token?.type === 'identifier') &&
          token.value.startsWith('on_')
        ) {
          const event = token.value;
          this.advance(); // consume event keyword

          // Optional parameter list: on_cast(target)
          const params: string[] = this.check('punctuation', '(') ? this.parseParamNames() : [];

          // Body block
          let body = '';
          if (this.check('punctuation', '{')) {
            this.advance();
            let depth = 1;
            while (depth > 0 && this.position < this.tokens.length) {
              const t = this.advance()!;
              if (t.value === '{') depth++;
              else if (t.value === '}') {
                depth--;
                if (depth === 0) break;
              }
              body += (t.type === 'string' ? JSON.stringify(t.value) : t.value) + ' ';
            }
          }

          eventBlocks.push({ event, params, body: body.trim() });
          this.skipNewlines();
          continue;
        }

        // Key-value property (damage_type: fire, base_damage: 45, …)
        const prop = this.parseProperty();
        if (prop) {
          properties[prop.key] = prop.value;
        } else {
          // Skip unexpected tokens to avoid infinite loop
          this.advance();
        }
        this.skipNewlines();
      }

      this.expect('punctuation', '}');
    }

    const abilityNode: GameAbilityNode = {
      type: 'game-ability',
      name,
      properties,
      directives: directives.length > 0 ? directives : undefined,
      eventBlocks: eventBlocks.length > 0 ? eventBlocks : undefined,
      damageFormula,
      position: [0, 0, 0],
    };
    return abilityNode;
  }

  /**
   * Parse a `damage_formula { ... }` sub-block inside an ability declaration.
   *
   * Accepted fields (all optional; safe defaults apply):
   *   base:            number  — flat pre-scaling damage (default 0)
   *   scaling:         string  — expression emitted verbatim (default "0")
   *   crit_multiplier: number  — damage multiplier on crit (default 1.5)
   *   crit_chance:     string  — 0-1 expression (default "0.05")
   *   resist_school:   string  — elemental school name (default "")
   *
   * Any other key-value pairs are collected into the `raw` bag for
   * forward-compatibility and passed through to the compiler.
   */
  private parseDamageFormula(): DamageFormula {
    this.advance(); // consume 'damage_formula'
    const raw: Record<string, unknown> = {};

    if (this.check('punctuation', '{')) {
      this.advance(); // {
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        this.skipNewlines();
        if (this.check('punctuation', '}')) break;

        const prop = this.parseProperty();
        if (prop) {
          raw[prop.key] = prop.value;
        } else {
          this.advance(); // skip unexpected token
        }
        this.skipNewlines();
      }
      this.expect('punctuation', '}');
    }

    // Coerce well-known fields; leave rest in raw for the compiler.
    const coerceNum = (v: unknown, fallback: number): number => {
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      if (typeof v === 'string') {
        const n = Number(v.trim());
        if (Number.isFinite(n)) return n;
      }
      return fallback;
    };
    const coerceStr = (v: unknown, fallback: string): string => {
      if (typeof v === 'string' && v.trim().length > 0) return v.trim();
      if (typeof v === 'number') return String(v);
      return fallback;
    };

    return {
      base: coerceNum(raw['base'], 0),
      scaling: coerceStr(raw['scaling'], '0'),
      critMultiplier: coerceNum(raw['crit_multiplier'] ?? raw['critMultiplier'], 1.5),
      critChance: coerceStr(raw['crit_chance'] ?? raw['critChance'], '0.05'),
      resistSchool: coerceStr(raw['resist_school'] ?? raw['resistSchool'], ''),
      raw,
    };
  }

  /**
   * Parse spawn declaration.
   *
   * Syntax:
   *   spawn <name> {
   *     entity: goblin_warrior
   *     zone: ironveil_outskirts
   *     max_count: 8
   *     respawn_interval: 120s
   *     loot_table: goblin_drops
   *     faction: goblin_clan
   *   }
   *
   * Compiles to a generic `game-spawn` AST node. The MMO compiler uses this
   * for load-balancing across shards.
   */
  private parseSpawnRule(): ASTNode | null {
    this.expect('keyword', 'spawn');
    const name = this.expectName() || `spawn_${Date.now()}`;

    const properties: Record<string, HoloScriptValue> = {};
    const directives: HSPlusDirective[] = [];

    if (this.check('punctuation', '{')) {
      this.advance();
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        this.skipNewlines();
        if (this.check('punctuation', '}')) break;

        const t = this.currentToken();
        if (t?.type === 'punctuation' && t.value === '@') {
          const dir = this.parseDirective();
          if (dir) directives.push(dir);
        } else {
          const prop = this.parseProperty();
          if (prop) {
            properties[prop.key] = prop.value;
          } else {
            this.advance();
          }
        }
        this.skipNewlines();
      }
      this.expect('punctuation', '}');
    }

    const spawnNode: GameSpawnNode = {
      type: 'game-spawn',
      name,
      properties,
      directives: directives.length > 0 ? directives : undefined,
      position: [0, 0, 0],
    };
    return spawnNode;
  }

  /**
   * Parse loot_table declaration.
   *
   * Syntax:
   *   loot_table <name> {
   *     item <item_name> { @drop_chance 0.15 }
   *     gold { @amount 50..200 }
   *   }
   *
   * Compiles to a generic `game-loot-table` AST node.
   */
  private parseLootTable(): ASTNode | null {
    this.expect('keyword', 'loot_table');
    const name = this.expectName() || `loot_${Date.now()}`;

    const entries: Array<{
      kind: string;
      name: string;
      properties: Record<string, HoloScriptValue>;
      directives: HSPlusDirective[];
    }> = [];

    if (this.check('punctuation', '{')) {
      this.advance(); // {

      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        this.skipNewlines();
        if (this.check('punctuation', '}')) break;

        const token = this.currentToken();
        if (!token) break;

        // Loot entry: `item DragonScale { ... }` or bare `gold { ... }`
        const kind = token.value; // "item", "gold", or any identifier
        this.advance();

        // Optional entry name (for `item DragonScale { ... }` style)
        let entryName = kind;
        const next = this.currentToken();
        if (next && (next.type === 'identifier' || next.type === 'keyword') && next.value !== '{') {
          entryName = next.value;
          this.advance();
        }

        const entryProps: Record<string, HoloScriptValue> = {};
        const entryDirs: HSPlusDirective[] = [];

        if (this.check('punctuation', '{')) {
          this.advance();
          while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
            this.skipNewlines();
            if (this.check('punctuation', '}')) break;

            const t = this.currentToken();
            if (t?.type === 'punctuation' && t.value === '@') {
              const dir = this.parseDirective();
              if (dir) entryDirs.push(dir);
            } else {
              const prop = this.parseProperty();
              if (prop) {
                entryProps[prop.key] = prop.value;
              } else {
                this.advance();
              }
            }
            this.skipNewlines();
          }
          this.expect('punctuation', '}');
        }

        entries.push({ kind, name: entryName, properties: entryProps, directives: entryDirs });
        this.skipNewlines();
      }

      this.expect('punctuation', '}');
    }

    const lootNode: GameLootTableNode = {
      type: 'game-loot-table',
      name,
      entries,
      position: [0, 0, 0],
    };
    return lootNode;
  }

  /**
   * Parse authority declaration.
   *
   * Syntax:
   *   authority <name> {
   *     model: server_authoritative
   *     sync_rate: 20hz
   *     server_reconcile: true
   *   }
   *
   * Compiles to a generic `game-authority` AST node. The networked compilation
   * pass maps this to the correct authority model per target runtime.
   */
  private parseAuthorityBlock(): ASTNode | null {
    this.expect('keyword', 'authority');
    const name = this.expectName() || `authority_${Date.now()}`;

    const properties: Record<string, HoloScriptValue> = {};

    if (this.check('punctuation', '{')) {
      this.advance();
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        this.skipNewlines();
        if (this.check('punctuation', '}')) break;

        const prop = this.parseProperty();
        if (prop) {
          properties[prop.key] = prop.value;
        } else {
          this.advance();
        }
        this.skipNewlines();
      }
      this.expect('punctuation', '}');
    }

    const authorityNode: GameAuthorityNode = {
      type: 'game-authority',
      name,
      properties,
      position: [0, 0, 0],
    };
    return authorityNode;
  }

  /**
   * Parse top-level game event blocks: on_combat, on_death, on_spawn, on_cast.
   *
   * Syntax:
   *   on_death { drop_loot: goblin_drops; trigger_event: "mob_killed" }
   *   on_spawn { set_state: alive }
   *
   * These may appear as top-level declarations on entity/npc blocks or inside
   * ability blocks. Returns a generic `game-event-block` AST node.
   */
  private parseGameEventBlock(): ASTNode | null {
    const token = this.currentToken();
    const eventName = token?.value || 'on_unknown';
    this.advance(); // consume keyword

    // Optional parameter list: on_cast(target)
    const params: string[] = this.check('punctuation', '(') ? this.parseParamNames() : [];

    const properties: Record<string, HoloScriptValue> = {};
    let body = '';

    if (this.check('punctuation', '{')) {
      this.advance();
      let depth = 1;
      while (depth > 0 && this.position < this.tokens.length) {
        const t = this.currentToken()!;
        if (t.value === '{') depth++;
        else if (t.value === '}') {
          depth--;
          if (depth === 0) {
            this.advance();
            break;
          }
        }
        body += (t.type === 'string' ? JSON.stringify(t.value) : t.value) + ' ';
        this.advance();
      }
    }

    const eventNode: GameEventBlockNode = {
      type: 'game-event-block',
      name: eventName,
      params,
      body: body.trim(),
      category: this.reactionCategory(eventName),
      properties,
      position: [0, 0, 0],
    };
    return eventNode;
  }

  /** Map a trigger keyword to its routing bucket (see ReactionCategory). */
  private reactionCategory(trigger: string): ReactionCategory {
    // Movement triggers come from the locomotion SSOT so the list lives in one place.
    if (isLocomotionReactionTrigger(trigger)) return 'movement';
    switch (trigger) {
      case 'on_interact':
      case 'on_grab':
      case 'on_release':
      case 'on_use':
      case 'on_hover':
        return 'interaction';
      case 'on_collision':
      case 'on_proximity':
        return 'collision';
      case 'on_spawn':
      case 'on_death':
      case 'on_enter':
      case 'on_exit':
      case 'on_tick':
        return 'lifecycle';
      case 'on_combat':
      case 'on_cast':
        return 'combat';
      case 'on_signal':
      case 'on_input':
        return 'signal';
      default:
        return 'custom';
    }
  }

  /**
   * Parse a movement statement:
   *   move <target> to [x, y, z]            // move to a position
   *   move <target> to otherEntity          // follow / seek an entity
   *   move <target> to [..] over 2 via glide easing ease_in_out
   *
   * `target` is optional and defaults to `self`. Clause order after `to` is
   * free (`over` / `via` / `easing` may appear in any order).
   */
  private parseMove(): ASTNode | null {
    this.expect('keyword', 'move');

    // Optional target preceding `to`; `move to [..]` implies self. The target
    // name may tokenize as a keyword (e.g. `player`, `npc`, `entity`), so accept
    // any non-`to` name token here.
    let target = 'self';
    if (!this.check('keyword', 'to')) {
      const tt = this.currentToken();
      if (tt && (tt.type === 'identifier' || tt.type === 'keyword')) {
        target = tt.value;
        this.advance();
      }
    }

    // `to` is required.
    if (!this.check('keyword', 'to')) {
      this.errors.push(
        this.createError('HS001', "Expected 'to' in move statement", this.currentToken())
      );
      return null;
    }
    this.advance(); // consume 'to'

    // Destination: a [x, y, z] literal, or an entity id.
    let destination: [number, number, number] | string;
    if (this.check('punctuation', '[')) {
      destination = this.parseVector3OrZero();
    } else {
      destination = this.expectIdentifier() || 'origin';
    }

    let duration: number | undefined;
    let mode: string | undefined;
    let easing: string | undefined;

    // Free-order trailing clauses: over <n> | via <mode> | easing <ease>
    let guard = 0;
    while (this.position < this.tokens.length && guard++ < 8) {
      if (this.check('keyword', 'over')) {
        this.advance();
        const n = this.currentToken();
        if (n && n.type === 'number') {
          duration = this.takeNumber(n);
        }
      } else if (this.check('keyword', 'via')) {
        this.advance();
        mode = this.expectIdentifier() || undefined;
      } else if (this.check('keyword', 'easing')) {
        this.advance();
        easing = this.expectIdentifier() || undefined;
      } else {
        break;
      }
    }

    const node: MovementStatementNode = {
      type: 'movement',
      target,
      destination,
      duration,
      mode,
      easing,
      properties: {},
      position: [0, 0, 0],
    };
    return node;
  }

  /** Parse a `[x, y, z]` literal, tolerating missing components as 0. */
  private parseVector3OrZero(): [number, number, number] {
    const out: number[] = [];
    if (this.check('punctuation', '[')) {
      this.advance();
      while (!this.check('punctuation', ']') && this.position < this.tokens.length) {
        const t = this.currentToken();
        if (t && t.type === 'number') out.push(this.takeNumber(t));
        else this.advance();
        if (this.check('punctuation', ',')) this.advance();
      }
      if (this.check('punctuation', ']')) this.advance();
    }
    return [out[0] ?? 0, out[1] ?? 0, out[2] ?? 0];
  }

  /**
   * Parse a domain-neutral action declaration:
   *   action open(target) {
   *     @requires { distance < 2 }
   *     @cooldown 1s
   *     effect { state.open = true }
   *     animation: door_swing
   *     @server_side
   *   }
   *
   * This is the general form of the MMO `ability`: any verb with preconditions,
   * cost, cooldown, effects, and an animation binding. `@server_side` /
   * `@client_side` / `@replicated` are collected as directive flags.
   */
  private parseActionDecl(): ASTNode | null {
    this.expect('keyword', 'action');
    const name = this.expectIdentifier();
    if (!name) return null;

    // Parameter list: action open(target)
    const params: string[] = this.check('punctuation', '(') ? this.parseParamNames() : [];

    const clauses: ActionClause[] = [];
    const flags: string[] = [];
    const properties: Record<string, HoloScriptValue> = {};

    if (this.check('punctuation', '{')) {
      this.advance();
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        this.skipNewlines();
        if (this.check('punctuation', '}')) break;

        const t = this.currentToken();
        if (!t) break;

        // Directive flag or clause: @requires { .. } / @cost { .. } / @cooldown 1s / @server_side
        if (t.value === '@') {
          this.advance();
          const dirName = this.expectIdentifier() || '';
          if (this.check('punctuation', '{')) {
            // Predicate/effect block — capture raw body (expressions, not an object).
            clauses.push({ kind: dirName, body: this.consumeBracedBody() });
          } else {
            // Scalar value (@cooldown 1s) collected to end-of-line, or a bare flag.
            let raw = '';
            while (this.position < this.tokens.length) {
              const n = this.currentToken();
              if (
                !n ||
                n.type === 'newline' ||
                n.value === ';' ||
                n.value === '{' ||
                n.value === '}'
              )
                break;
              if (n.type === 'keyword' && this.keywordSet.has(n.value.toLowerCase())) break;
              raw += n.value;
              this.advance();
            }
            if (raw.trim()) {
              clauses.push({ kind: dirName, body: raw.trim() });
            } else {
              flags.push(dirName);
            }
          }
          continue;
        }

        // `effect { .. }` keyword-style clause
        if (t.type === 'identifier' && this.tokens[this.position + 1]?.value === '{') {
          const clauseName = t.value;
          this.advance();
          clauses.push({ kind: clauseName, body: this.consumeBracedBody() });
          continue;
        }

        // Plain property: animation: door_swing
        const prop = this.parseProperty();
        if (prop) {
          properties[prop.key] = prop.value;
        } else {
          this.advance();
        }
        this.skipNewlines();
      }
      this.expect('punctuation', '}');
    }

    const node: ActionDeclNode = {
      type: 'action-decl',
      name,
      params,
      clauses,
      flags,
      properties,
      position: [0, 0, 0],
    };
    return node;
  }

  /** Consume a `{ ... }` block (assumes the `{` is current) and return its raw inner text. */
  private consumeBracedBody(): string {
    let body = '';
    if (this.check('punctuation', '{')) {
      this.advance();
      let depth = 1;
      while (depth > 0 && this.position < this.tokens.length) {
        const t = this.currentToken()!;
        if (t.value === '{') depth++;
        else if (t.value === '}') {
          depth--;
          if (depth === 0) {
            this.advance();
            break;
          }
        }
        body += (t.type === 'string' ? JSON.stringify(t.value) : t.value) + ' ';
        this.advance();
      }
    }
    return body.trim();
  }

  // ===========================================================================
  // END MMO / GAME-LOGIC PARSERS
  // ===========================================================================

  private parseExpressionStatement(): ASTNode | null {
    let expression = '';
    let parenDepth = 0;
    let braceDepth = 0;
    let bracketDepth = 0;

    while (this.position < this.tokens.length) {
      const t = this.currentToken();
      if (!t) break;

      if (t.type === 'newline' && parenDepth === 0 && braceDepth === 0 && bracketDepth === 0) break;
      if (
        t.type === 'punctuation' &&
        t.value === ';' &&
        parenDepth === 0 &&
        braceDepth === 0 &&
        bracketDepth === 0
      )
        break;

      if (t.type === 'punctuation') {
        if (t.value === '(') parenDepth++;
        else if (t.value === ')') parenDepth--;
        else if (t.value === '{') braceDepth++;
        else if (t.value === '}') braceDepth--;
        else if (t.value === '[') bracketDepth++;
        else if (t.value === ']') bracketDepth--;
      }

      expression += t.value + ' ';
      this.advance();
    }

    if (expression.trim().length === 0) {
      this.advance(); // Skip empty line/unknown
      return null;
    }

    return {
      type: 'expression-statement',
      expression: expression.trim(),
      position: [0, 0, 0],
    } as unknown as ASTNode;
  }

  /**
   * Parse stream
   */
  private parseStream(): StreamNode | null {
    this.expect('keyword', 'stream');
    const name = this.expectIdentifier();
    if (!name) return null;

    let source = 'unknown';
    if (this.check('keyword', 'from')) {
      this.advance();
      source = this.expectIdentifier() || 'unknown';
    }

    // Parse body if present
    if (this.check('punctuation', '{')) {
      this.advance();
      let depth = 1;
      while (depth > 0 && this.position < this.tokens.length) {
        if (this.check('punctuation', '{')) depth++;
        if (this.check('punctuation', '}')) depth--;
        this.advance();
      }
    }

    return {
      type: 'stream',
      name,
      source,
      transformations: [],
      position: [0, 0, 0],
      hologram: { shape: 'cylinder', color: '#45b7d1', size: 2, glow: true, interactive: true },
    };
  }

  /**
   * Parse nexus (multi-agent hub)
   */
  private parseNexus(): ASTNode | null {
    this.expect('keyword', 'nexus');
    const name = this.expectIdentifier();
    if (!name) return null;

    if (this.check('punctuation', '{')) {
      this.advance();
      let depth = 1;
      while (depth > 0 && this.position < this.tokens.length) {
        if (this.check('punctuation', '{')) depth++;
        if (this.check('punctuation', '}')) depth--;
        this.advance();
      }
    }

    return {
      type: 'nexus',
      position: [0, 0, 0],
      hologram: { shape: 'sphere', color: '#9b59b6', size: 3, glow: true, interactive: true },
    };
  }

  /**
   * Parse building (class-like)
   */
  private parseBuilding(): ASTNode | null {
    this.expect('keyword', 'building');
    const name = this.expectName();
    if (!name) return null;

    if (this.check('punctuation', '{')) {
      this.advance();
      let depth = 1;
      while (depth > 0 && this.position < this.tokens.length) {
        if (this.check('punctuation', '{')) depth++;
        if (this.check('punctuation', '}')) depth--;
        this.advance();
      }
    }

    return {
      type: 'building',
      position: [0, 0, 0],
      hologram: { shape: 'cube', color: '#e74c3c', size: 4, glow: true, interactive: true },
    };
  }

  /** The number here. Something after it that would be lost is named, and read over. */
  private takeNumber(token: Token): number {
    this.advance();
    if (token.refused) {
      const { message, suggestion, covers } = token.refused;
      this.addError(this.createError('HS004', message, token, suggestion));
      for (let i = 0; i < covers; i++) this.advance();
    }
    return parseFloat(token.value);
  }

  /**
   * Parse a literal value (string, number, boolean, array, or object)
   */
  private parseLiteral(): unknown {
    const token = this.currentToken();
    if (!token) return null;

    if (token.type === 'string') {
      this.advance();
      return token.value;
    }

    if (token.type === 'number') return this.takeNumber(token);

    if (token.type === 'identifier') {
      const val = token.value.toLowerCase();
      this.advance();
      if (val === 'true') return true;
      if (val === 'false') return false;
      if (val === 'null') return null;
      return token.value;
    }

    if (this.check('punctuation', '[')) {
      return this.parseArray();
    }

    if (this.check('punctuation', '{')) {
      return this.parseObject();
    }

    this.advance();
    return token.value;
  }

  /**
   * Parse a property (key: value)
   */
  private parseProperty(): { key: string; value: HoloScriptValue } | null {
    const key = this.expectIdentifier();
    if (!key) return null;

    if (!this.check('punctuation', ':')) {
      return { key, value: true }; // Flag-style property
    }

    this.advance(); // :

    const value = this.parseLiteral() as HoloScriptValue;

    return { key, value };
  }

  /**
   * Parse array [...]
   */
  private parseArray(): HoloScriptValue[] {
    const arr: HoloScriptValue[] = [];
    this.expect('punctuation', '[');

    while (!this.check('punctuation', ']') && this.position < this.tokens.length) {
      const token = this.currentToken();
      if (token?.type === 'string' || token?.type === 'number' || token?.type === 'identifier') {
        if (token.type === 'number') {
          arr.push(this.takeNumber(token));
        } else {
          arr.push(token.value);
          this.advance();
        }
      } else if (this.check('punctuation', ',')) {
        this.advance();
      } else {
        // Fix: Advance and report error to prevent infinite loop
        this.addError(
          this.createError('HS004', `Unexpected token in array: ${token?.type || 'unknown'}`, token)
        );
        this.advance();
      }
    }

    this.expect('punctuation', ']');
    return arr;
  }

  /**
   * Parse object {...}
   */
  public parseObject(): Record<string, unknown> {
    const obj: Record<string, unknown> = {};
    this.expect('punctuation', '{');

    while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
      this.skipNewlines();
      if (this.check('punctuation', '}')) break;

      const prop = this.parseProperty();
      if (prop) {
        obj[prop.key] = prop.value;
      } else {
        // Fix: Advance if parseProperty failed to consume anything
        const token = this.currentToken();
        this.addError(
          this.createError(
            'HS004',
            `Unexpected token in object: ${token?.type || 'unknown'}`,
            token
          )
        );
        this.advance();
      }

      this.skipNewlines();
      if (this.check('punctuation', ',')) {
        this.advance();
      }
    }

    this.expect('punctuation', '}');
    return obj;
  }

  /**
   * Parse position from value
   */
  private parsePosition(value: unknown): SpatialPosition {
    if (Array.isArray(value)) {
      return [Number(value[0]) || 0, Number(value[1]) || 0, Number(value[2]) || 0];
    }
    if (typeof value === 'object' && value !== null) {
      const v = value as any;
      const x = Number(v[0] !== undefined ? v[0] : v[0]) || 0;
      const y = Number(v[1] !== undefined ? v[1] : v[1]) || 0;
      const z = Number(v[2] !== undefined ? v[2] : v[2]) || 0;
      return [x, y, z];
    }
    return [0, 0, 0];
  }

  // Helper methods

  public currentToken(): Token | undefined {
    return this.tokens[this.position];
  }

  public advance(): Token | undefined {
    return this.tokens[this.position++];
  }

  public check(type: string, value?: string): boolean {
    const token = this.currentToken();
    if (!token) return false;
    if (token.type !== type) return false;
    if (value !== undefined && token.value.toLowerCase() !== value.toLowerCase()) return false;
    return true;
  }

  public expect(type: string, value?: string): boolean {
    if (this.check(type, value)) {
      this.advance();
      return true;
    }
    const token = this.currentToken();

    // Build suggestion for keywords
    let suggestion: string | undefined;
    if (type === 'keyword' && value && token?.type === 'identifier') {
      const similar = this.findSimilarKeyword(token.value);
      if (similar) {
        suggestion = `Did you mean '${similar}'?`;
      }
    }

    this.addError(
      this.createError(
        type === 'keyword' ? 'HS001' : type === 'identifier' ? 'HS002' : 'HS003',
        `Expected ${type}${value ? ` '${value}'` : ''}, got ${token?.type || 'EOF'} '${token?.value || ''}'`,
        token,
        suggestion
      )
    );
    return false;
  }

  /**
   * Parse a parenthesised parameter-name list — `(a, b: i32, c)` — starting at
   * the `(`. A `: Type` annotation is consumed and not kept (this parser's
   * action/handler params are untyped names). Every iteration either consumes
   * a token or stops, so an unexpected token is reported once (HS002) and
   * skipped instead of looping forever, which `action go(n: i32)` used to do.
   */
  private parseParamNames(): string[] {
    const params: string[] = [];
    this.expect('punctuation', '(');
    while (!this.check('punctuation', ')') && this.position < this.tokens.length) {
      const start = this.position;
      const p = this.expectIdentifier();
      if (p) {
        params.push(p);
        if (this.check('punctuation', ':')) {
          // Skip the whole type (`Array<i32>`, `Map<string, i32>`, `i32[]`,
          // `string | null`) up to a `,` or `)` outside brackets, so no part of
          // it is read back as another parameter name.
          this.advance();
          let depth = 0;
          while (this.position < this.tokens.length) {
            const v = this.currentToken()?.value;
            if (depth === 0 && (v === ',' || v === ')')) break;
            if (v === '<' || v === '[' || v === '(') depth++;
            else if (v === '>' || v === ']' || v === ')') depth--;
            else if (v === '>>') depth -= 2;
            this.advance();
          }
        }
      }
      if (this.check('punctuation', ',')) this.advance();
      else if (this.position === start) this.advance();
    }
    this.expect('punctuation', ')');
    return params;
  }

  /**
   * No-progress guard for block loops. If a loop pass ended at the same token it
   * started on, report the token in plain words and step past it so the loop
   * cannot spin forever. Returns true when it had to step past a token.
   */
  private stepPastIfStuck(lastPosition: number): boolean {
    if (this.position !== lastPosition) return false;
    const token = this.currentToken();
    const line = token?.line || 0;
    this.addError(
      this.createError(
        'HS004',
        `Line ${line}: HoloScript could not read "${token?.value ?? ''}" here, so it skipped it. Check this line for a typo or a stray symbol.`,
        token
      )
    );
    this.advance();
    return true;
  }

  public expectIdentifier(): string | null {
    const token = this.currentToken();
    if (token && (token.type === 'identifier' || token.type === 'keyword')) {
      this.advance();
      return token.value;
    }
    this.addError(
      this.createError(
        'HS002',
        `Expected identifier, got ${token?.type || 'EOF'}`,
        token,
        token?.type === 'number' ? 'Identifiers cannot start with a number' : undefined
      )
    );
    return null;
  }

  /**
   * Expect an identifier OR a string literal for named declarations
   * Allows both: composition MyScene { } and composition "MyScene" { }
   */
  private expectName(): string | null {
    const token = this.currentToken();
    if (token?.type === 'identifier' || token?.type === 'keyword') {
      this.advance();
      return token.value;
    }
    if (token?.type === 'string') {
      this.advance();
      // Strip quotes from string value
      const val = token.value;
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        return val.slice(1, -1);
      }
      return val;
    }

    this.addError(
      this.createError(
        'HS002',
        `Expected name (identifier or string), got ${token?.type || 'EOF'}`,
        token
      )
    );
    return null;
  }

  /**
   * Parse animate command: animate target property: "..." from: 0 to: 1 duration: 1000
   */
  private parseAnimate(): ASTNode | null {
    this.expect('keyword', 'animate');
    const target = this.expectIdentifier();
    if (!target) return null;

    const properties: Record<string, HoloScriptValue> = {};

    // Parse inline properties
    while (this.position < this.tokens.length) {
      this.skipNewlines();
      const t = this.currentToken();
      if (
        !t ||
        t.type === 'newline' ||
        (t.type === 'keyword' && this.keywordSet.has(t.value.toLowerCase()))
      )
        break;

      const prop = this.parseProperty();
      if (prop) {
        properties[prop.key] = prop.value;
      } else {
        break;
      }
    }

    return {
      type: 'expression-statement',
      expression: `animate("${target}", ${JSON.stringify(properties)})`,
      position: [0, 0, 0],
    } as ASTNode;
  }

  /**
   * Parse modify command: modify target { prop: value }
   */
  private parseModify(): ASTNode | null {
    this.expect('keyword', 'modify');
    const target = this.expectIdentifier();
    if (!target) return null;

    const properties: Record<string, HoloScriptValue> = {};

    if (this.check('punctuation', '{')) {
      this.advance();
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        this.skipNewlines();
        if (this.check('punctuation', '}')) break;

        const prop = this.parseProperty();
        if (prop) {
          properties[prop.key] = prop.value;
        }
        this.skipNewlines();
      }
      this.expect('punctuation', '}');
    }

    return {
      type: 'expression-statement',
      expression: `modify("${target}", ${JSON.stringify(properties)})`,
      position: [0, 0, 0],
    } as ASTNode;
  }

  /**
   * Parse UI Element: ui2d dashboard#id { ... }
   */
  private parseUIElement(): ASTNode | null {
    const typeToken = this.currentToken();
    if (!typeToken) return null;

    const elementType = typeToken.value;
    this.advance();

    let elementId = `${elementType}_${Date.now()}`;

    // Check for ID syntax
    const token = this.currentToken();
    if (token?.type === 'punctuation' && token.value === '#') {
      this.advance();
      const idToken = this.currentToken();
      if (idToken) {
        elementId = idToken.value;
        this.advance();
      }
    } else if (token?.type === 'identifier' && token.value.startsWith('#')) {
      elementId = token.value.slice(1) || elementId;
      this.advance();
    }

    const properties: Record<string, HoloScriptValue> = {};

    if (this.check('punctuation', '{')) {
      this.advance();
      while (!this.check('punctuation', '}') && this.position < this.tokens.length) {
        this.skipNewlines();
        if (this.check('punctuation', '}')) break;

        const prop = this.parseProperty();
        if (prop) {
          properties[prop.key] = prop.value;
        }
        this.skipNewlines();
      }
      this.expect('punctuation', '}');
    }

    return {
      type: 'ui2d',
      name: elementType,
      properties: { id: elementId, ...properties },
      position: [0, 0, 0],
    } as ASTNode;
  }

  /**
   * Parse settings command: settings
   */
  private parseSettings(): ASTNode | null {
    this.expect('keyword', 'settings');
    return {
      type: 'expression-statement',
      expression: 'showSettings()',
      position: [0, 0, 0],
    } as ASTNode;
  }

  private parseChat(): ASTNode | null {
    this.expect('keyword', 'chat');
    return {
      type: 'expression-statement',
      expression: 'openChat()',
      position: [0, 0, 0],
    } as ASTNode;
  }

  /**
   * Parse a condition string into a structured TypeGuardExpression if applicable,
   * otherwise returns the string as-is.
   */
  private parseConditionExpression(condition: string): string | TypeGuardExpression {
    // Check for 'subject is "Type"' pattern
    const isPattern = /^([a-zA-Z_][a-zA-Z0-9_]*)\s+is\s+["']([^"']+)["']$/;
    const match = condition.match(isPattern);

    if (match) {
      return {
        type: 'type-guard',
        subject: match[1],
        guardType: match[2],
        line: 0, // Simplified for now
        column: 0,
      } as TypeGuardExpression;
    }

    return condition;
  }

  public skipNewlines(): void {
    while (this.currentToken()?.type === 'newline') {
      this.advance();
    }
  }
}
