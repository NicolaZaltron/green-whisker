import type { MealPlanEntry } from '../types/recipe';
import { unitLabel } from '../constants/simpleTags';

/** Amount typed by the user (decimal comma accepted). Null when empty or not a number: the amount is optional. */
export function parseAmountInput(input: string): number | null {
  const parsed = parseFloat(input.replace(',', '.'));
  return input.trim() === '' || Number.isNaN(parsed) ? null : parsed;
}

/** Number of units typed by the user: a whole number from 1 up, 1 when missing or invalid. */
export function parseCountInput(input: string): number {
  const parsed = Math.floor(Number(input.replace(',', '.')));
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

/** Quantity of a planned entry, as shown next to its name: units, amount and unit, or servings. Empty when none. */
export function plannedQuantityText(
  entry: MealPlanEntry,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  if (entry.kind === 'ready') return `${entry.count ?? 1} ×`;
  if (entry.kind === 'recipe') return t('common.servings', { count: entry.servings });
  if (entry.kind === 'ingredient' && entry.amount != null) {
    return `${entry.amount} ${unitLabel(entry.unit ?? '', t, entry.amount)}`.trim();
  }
  return '';
}
