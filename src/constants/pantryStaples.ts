/** Seed ingredient IDs assumed present when the Smart Pantry staples option is enabled. */
export const DEFAULT_STAPLE_INGREDIENT_IDS = [
  'water',
  'salt', 'fine_salt', 'coarse_salt',
  'pepper', 'black_pepper',
  'extra_virgin_olive_oil', 'olive_oil', 'oil', 'seed_oil', 'sunflower_oil',
  'vinegar', 'apple_cider_vinegar', 'white_wine_vinegar', 'red_wine_vinegar', 'balsamic_vinegar',
  'garlic_powder', 'dried_onion',
  'oregano', 'rosemary', 'thyme', 'bay_leaf', 'sage', 'mixed_herbs', 'dried_herbs',
  'paprika', 'sweet_paprika', 'smoked_paprika', 'chili_powder', 'chili_flakes',
  'ground_cumin', 'turmeric', 'curry', 'ground_ginger', 'nutmeg', 'cinnamon',
] as const;

/** Plausible pantry seasonings that are intentionally off by default. */
export const OPTIONAL_STAPLE_INGREDIENT_IDS = [
  'garlic', 'onion', 'basil', 'parsley', 'fresh_sage',
  'soy_sauce', 'tamari', 'mustard', 'tahini', 'miso',
  'vegetable_broth', 'vegetable_stock_cube', 'nutritional_yeast',
  'lemon_juice', 'lime_juice', 'fresh_ginger', 'fresh_chili',
  'tomato_passata', 'tomato_paste', 'tomato_sauce', 'tomato_pulp',
  'sesame_oil', 'coconut_oil', 'rice_oil', 'peanut_oil',
  'saffron', 'cloves', 'cardamom_seeds', 'fennel_seeds', 'garam_masala',
  'herbes_de_provence', 'rice_vinegar', 'ketchup', 'hot_sauce', 'tamarind_sauce',
] as const;

export const ALL_STAPLE_INGREDIENT_IDS = [
  ...DEFAULT_STAPLE_INGREDIENT_IDS,
  ...OPTIONAL_STAPLE_INGREDIENT_IDS,
] as const;
