export interface HouseholdProduct {
  id: string;
  product_key: string;
  ingredient_id: string | null;
  name: string;
  category: string;
  in_pantry: boolean;
  quantity: number | null;
  unit: string;
  threshold_amount: number | null;
  threshold_unit: string;
  shopping_add_count: number;
  pantry_add_count: number;
  last_shopping_added_at: number | null;
  last_pantry_added_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface HouseholdProductSuggestion extends HouseholdProduct {
  purchase_amount: number | null;
  purchase_unit: string;
}
