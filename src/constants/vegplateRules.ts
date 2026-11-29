export type VegplateRuleId = 'protein' | 'vegetables' | 'fruit' | 'grains' | 'nuts' | 'fats' | 'calcium' | 'b12';

export interface VegplateRule {
  id: VegplateRuleId;
  icon: string;
  items: number;
  supplement?: boolean;
}

// The order follows the VegPlate method; texts live in i18n under nutrition.rules.<id>.
export const VEGPLATE_RULES: readonly VegplateRule[] = [
  { id: 'protein', icon: 'barbell-outline', items: 4 },
  { id: 'vegetables', icon: 'leaf-outline', items: 3 },
  { id: 'fruit', icon: 'nutrition-outline', items: 4 },
  { id: 'grains', icon: 'restaurant-outline', items: 2 },
  { id: 'nuts', icon: 'ellipse-outline', items: 2 },
  // TODO(notifiche): promemoria integratori (omega-3, B12)
  { id: 'fats', icon: 'water-outline', items: 4, supplement: true },
  { id: 'calcium', icon: 'cube-outline', items: 2 },
  // TODO(notifiche): promemoria integratori (omega-3, B12)
  { id: 'b12', icon: 'medkit-outline', items: 2, supplement: true },
];

export const VEGPLATE_SOURCE_URL = 'https://www.vegplate.info/servings.html';
