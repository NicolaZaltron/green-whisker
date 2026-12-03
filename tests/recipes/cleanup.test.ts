import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

import { stripForkOnly, extractArchive, cleanupRecipeRows, type CleanupDbLike } from '../../src/utils/recipeCleanup.ts';
import { invalidReason, normalizeImported, parseCatalogText } from '../../src/services/catalogFormat.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURES = path.join(ROOT, 'tests/recipes/fixtures');
const CLI = path.join(ROOT, 'scripts/clean-recipes.cjs');

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

test('upstream examples pass invalidReason before/after and only lose ingredients_by_section', () => {
  const single = readJson<Record<string, unknown>>(path.join(FIXTURES, 'upstream-recipe-example.json'));
  const catalog = readJson<Record<string, unknown>[]>(path.join(FIXTURES, 'upstream-ricette.example.json'));

  assert.equal(invalidReason(single), null);
  const cleanedSingle = stripForkOnly(single);
  assert.equal(invalidReason(cleanedSingle), null);
  assert.equal('ingredients_by_section' in cleanedSingle, false);
  assert.deepEqual(cleanedSingle.ingredients, single.ingredients);
  assert.deepEqual(cleanedSingle.detailed_ingredients, single.detailed_ingredients);

  const expectedSingle = { ...single };
  delete expectedSingle.ingredients_by_section;
  assert.deepEqual(cleanedSingle, expectedSingle);

  const cleanedCatalog = catalog.map((r) => stripForkOnly(r));
  for (let i = 0; i < cleanedCatalog.length; i++) {
    assert.equal(invalidReason(cleanedCatalog[i]), invalidReason(catalog[i]));
    assert.equal('ingredients_by_section' in cleanedCatalog[i], false);
  }
  const parsedBefore = parseCatalogText(JSON.stringify(catalog));
  const parsedAfter = parseCatalogText(JSON.stringify(cleanedCatalog));
  assert.equal(parsedAfter.recipes.length, parsedBefore.recipes.length);
  assert.equal(parsedAfter.invalid, parsedBefore.invalid);
});

test('fork-era sample is cleaned, valid, idempotent, and normalizeImported strips fields', () => {
  const sample = readJson<Record<string, unknown>[]>(path.join(FIXTURES, 'fork-era-sample.json'));
  const original = sample[0];
  const cleaned = stripForkOnly(original);

  assert.equal('nutrition' in cleaned, false);
  assert.equal('ingredients_by_section' in cleaned, false);
  const detailed = cleaned.detailed_ingredients as Record<string, unknown>[];
  assert.equal(detailed.some((d) => 'nutrition_original_index' in d), false);
  assert.equal(invalidReason(cleaned), null);

  // Idempotent: second pass returns same reference
  assert.equal(stripForkOnly(cleaned), cleaned);

  // normalizeImported strips fields
  const normalized = normalizeImported(original as never, 1700000000000) as unknown as Record<string, unknown>;
  assert.equal('nutrition' in normalized, false);
  assert.equal('ingredients_by_section' in normalized, false);
  const normDetailed = normalized.detailed_ingredients as Record<string, unknown>[];
  assert.equal(normDetailed.some((d) => 'nutrition_original_index' in d), false);

  // parseCatalogText on old vs cleaned
  const parsedOld = parseCatalogText(JSON.stringify(sample));
  const parsedNew = parseCatalogText(JSON.stringify([cleaned]));
  assert.equal(parsedOld.recipes.length, 1);
  assert.equal(parsedNew.recipes.length, 1);
  assert.equal(parsedNew.invalid, 0);
});

test('cleanupRecipeRows cleans only matching rows in SQLite and is idempotent', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE recipe (
      id TEXT PRIMARY KEY,
      summary_json TEXT NOT NULL,
      category TEXT NOT NULL,
      diet TEXT NOT NULL,
      origin TEXT NOT NULL,
      variant_of TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE recipe_body (
      recipe_id TEXT PRIMARY KEY,
      body_json TEXT NOT NULL
    );
  `);

  const dirtySummary = JSON.stringify({ id: 'r1', title: 'Dirty', nutrition: { kcal: 100 } });
  const dirtyBody = JSON.stringify({
    instructions: ['Step 1'],
    ingredients_by_section: [{ section: 'A', ingredients: ['1 g x'] }],
    detailed_ingredients: [{ text: '1 g x', nutrition_original_index: 0 }],
  });
  const cleanSummary = JSON.stringify({ id: 'r2', title: 'Clean' });
  const cleanBody = JSON.stringify({
    instructions: ['Step 1'],
    detailed_ingredients: [{ text: '1 g x' }],
  });

  sqlite.prepare('INSERT INTO recipe VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('r1', dirtySummary, 'CAT', 'vegan', 'file', null, 100, 200);
  sqlite.prepare('INSERT INTO recipe_body VALUES (?, ?)').run('r1', dirtyBody);
  sqlite.prepare('INSERT INTO recipe VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('r2', cleanSummary, 'CAT', 'vegan', 'file', null, 100, 200);
  sqlite.prepare('INSERT INTO recipe_body VALUES (?, ?)').run('r2', cleanBody);

  const db: CleanupDbLike = {
    async getAllAsync(sql, params = []) {
      return sqlite.prepare(sql).all(...(params as never[])) as never[];
    },
    async runAsync(sql, params = []) {
      return sqlite.prepare(sql).run(...(params as never[]));
    },
  };

  const first = await cleanupRecipeRows(db);
  assert.deepEqual(first, { summaries: 1, bodies: 1 });

  const r1 = sqlite.prepare('SELECT summary_json, updated_at FROM recipe WHERE id = ?').get('r1') as { summary_json: string; updated_at: number };
  assert.equal(r1.updated_at, 200);
  assert.equal('nutrition' in JSON.parse(r1.summary_json), false);

  const b1 = sqlite.prepare('SELECT body_json FROM recipe_body WHERE recipe_id = ?').get('r1') as { body_json: string };
  const parsedB1 = JSON.parse(b1.body_json);
  assert.equal('ingredients_by_section' in parsedB1, false);
  assert.equal('nutrition_original_index' in parsedB1.detailed_ingredients[0], false);

  const r2 = sqlite.prepare('SELECT summary_json FROM recipe WHERE id = ?').get('r2') as { summary_json: string };
  assert.equal(r2.summary_json, cleanSummary);

  // Second run is a no-op
  const second = await cleanupRecipeRows(db);
  assert.deepEqual(second, { summaries: 0, bodies: 0 });
});

test('CLI preserves shape/indentation, writes archive, and rejects output === input', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-clean-'));
  try {
    const samplePath = path.join(FIXTURES, 'fork-era-sample.json');
    const outPath = path.join(tmpDir, 'cleaned.json');
    const archivePath = path.join(tmpDir, 'archive.json');

    execFileSync(process.execPath, [CLI, samplePath, outPath, '--archive', archivePath], { stdio: 'pipe' });

    const outText = fs.readFileSync(outPath, 'utf8');
    assert.equal(outText.endsWith('\n'), true);
    const cleaned = JSON.parse(outText) as Record<string, unknown>[];
    assert.equal(Array.isArray(cleaned), true);
    assert.equal('nutrition' in cleaned[0], false);

    const archive = readJson<Record<string, unknown>>(archivePath);
    assert.deepEqual(archive['zuppa-di-prova'], extractArchive(readJson<Record<string, unknown>[]>(samplePath)[0]));

    // Rejects output === input
    assert.throws(() => {
      execFileSync(process.execPath, [CLI, outPath, outPath], { stdio: 'pipe' });
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
