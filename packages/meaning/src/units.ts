/**
 * The units a written amount can carry: one table, as data, imported everywhere.
 *
 * Every number here is exact by definition, and written as text so that it stays exact. A kind is a
 * name, not a row of seven exponents: the engine's registry orders those kg, m, s, K, A and core's
 * dimension checker orders them M, L, T, I, θ, so one row means two things. A name cannot be put in
 * the wrong order.
 */

export type UnitKind = 'mass' | 'length' | 'time' | 'temperature' | 'volume';

export interface UnitSign {
  readonly sign: string;
  readonly kind: UnitKind;
  /** In the base unit of its kind (kg, m, s, K, m³): `(number + plus) × times ÷ over`. */
  readonly times: string;
  readonly over?: string;
  readonly plus?: string;
  /** Other spellings that are read as this sign, for a keyboard without it. */
  readonly also?: readonly string[];
  /** What people write for it that is refused, with this sign as the hint. In any capitals. */
  readonly words: readonly string[];
}

export const UNIT_SIGNS: readonly UnitSign[] = [
  {
    sign: 'kg',
    kind: 'mass',
    times: '1',
    words: ['kilogram', 'kilograms', 'kilo', 'kilos', 'kgs'],
  },
  { sign: 'g', kind: 'mass', times: '0.001', words: ['gram', 'grams', 'gs'] },
  { sign: 'mg', kind: 'mass', times: '0.000001', words: ['milligram', 'milligrams'] },
  { sign: 'lb', kind: 'mass', times: '0.45359237', words: ['pound', 'pounds', 'lbs'] },
  { sign: 'oz', kind: 'mass', times: '0.028349523125', words: ['ounce', 'ounces', 'ozs'] },

  { sign: 'm', kind: 'length', times: '1', words: ['metre', 'metres', 'meter', 'meters'] },
  {
    sign: 'cm',
    kind: 'length',
    times: '0.01',
    words: ['centimetre', 'centimetres', 'centimeter', 'centimeters'],
  },
  {
    sign: 'mm',
    kind: 'length',
    times: '0.001',
    words: ['millimetre', 'millimetres', 'millimeter', 'millimeters'],
  },
  {
    sign: 'km',
    kind: 'length',
    times: '1000',
    words: ['kilometre', 'kilometres', 'kilometer', 'kilometers'],
  },
  { sign: 'in', kind: 'length', times: '0.0254', words: ['inch', 'inches'] },
  { sign: 'ft', kind: 'length', times: '0.3048', words: ['foot', 'feet'] },
  { sign: 'yd', kind: 'length', times: '0.9144', words: ['yard', 'yards', 'yds'] },
  { sign: 'mi', kind: 'length', times: '1609.344', words: ['mile', 'miles'] },

  { sign: 's', kind: 'time', times: '1', words: ['second', 'seconds', 'sec', 'secs'] },
  { sign: 'ms', kind: 'time', times: '0.001', words: ['millisecond', 'milliseconds'] },
  { sign: 'min', kind: 'time', times: '60', words: ['minute', 'minutes', 'mins'] },
  { sign: 'h', kind: 'time', times: '3600', words: ['hour', 'hours', 'hr', 'hrs'] },
  { sign: 'd', kind: 'time', times: '86400', words: ['day', 'days'] },

  { sign: 'K', kind: 'temperature', times: '1', words: ['kelvin', 'kelvins', '°K'] },
  {
    sign: '°C',
    kind: 'temperature',
    times: '1',
    plus: '273.15',
    also: ['degC'],
    words: ['celsius', 'centigrade', 'C', 'ºC', '℃'],
  },
  {
    sign: '°F',
    kind: 'temperature',
    times: '5',
    over: '9',
    plus: '459.67',
    also: ['degF'],
    words: ['fahrenheit', 'F', 'ºF', '℉'],
  },

  {
    sign: 'L',
    kind: 'volume',
    times: '0.001',
    words: ['litre', 'litres', 'liter', 'liters'],
  },
  {
    sign: 'mL',
    kind: 'volume',
    times: '0.000001',
    words: ['millilitre', 'millilitres', 'milliliter', 'milliliters'],
  },
];

const BY_SIGN = new Map(
  UNIT_SIGNS.flatMap((unit) => [unit.sign, ...(unit.also ?? [])].map((s) => [s, unit] as const))
);

/** Words first, so that a bare `C` is a hint for `°C`, then the signs in other capitals. */
const BY_WORD = new Map<string, UnitSign>();
for (const unit of UNIT_SIGNS) for (const word of unit.words) BY_WORD.set(word.toLowerCase(), unit);
for (const [sign, unit] of BY_SIGN)
  if (!BY_WORD.has(sign.toLowerCase())) BY_WORD.set(sign.toLowerCase(), unit);

/** The unit a sign stands for. Capitals count: `KG` is not a sign. */
export function unitOfSign(sign: string): UnitSign | undefined {
  return BY_SIGN.get(sign);
}

/** The sign to write in place of a word that is not one: `lb` for `pounds`, `kg` for `KG`. */
export function signForWord(word: string): string | undefined {
  return BY_SIGN.has(word) ? undefined : BY_WORD.get(word.toLowerCase())?.sign;
}
