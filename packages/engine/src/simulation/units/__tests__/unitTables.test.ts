import { UNIT_SIGNS, readAmountFor, unitOfSign, type UnitKind } from '@holoscript/meaning';
import { describe, expect, it } from 'vitest';
import * as quantities from '../PhysicalQuantity';
import { registry } from '../UnitRegistry';

/**
 * Until the engine takes its numbers from the one table in @holoscript/meaning, this keeps the two
 * the same. The engine spells some signs its own way, so the pairs are written out.
 */
const REGISTRY_FOR_SIGN: Record<string, string> = {
  kg: 'kg',
  g: 'g',
  m: 'm',
  cm: 'cm',
  mm: 'mm',
  km: 'km',
  in: 'in',
  ft: 'ft',
  s: 's',
  min: 'minute',
  h: 'h',
  K: 'K',
  '°C': 'C',
  '°F': 'F',
};

/** The engine's order is kg, m, s, K, A, mol, cd. Core's checker has temperature fifth. */
const DIMENSION: Partial<Record<UnitKind, number[]>> = {
  mass: [1, 0, 0, 0, 0, 0, 0],
  length: [0, 1, 0, 0, 0, 0, 0],
  time: [0, 0, 1, 0, 0, 0, 0],
  temperature: [0, 0, 0, 1, 0, 0, 0],
};

const inBaseUnits = (sign: string, value: number): number => {
  const { times, over = '1', plus = '0' } = unitOfSign(sign)!;
  return ((value + Number(plus)) * Number(times)) / Number(over);
};

describe("the engine's units and the table of amounts", () => {
  it.each(Object.entries(REGISTRY_FOR_SIGN))('%s is %s in the registry', (sign, symbol) => {
    expect(registry.getUnit(symbol).dimension).toEqual(DIMENSION[unitOfSign(sign)!.kind]);
    for (const value of [0, 1, 451]) {
      expect(registry.toSI(value, symbol)).toBeCloseTo(inBaseUnits(sign, value), 9);
    }
  });

  it('pairs every mass, length, time and temperature the registry has', () => {
    const kinds = Object.values(DIMENSION).map(String);
    const paired = Object.values(REGISTRY_FOR_SIGN).sort();
    expect(
      registry
        .listUnits()
        .filter((symbol) => kinds.includes(String(registry.getUnit(symbol).dimension)))
        .sort()
    ).toEqual(paired);
  });

  it('has a sign the registry lacks only where that is known', () => {
    expect(
      UNIT_SIGNS.map(({ sign }) => sign).filter((sign) => !(sign in REGISTRY_FOR_SIGN))
    ).toEqual(['mg', 'lb', 'oz', 'yd', 'mi', 'ms', 'd', 'L', 'mL']);
  });

  it.each([
    ['°C', quantities.celsiusToKelvin],
    ['°F', quantities.fahrenheitToKelvin],
    ['mm', quantities.millimetersToMeters],
    ['in', quantities.inchesToMeters],
    ['ft', quantities.feetToMeters],
  ])('%s is the same in the typed quantities', (sign, convert) => {
    for (const value of [0, 1, 451]) {
      expect(convert(value)).toBeCloseTo(inBaseUnits(sign, value), 9);
    }
  });

  it('reads a temperature as the registry converts it', () => {
    expect(readAmountFor('temperature', '451 °F')).toMatchObject({
      value: expect.closeTo(registry.convert(451, 'F', 'C'), 9),
    });
  });
});
