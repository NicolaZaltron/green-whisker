// Size of the recipe cards in the home: the picture area shrinks, and the small card has no picture at all
export const RECIPE_CARD_SIZES = ['small', 'medium', 'large'] as const;
export type RecipeCardSize = (typeof RECIPE_CARD_SIZES)[number];

export const DEFAULT_RECIPE_CARD_SIZE: RecipeCardSize = 'large';

// Height of the picture area in pixels. Small has no picture: it is the compact card of the bundled recipes
export const RECIPE_CARD_IMAGE_HEIGHT: Record<RecipeCardSize, number> = {
  small: 0,
  medium: 120,
  large: 160,
};

// Stored value to setting: anything unknown falls back to the default
export function parseRecipeCardSize(raw: string | null): RecipeCardSize {
  return (RECIPE_CARD_SIZES as readonly string[]).includes(raw ?? '') ? (raw as RecipeCardSize) : DEFAULT_RECIPE_CARD_SIZE;
}
