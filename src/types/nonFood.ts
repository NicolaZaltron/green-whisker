export const NON_FOOD_DEPARTMENTS = [
  'CAT_SHOPPING_CASA_PULIZIA',
  'CAT_SHOPPING_IGIENE_PERSONA',
  'CAT_SHOPPING_CUCINA_ACCESSORI',
  'CAT_SHOPPING_ANIMALI',
  'CAT_SHOPPING_VARIE',
] as const;

export type NonFoodDepartment = typeof NON_FOOD_DEPARTMENTS[number];

export interface NonFoodProduct {
  id: string;
  name: string;
  department: NonFoodDepartment;
  default_amount: number | null;
  default_unit: string;
  aliases: string[];
  notes?: string;
}
