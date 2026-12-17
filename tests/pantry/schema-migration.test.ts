import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { applySchema, SCHEMA_VERSION } from '../../src/db/schema';

describe('migrazione SQLite dispensa', () => {
  it('porta lo schema 5 allo schema 6 senza perdere dati esistenti', async () => {
    const raw = new DatabaseSync(':memory:');
    raw.exec(`
      PRAGMA user_version = 5;
      CREATE TABLE ingredient (id TEXT PRIMARY KEY);
      CREATE TABLE shopping_item (id TEXT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE kv_store (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO shopping_item (id, name) VALUES ('shop-1', 'uova');
      INSERT INTO kv_store (key, value) VALUES ('sync_enabled', '1');
    `);
    const db: any = {
      execAsync: async (sql: string) => raw.exec(sql),
      runAsync: async (sql: string, params: unknown[] = []) => raw.prepare(sql).run(...params),
      getFirstAsync: async (sql: string, params: unknown[] = []) => raw.prepare(sql).get(...params),
      getAllAsync: async (sql: string, params: unknown[] = []) => raw.prepare(sql).all(...params),
    };

    await applySchema(db);

    assert.equal(raw.prepare('PRAGMA user_version').get().user_version, SCHEMA_VERSION);
    assert.equal(raw.prepare('SELECT name FROM shopping_item WHERE id = ?').get('shop-1').name, 'uova');
    assert.equal(raw.prepare('SELECT value FROM kv_store WHERE key = ?').get('sync_enabled').value, '1');
    assert.ok(raw.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'household_product'").get());
    raw.close();
  });
});
