/**
 * HoloStatement executor — extracted from HoloScriptRuntime (W1-T4 slice 30).
 *
 * Pure executors for HoloStatement AST nodes + the iterative driver.
 * Covers: Assignment (with += -= *= /= operators), IfStatement,
 * WhileStatement, ClassicForStatement, ForStatement, VariableDeclaration, EmitStatement,
 * AwaitStatement, ReturnStatement, ExpressionStatement.
 *
 * **Pattern**: multi-callback context (pattern 5 variant — same shape
 * peer used for holo-expression.ts). The runtime threads in callbacks
 * for getVariable / setVariable / emit / evaluateHoloExpression, plus
 * a currentScope reference for the default-scope case. The pure module
 * has no `this` binding and no hidden runtime dependencies.
 *
 * **Recursion**: executeHoloStatement can invoke executeHoloProgram
 * (for IfStatement bodies, loops) which in turn iterates back. Both
 * live in this module so the mutual recursion is module-local; the
 * runtime wrapper supplies the context once per top-level call.
 *
 * **ClassicForStatement init-note**: the original HSR code called
 * `this.executeHoloStatement(stmt.init, scopeOverride)` for the init
 * expression, which is a statement context, not an expression. We
 * preserve that exact dispatch so `for (x = 0; ...)` with Assignment
 * init keeps working.
 *
 * Behavior LOCKED by HoloScriptRuntime.characterization.test.ts +
 * the `holo-statement-executor.test.ts` unit suite co-landed with this
 * slice (covers all 9 statement kinds + MAX_ITERATIONS infinite-loop
 * guard + ReturnStatement short-circuit in program).
 *
 * **See**: W1-T4 slice 30 — extraction of executeHoloProgram + executeHoloStatement
 *         packages/core/src/HoloScriptRuntime.ts (pre-extraction
 *         LOC 1541-1659, ~119 LOC total)
 */

import type {
  HoloBorrowStatement,
  HoloRevokeStatement,
  HoloStatement,
} from '../parser/HoloCompositionTypes';
import type { HoloScriptValue, ExecutionResult } from '../types';
import { loanTerms } from '../validation/BorrowCheck';
import { POINTER } from '../validation/CustodyCheck';
import {
  faultOf,
  giveBack,
  openStandIn,
  type KeyLender,
  type KeyLoan,
  type LoanEnd,
} from './key-loan';
import { addValues, placeToWrite } from './holo-expression';

/**
 * Structural mirror of HoloScriptRuntime's `Scope`; see holo-expression.ts.
 *
 * Note: `parent` is `Scope | undefined` (via the optional `?`), NOT
 * `Scope | null | undefined`. HSR's `Scope` interface narrows to
 * `parent?: Scope` (no `null`), and the executors here never construct a
 * `null` parent — they only ever read it. Keeping `| null` here previously
 * caused TS2345 at HoloScriptRuntime.ts:1385/1387/1393 because the runtime's
 * `Scope | undefined` was not assignable to the executor's `Scope | undefined`
 * (the inner `parent` field was incompatible).
 */
export interface Scope {
  variables: Map<string, HoloScriptValue>;
  parent?: Scope;
}

/** Telemetry seam — pure module delegates timing to the runtime's harness. */
export interface StatementTelemetry {
  setGauge(name: string, value: number): void;
  incrementCounter(name: string, value: number, labels?: Record<string, string>): void;
  measureLatency<T>(name: string, fn: () => Promise<T>): Promise<T>;
  executionDepth(): number;
}

/**
 * Context for the statement executor. Supplied by the runtime each call;
 * the module itself holds no state.
 */
export interface HoloStatementContext {
  /** Resolve a variable name to its value, honouring scope chain. */
  getVariable(name: string, scope?: Scope): HoloScriptValue;
  /** Assign a variable; operators +=, -=, *=, /= resolve to the `=` path after arithmetic. */
  setVariable(name: string, value: HoloScriptValue, scope?: Scope): void;
  /** Fallback scope when caller doesn't pass a scopeOverride. */
  readonly currentScope: Scope;
  /** Emit a named event with an optional payload. */
  emit(event: string, data?: HoloScriptValue): void | Promise<void>;
  /** Evaluate an expression-typed AST node, using scopeOverride if given. */
  evaluateHoloExpression(expr: unknown, scopeOverride?: Scope): Promise<HoloScriptValue>;
  /** Telemetry seam — module delegates timing to the runtime's harness. */
  readonly telemetry: StatementTelemetry;
  /** Who lends the keys a `borrow` asks for. Without one, no `borrow` block runs. */
  readonly keyLender?: KeyLender | null;
}

/** Bound after which While / ClassicFor loops self-abort. Mirrors HSR original. */
export const MAX_ITERATIONS = 1000;

/**
 * Execute a sequence of HoloStatements in order. A ReturnStatement ends the
 * sequence, wherever it stands: also inside an if or a loop, and also when what
 * it returns is nothing. The last result then has what was returned.
 */
export async function executeHoloProgram(
  statements: HoloStatement[],
  scopeOverride: Scope | undefined,
  ctx: HoloStatementContext
): Promise<ExecutionResult[]> {
  return (await runSteps(statements, scopeOverride, ctx)).results;
}

/** What a step did, and whether it ends the steps around it. */
interface Step {
  result: ExecutionResult;
  returned?: boolean;
}

async function runSteps(
  statements: HoloStatement[],
  scopeOverride: Scope | undefined,
  ctx: HoloStatementContext
): Promise<{ results: ExecutionResult[]; returned?: Step }> {
  const results: ExecutionResult[] = [];
  ctx.telemetry.setGauge('execution_depth', ctx.telemetry.executionDepth());
  for (const stmt of statements) {
    ctx.telemetry.incrementCounter('statements_executed', 1, { type: stmt.type });
    const step = await ctx.telemetry.measureLatency(`execute_stmt_${stmt.type}`, () =>
      runStep(stmt, scopeOverride, ctx)
    );
    results.push(step.result);
    if (step.returned) return { results, returned: step };
  }
  return { results };
}

/** `revoke key` gives back what this block borrowed; `revoke "vault:NAME"` ends every loan of it. */
async function runRevoke(
  { target }: HoloRevokeStatement,
  scopeOverride: Scope | undefined,
  ctx: HoloStatementContext
): Promise<ExecutionResult> {
  const notDone = (why: string) => ({ success: false, error: `${why}, so no key was taken back` });
  const notSaid = 'The lender did not say it took the key back';
  if (target.type === 'Identifier') {
    const standIn = ctx.getVariable(target.name, scopeOverride);
    try {
      if (await giveBack(standIn, 'revoked')) return { success: true };
    } catch {
      return { success: false, error: notSaid };
    }
    return notDone('This is not a key borrowed here, or it was given back before');
  }
  const ref = target.type === 'Literal' ? target.value : undefined;
  if (typeof ref !== 'string' || !POINTER.test(ref)) return notDone('This does not say which key');
  if (!ctx.keyLender?.revoke) return notDone('Nothing here can take a key back');
  try {
    await ctx.keyLender.revoke(ref);
    return { success: true };
  } catch {
    return { success: false, error: notSaid };
  }
}

/** Runs a `borrow` block with a stand-in for the key, and gives the key back however it ends. */
async function runBorrow(
  stmt: HoloBorrowStatement,
  scopeOverride: Scope | undefined,
  ctx: HoloStatementContext
): Promise<Step> {
  const notRun = (why: string): Step => ({
    result: { success: false, error: `${why}, so its block was not run` },
  });
  const terms = loanTerms(stmt);
  if (!terms) return notRun('This borrow does not say what it lends, for what and for how long');
  if (!ctx.keyLender) return notRun('Nothing here can lend a borrow its key');
  let loan: KeyLoan;
  try {
    loan = await ctx.keyLender.lend(terms);
  } catch {
    return notRun('The lender refused this borrow');
  }

  const outer = scopeOverride ?? ctx.currentScope;
  const standIn = openStandIn(loan);
  const inner: Scope = {
    variables: new Map([[stmt.name, standIn as HoloScriptValue]]),
    parent: outer,
  };
  let how: LoanEnd = 'failed';
  let fault: string | undefined;
  let results: ExecutionResult[] = [];
  let returned: Step | undefined;
  try {
    ({ results, returned } = await runSteps(stmt.body, inner, ctx));
    how = returned ? 'returned' : 'finished';
  } catch {
    fault = 'A borrow block stopped partway';
  } finally {
    fault = faultOf(standIn) ?? fault;
    if (fault || results.some((result) => !result.success)) how = 'failed';
    // What the block named stays, as it does after an `if`. The key's name does not.
    for (const [name, value] of inner.variables) {
      if (name !== stmt.name) outer.variables.set(name, value);
    }
  }
  try {
    await giveBack(standIn, how);
  } catch {
    fault ??= 'The lender could not record that a borrowed key was given back';
  }
  const error = fault ?? results.find((result) => !result.success)?.error;
  if (!error) return returned ?? { result: { success: true } };
  // A `return` ends the action all the same, as one in an `if` does.
  return { result: { success: false, error }, returned: returned?.returned };
}

/**
 * Execute a single HoloStatement node. Returns `{ success: true }` on
 * the happy path, `{ success: false, error }` on thrown errors or
 * detected infinite loops, `{ success: true, output }` for returns /
 * expression statements.
 */
export async function executeHoloStatement(
  stmt: HoloStatement,
  scopeOverride: Scope | undefined,
  ctx: HoloStatementContext
): Promise<ExecutionResult> {
  return (await runStep(stmt, scopeOverride, ctx)).result;
}

async function runStep(
  stmt: HoloStatement,
  scopeOverride: Scope | undefined,
  ctx: HoloStatementContext
): Promise<Step> {
  const done: Step = { result: { success: true } };
  const failed = (error: string): Step => ({ result: { success: false, error } });
  // The first failure among the steps inside this one. They go on after it, as the
  // steps of an action do, and it is told at the end, also when they return.
  let trouble: ExecutionResult | undefined;
  const note = (results: ExecutionResult[]): void => {
    trouble ??= results.find((result) => !result.success);
  };
  const runInside = async (steps: HoloStatement[]): Promise<Step | undefined> => {
    const { results, returned } = await runSteps(steps, scopeOverride, ctx);
    note(results);
    return returned && ended(returned);
  };
  const ended = (step: Step): Step =>
    trouble ? { ...step, result: { ...step.result, success: false, error: trouble.error } } : step;
  try {
    switch (stmt.type) {
      case 'Assignment': {
        const value = await ctx.evaluateHoloExpression(stmt.value, scopeOverride);
        const target = stmt.place
          ? await placeToWrite(stmt.place, (e) => ctx.evaluateHoloExpression(e, scopeOverride))
          : stmt.target;
        if (target === null) {
          return {
            result: { success: false, error: 'This is not a place a value can be kept in' },
          };
        }
        let finalValue = value;
        if (stmt.operator !== '=') {
          const current = ctx.getVariable(target, scopeOverride);
          if (stmt.operator === '+=') finalValue = addValues(current, value);
          else if (stmt.operator === '-=')
            finalValue = (Number(current) - Number(value)) as HoloScriptValue;
          else if (stmt.operator === '*=')
            finalValue = (Number(current) * Number(value)) as HoloScriptValue;
          else if (stmt.operator === '/=')
            finalValue = (Number(current) / Number(value)) as HoloScriptValue;
        }
        ctx.setVariable(target, finalValue, scopeOverride);
        return done;
      }
      case 'IfStatement': {
        const condition = await ctx.evaluateHoloExpression(stmt.condition, scopeOverride);
        const branch = condition ? stmt.consequent : (stmt.alternate ?? []);
        return (await runInside(branch)) ?? ended(done);
      }
      case 'WhileStatement': {
        let iter = 0;
        while (await ctx.evaluateHoloExpression(stmt.condition, scopeOverride)) {
          if (iter++ > MAX_ITERATIONS) return failed('Infinite loop');
          const returned = await runInside(stmt.body);
          if (returned) return returned;
        }
        return ended(done);
      }
      case 'ClassicForStatement': {
        if (stmt.init) note([await executeHoloStatement(stmt.init, scopeOverride, ctx)]);
        let iter = 0;
        while (!stmt.test || (await ctx.evaluateHoloExpression(stmt.test, scopeOverride))) {
          if (iter++ > MAX_ITERATIONS) return failed('Infinite loop');
          const returned = await runInside(stmt.body);
          if (returned) return returned;
          if (stmt.update) note([await executeHoloStatement(stmt.update, scopeOverride, ctx)]);
        }
        return ended(done);
      }
      case 'ForStatement': {
        const list = await ctx.evaluateHoloExpression(stmt.iterable, scopeOverride);
        if (!Array.isArray(list)) return failed('A for loop needs a list to go through');
        const scope = scopeOverride || ctx.currentScope;
        // A copy, so a body that adds to the list cannot keep the loop going.
        for (const item of [...list]) {
          scope.variables.set(stmt.variable, item as HoloScriptValue);
          const returned = await runInside(stmt.body);
          if (returned) return returned;
        }
        return ended(done);
      }
      case 'VariableDeclaration': {
        const value = stmt.value
          ? await ctx.evaluateHoloExpression(stmt.value, scopeOverride)
          : undefined;
        const scope = scopeOverride || ctx.currentScope;
        scope.variables.set(stmt.name, value as HoloScriptValue);
        return done;
      }
      case 'EmitStatement': {
        const data = stmt.data
          ? await ctx.evaluateHoloExpression(stmt.data, scopeOverride)
          : undefined;
        ctx.emit(stmt.event, data);
        return done;
      }
      case 'AwaitStatement': {
        const value = await ctx.evaluateHoloExpression(stmt.expression, scopeOverride);
        if (value instanceof Promise) await value;
        return done;
      }
      case 'ReturnStatement': {
        const value = stmt.value
          ? await ctx.evaluateHoloExpression(stmt.value, scopeOverride)
          : null;
        return { result: { success: true, output: value }, returned: true };
      }
      case 'ExpressionStatement': {
        const val = await ctx.evaluateHoloExpression(stmt.expression, scopeOverride);
        return { result: { success: true, output: val } };
      }
      case 'BorrowStatement':
        return await runBorrow(stmt, scopeOverride, ctx);
      case 'RevokeStatement':
        return { result: await runRevoke(stmt, scopeOverride, ctx) };
      default:
        return failed(`Unknown stmt type: ${(stmt as { type?: string }).type}`);
    }
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    // eslint-disable-next-line no-console
    console.error(`[EXEC_ERROR] Statement ${stmt.type} failed:`, errMsg);
    // A return that fails still ends the steps around it.
    return { ...failed(errMsg), returned: stmt.type === 'ReturnStatement' };
  }
}
