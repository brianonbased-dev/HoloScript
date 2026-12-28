/**
 * Contract gate acceptance (Bread & Brew PR1, ADJUDICATION §4.1-4.3/4.6/4.7).
 * Contracts must STOP, not merely flag: precondition failure blocks steps,
 * invariant violation rolls the full world back and suppresses the step's
 * effects/transitions/emitted events, recording contract:refused:<id>.
 * Trace-level only: no visual/phone/WebXR claim. Targets, CLI and #706 are
 * later PRs and still fail.
 */
import { describe, it, expect } from 'vitest';
import { parseHoloStrict } from '../../parser/HoloCompositionParser';
import { lowerCompositionToHSIIR } from '../HSIIRCompiler';
import { runExactTrace } from '../HSIExactTrace';
import { behavioralProjection, renameTrace } from '../HSIAuditVerifier';
import type { HSIScenarioStep } from '../HSIIRTypes';

function shop(contractOnly: boolean): string {
  const checkout = contractOnly
    ? `subtotal_cents = latte_qty * latte_price + drip_qty * drip_price
      tax_cents = (subtotal_cents * 83 + 500 - (subtotal_cents * 83 + 500) % 1000) / 1000
      total_cents = subtotal_cents + tax_cents
      sold = 1
      emit("till:sale_rung")`
    : `subtotal_cents = latte_qty * latte_price + drip_qty * drip_price
      tax_cents = (subtotal_cents * 83 + 500 - (subtotal_cents * 83 + 500) % 1000) / 1000
      total_cents = subtotal_cents + tax_cents
      if (refused == 0 && seat_registered == true && latte_price == quoted_latte_price && drip_price == quoted_drip_price && latte_has_milk == quoted_latte_has_milk && drip_has_milk == quoted_drip_has_milk && quote_version == menu_version) {
        sold = 1
        emit("till:sale_rung")
      } else {
        refused = 1
        emit("till:sale_refused")
      }`;
  return `
composition "JoesBreadAndBrew" {
  state {
    sourdough_price: 900
    latte_price: 450
    drip_price: 325
    sourdough_listed: true
    latte_listed: true
    drip_listed: true
    latte_has_milk: true
    drip_has_milk: false
    menu_version: 1
    quoted_latte_price: 450
    quoted_drip_price: 325
    quoted_latte_has_milk: true
    quoted_drip_has_milk: false
    quote_version: 1
    seat_registered: true
    latte_qty: 0
    drip_qty: 0
    subtotal_cents: 0
    tax_cents: 0
    total_cents: 0
    refused: 0
    sold: 0
    skin: "harvest"
    host_present: true
  }
  sim_contract {
    precondition "seat_is_registered" { seat_registered }
    precondition "menu_lists_coffee_and_bread" { latte_listed && drip_listed && sourdough_listed }
    invariant "price_matches_quote" { latte_price == quoted_latte_price && drip_price == quoted_drip_price }
    invariant "allergens_match_quote" { latte_has_milk == quoted_latte_has_milk && drip_has_milk == quoted_drip_has_milk }
    invariant "quote_is_current" { quote_version == menu_version }
    invariant "no_sale_after_refusal" { refused + sold < 2 }
    invariant "sold_total_is_subtotal_plus_tax" { sold == 0 || total_cents == subtotal_cents + tax_cents }
  }
  logic {
    on_add_latte {
      if (latte_listed == true) { latte_qty += 1 } else { refused = 1
        emit("host:refuse_missing_latte") }
    }
    on_add_drip {
      if (drip_listed == true) { drip_qty += 1 } else { refused = 1
        emit("host:refuse_missing_drip") }
    }
    on_checkout {
      ${checkout}
    }
    on_restore_quote { latte_price = quoted_latte_price }
    on_skin_night { skin = "night" }
  }
  object "counter" {
    geometry: "box"
    position: [0, 0.5, -1]
    scale: [2, 1, 0.6]
    color: "#8a5a35"
  }
}`;
}

const ev = (event: string): HSIScenarioStep => ({ kind: 'fire-event', event });
const BASKET = [ev('on_add_latte'), ev('on_add_latte'), ev('on_add_drip'), ev('on_checkout'), ev('on_skin_night')];
const FAULTS: [string, string, string, string][] = [
  ['wrong-price', 'latte_price: 450', 'latte_price: 470', 'contract:refused:invariant:price_matches_quote'],
  ['changed-allergen', 'drip_has_milk: false\n    menu_version', 'drip_has_milk: true\n    menu_version', 'contract:refused:invariant:allergens_match_quote'],
  ['missing-item', 'drip_listed: true', 'drip_listed: false', 'contract:refused:precondition:menu_lists_coffee_and_bread'],
  ['fake-seat', 'seat_registered: true', 'seat_registered: false', 'contract:refused:precondition:seat_is_registered'],
  ['stale-state', 'menu_version: 1', 'menu_version: 2', 'contract:refused:invariant:quote_is_current'],
];

function run(src: string, scenario: HSIScenarioStep[] = BASKET) {
  return runExactTrace(lowerCompositionToHSIIR(parseHoloStrict(src), { sourceText: src }), scenario);
}
function plant(src: string, from: string, to: string): string {
  if (!src.includes(from)) throw new Error(`plant did not apply: ${from}`);
  return src.replace(from, to);
}

describe('contract gate', () => {
  it('clean basket: 1225 + 102 = 1327 integer cents, skin and host trace-observable', () => {
    for (const only of [false, true]) {
      const tr = run(shop(only));
      expect(tr.valid).toBe(true);
      expect(tr.final.state.subtotal_cents).toBe(1225);
      expect(tr.final.state.tax_cents).toBe(102);
      expect(tr.final.state.total_cents).toBe(1327);
      expect(tr.final.state.sold).toBe(1);
      expect(tr.final.state.skin).toBe('night');
      expect(tr.final.state.host_present).toBe(true);
      expect(tr.steps.flatMap((s) => s.emitted)).toContain('till:sale_rung');
      expect(tr.steps.every((s) => s.refusals.length === 0)).toBe(true);
    }
  });

  for (const only of [false, true]) {
    it(`five plants red AND stopped, digest before = after (${only ? 'contract-only' : 'handler present'})`, () => {
      for (const [, from, to, refusal] of FAULTS) {
        const tr = run(plant(shop(only), from, to));
        expect(tr.valid).toBe(false);
        expect(tr.final.state.sold).toBe(0);
        expect(tr.final.stateDigest).toBe(tr.initial.stateDigest);
        expect(tr.final.state).toEqual(tr.initial.state);
        expect(tr.final.machineStates).toEqual(tr.initial.machineStates);
        expect(tr.steps.flatMap((s) => s.refusals)).toContain(refusal);
        expect(tr.steps.flatMap((s) => s.emitted)).toContain(refusal);
        expect(tr.steps.flatMap((s) => s.emitted).includes('till:sale_rung')).toBe(false);
        expect(tr.steps.every((s) => s.effects.length === 0 && s.transitions.length === 0)).toBe(true);
        expect(tr.steps.every((s) => s.stateDigest === tr.initial.stateDigest)).toBe(true);
      }
    });
  }

  it('mid-scenario violation rolls back that step only, earlier steps stand', () => {
    // Checkout is clean; a second checkout after restoring nothing is clean too,
    // so violate directly: skin step is replaced by a price-drift handler via IR.
    const src = shop(true).replace('on_skin_night { skin = "night" }',
      'on_skin_night { latte_price = 999\n        emit("drift") }');
    const tr = run(src);
    expect(tr.valid).toBe(false);
    expect(tr.final.state.sold).toBe(1);
    expect(tr.final.state.total_cents).toBe(1327);
    expect(tr.final.state.latte_price).toBe(450);
    expect(tr.steps[4]!.refusals).toContain('contract:refused:invariant:price_matches_quote');
    expect(tr.steps[4]!.emitted.includes('drift')).toBe(false);
    expect(tr.steps[4]!.stateDigest).toBe(tr.steps[3]!.stateDigest);
  });

  it('full world: refused input and guarded trigger roll back, repair commits', () => {
    const src = plant(shop(true), 'latte_price: 450', 'latte_price: 470');
    const ir = lowerCompositionToHSIIR(parseHoloStrict(src), { sourceText: src });
    const guardOn = (name: string) => ({ kind: 'BinaryExpression' as const, operator: '==' as const,
      left: { kind: 'Identifier' as const, name }, right: { kind: 'Literal' as const, value: true } });
    ir.machines.push({
      id: 'machine:door', name: 'door', initialState: 'closed', states: ['closed', 'open'],
      inputs: [
        { id: 'input:door.open', name: 'open', inputType: 'bool', baseline: false },
        { id: 'input:door.bell', name: 'bell', inputType: 'bool', baseline: false },
        { id: 'input:door.poke', name: 'poke', inputType: 'trigger', baseline: false },
      ],
      transitions: [
        { id: 'transition:door.closed->open#0', from: 'closed', target: 'open', priority: 0,
          guard: guardOn('open'), reads: ['open'] },
        { id: 'transition:door.closed->open#1', from: 'closed', target: 'open', priority: 1,
          guard: guardOn('poke'), reads: ['poke'] },
      ],
    });
    const refusal = 'contract:refused:invariant:price_matches_quote';
    const tr = runExactTrace(ir, [
      { kind: 'set-input', machine: 'door', input: 'open', value: true },
      { kind: 'fire-trigger', machine: 'door', input: 'poke' },
      ev('on_restore_quote'),
      { kind: 'set-input', machine: 'door', input: 'bell', value: true },
      { kind: 'fire-trigger', machine: 'door', input: 'poke' },
    ]);
    // Both the input-guarded and the trigger-guarded transition would have
    // opened the door; the violated invariant refuses and rolls back each.
    for (const step of [tr.steps[0]!, tr.steps[1]!]) {
      expect(step.refusals).toContain(refusal);
      expect(step.transitions).toEqual([]);
      expect(step.effects).toEqual([]);
      expect(step.stateDigest).toBe(tr.initial.stateDigest);
    }
    // Repair commits explicitly: price restored, effect recorded, no refusal.
    const repair = tr.steps[2]!;
    expect(repair.refusals).toEqual([]);
    expect(repair.invariantViolations).toEqual([]);
    expect(repair.effects.length).toBe(1);
    expect(repair.effects[0]!.target).toBe('latte_price');
    expect(repair.effects[0]!.before).toBe(470);
    expect(repair.effects[0]!.after).toBe(450);
    expect(repair.stateDigest === tr.initial.stateDigest).toBe(false);
    // A neutral input re-evaluates transitions: neither the refused open
    // input nor the refused poke trigger survived to replay here.
    expect(tr.steps[3]!.refusals).toEqual([]);
    expect(tr.steps[3]!.transitions).toEqual([]);
    expect(tr.steps[3]!.stateDigest).toBe(repair.stateDigest);
    // Clean control: the same guarded trigger now commits and opens the door.
    expect(tr.steps[4]!.refusals).toEqual([]);
    expect(tr.steps[4]!.transitions.length).toBe(1);
    expect(tr.steps[4]!.transitions[0]!.transitionId).toBe('transition:door.closed->open#1');
    expect(tr.steps[4]!.transitions[0]!.from).toBe('closed');
    expect(tr.steps[4]!.transitions[0]!.to).toBe('open');
    expect(tr.final.machineStates.door).toBe('open');
    expect(tr.final.state.latte_price).toBe(450);
    expect(tr.valid).toBe(false); // earlier refusals stay on the record
  });

  it('true/false/! clauses, clean and planted', () => {
    const src = (inv: string) => `
composition "C" {
  state { a: true
    n: 0 }
  sim_contract { invariant "i" { ${inv} } }
  logic { on_go { n += 1 } }
  object "o" { geometry: "box" }
}`;
    for (const inv of ['a == true', '!a == false', '!(a == false)', 'true', '!false']) {
      const tr = run(src(inv), [ev('on_go')]);
      expect(tr.valid).toBe(true);
      expect(tr.final.state.n).toBe(1);
    }
    for (const inv of ['a == false', '!a', '!(a == true)', 'false']) {
      const tr = run(src(inv), [ev('on_go')]);
      expect(tr.valid).toBe(false);
      expect(tr.final.state.n).toBe(0);
      expect(tr.final.stateDigest).toBe(tr.initial.stateDigest);
      expect(tr.steps[0]!.refusals).toContain('contract:refused:invariant:i');
    }
  });

  it('crash is not a refusal: unparseable clause throws, no trace', () => {
    const src = shop(true).replace('quote_version == menu_version', 'quote_version ===');
    expect(() => run(src)).toThrow(/unparseable-clause/);
  });

  it('money boundaries: half-cent, below half, zero, large; integers only', () => {
    const priced = (cents: number) => shop(true)
      .replace('latte_price: 450', `latte_price: ${cents}`)
      .replace('quoted_latte_price: 450', `quoted_latte_price: ${cents}`);
    const cases: [string, HSIScenarioStep[], number, number][] = [
      [priced(500), [ev('on_add_latte'), ev('on_checkout')], 500, 42],
      [priced(100), [ev('on_add_latte'), ev('on_checkout')], 100, 8],
      [shop(true), [ev('on_checkout')], 0, 0],
      [shop(true), [...Array.from({ length: 100 }, () => ev('on_add_latte')), ev('on_checkout')], 45000, 3735],
    ];
    for (const [src, scenario, subtotal, tax] of cases) {
      const tr = run(src, scenario);
      expect(tr.valid).toBe(true);
      expect(tr.final.state.subtotal_cents).toBe(subtotal);
      expect(tr.final.state.tax_cents).toBe(tax);
      expect(tr.final.state.total_cents).toBe(subtotal + tax);
      for (const k of ['subtotal_cents', 'tax_cents', 'total_cents']) {
        expect(Number.isInteger(tr.final.state[k])).toBe(true);
      }
    }
  });

  it('% parses at multiplicative precedence, no builtin opened', () => {
    const src = (expr: string) => `
composition "M" {
  state { n: 0 }
  logic { on_go { n = ${expr} } }
  object "o" { geometry: "box" }
}`;
    expect(run(src('2 + 7 % 3'), [ev('on_go')]).final.state.n).toBe(3);
    expect(run(src('7 % 3 * 10'), [ev('on_go')]).final.state.n).toBe(10);
    expect(() => run(src('round(7 / 3)'), [ev('on_go')])).toThrow(/unsupported-expression/);
  });

  it('verifier consumers carry refusals', () => {
    const tr = run(plant(shop(true), 'latte_price: 450', 'latte_price: 470'));
    const proj = behavioralProjection(tr) as { steps: { refusals: string[] }[] };
    expect(proj.steps[0]!.refusals).toContain('contract:refused:invariant:price_matches_quote');
    const renamed = renameTrace(tr, {});
    expect(renamed.steps[0]!.refusals).toContain('contract:refused:invariant:price_matches_quote');
    expect(tr.schemaVersion).toBe('holoscript.hsi-trace.v0.2.0');
  });
});
