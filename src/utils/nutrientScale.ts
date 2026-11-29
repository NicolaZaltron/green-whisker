import type { Nutrient } from '../types/catalog';

// Display units for each nutrient (values are stored per 100 g or per portion)
export type NutrientUnit = 'kcal' | 'g' | 'mg' | 'µg';

export const NUTRIENT_UNITS: Record<Nutrient, NutrientUnit> = {
  proteine: 'g',
  calcio: 'mg',
  potassio: 'mg',
  zinco: 'mg',
  omega3: 'g',
  iodio: 'µg',
  vitamina_b2: 'mg',
  vitamina_c: 'mg',
  ferro: 'mg',
  fibre: 'g',
  kcal: 'kcal',
  carboidrati: 'g',
  grassi: 'g',
  grassi_saturi: 'g',
  zuccheri: 'g',
  sale: 'g',
};

/** Scale nutrients stored per 100 g to the given amount in grams. */
export function scaleNutrients(
  n: Partial<Record<Nutrient, number>>,
  grams: number,
): Partial<Record<Nutrient, number>> {
  const out: Partial<Record<Nutrient, number>> = {};
  if (!Number.isFinite(grams) || grams <= 0) return out;
  for (const key of Object.keys(n) as Nutrient[]) {
    const value = n[key];
    if (value === undefined) continue;
    out[key] = (value * grams) / 100;
  }
  return out;
}

export interface NutrientRow {
  key: Nutrient;
  value: number | undefined;
  unit: NutrientUnit;
}

/** One row per nutrient, in NUTRIENTS order, scaled to the given grams. */
export function nutrientRows(n: Partial<Record<Nutrient, number>>, grams: number): NutrientRow[] {
  const scaled = scaleNutrients(n, grams);
  return (Object.keys(NUTRIENT_UNITS) as Nutrient[]).map((key) => ({
    key,
    value: scaled[key],
    unit: NUTRIENT_UNITS[key],
  }));
}

export function formatNutrientValue(v: number, unit: NutrientUnit, locale: string): string {
  let shown = v;
  let maximumFractionDigits: number;
  if (unit === 'kcal') {
    maximumFractionDigits = 0;
  } else if (v > 0 && Math.abs(v) < 0.01) {
    // very small positive values: keep one significant digit
    shown = Number(v.toPrecision(1));
    maximumFractionDigits = 20;
  } else if (Math.abs(v) < 10) {
    maximumFractionDigits = 2;
  } else {
    maximumFractionDigits = Number.isInteger(v) ? 0 : 1;
  }
  const formatted = shown.toLocaleString(locale, { maximumFractionDigits, minimumFractionDigits: 0 });
  return `${formatted} ${unit}`;
}

/** Parse a grams input (accepts a decimal comma). Returns null if empty or not a positive number. */
export function parseGrams(text: string): number | null {
  const normalized = text.replace(/,/g, '.').trim();
  if (!normalized) return null;
  const grams = Number(normalized);
  return Number.isFinite(grams) && grams > 0 ? grams : null;
}
