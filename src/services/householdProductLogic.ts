import type { Ingredient } from '../types/catalog';
import type { HouseholdProduct, HouseholdProductSuggestion } from '../types/householdProduct';
import { normalizeIngredientName } from '../utils/catalogNameMatch';
import { normalizeUnit } from '../utils/unitConversion';

const NON_FOOD_DEPARTMENTS = new Set([
  'CAT_SHOPPING_CASA_PULIZIA',
  'CAT_SHOPPING_IGIENE_PERSONA',
  'CAT_SHOPPING_CUCINA_ACCESSORI',
  'CAT_SHOPPING_ANIMALI',
]);

export function isHouseholdFoodCategory(category: string): boolean {
  return !NON_FOOD_DEPARTMENTS.has(category);
}

export interface HouseholdProductIdentity {
  id: string;
  product_key: string;
  ingredient_id: string | null;
  name: string;
}

export function buildIngredientNameIndex(ingredients: Ingredient[]): Map<string, Ingredient> {
  const index = new Map<string, Ingredient>();
  for (const ingredient of ingredients) {
    for (const name of [ingredient.name, ...ingredient.aliases]) {
      const key = normalizeIngredientName(name);
      if (key && !index.has(key)) index.set(key, ingredient);
    }
  }
  return index;
}

export function identifyHouseholdProduct(
  rawName: string,
  index: Map<string, Ingredient>,
): HouseholdProductIdentity | null {
  const name = rawName.trim().replace(/\s+/g, ' ');
  const normalized = normalizeIngredientName(name);
  if (!name || !normalized) return null;
  const ingredient = index.get(normalized);
  const canonicalName = ingredient?.name ?? name;
  const productKey = ingredient
    ? `ingredient:${ingredient.id}`
    : `custom:${normalized}`;
  return {
    id: `hp-${encodeURIComponent(productKey)}`,
    product_key: productKey,
    ingredient_id: ingredient?.id ?? null,
    name: canonicalName,
  };
}

export function getPurchaseDefaults(ingredient: Ingredient | null | undefined): { amount: number | null; unit: string } {
  return {
    amount: ingredient?.purchase_amount ?? null,
    unit: ingredient?.purchase_unit ?? '',
  };
}

/** Quantity used by quick-add actions in the shopping list and pantry. */
export function getHouseholdProductShoppingQuantity(
  product: Pick<HouseholdProductSuggestion, 'purchase_amount' | 'purchase_unit' | 'threshold_amount' | 'threshold_unit'>,
): { amount: number | null; unit: string } {
  if (product.purchase_amount !== null) {
    return { amount: product.purchase_amount, unit: product.purchase_unit };
  }
  return {
    amount: product.threshold_amount,
    unit: product.threshold_amount === null ? '' : product.threshold_unit,
  };
}

/** Builds the same shopping row from household-product actions across the shopping and pantry views. */
export function toHouseholdShoppingItem(
  product: Pick<HouseholdProduct, 'name' | 'category'>,
  amount: number | null,
  unit: string,
) {
  const cleanUnit = amount === null ? '' : unit.trim();
  const ingredientText = amount === null
    ? product.name
    : [String(amount), cleanUnit, product.name].filter(Boolean).join(' ');
  return {
    ingredientText,
    name: product.name,
    amount,
    unit: cleanUnit,
    category: product.category,
  };
}

function toComparable(amount: number, unit: string): { amount: number; family: string } | null {
  const normalized = normalizeUnit(unit);
  const weights: Record<string, number> = { g: 1, kg: 1000 };
  const volumes: Record<string, number> = { ml: 1, l: 1000 };
  if (normalized in weights) return { amount: amount * weights[normalized], family: 'weight' };
  if (normalized in volumes) return { amount: amount * volumes[normalized], family: 'volume' };
  if (!normalized) return { amount, family: 'unitless' };
  return { amount, family: `count:${normalized}` };
}

/** Only compares units that are safely interchangeable; it does not infer density. */
export function isBelowReorderThreshold(
  product: Pick<HouseholdProduct, 'in_pantry' | 'quantity' | 'unit' | 'threshold_amount' | 'threshold_unit'>,
  purchaseAmount: number | null,
  purchaseUnit: string,
): boolean {
  if (!product.in_pantry || product.quantity === null) return false;
  const threshold = product.threshold_amount ?? purchaseAmount;
  const thresholdUnit = product.threshold_unit || purchaseUnit;
  if (threshold === null || threshold <= 0) return false;
  const stockValue = toComparable(product.quantity, product.unit);
  const thresholdValue = toComparable(threshold, thresholdUnit);
  if (!stockValue || !thresholdValue || stockValue.family !== thresholdValue.family) return false;
  return stockValue.amount < thresholdValue.amount;
}

/** Adds a newly bought amount only when both stock quantities have known compatible units. */
export function mergeStockQuantity(
  current: { quantity: number | null; unit: string },
  bought: { quantity: number | null; unit: string },
): { quantity: number | null; unit: string } {
  if (current.quantity === null || bought.quantity === null) return { quantity: null, unit: '' };
  const currentUnit = normalizeUnit(current.unit);
  const boughtUnit = normalizeUnit(bought.unit);
  const comparableCurrent = toComparable(current.quantity, currentUnit);
  const comparableBought = toComparable(bought.quantity, boughtUnit);
  if (!comparableCurrent || !comparableBought || comparableCurrent.family !== comparableBought.family) {
    return { quantity: null, unit: '' };
  }

  const outputUnit = currentUnit || boughtUnit;
  const factors: Record<string, number> = { g: 1, kg: 1000, ml: 1, l: 1000 };
  const factor = factors[outputUnit] ?? 1;
  return {
    quantity: (comparableCurrent.amount + comparableBought.amount) / factor,
    unit: outputUnit,
  };
}
