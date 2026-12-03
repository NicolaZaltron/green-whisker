import { getDatabase, isWebMode, runQueuedTransaction } from './connection';
import { WEB_STORAGE_KEYS, getWebData, setWebData } from './webStorage';
import type { NonFoodDepartment, NonFoodProduct } from '../types/nonFood';

interface NonFoodRow {
  id: string;
  name: string;
  department: string;
  default_amount: number | null;
  default_unit: string;
  aliases_json: string;
  notes: string | null;
}

function rowToProduct(row: NonFoodRow): NonFoodProduct {
  return {
    id: row.id,
    name: row.name,
    department: row.department as NonFoodDepartment,
    default_amount: row.default_amount,
    default_unit: row.default_unit ?? '',
    aliases: JSON.parse(row.aliases_json || '[]') as string[],
    ...(row.notes ? { notes: row.notes } : {}),
  };
}

export async function upsertNonFoodProducts(items: NonFoodProduct[]): Promise<number> {
  if (items.length === 0) return 0;

  if (isWebMode()) {
    const existing = getWebData<NonFoodProduct[]>(WEB_STORAGE_KEYS.NON_FOOD, []);
    const byId = new Map(existing.map((p) => [p.id, p]));
    for (const item of items) {
      byId.set(item.id, item);
    }
    setWebData(WEB_STORAGE_KEYS.NON_FOOD, Array.from(byId.values()));
    return items.length;
  }

  const db = getDatabase();
  await runQueuedTransaction(db, async () => {
    for (const item of items) {
      await db.runAsync(
        `INSERT INTO non_food_product (id, name, department, default_amount, default_unit, aliases_json, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           department = excluded.department,
           default_amount = excluded.default_amount,
           default_unit = excluded.default_unit,
           aliases_json = excluded.aliases_json,
           notes = excluded.notes`,
        [
          item.id,
          item.name,
          item.department,
          item.default_amount,
          item.default_unit,
          JSON.stringify(item.aliases ?? []),
          item.notes ?? null,
        ],
      );
    }
  });
  return items.length;
}

export async function getAllNonFoodProducts(): Promise<NonFoodProduct[]> {
  if (isWebMode()) {
    return getWebData<NonFoodProduct[]>(WEB_STORAGE_KEYS.NON_FOOD, []);
  }
  const rows: NonFoodRow[] = await getDatabase().getAllAsync(
    'SELECT id, name, department, default_amount, default_unit, aliases_json, notes FROM non_food_product ORDER BY name COLLATE NOCASE ASC',
  );
  return rows.map(rowToProduct);
}
