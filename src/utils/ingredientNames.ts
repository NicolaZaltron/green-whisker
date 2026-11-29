import type { Ingredient } from '../types/catalog';

/**
 * Returns the display name for an ingredient, using the i18n translations.
 * If the ingredient has an id, looks up the translation; otherwise falls back to the Italian name.
 *
 * @param ingredient - The ingredient to display
 * @param t - Translation function from react-i18next
 * @param count - Optional counter for the plural (1 = singular, others = plural)
 * @returns The name displayed in the current language
 */
export function ingredientDisplayName(
  ingredient: Ingredient,
  t: (key: string, options?: Record<string, unknown>) => string,
  count?: number,
): string {
  const id = ingredient.id;
  if (!id) return ingredient.name;

  const suffix = count !== undefined && count > 1 ? '_other' : '_one';
  const i18nKey = `ingredients.names.${id}${suffix}`;

  try {
    const translated = t(i18nKey, {
      count,
      defaultValue: ingredient.name,
    });
    return translated;
  } catch {
    return ingredient.name;
  }
}

/**
 * Returns the display name for an ingredient, using the i18n translations.
 * Plural version (for lists or contexts where the number is not specified).
 *
 * @param ingredient - The ingredient to display
 * @param t - Translation function from react-i18next
 * @returns The plural name displayed in the current language
 */
export function ingredientDisplayNamePlural(
  ingredient: Ingredient,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  return ingredientDisplayName(ingredient, t, 2);
}

/**
 * Plural display name of a catalogued ingredient for a scaled amount, or null when the name stays as is.
 * Plural only if: no unit, amount > 1 (1, 1/4, 1/2, 3/4 stay singular), and a distinct `_other` translation exists.
 *
 * TODO: plural by context: 1 zucchina / 2 zucchine, but 100g zucchine (unit: singular) and 2 confezioni zucca;
 * the default (singular or plural) per ingredient should become a property of the ingredient.
 */
export function pluralIngredientName(
  ingredientId: string | undefined,
  amount: number | null | undefined,
  unit: string | undefined,
  t: (key: string, options?: Record<string, unknown>) => string,
): string | null {
  if (!ingredientId || amount == null || !(amount > 1)) return null;
  const unitText = (unit || '').trim();
  if (unitText) return null;

  const lookup = (suffix: string): string | null => {
    const key = `ingredients.names.${ingredientId}${suffix}`;
    const value = t(key, { defaultValue: '' });
    return value && value !== key ? value : null;
  };
  const plural = lookup('_other');
  if (!plural || plural === lookup('_one')) return null;
  return plural.charAt(0).toUpperCase() + plural.slice(1);
}
