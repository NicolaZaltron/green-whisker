#!/usr/bin/env node
// Removes the per-serving nutrition estimates from a recipe file (deterministic, no network, no LLM).
//
// Usage:
//   node scripts/strip-recipe-nutrition.cjs <input.json> <output.json> [--with-metadata]
//
// Removes nutrition.per_serving and nutrition.estimated_per_serving from every recipe.
// --with-metadata also removes the other keys of the nutrition block (status, serving_basis, ...), which describe
// those estimates. A nutrition block left empty is removed entirely.
// The input file is never modified: the script refuses to write over it. It checks that every field other than
// the removed ones is unchanged, and prints a report.
const fs = require('fs');
const path = require('path');

const REMOVED = ['per_serving', 'estimated_per_serving'];

function main() {
  const args = process.argv.slice(2);
  const withMetadata = args.includes('--with-metadata');
  const [input, output] = args.filter(a => !a.startsWith('--'));
  if (!input || !output) {
    console.error('Usage: node scripts/strip-recipe-nutrition.cjs <input.json> <output.json> [--with-metadata]');
    process.exit(2);
  }
  if (path.resolve(input) === path.resolve(output)) {
    console.error('Refusing to write over the input file: choose another output path.');
    process.exit(2);
  }

  const raw = fs.readFileSync(input, 'utf8');
  const data = JSON.parse(raw);
  const isArray = Array.isArray(data);
  const recipes = isArray ? data : Object.values(data);

  const stats = { recipes: recipes.length, withNutrition: 0, perServingValuesRemoved: 0, estimatesRemoved: 0, metadataKeysRemoved: 0, emptyBlocksRemoved: 0 };
  const cleaned = recipes.map(recipe => {
    const copy = JSON.parse(JSON.stringify(recipe));
    const nutrition = copy.nutrition;
    if (!nutrition || typeof nutrition !== 'object') return copy;
    stats.withNutrition++;
    if (nutrition.per_serving && Object.values(nutrition.per_serving).some(v => v !== null)) stats.perServingValuesRemoved++;
    if (nutrition.estimated_per_serving && Object.values(nutrition.estimated_per_serving).some(v => v !== null)) stats.estimatesRemoved++;
    for (const key of REMOVED) delete nutrition[key];
    if (withMetadata) {
      stats.metadataKeysRemoved += Object.keys(nutrition).length;
      for (const key of Object.keys(nutrition)) delete nutrition[key];
    }
    if (Object.keys(nutrition).length === 0) {
      delete copy.nutrition;
      stats.emptyBlocksRemoved++;
    }
    return copy;
  });

  // Verification: nothing outside the nutrition block changed, and the removed keys are gone
  const strip = (r) => {
    const c = JSON.parse(JSON.stringify(r));
    if (c.nutrition) for (const key of REMOVED) delete c.nutrition[key];
    if (withMetadata) delete c.nutrition;
    if (c.nutrition && Object.keys(c.nutrition).length === 0) delete c.nutrition;
    return c;
  };
  for (let i = 0; i < recipes.length; i++) {
    const expected = JSON.stringify(strip(recipes[i]));
    const actual = JSON.stringify(cleaned[i]);
    if (expected !== actual) throw new Error(`Verification failed on recipe ${recipes[i].id ?? i}: unexpected change`);
    if (cleaned[i].nutrition && REMOVED.some(key => cleaned[i].nutrition[key] !== undefined)) {
      throw new Error(`Verification failed on recipe ${recipes[i].id ?? i}: a removed key is still present`);
    }
  }

  const out = isArray ? cleaned : Object.fromEntries(Object.keys(data).map((k, i) => [k, cleaned[i]]));
  // Same indentation as the input, so the only difference in the file is the removed content
  const indentMatch = raw.match(/\n( +)\S/);
  const indent = indentMatch ? indentMatch[1].length : 2;
  const text = JSON.stringify(out, null, indent) + '\n';
  fs.writeFileSync(output, text);

  const before = Buffer.byteLength(raw, 'utf8');
  const after = Buffer.byteLength(text, 'utf8');
  console.log(JSON.stringify({ input, output, withMetadata, ...stats, bytesBefore: before, bytesAfter: after,
    savedPercent: Number(((before - after) / before * 100).toFixed(1)) }, null, 2));
}

main();
