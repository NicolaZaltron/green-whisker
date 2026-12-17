// Sync engine tests: real SQLite (node:sqlite), a fake Supabase in memory, the real sync modules.
// Run with: npm run test:sync
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { enableSync, ensureSyncTables, SYNC_TRIGGERS } from '../../src/db/syncSchema';
import { mergeRecipeIntoSeed, mergeUserIntoSeed } from '../../src/db/ingredientMerge';
import { deferredItems, getLastSyncStatus, syncNow } from '../../src/services/syncEngine';
import { onSyncApplied } from '../../src/services/syncEvents';
import { NUTRIENTS } from '../../src/types/catalog';

const HID = 'house-1';

// ---------- environment: local database and fake server ----------

interface Env {
  raw: any;
  db: any;
  remote: Record<string, Record<string, any>>;
}

let clock = 100;
const serverTs = () => `2026-12-01T10:00:00.${String(clock++).padStart(6, '0')}+00:00`;

// A recipe as the server stores it (recipe_doc): the content lives in one JSON document
function recipeDoc(flat: any) {
  const { origin, category, diet, variant_of, created_at, summary, body, ingredients, ...rest } = flat;
  return {
    ...rest,
    schema_version: 1,
    doc: { origin, category, diet, variant_of: variant_of ?? null, created_at, summary, body: body ?? {}, ingredients: ingredients ?? [] },
  };
}

function makeEnv(): Env {
  const raw: any = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec(`
    CREATE TABLE kv_store (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE recipe (id TEXT PRIMARY KEY, summary_json TEXT NOT NULL DEFAULT '{}', category TEXT NOT NULL DEFAULT 'x',
      diet TEXT NOT NULL DEFAULT 'x', origin TEXT NOT NULL DEFAULT 'file', variant_of TEXT,
      created_at INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE recipe_body (recipe_id TEXT PRIMARY KEY REFERENCES recipe(id) ON DELETE CASCADE, body_json TEXT NOT NULL);
    CREATE TABLE ready_meal (id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '[]',
      slots TEXT NOT NULL DEFAULT '[]', default_count INTEGER NOT NULL DEFAULT 1, nutrients TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE ingredient (id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL, type TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '[]', edible_alone INTEGER NOT NULL DEFAULT 1, default_amount REAL,
      default_unit TEXT NOT NULL DEFAULT '', purchase_amount REAL, purchase_unit TEXT NOT NULL DEFAULT '',
      density_g_per_ml REAL, source TEXT NOT NULL DEFAULT 'seed', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE ingredient_nutrition (ingredient_id TEXT PRIMARY KEY REFERENCES ingredient(id) ON DELETE CASCADE,
      ${NUTRIENTS.map(n => `${n} REAL`).join(', ')});
    CREATE TABLE ingredient_alias (alias_key TEXT PRIMARY KEY,
      ingredient_id TEXT NOT NULL REFERENCES ingredient(id) ON DELETE CASCADE, source TEXT NOT NULL DEFAULT 'seed');
    CREATE TABLE recipe_ingredient (recipe_id TEXT NOT NULL REFERENCES recipe(id) ON DELETE CASCADE,
      ingredient_id TEXT NOT NULL REFERENCES ingredient(id) ON DELETE CASCADE, amount REAL,
      unit TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL,
      PRIMARY KEY (recipe_id, position));
    CREATE TABLE favorite (recipe_id TEXT PRIMARY KEY REFERENCES recipe(id) ON DELETE CASCADE, created_at INTEGER NOT NULL);
    CREATE TABLE recipe_note (recipe_id TEXT PRIMARY KEY REFERENCES recipe(id) ON DELETE CASCADE, notes TEXT NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE shopping_item (id TEXT PRIMARY KEY, recipe_id TEXT, recipe_title TEXT, ingredient_text TEXT NOT NULL,
      name TEXT NOT NULL, amount REAL, unit TEXT, checked INTEGER NOT NULL DEFAULT 0,
      category TEXT NOT NULL DEFAULT 'CAT_SHOPPING_VARIE', created_at INTEGER NOT NULL);
    CREATE TABLE household_product (id TEXT PRIMARY KEY, product_key TEXT NOT NULL UNIQUE, ingredient_id TEXT,
      name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'CAT_SHOPPING_VARIE', in_pantry INTEGER NOT NULL DEFAULT 0,
      quantity REAL, unit TEXT NOT NULL DEFAULT '', threshold_amount REAL, threshold_unit TEXT NOT NULL DEFAULT '',
      shopping_add_count INTEGER NOT NULL DEFAULT 0, pantry_add_count INTEGER NOT NULL DEFAULT 0,
      last_shopping_added_at INTEGER, last_pantry_added_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE meal_plan (id TEXT PRIMARY KEY, date TEXT NOT NULL, slot TEXT NOT NULL, kind TEXT NOT NULL,
      recipe_id TEXT REFERENCES recipe(id) ON DELETE CASCADE,
      ingredient_id TEXT REFERENCES ingredient(id) ON DELETE CASCADE,
      ready_meal_id TEXT REFERENCES ready_meal(id) ON DELETE CASCADE, label TEXT, amount REAL,
      unit TEXT NOT NULL DEFAULT '', count INTEGER NOT NULL DEFAULT 1, servings INTEGER NOT NULL DEFAULT 2,
      recipe_source TEXT, notes TEXT, created_at INTEGER NOT NULL);
  `);
  const db: any = {
    execAsync: async (s: string) => raw.exec(s),
    runAsync: async (s: string, p: any[] = []) => raw.prepare(s).run(...p),
    getFirstAsync: async (s: string, p: any[] = []) => raw.prepare(s).get(...p),
    getAllAsync: async (s: string, p: any[] = []) => raw.prepare(s).all(...p),
  };
  const remote: Record<string, Record<string, any>> = {};
  const sb = {
    from: (table: string) => new FakeQuery(table, remote),
  };
  (globalThis as any).__stubs = {
    isWebMode: () => false,
    getDatabase: () => db,
    runQueuedTransaction: async (d: any, fn: () => Promise<any>) => {
      await d.execAsync('BEGIN');
      try {
        const r = await fn();
        await d.execAsync('COMMIT');
        return r;
      } catch (e) {
        await d.execAsync('ROLLBACK');
        throw e;
      }
    },
    getSupabase: () => sb,
    getSyncState: async () => ({ signedIn: true, householdId: HID, enabled: true }),
  };
  return { raw, db, remote };
}

// Subset of PostgREST used by the engine: select with filters, upsert, update
class FakeQuery {
  private filters: ((r: any) => boolean)[] = [];
  private limitTo = Infinity;
  private op: 'select' | 'upsert' | 'update' = 'select';
  private payload: any = null;
  private table: string;
  private remote: Record<string, Record<string, any>>;
  constructor(table: string, remote: Record<string, Record<string, any>>) {
    this.table = table;
    this.remote = remote;
    remote[table] ??= {};
  }
  select() { return this; }
  order() { return this; }
  eq(col: string, v: any) { this.filters.push(r => r[col] === v); return this; }
  gt(col: string, v: any) { this.filters.push(r => r[col] > v); return this; }
  in(col: string, vs: any[]) { this.filters.push(r => vs.includes(r[col])); return this; }
  // Only the keyset form used by the pull: col1.gt."X",and(col1.eq."X",col2.gt."Y")
  or(expr: string) {
    const m = /^(\w+)\.gt\."(.*)",and\(\1\.eq\."\2",(\w+)\.gt\."(.*)"\)$/.exec(expr);
    if (!m) throw new Error('unsupported or(): ' + expr);
    const [, col, x, col2, y] = m;
    const unq = (v: string) => v.replace(/\\(.)/g, '$1');
    this.filters.push(r => r[col] > unq(x) || (r[col] === unq(x) && r[col2] > unq(y)));
    return this;
  }
  limit(n: number) { this.limitTo = n; return this; }
  upsert(rows: any[]) { this.op = 'upsert'; this.payload = rows; return this; }
  update(obj: any) { this.op = 'update'; this.payload = obj; return this; }
  then(res: any, rej: any) { return this.exec().then(res, rej); }
  private matching(): any[] {
    return Object.values(this.remote[this.table]).filter(r => this.filters.every(f => f(r)));
  }
  async exec() {
    const store = this.remote[this.table];
    if (this.op === 'upsert') {
      const rejected: Set<string> | undefined = (globalThis as any).__rejectIds;
      if (rejected && this.payload.some((r: any) => rejected.has(r.id))) {
        return { data: null, error: { message: 'row rejected by the server: ' + this.payload.map((r: any) => r.id).join(',') } };
      }
      const written: any[] = [];
      for (const r of this.payload) {
        store[`${r.household_id}|${r.id}`] = { ...store[`${r.household_id}|${r.id}`], ...r, updated_at: serverTs() };
        written.push({ id: r.id, updated_at: store[`${r.household_id}|${r.id}`].updated_at });
      }
      return { data: written, error: null };
    }
    if (this.op === 'update') {
      const changed = this.matching();
      for (const r of changed) Object.assign(r, this.payload, { updated_at: serverTs() });
      return { data: changed.map(r => ({ id: r.id, updated_at: r.updated_at })), error: null };
    }
    const rows = this.matching().sort((a, b) =>
      a.updated_at === b.updated_at ? (a.id < b.id ? -1 : 1) : a.updated_at < b.updated_at ? -1 : 1);
    return { data: rows.slice(0, this.limitTo).map(r => ({ ...r })), error: null };
  }
}

const row = (env: Env, table: string, id: string) => env.raw.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
const count = (env: Env, sql: string, ...p: any[]) => env.raw.prepare(sql).get(...p).n as number;
const outbox = (env: Env) => count(env, 'SELECT COUNT(*) n FROM sync_outbox');

// ---------- scenarios ----------

describe('spesa e planner', () => {
  let env: Env;
  beforeEach(() => { env = makeEnv(); });

  it('sincronizza quantità e contatori dei prodotti della famiglia', async () => {
    env.raw.exec(`INSERT INTO household_product
      (id, product_key, ingredient_id, name, category, in_pantry, quantity, unit, threshold_amount, threshold_unit,
       shopping_add_count, pantry_add_count, last_shopping_added_at, last_pantry_added_at, created_at, updated_at)
      VALUES ('hp-ingredient%3Aegg', 'ingredient:egg', 'egg', 'Uovo', 'CAT_SHOPPING_BANCO_FRIGO', 1, 1, 'pezzo',
       6, 'pezzo', 3, 2, 10, 20, 1, 20)`);
    await enableSync(env.db);
    await syncNow();

    const remote = env.remote.household_product[`${HID}|hp-ingredient%3Aegg`];
    assert.equal(remote.quantity, 1);
    assert.equal(remote.threshold_amount, 6);
    assert.equal(remote.shopping_add_count, 3);
    assert.equal(outbox(env), 0);

    env.remote.household_product[`${HID}|remote-product`] = {
      household_id: HID, id: 'remote-product', product_key: 'custom:farro', ingredient_id: null,
      name: 'Farro', category: 'CAT_SHOPPING_PASTA_E_CEREALI', in_pantry: true, quantity: 500,
      unit: 'g', threshold_amount: null, threshold_unit: '', shopping_add_count: 1, pantry_add_count: 1,
      last_shopping_added_at: 30, last_pantry_added_at: 40, created_at: 1,
      updated_at: serverTs(), deleted_at: null,
    };
    await syncNow();
    assert.equal(row(env, 'household_product', 'remote-product').quantity, 500);
    assert.equal(row(env, 'household_product', 'remote-product').in_pantry, 1);
    assert.equal(outbox(env), 0);
  });

  it('aggiorna una sync attiva preservando outbox, cursori e server stamps', async () => {
    env.raw.exec(`INSERT INTO shopping_item (id, ingredient_text, name, created_at) VALUES ('queued', 'pane', 'pane', 1)`);
    await enableSync(env.db);
    for (const spec of SYNC_TRIGGERS) {
      env.raw.exec(`DROP TRIGGER IF EXISTS sync_${spec.table}_insert`);
      env.raw.exec(`DROP TRIGGER IF EXISTS sync_${spec.table}_update`);
      env.raw.exec(`DROP TRIGGER IF EXISTS sync_${spec.table}_delete`);
    }
    env.raw.exec(`
      INSERT INTO sync_cursor (entity, updated_at) VALUES ('shopping_item', '2026-12-01T10:00:00.000000+00:00');
      INSERT INTO sync_state (entity, row_id, server_updated_at) VALUES ('shopping_item', 'old-row', '2026-12-01T10:00:00.000000+00:00');
      CREATE TABLE sync_outbox_old (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        entity TEXT NOT NULL CHECK (entity IN ('shopping_item', 'meal_plan', 'ingredient', 'ready_meal', 'recipe', 'favorite', 'recipe_note')),
        row_id TEXT NOT NULL, op TEXT NOT NULL CHECK (op IN ('upsert', 'delete')), queued_at INTEGER NOT NULL
      );
      INSERT INTO sync_outbox_old (seq, entity, row_id, op, queued_at) SELECT seq, entity, row_id, op, queued_at FROM sync_outbox;
      DROP TABLE sync_outbox;
      ALTER TABLE sync_outbox_old RENAME TO sync_outbox;
      INSERT INTO sync_outbox (entity, row_id, op, queued_at) VALUES ('shopping_item', 'pending-delete', 'delete', 5);
      INSERT INTO household_product (id, product_key, name, created_at, updated_at) VALUES ('hp-existing', 'custom:farro', 'Farro', 1, 1);
    `);

    await ensureSyncTables(env.db);

    const pending = env.raw.prepare('SELECT entity, row_id, op FROM sync_outbox ORDER BY seq').all();
    assert.deepEqual(pending.map((p: any) => [p.entity, p.row_id, p.op]), [
      ['shopping_item', 'queued', 'upsert'],
      ['shopping_item', 'pending-delete', 'delete'],
      ['household_product', 'hp-existing', 'upsert'],
    ]);
    assert.ok(env.raw.prepare("SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = 'sync_household_product_update'").get());
    assert.equal(env.raw.prepare("SELECT updated_at FROM sync_cursor WHERE entity = 'shopping_item'").get().updated_at,
      '2026-12-01T10:00:00.000000+00:00');
    assert.equal(env.raw.prepare("SELECT server_updated_at FROM sync_state WHERE row_id = 'old-row'").get().server_updated_at,
      '2026-12-01T10:00:00.000000+00:00');
    env.raw.exec("UPDATE household_product SET quantity = 2 WHERE id = 'hp-existing'");
    assert.equal(count(env, "SELECT COUNT(*) n FROM sync_outbox WHERE entity = 'household_product' AND row_id = 'hp-existing'"), 2);
  });

  it('invia la spesa e il planner, riceve dal server senza eco', async () => {
    env.raw.exec(`INSERT INTO shopping_item (id, ingredient_text, name, created_at) VALUES ('s1', 'pane', 'pane', 1)`);
    await enableSync(env.db);
    env.raw.exec(`INSERT INTO shopping_item (id, ingredient_text, name, created_at) VALUES ('s2', 'latte', 'latte', 2)`);
    await syncNow();
    assert.ok(env.remote.shopping_item[`${HID}|s1`] && env.remote.shopping_item[`${HID}|s2`]);
    assert.equal(outbox(env), 0);

    env.remote.shopping_item[`${HID}|s3`] = { household_id: HID, id: 's3', ingredient_text: 'uova', name: 'uova', amount: null,
      unit: null, checked: true, category: 'X', created_at: 3, updated_at: serverTs(), deleted_at: null, recipe_id: null, recipe_title: null };
    await syncNow();
    assert.equal(row(env, 'shopping_item', 's3').checked, 1);
    assert.equal(outbox(env), 0, 'the pulled row is not queued again');
  });

  it('cancellazioni nelle due direzioni', async () => {
    await enableSync(env.db);
    env.raw.exec(`INSERT INTO shopping_item (id, ingredient_text, name, created_at) VALUES ('s1', 'pane', 'pane', 1)`);
    await syncNow();
    env.raw.exec(`DELETE FROM shopping_item WHERE id = 's1'`);
    await syncNow();
    assert.notEqual(env.remote.shopping_item[`${HID}|s1`].deleted_at, null);
    env.remote.shopping_item[`${HID}|s1`].deleted_at = serverTs();
    env.remote.shopping_item[`${HID}|s1`].updated_at = serverTs();
    env.raw.exec(`INSERT INTO shopping_item (id, ingredient_text, name, created_at) VALUES ('s9', 'x', 'x', 9)`);
    await syncNow();
    assert.equal(row(env, 'shopping_item', 's1'), undefined);
  });

  it('un pasto con riferimenti sconosciuti viene saltato, uno noto viene applicato', async () => {
    env.raw.exec(`INSERT INTO recipe (id) VALUES ('r-seed')`);
    await enableSync(env.db);
    env.remote.meal_plan = {};
    env.remote.meal_plan[`${HID}|m3`] = { household_id: HID, id: 'm3', date: '2026-12-02', slot: 'pranzo', kind: 'recipe',
      recipe_id: 'r-altra', ingredient_id: null, ready_meal_id: null, label: null, amount: null, unit: '', count: 1,
      servings: 2, recipe_source: null, notes: null, created_at: 3, updated_at: serverTs(), deleted_at: null };
    env.remote.meal_plan[`${HID}|m4`] = { ...env.remote.meal_plan[`${HID}|m3`], id: 'm4', recipe_id: 'r-seed',
      servings: 4, updated_at: serverTs() };
    await syncNow();
    assert.equal(row(env, 'meal_plan', 'm3'), undefined);
    assert.equal(row(env, 'meal_plan', 'm4').servings, 4);
  });

  it('un evento viene emesso quando il pull applica righe', async () => {
    await enableSync(env.db);
    const seen: string[] = [];
    const off = onSyncApplied(entity => seen.push(entity));
    env.remote.shopping_item = {};
    env.remote.shopping_item[`${HID}|s7`] = { household_id: HID, id: 's7', ingredient_text: 'a', name: 'a', amount: null,
      unit: null, checked: false, category: 'X', created_at: 7, updated_at: serverTs(), deleted_at: null, recipe_id: null, recipe_title: null };
    await syncNow();
    off();
    assert.ok(seen.includes('shopping_item'));
  });
});

describe('ingredienti: seed vince', () => {
  let env: Env;
  beforeEach(() => {
    env = makeEnv();
    env.raw.exec(`INSERT INTO ingredient (id, name, name_key, type, source, created_at, updated_at) VALUES ('latte', 'Latte', 'latte', 'altro', 'seed', 1, 1)`);
    env.raw.exec(`INSERT INTO ingredient_nutrition (ingredient_id, kcal) VALUES ('latte', 64)`);
  });

  it('invia solo il prodotto utente con nutrienti e alias, mai il seed', async () => {
    await enableSync(env.db);
    env.raw.exec(`INSERT INTO ingredient (id, name, name_key, type, source, created_at, updated_at) VALUES ('u-zucca', 'Zucca', 'zucca', 'verdura', 'user', 1, 1)`);
    env.raw.exec(`INSERT INTO ingredient_nutrition (ingredient_id, kcal) VALUES ('u-zucca', 26)`);
    env.raw.exec(`INSERT INTO ingredient_alias (alias_key, ingredient_id, source) VALUES ('zucca gialla', 'u-zucca', 'user')`);
    await syncNow();
    const pushed = env.remote.ingredient[`${HID}|u-zucca`];
    assert.equal(pushed.nutrients.kcal, 26);
    assert.deepEqual(pushed.aliases, ['zucca gialla']);
    assert.equal(env.remote.ingredient[`${HID}|latte`], undefined);
    assert.equal(outbox(env), 0);
  });

  it('un duplicato remoto con il nome del seed viene fuso nel seed', async () => {
    await enableSync(env.db);
    env.raw.exec(`INSERT INTO meal_plan (id, date, slot, kind, ingredient_id, servings, created_at) VALUES ('m-x', '2026-12-01', 'cena', 'ingredient', NULL, 2, 1)`);
    env.remote.ingredient = {};
    env.remote.ingredient[`${HID}|u-latte`] = { household_id: HID, id: 'u-latte', name: 'latte', name_key: 'latte', type: 'altro',
      tags: [], edible_alone: true, default_amount: null, default_unit: '', purchase_amount: null, purchase_unit: '',
      density_g_per_ml: null, nutrients: { kcal: 999 }, aliases: ['bevanda bianca'], created_at: 6, updated_at: serverTs(), deleted_at: null };
    env.remote.meal_plan = {};
    env.remote.meal_plan[`${HID}|m-latte`] = { household_id: HID, id: 'm-latte', date: '2026-12-02', slot: 'colazione', kind: 'ingredient',
      recipe_id: null, ingredient_id: 'u-latte', ready_meal_id: null, label: null, amount: null, unit: '', count: 1, servings: 2,
      recipe_source: null, notes: null, created_at: 7, updated_at: serverTs(), deleted_at: null };
    await syncNow();
    assert.equal(row(env, 'ingredient', 'u-latte'), undefined, 'no duplicate');
    assert.equal(row(env, 'ingredient', 'latte').source, 'seed');
    assert.equal(count(env, "SELECT COUNT(*) n FROM ingredient_nutrition WHERE ingredient_id = 'latte' AND kcal = 64"), 1);
    assert.equal(row(env, 'meal_plan', 'm-latte').ingredient_id, 'latte');
    assert.equal(count(env, "SELECT COUNT(*) n FROM ingredient_alias WHERE ingredient_id = 'latte' AND alias_key = 'bevanda bianca'"), 1);
    assert.notEqual(env.remote.ingredient[`${HID}|u-latte`].deleted_at, null, 'removed on the server too');
    await syncNow();
    assert.equal(row(env, 'ingredient', 'u-latte'), undefined, 'does not come back');
  });

  it('la fusione locale conserva le righe delle ricette e il planner', async () => {
    env.raw.exec(`INSERT INTO ingredient (id, name, name_key, type, source, created_at, updated_at) VALUES ('uova', 'Uova', 'uova', 'altro', 'seed', 1, 1)`);
    env.raw.exec(`INSERT INTO ingredient (id, name, name_key, type, source, created_at, updated_at) VALUES ('u1', 'Uova', 'uova', 'altro', 'user', 1, 1)`);
    env.raw.exec(`INSERT INTO recipe (id) VALUES ('r1'); INSERT INTO recipe_ingredient (recipe_id, ingredient_id, position) VALUES ('r1', 'u1', 0)`);
    env.raw.exec(`INSERT INTO meal_plan (id, date, slot, kind, ingredient_id, servings, created_at) VALUES ('m1', '2026-12-01', 'cena', 'ingredient', 'u1', 2, 1)`);
    await mergeUserIntoSeed(env.db, 'u1', 'uova', false);
    assert.equal(count(env, "SELECT COUNT(*) n FROM recipe_ingredient WHERE recipe_id = 'r1' AND ingredient_id = 'uova'"), 1);
    assert.equal(row(env, 'meal_plan', 'm1').ingredient_id, 'uova');
    assert.equal(row(env, 'ingredient', 'u1'), undefined);
  });
});

describe('pronti: seed vince', () => {
  it('un pronto utente con il nome di un pronto del seed viene fuso nel seed', async () => {
    const env = makeEnv();
    // The seed meal id is in the bundled seed file
    env.raw.exec(`INSERT INTO ready_meal (id, name, category, created_at, updated_at) VALUES ('minestrone_surgelato', 'Minestrone surgelato', 'pronto', 1, 1)`);
    await enableSync(env.db);
    env.raw.exec(`INSERT INTO ready_meal (id, name, category, created_at, updated_at) VALUES ('rm-mia', 'Mia pasta', 'pronto', 1, 1)`);
    await syncNow();
    assert.ok(env.remote.ready_meal[`${HID}|rm-mia`]);
    assert.equal(env.remote.ready_meal[`${HID}|minestrone_surgelato`], undefined, 'seed meals are not sent');

    env.remote.ready_meal[`${HID}|rm-dup`] = { household_id: HID, id: 'rm-dup', name: 'minestrone  surgelato', category: 'pronto',
      tags: [], slots: ['cena'], default_count: 1, nutrients: {}, created_at: 3, updated_at: serverTs(), deleted_at: null };
    env.remote.meal_plan = {};
    env.remote.meal_plan[`${HID}|m-dup`] = { household_id: HID, id: 'm-dup', date: '2026-12-02', slot: 'cena', kind: 'ready',
      recipe_id: null, ingredient_id: null, ready_meal_id: 'rm-dup', label: null, amount: null, unit: '', count: 1, servings: 2,
      recipe_source: 'ready', notes: null, created_at: 4, updated_at: serverTs(), deleted_at: null };
    await syncNow();
    assert.equal(row(env, 'ready_meal', 'rm-dup'), undefined);
    assert.equal(row(env, 'meal_plan', 'm-dup').ready_meal_id, 'minestrone_surgelato');
    assert.notEqual(env.remote.ready_meal[`${HID}|rm-dup`].deleted_at, null);
    await syncNow();
    assert.equal(row(env, 'ready_meal', 'rm-dup'), undefined);
    assert.equal(outbox(env), 0);
  });
});

describe('ricette: solo quelle create con il magic importer (origin ai)', () => {
  let env: Env;
  beforeEach(() => {
    env = makeEnv();
    env.raw.exec(`INSERT INTO recipe (id, summary_json, origin) VALUES ('bundled-pasta', '{"title":"Pasta al pomodoro"}', 'bundled')`);
    env.raw.exec(`INSERT INTO ingredient (id, name, name_key, type, source, created_at, updated_at) VALUES ('u-zucca', 'Zucca', 'zucca', 'verdura', 'user', 1, 1)`);
  });

  it('invia solo le ai, con body e righe ingredienti', async () => {
    await enableSync(env.db);
    env.raw.exec(`INSERT INTO recipe (id, summary_json, origin) VALUES ('ai-1', '{"title":"Vellutata di zucca"}', 'ai')`);
    env.raw.exec(`INSERT INTO recipe_body (recipe_id, body_json) VALUES ('ai-1', '{"instructions":["cuoci"]}')`);
    env.raw.exec(`INSERT INTO recipe_ingredient (recipe_id, ingredient_id, amount, unit, note, position) VALUES ('ai-1', 'u-zucca', 500, 'g', '', 0)`);
    env.raw.exec(`INSERT INTO recipe (id, summary_json, origin) VALUES ('file-1', '{"title":"Importata"}', 'file')`);
    await syncNow();
    const pushed = env.remote.recipe_doc[`${HID}|ai-1`];
    assert.equal(pushed.doc.summary.title, 'Vellutata di zucca');
    assert.deepEqual(pushed.doc.body, { instructions: ['cuoci'] });
    assert.equal(pushed.doc.ingredients[0].ingredient_id, 'u-zucca');
    assert.equal(env.remote.recipe_doc[`${HID}|file-1`], undefined, 'file recipes stay on the device');
    assert.equal(env.remote.recipe_doc[`${HID}|bundled-pasta`], undefined, 'bundled recipes are the seed');
    assert.equal(outbox(env), 0);
  });

  it('una ricetta remota con il titolo del seed viene fusa nel seed, il planner rimappato', async () => {
    await enableSync(env.db);
    env.remote.recipe_doc = {};
    env.remote.recipe_doc[`${HID}|ai-dup`] = recipeDoc({ household_id: HID, id: 'ai-dup', origin: 'ai', category: 'primo', diet: 'omnivore',
      variant_of: null, created_at: 2, summary: { title: '  pasta   al Pomodoro ' }, body: {}, ingredients: [],
      updated_at: serverTs(), deleted_at: null });
    env.remote.meal_plan = {};
    env.remote.meal_plan[`${HID}|m-r`] = { household_id: HID, id: 'm-r', date: '2026-12-02', slot: 'pranzo', kind: 'recipe',
      recipe_id: 'ai-dup', ingredient_id: null, ready_meal_id: null, label: null, amount: null, unit: '', count: 1, servings: 2,
      recipe_source: 'prepare', notes: null, created_at: 3, updated_at: serverTs(), deleted_at: null };
    await syncNow();
    assert.equal(row(env, 'recipe', 'ai-dup'), undefined, 'no duplicate');
    assert.equal(row(env, 'meal_plan', 'm-r').recipe_id, 'bundled-pasta');
    assert.notEqual(env.remote.recipe_doc[`${HID}|ai-dup`].deleted_at, null);
  });

  it('una ricetta con un ingrediente assente aspetta, poi arriva intera', async () => {
    await enableSync(env.db);
    env.remote.recipe_doc = {};
    env.remote.recipe_doc[`${HID}|ai-2`] = recipeDoc({ household_id: HID, id: 'ai-2', origin: 'ai', category: 'primo', diet: 'omnivore',
      variant_of: null, created_at: 2, summary: { title: 'Mia ricetta' }, body: { tips: ['x'] },
      ingredients: [
        { ingredient_id: 'u-zucca', amount: 1, unit: 'kg', note: '', position: 0 },
        { ingredient_id: 'u-mancante', amount: 2, unit: 'g', note: '', position: 1 },
      ], updated_at: serverTs(), deleted_at: null });
    await syncNow();
    assert.equal(row(env, 'recipe', 'ai-2'), undefined, 'waits for the missing ingredient');
    assert.equal(count(env, "SELECT COUNT(*) n FROM sync_deferred WHERE row_id = 'ai-2'"), 1);

    env.remote.ingredient = env.remote.ingredient ?? {};
    env.remote.ingredient[`${HID}|u-mancante`] = { household_id: HID, id: 'u-mancante', name: 'Sale grosso', name_key: 'sale grosso',
      type: 'altro', tags: [], edible_alone: true, default_amount: null, default_unit: '', purchase_amount: null, purchase_unit: '',
      density_g_per_ml: null, nutrients: {}, aliases: [], created_at: 9, updated_at: serverTs(), deleted_at: null };
    await syncNow();
    assert.ok(row(env, 'recipe', 'ai-2'), 'arrives once the ingredient is there');
    assert.equal(count(env, "SELECT COUNT(*) n FROM recipe_ingredient WHERE recipe_id = 'ai-2'"), 2, 'no line lost');
    assert.equal(count(env, "SELECT COUNT(*) n FROM sync_deferred WHERE row_id = 'ai-2'"), 0);
  });

  it('un pasto che usa una ricetta in attesa viene applicato quando la ricetta arriva', async () => {
    await enableSync(env.db);
    env.remote.recipe_doc = {};
    env.remote.meal_plan = {};
    env.remote.meal_plan[`${HID}|m-late`] = { household_id: HID, id: 'm-late', date: '2026-12-05', slot: 'cena', kind: 'recipe',
      recipe_id: 'ai-late', ingredient_id: null, ready_meal_id: null, label: null, amount: null, unit: '', count: 1, servings: 2,
      recipe_source: 'prepare', notes: null, created_at: 3, updated_at: serverTs(), deleted_at: null };
    await syncNow();
    assert.equal(row(env, 'meal_plan', 'm-late'), undefined);
    env.remote.recipe_doc[`${HID}|ai-late`] = recipeDoc({ household_id: HID, id: 'ai-late', origin: 'ai', category: 'primo', diet: 'omnivore',
      variant_of: null, created_at: 2, summary: { title: 'In ritardo' }, body: {}, ingredients: [], updated_at: serverTs(), deleted_at: null });
    await syncNow();
    assert.ok(row(env, 'meal_plan', 'm-late'), 'the planner entry is applied, not lost');
  });
});

describe('varianti: non fuse per titolo con l\'originale', () => {
  it('una variante con il titolo del seed resta una ricetta propria', async () => {
    const env = makeEnv();
    env.raw.exec(`INSERT INTO recipe (id, summary_json, origin) VALUES ('bundled-pasta', '{"title":"Pasta al pomodoro"}', 'bundled')`);
    await enableSync(env.db);
    env.remote.recipe_doc = {};
    env.remote.recipe_doc[`${HID}|var-1`] = recipeDoc({ household_id: HID, id: 'var-1', origin: 'ai', category: 'primo', diet: 'vegano',
      variant_of: 'bundled-pasta', created_at: 2, summary: { title: 'Pasta al pomodoro' }, body: {}, ingredients: [],
      updated_at: serverTs(), deleted_at: null });
    await syncNow();
    assert.ok(row(env, 'recipe', 'var-1'), 'the variant is kept');
    assert.equal(row(env, 'recipe', 'bundled-pasta').origin, 'bundled');
  });
});

describe('favoriti, note e varianti condivise', () => {
  it('un favorito e una nota passano alla famiglia, la nota vince per ultima modifica', async () => {
    const env = makeEnv();
    env.raw.exec(`INSERT INTO recipe (id, summary_json, origin) VALUES ('bundled-pasta', '{"title":"Pasta"}', 'bundled')`);
    env.raw.exec(`INSERT INTO favorite (recipe_id, created_at) VALUES ('bundled-pasta', 5)`);
    await enableSync(env.db);
    env.raw.exec(`INSERT INTO recipe_note (recipe_id, notes, updated_at) VALUES ('bundled-pasta', 'meno sale', 1)`);
    await syncNow();
    assert.equal(env.remote.favorite[`${HID}|bundled-pasta`].created_at, 5);
    assert.equal(env.remote.recipe_note[`${HID}|bundled-pasta`].notes, 'meno sale');

    // Another member changes the note and removes the favorite
    env.remote.recipe_note[`${HID}|bundled-pasta`].notes = 'più sale';
    env.remote.recipe_note[`${HID}|bundled-pasta`].updated_at = serverTs();
    env.remote.favorite[`${HID}|bundled-pasta`].deleted_at = serverTs();
    env.remote.favorite[`${HID}|bundled-pasta`].updated_at = serverTs();
    await syncNow();
    assert.equal(count(env, "SELECT COUNT(*) n FROM recipe_note WHERE recipe_id = 'bundled-pasta' AND notes = 'più sale'"), 1);
    assert.equal(count(env, "SELECT COUNT(*) n FROM favorite WHERE recipe_id = 'bundled-pasta'"), 0, 'a favorite removed by another member is removed here too');
  });

  it('una variante di una ricetta file viene condivisa come ai_variant', async () => {
    const env = makeEnv();
    env.raw.exec(`INSERT INTO recipe (id, summary_json, origin) VALUES ('file-orig', '{"title":"Torta"}', 'file')`);
    env.raw.exec(`INSERT INTO recipe (id, summary_json, origin, variant_of) VALUES ('var-torta', '{"title":"Torta vegana"}', 'ai_variant', 'file-orig')`);
    await enableSync(env.db);
    await syncNow();
    assert.equal(env.remote.recipe_doc[`${HID}|var-torta`].doc.origin, 'ai_variant');
    assert.equal(env.remote.recipe_doc[`${HID}|file-orig`], undefined, 'the original file recipe stays on its device');
  });
});

describe('fusione ricetta nel seed: favoriti e note', () => {
  it('il favorito passa al seed e la nota si unisce a quella del seed', async () => {
    const env = makeEnv();
    env.raw.exec(`INSERT INTO recipe (id, summary_json, origin) VALUES ('bundled-pasta', '{"title":"Pasta"}', 'bundled')`);
    env.raw.exec(`INSERT INTO recipe (id, summary_json, origin) VALUES ('ai-dup', '{"title":"Pasta"}', 'ai')`);
    env.raw.exec(`INSERT INTO favorite (recipe_id, created_at) VALUES ('ai-dup', 5)`);
    env.raw.exec(`INSERT INTO recipe_note (recipe_id, notes, updated_at) VALUES ('ai-dup', 'mia nota', 1)`);
    env.raw.exec(`INSERT INTO recipe_note (recipe_id, notes, updated_at) VALUES ('bundled-pasta', 'nota del seed', 1)`);
    await mergeRecipeIntoSeed(env.db, 'ai-dup', 'bundled-pasta', false);
    assert.equal(count(env, "SELECT COUNT(*) n FROM favorite WHERE recipe_id = 'bundled-pasta'"), 1);
    assert.equal(env.raw.prepare("SELECT notes FROM recipe_note WHERE recipe_id = 'bundled-pasta'").get().notes, 'nota del seed\nmia nota');
    assert.equal(row(env, 'recipe', 'ai-dup'), undefined);
  });
});

describe('un errore del server non blocca la sincronizzazione', () => {
  it('una riga rifiutata resta in coda, le altre arrivano e l\'errore è registrato', async () => {
    const env = makeEnv();
    await enableSync(env.db);
    env.raw.exec(`INSERT INTO shopping_item (id, ingredient_text, name, created_at) VALUES ('bad', 'x', 'x', 1)`);
    env.raw.exec(`INSERT INTO shopping_item (id, ingredient_text, name, created_at) VALUES ('good', 'y', 'y', 2)`);
    (globalThis as any).__rejectIds = new Set(['bad']);
    try {
      await syncNow();
    } finally {
      (globalThis as any).__rejectIds = undefined;
    }
    assert.ok(env.remote.shopping_item[`${HID}|good`], 'the good row is sent');
    assert.equal(env.remote.shopping_item[`${HID}|bad`], undefined);
    assert.equal(count(env, "SELECT COUNT(*) n FROM sync_outbox WHERE row_id = 'bad'"), 1, 'the rejected row stays queued');
    const status = getLastSyncStatus();
    assert.equal(status?.ok, false);
    assert.match(status?.errors[0] ?? '', /bad/);
    // The server accepts it on the next run: the queue is empty
    await syncNow();
    assert.ok(env.remote.shopping_item[`${HID}|bad`], 'the rejected row arrives once accepted');
    assert.equal(count(env, "SELECT COUNT(*) n FROM sync_outbox"), 0);
  });
});

describe('nessun aggiornamento inutile', () => {
  it('una sincronizzazione senza cambiamenti non segnala nulla alle schermate', async () => {
    const env = makeEnv();
    await enableSync(env.db);
    env.raw.exec(`INSERT INTO shopping_item (id, ingredient_text, name, created_at) VALUES ('s1', 'pane', 'pane', 1)`);
    env.remote.shopping_item = {};
    env.remote.shopping_item[`${HID}|s9`] = { household_id: HID, id: 's9', ingredient_text: 'a', name: 'a', amount: null,
      unit: null, checked: false, category: 'X', created_at: 9, updated_at: serverTs(), deleted_at: null, recipe_id: null, recipe_title: null };
    await syncNow();
    const seen: string[] = [];
    const off = onSyncApplied(entity => seen.push(entity));
    await syncNow();
    await syncNow();
    off();
    assert.deepEqual(seen, [], 'no refresh without changes');
  });
});

describe('le proprie modifiche non tornano come cambiamenti', () => {
  it('una riga appena inviata non fa ricaricare le schermate al sync successivo', async () => {
    const env = makeEnv();
    await enableSync(env.db);
    env.raw.exec(`INSERT INTO shopping_item (id, ingredient_text, name, created_at) VALUES ('mia', 'pane', 'pane', 1)`);
    await syncNow();
    const seen: string[] = [];
    const off = onSyncApplied(entity => seen.push(entity));
    await syncNow();
    off();
    assert.deepEqual(seen, [], 'our own row is not read back as a change');
  });
});

describe('dettagli delle voci in attesa', () => {
  it('un pasto in attesa indica la ricetta che manca', async () => {
    const env = makeEnv();
    await enableSync(env.db);
    env.remote.recipe_doc = {};
    env.remote.meal_plan = {};
    env.remote.meal_plan[`${HID}|m-x`] = { household_id: HID, id: 'm-x', date: '2026-12-05', slot: 'cena', kind: 'recipe',
      recipe_id: 'ai-missing', ingredient_id: null, ready_meal_id: null, label: null, amount: null, unit: '', count: 1, servings: 2,
      recipe_source: 'prepare', notes: null, created_at: 3, updated_at: serverTs(), deleted_at: null };
    await syncNow();
    const items = await deferredItems(env.db);
    const item = items.find(i => i.rowId === 'm-x');
    assert.ok(item, 'the planner entry is listed');
    assert.equal(item?.label, 'pasto del 2026-12-05, cena');
    assert.deepEqual(item?.missing, ['ricetta ai-missing']);
  });
});

describe('pull a pagine', () => {
  it('riceve più di una pagina di righe scritte nella stessa finestra di 10 secondi', async () => {
    const env = makeEnv();
    await enableSync(env.db);
    env.remote.shopping_item = {};
    const N = 1234;
    for (let i = 0; i < N; i++) {
      const id = `bulk-${String(i).padStart(5, '0')}`;
      env.remote.shopping_item[`${HID}|${id}`] = { household_id: HID, id, ingredient_text: 'x', name: 'x', amount: null,
        unit: null, checked: false, category: 'X', created_at: i, updated_at: serverTs(), deleted_at: null, recipe_id: null, recipe_title: null };
    }
    await syncNow();
    assert.equal(count(env, 'SELECT COUNT(*) n FROM shopping_item'), N, 'every row arrives in one run');
    // A second run reads only the overlap window and applies nothing new
    const seen: string[] = [];
    const off = onSyncApplied(entity => seen.push(entity));
    await syncNow();
    off();
    assert.deepEqual(seen, []);
  });

  it('id con caratteri speciali non rompono il filtro', async () => {
    const env = makeEnv();
    await enableSync(env.db);
    env.remote.shopping_item = {};
    const ts = serverTs();
    for (const id of ['a,b', 'c.d', 'e(f)', 'g"h']) {
      env.remote.shopping_item[`${HID}|${id}`] = { household_id: HID, id, ingredient_text: 'x', name: 'x', amount: null,
        unit: null, checked: false, category: 'X', created_at: 1, updated_at: ts, deleted_at: null, recipe_id: null, recipe_title: null };
    }
    await syncNow();
    assert.equal(count(env, 'SELECT COUNT(*) n FROM shopping_item'), 4);
  });
});
