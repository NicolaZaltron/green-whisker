// Local state for the cloud sync (see docs/plan-sync-supabase.md). Nothing is created until the user
// enables sync (signs in and starts syncing). Enabling adds side tables and triggers and queues the
// existing rows; disabling removes them. The synced tables keep their columns, so SCHEMA_VERSION does
// not change and no data is dropped.
//
// Callers must run enableSync/disableSync inside runWrite (connection.ts): it is not queued here,
// because importing connection.ts from this file would create an import cycle through schema.ts.

// Entities that the sync layer pushes and pulls (see syncEntities.ts)
export const SYNCED_ENTITIES = ['household_product', 'shopping_item', 'meal_plan', 'ingredient', 'ready_meal', 'recipe', 'favorite', 'recipe_note'] as const;
export type SyncedEntity = (typeof SYNCED_ENTITIES)[number];

// Local tables whose changes are queued. entity: the synced entity the change belongs to; idCol: the column
// holding that entity id (child tables point to their parent). condition: SQL that is true when the row (ref =
// NEW or OLD) is a user row that is synced: seed rows never queue anything.
interface TriggerSpec {
  entity: SyncedEntity;
  table: string;
  idCol: string;
  condition?: (ref: string) => string;
}

const userIngredient = (ref: string) => `${ref}.source = 'user'`;
const ingredientOfRow = (ref: string) => `(SELECT source FROM ingredient WHERE id = ${ref}.ingredient_id) = 'user'`;
// Personal recipes: created with the AI, or variants of any recipe (origin ai_variant)
const aiRecipe = (ref: string) => `${ref}.origin IN ('ai', 'ai_variant')`;
const recipeOfRow = (ref: string) => `(SELECT origin FROM recipe WHERE id = ${ref}.recipe_id) IN ('ai', 'ai_variant')`;

export const SYNC_TRIGGERS: TriggerSpec[] = [
  { entity: 'household_product', table: 'household_product', idCol: 'id' },
  { entity: 'shopping_item', table: 'shopping_item', idCol: 'id' },
  { entity: 'meal_plan', table: 'meal_plan', idCol: 'id' },
  { entity: 'ingredient', table: 'ingredient', idCol: 'id', condition: userIngredient },
  { entity: 'ingredient', table: 'ingredient_nutrition', idCol: 'ingredient_id', condition: ingredientOfRow },
  { entity: 'ingredient', table: 'ingredient_alias', idCol: 'ingredient_id', condition: ingredientOfRow },
  { entity: 'ready_meal', table: 'ready_meal', idCol: 'id' },
  { entity: 'recipe', table: 'recipe', idCol: 'id', condition: aiRecipe },
  { entity: 'recipe', table: 'recipe_body', idCol: 'recipe_id', condition: recipeOfRow },
  { entity: 'recipe', table: 'recipe_ingredient', idCol: 'recipe_id', condition: recipeOfRow },
  // Favorites and notes are shared with the household, for every recipe (seed ones too)
  { entity: 'favorite', table: 'favorite', idCol: 'recipe_id' },
  { entity: 'recipe_note', table: 'recipe_note', idCol: 'recipe_id' },
];

// kv_store key: '1' while sync is enabled. A database rebuild clears kv_store and the side tables together.
export const SYNC_FLAG_KEY = 'sync_enabled';

// One row per local change to push. The sync layer reads it in seq order and deletes what it has sent.
// sync_state keeps, per local row, the updated_at last seen from the server (cursor and conflicts).
// sync_control has one row: applying = 1 while the pull writes remote changes (see runRemoteApply).
// sync_cursor: the newest server updated_at already applied, per entity.
// sync_remap: a user ingredient merged into a seed ingredient with the same name (seed wins): from_id -> to_id.
const SYNC_TABLES_DDL = `
  CREATE TABLE sync_outbox (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    entity TEXT NOT NULL CHECK (entity IN (${SYNCED_ENTITIES.map(e => `'${e}'`).join(', ')})),
    row_id TEXT NOT NULL,
    op TEXT NOT NULL CHECK (op IN ('upsert', 'delete')),
    queued_at INTEGER NOT NULL
  );
  CREATE TABLE sync_state (
    entity TEXT NOT NULL,
    row_id TEXT NOT NULL,
    server_updated_at TEXT,
    PRIMARY KEY (entity, row_id)
  );
  CREATE TABLE sync_control (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    applying INTEGER NOT NULL DEFAULT 0 CHECK (applying IN (0, 1))
  );
  INSERT INTO sync_control (id, applying) VALUES (1, 0);
  CREATE TABLE sync_cursor (
    entity TEXT PRIMARY KEY,
    updated_at TEXT NOT NULL
  );
  -- Remote rows that cannot be applied yet (a reference missing on this device): retried on every run
  CREATE TABLE sync_deferred (
    entity TEXT NOT NULL,
    row_id TEXT NOT NULL,
    payload TEXT NOT NULL,
    PRIMARY KEY (entity, row_id)
  );
  CREATE TABLE sync_remap (
    from_id TEXT PRIMARY KEY,
    to_id TEXT NOT NULL
  );
`;

const NOW_MS = `CAST(strftime('%s', 'now') AS INTEGER) * 1000`;

// Changes made by the pull are not queued again (they would bounce back to the server).
// COALESCE: if the control row were missing, the trigger must still queue local changes.
const NOT_APPLYING = `COALESCE((SELECT applying FROM sync_control WHERE id = 1), 0) = 0`;

function triggerDdl(spec: TriggerSpec): string {
  const { entity, table, idCol, condition } = spec;
  const when = (ref: string) => [NOT_APPLYING, condition?.(ref)].filter(Boolean).join(' AND ');
  return `
    CREATE TRIGGER IF NOT EXISTS sync_${table}_insert AFTER INSERT ON ${table} WHEN ${when('NEW')} BEGIN
      INSERT INTO sync_outbox (entity, row_id, op, queued_at)
      VALUES ('${entity}', NEW.${idCol}, 'upsert', ${NOW_MS});
    END;
    CREATE TRIGGER IF NOT EXISTS sync_${table}_update AFTER UPDATE ON ${table} WHEN ${when('NEW')} BEGIN
      INSERT INTO sync_outbox (entity, row_id, op, queued_at)
      VALUES ('${entity}', NEW.${idCol}, 'upsert', ${NOW_MS});
    END;
    CREATE TRIGGER IF NOT EXISTS sync_${table}_delete AFTER DELETE ON ${table} WHEN ${when('OLD')} BEGIN
      INSERT INTO sync_outbox (entity, row_id, op, queued_at)
      VALUES ('${entity}', OLD.${idCol}, 'delete', ${NOW_MS});
    END;
  `;
}

// Rows that exist before sync is enabled: queued once as upserts
const BACKFILL: { entity: SyncedEntity; sql: string }[] = [
  { entity: 'household_product', sql: 'SELECT id FROM household_product' },
  { entity: 'shopping_item', sql: 'SELECT id FROM shopping_item' },
  { entity: 'meal_plan', sql: 'SELECT id FROM meal_plan' },
  { entity: 'ingredient', sql: "SELECT id FROM ingredient WHERE source = 'user'" },
  { entity: 'ready_meal', sql: 'SELECT id FROM ready_meal' },
  { entity: 'recipe', sql: "SELECT id FROM recipe WHERE origin IN ('ai', 'ai_variant')" },
  { entity: 'favorite', sql: 'SELECT recipe_id AS id FROM favorite' },
  { entity: 'recipe_note', sql: 'SELECT recipe_id AS id FROM recipe_note' },
];

export async function isSyncEnabled(db: any): Promise<boolean> {
  const row: any = await db.getFirstAsync('SELECT value FROM kv_store WHERE key = ?', [SYNC_FLAG_KEY]);
  return row?.value === '1';
}

/**
 * Turns sync on: creates the side tables and the triggers, queues every row already present, and sets
 * the flag. One transaction: a failure leaves the database as it was. Does nothing if already enabled
 * (a second call would queue the rows twice).
 */
export async function enableSync(db: any): Promise<void> {
  if (await isSyncEnabled(db)) return;
  await db.execAsync('BEGIN');
  try {
    await db.execAsync(SYNC_TABLES_DDL);
    for (const spec of SYNC_TRIGGERS) {
      await db.execAsync(triggerDdl(spec));
    }
    for (const { entity, sql } of BACKFILL) {
      await db.runAsync(
        `INSERT INTO sync_outbox (entity, row_id, op, queued_at)
         SELECT '${entity}', id, 'upsert', ${NOW_MS} FROM (${sql})`
      );
    }
    await db.runAsync(
      'INSERT OR REPLACE INTO kv_store (key, value) VALUES (?, ?)',
      [SYNC_FLAG_KEY, '1']
    );
    await db.execAsync('COMMIT');
  } catch (e) {
    await db.execAsync('ROLLBACK');
    throw e;
  }
}

/**
 * Turns sync off: removes the triggers and the side tables. Local data in the synced tables is kept.
 * Pending outbox entries are discarded; enabling again queues all rows from scratch.
 */
export async function disableSync(db: any): Promise<void> {
  await db.execAsync('BEGIN');
  try {
    for (const { table } of SYNC_TRIGGERS) {
      await db.execAsync(`DROP TRIGGER IF EXISTS sync_${table}_insert`);
      await db.execAsync(`DROP TRIGGER IF EXISTS sync_${table}_update`);
      await db.execAsync(`DROP TRIGGER IF EXISTS sync_${table}_delete`);
    }
    await db.execAsync('DROP TABLE IF EXISTS sync_outbox');
    await db.execAsync('DROP TABLE IF EXISTS sync_state');
    await db.execAsync('DROP TABLE IF EXISTS sync_control');
    await db.execAsync('DROP TABLE IF EXISTS sync_cursor');
    await db.execAsync('DROP TABLE IF EXISTS sync_remap');
    await db.execAsync('DROP TABLE IF EXISTS sync_deferred');
    await db.runAsync('DELETE FROM kv_store WHERE key = ?', [SYNC_FLAG_KEY]);
    await db.execAsync('COMMIT');
  } catch (e) {
    await db.execAsync('ROLLBACK');
    throw e;
  }
}

/**
 * Runs the pull's writes with the outbox triggers off. Must be called inside the transaction that
 * applies the remote rows: the flag is set and reset in that transaction, so a rollback also resets it.
 */
export async function runRemoteApply<T>(db: any, fn: () => Promise<T>): Promise<T> {
  await db.runAsync('UPDATE sync_control SET applying = 1 WHERE id = 1');
  try {
    return await fn();
  } finally {
    await db.runAsync('UPDATE sync_control SET applying = 0 WHERE id = 1');
  }
}

/**
 * Creates sync_deferred and upgrades an already-enabled device to newer synced entities without
 * dropping its pending outbox rows, per-row server stamps, or pull cursors.
 */
export async function ensureSyncTables(db: any): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS sync_deferred (
      entity TEXT NOT NULL,
      row_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY (entity, row_id)
    );
  `);

  if (!(await isSyncEnabled(db))) return;

  const outbox: { sql?: string } | null = await db.getFirstAsync(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'sync_outbox'",
  );
  if (!outbox?.sql) return;

  const supportsHouseholdProducts = outbox.sql.includes("'household_product'");
  const triggers: { name: string }[] = await db.getAllAsync(
    `SELECT name FROM sqlite_master WHERE type = 'trigger'
     AND name IN ('sync_household_product_insert', 'sync_household_product_update', 'sync_household_product_delete')`,
  );
  const triggerNames = new Set(triggers.map(t => t.name));
  const needsBackfill = !supportsHouseholdProducts || !triggerNames.has('sync_household_product_insert');
  if (supportsHouseholdProducts && triggerNames.size === 3) return;

  await db.execAsync('BEGIN');
  try {
    // Triggers cannot keep writing through a table swap: drop them before replacing the checked outbox.
    for (const spec of SYNC_TRIGGERS) {
      await db.execAsync(`DROP TRIGGER IF EXISTS sync_${spec.table}_insert`);
      await db.execAsync(`DROP TRIGGER IF EXISTS sync_${spec.table}_update`);
      await db.execAsync(`DROP TRIGGER IF EXISTS sync_${spec.table}_delete`);
    }
    if (!supportsHouseholdProducts) {
      await db.execAsync(`
        CREATE TABLE sync_outbox_next (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          entity TEXT NOT NULL CHECK (entity IN (${SYNCED_ENTITIES.map(e => `'${e}'`).join(', ')})),
          row_id TEXT NOT NULL,
          op TEXT NOT NULL CHECK (op IN ('upsert', 'delete')),
          queued_at INTEGER NOT NULL
        );
        INSERT INTO sync_outbox_next (seq, entity, row_id, op, queued_at)
          SELECT seq, entity, row_id, op, queued_at FROM sync_outbox;
        DROP TABLE sync_outbox;
        ALTER TABLE sync_outbox_next RENAME TO sync_outbox;
      `);
    }

    for (const spec of SYNC_TRIGGERS) await db.execAsync(triggerDdl(spec));
    if (needsBackfill) {
      await db.runAsync(
        `INSERT INTO sync_outbox (entity, row_id, op, queued_at)
         SELECT 'household_product', id, 'upsert', ${NOW_MS} FROM household_product`,
      );
    }
    await db.execAsync('COMMIT');
  } catch (e) {
    await db.execAsync('ROLLBACK');
    throw e;
  }
}
