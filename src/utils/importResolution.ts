// Import resolution: which ingredient rows of an imported recipe book have no match in the database,
// and how the user decided to resolve them. Pure functions, without database or React.
import { matchCatalogName, normalizeIngredientName } from './catalogNameMatch';
import { formatAmount, ingredientItemFromText, parseQuantity } from './servingsScaler';
import type { IngredientItem } from '../types/recipe';

export interface ImportLinkEntry {
  recipeId: string;
  recipeTitle: string;
  items: IngredientItem[];
}

export interface KnownIngredient {
  id: string;
  name: string;
  aliases?: readonly string[];
  /** Aliases already normalized and stored as keys by the database. */
  aliasesNormalized?: boolean;
}

// Unknown ingredient name, grouped: the user decides once for all the recipes that use it
export interface UnresolvedIngredient {
  key: string;
  name: string;
  recipeTitles: string[];
}

// rename: the recipe row takes the name of the chosen ingredient (the caller applies it)
export type ImportChoice = { kind: 'existing'; ingredientId: string; rename?: boolean } | { kind: 'new' };

export function rowName(item: IngredientItem): string {
  return (item.ingredient || item.text || '').trim();
}

/** Id of the ingredient the row points to: by its own id, otherwise by name or alias. Null if unknown. */
export function resolveRowId(
  item: IngredientItem,
  knownIds: ReadonlySet<string>,
  names: readonly KnownIngredient[],
): string | null {
  if (item.ingredient_id && knownIds.has(item.ingredient_id)) return item.ingredient_id;
  return matchCatalogName(rowName(item), names).id ?? null;
}

/** Same as resolveRowId, then the choices made by the user for the unknown names (keyed by normalized name). */
export function resolveRowIdWithChoices(
  item: IngredientItem,
  knownIds: ReadonlySet<string>,
  names: readonly KnownIngredient[],
  choiceIds: ReadonlyMap<string, string>,
): string | null {
  return resolveRowId(item, knownIds, names) ?? choiceIds.get(normalizeIngredientName(rowName(item))) ?? null;
}

/** Groups the rows that have no match. Rows without a name are ignored. */
export function findUnresolvedIngredients(
  entries: readonly ImportLinkEntry[],
  known: readonly KnownIngredient[],
): UnresolvedIngredient[] {
  const knownIds = new Set(known.map(k => k.id));
  const groups = new Map<string, UnresolvedIngredient>();
  for (const entry of entries) {
    for (const item of entry.items) {
      if (resolveRowId(item, knownIds, known)) continue;
      const name = rowName(item);
      const key = normalizeIngredientName(name);
      if (!key) continue;
      const group = groups.get(key) ?? { key, name, recipeTitles: [] };
      if (!group.recipeTitles.includes(entry.recipeTitle)) group.recipeTitles.push(entry.recipeTitle);
      groups.set(key, group);
    }
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'it', { sensitivity: 'base' }));
}

function slug(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Id of an ingredient created by the user: user_<slug of the name>, with a numeric suffix on collision. */
export function userIngredientId(name: string, taken: Set<string>): string {
  const base = `user_${slug(name) || 'ingrediente'}`;
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
  taken.add(id);
  return id;
}

/** Editable ingredient row of the import review form. amount is the raw text typed by the user. */
export interface IngredientDraftRow {
  id: string;
  name: string;
  amount: string;
  unit: string;
  section: string;
}

let draftCounter = 0;

/** Empty row with a stable id, for the "add ingredient" button. */
export function newDraftRow(section = 'Principale'): IngredientDraftRow {
  draftCounter += 1;
  return { id: `ing_${draftCounter}`, name: '', amount: '', unit: '', section };
}

/** Form rows from the recipe: detailed_ingredients if present, otherwise parsed from the ingredient texts. */
export function draftRowsFromRecipe(recipe: {
  detailed_ingredients?: IngredientItem[];
  ingredients?: string[];
}): IngredientDraftRow[] {
  const items = recipe.detailed_ingredients?.length
    ? recipe.detailed_ingredients
    : (recipe.ingredients ?? []).map(line => ingredientItemFromText(line.trim().replace(/^[-*•]\s*|^\d+[.)]\s+/, '')));
  return items.map(item => ({
    ...newDraftRow(item.section || 'Principale'),
    name: rowName(item),
    amount: item.amount === null || item.amount === undefined ? '' : String(item.amount),
    unit: item.unit ?? '',
  }));
}

/** Structured ingredient of a row (quantity, unit, name). Null if the name is empty. */
export const QB_UNIT = 'q.b.';

export function isQbUnit(unit: string | undefined | null): boolean {
  return /^q\.?\s*b\.?$/i.test((unit || '').trim());
}

export function ingredientItemFromDraft(row: IngredientDraftRow): IngredientItem | null {
  const name = row.name.trim();
  if (!name) return null;
  // "q.b." (quanto basta) is a unit without a quantity: the text is "q.b. name"
  if (isQbUnit(row.unit)) {
    return { section: row.section || 'Principale', text: `${QB_UNIT} ${name}`, amount: null, unit: QB_UNIT, ingredient: name };
  }
  const parsed = row.amount.trim() ? parseQuantity(row.amount.trim()) : NaN;
  const amount = Number.isFinite(parsed) ? parsed : null;
  const unit = amount === null ? '' : row.unit.trim();
  const text = amount === null ? name : [formatAmount(amount), unit, name].filter(Boolean).join(' ');
  return { section: row.section || 'Principale', text, amount, unit, ingredient: name };
}

/** detailed_ingredients from the rows: rows without a name are dropped. */
export function draftRowsToItems(rows: readonly IngredientDraftRow[]): IngredientItem[] {
  return rows.flatMap(row => ingredientItemFromDraft(row) ?? []);
}

export interface IngredientRowStatus {
  id: string;
  name: string;
  key: string;
  matched: boolean;
}

/** Database match of every row, by id. Rows without a name get an empty key and are not matched. */
export function ingredientRowStatuses(rows: readonly IngredientDraftRow[], known: readonly KnownIngredient[]): IngredientRowStatus[] {
  const knownIds = new Set(known.map(k => k.id));
  return rows.map(row => {
    const name = row.name.trim();
    const item: IngredientItem = { section: row.section, text: name, amount: null, unit: '', ingredient: name };
    return { id: row.id, name, key: normalizeIngredientName(name), matched: !!name && resolveRowId(item, knownIds, known) !== null };
  });
}

/** Renames every row whose normalized name is key. Other rows stay untouched. */
export function renameDraftRows(rows: readonly IngredientDraftRow[], key: string, newName: string): IngredientDraftRow[] {
  return rows.map(row => (normalizeIngredientName(row.name) === key ? { ...row, name: newName } : row));
}

/** Recipe lines with the rename choices applied: rows whose normalized name has a rename choice take the database name. */
export function applyRenameChoices(
  items: readonly IngredientItem[],
  choices: ReadonlyMap<string, ImportChoice>,
  known: readonly KnownIngredient[],
): IngredientItem[] {
  return items.map(item => {
    const choice = choices.get(normalizeIngredientName(rowName(item)));
    if (choice?.kind !== 'existing' || !choice.rename) return item;
    const name = known.find(k => k.id === choice.ingredientId)?.name;
    if (!name) return item;
    const amount = item.amount ?? null;
    const text = amount === null ? name : [formatAmount(amount), item.unit ?? '', name].filter(Boolean).join(' ');
    return { ...item, text, ingredient: name };
  });
}
