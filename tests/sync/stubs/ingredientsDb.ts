// Test-only catalog source for household product operations.
const s = () => (globalThis as any).__stubs;
export const listIngredients = async () => s().listIngredients?.() ?? [];
