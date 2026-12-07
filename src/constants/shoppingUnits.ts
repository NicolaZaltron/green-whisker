// Units selectable in the shopping list: the user does not type free units
export const SHOPPING_UNITS = [
  'g', 'kg', 'ml', 'l',
  'cucchiaio', 'cucchiaino', 'pizzico', 'bicchiere',
  'pezzo', 'spicchio', 'fetta', 'foglia', 'rametto', 'mazzetto', 'ciuffo', 'costa', 'cubetto',
  'panetto', 'rotolo', 'bustina', 'confezione', 'vasetto', 'barattolo', 'bottiglia', 'goccia',
] as const;

const PRIORITY_UNITS = ['g', 'kg', 'ml', 'l'] as const;

/**
 * Sort translated unit dropdown options in the shared order:
 * no unit, optional q.b., metric units, then localized alphabetical order.
 */
export function sortUnitOptions<T extends { value: string; label: string }>(
  options: readonly T[],
  locale: string,
): T[] {
  const priority = (value: string): number => {
    if (value === '') return 0;
    if (value === 'q.b.') return 1;
    const metricIndex = PRIORITY_UNITS.indexOf(value as (typeof PRIORITY_UNITS)[number]);
    return metricIndex >= 0 ? metricIndex + 2 : PRIORITY_UNITS.length + 2;
  };
  const collator = new Intl.Collator(locale || 'it', { sensitivity: 'base' });

  return [...options].sort((a, b) => {
    const priorityDifference = priority(a.value) - priority(b.value);
    if (priorityDifference !== 0) return priorityDifference;
    return collator.compare(a.label, b.label) || collator.compare(a.value, b.value);
  });
}

// Valid unit or empty string (no unit) for values coming from ingredients or recipes
export function toSelectableUnit(unit: string | null | undefined): string {
  const value = (unit ?? '').trim().toLowerCase();
  return (SHOPPING_UNITS as readonly string[]).includes(value) ? value : '';
}
