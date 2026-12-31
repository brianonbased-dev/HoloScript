import { UNIT_SIGNS, readAmount, unitOfSign, type UnitKind } from '@holoscript/meaning';
import { describe, expect, it } from 'vitest';
import {
  createHl7FhirAccountingAdapter,
  type Hl7FhirDoseLedger,
} from '../../../traits/ResourceAccountingTrait';
import { UNIT_REGISTRY, dimToString, parseUnit } from '../DimensionalTypeSystem';

/**
 * Until core takes its units from the one table in @holoscript/meaning, this keeps them the same.
 * The checker's order is M, L, T, I, θ, N, J. The engine's registry has temperature fourth.
 */
const DIMENSION: Partial<Record<UnitKind, string>> = {
  mass: 'M',
  length: 'L',
  time: 'T',
  temperature: 'θ',
};

describe("core's units and the table of amounts", () => {
  it.each(['kg', 'm', 's', 'K'])('%s is of the same kind in the dimension checker', (sign) => {
    expect(dimToString(parseUnit(sign)!)).toBe(DIMENSION[unitOfSign(sign)!.kind]);
  });

  it('pairs every mass, length, time and temperature the checker has', () => {
    const kinds = Object.values(DIMENSION);
    expect(
      Object.keys(UNIT_REGISTRY).filter((unit) => kinds.includes(dimToString(UNIT_REGISTRY[unit])))
    ).toEqual(['kg', 'm', 's', 'k']);
    // The checker folds capitals. No other sign of the table may be taken for one of its units.
    expect(UNIT_SIGNS.map(({ sign }) => sign).filter((sign) => parseUnit(sign))).toEqual([
      'kg',
      'm',
      's',
      'K',
    ]);
  });

  it.each(['mg', 'g'] as const)('a dose in %s is as much in the ledgers', (unit) => {
    const ledger: Hl7FhirDoseLedger = {
      patientId: 'p',
      medicationAdministration: {
        resourceType: 'MedicationAdministration',
        id: 'm',
        dosage: { dose: { value: '2.5', unit } },
      },
    };
    const { quantity } = createHl7FhirAccountingAdapter(ledger).read({
      claimId: 'c',
      action: 'dose',
      expectedQuantity: 0,
    });
    expect(Number(quantity)).toBeCloseTo(2.5 * Number(unitOfSign(unit)!.times) * 1e9, 6);
  });

  it('leaves the other ledger units out: money, energy, packages and micrograms are no amounts yet', () => {
    for (const unit of ['wei', 'micro_wh', 'unit', 'microgram', 'ug', 'mcg'])
      expect(readAmount(`5 ${unit}`)).toMatchObject({ amount: { written: '5' } });
  });
});
