#!/usr/bin/env node
/**
 * Imports unit_weight_g values from work/unit-weight-candidates copy.json
 * into src/data/ingredients.seed.json.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SEED_PATH = path.join(ROOT, 'src/data/ingredients.seed.json');
const WEIGHTS_PATH = path.join(ROOT, 'work/unit-weight-candidates copy.json');

const weightsList = JSON.parse(fs.readFileSync(WEIGHTS_PATH, 'utf8'));
const weightById = new Map();
for (const entry of weightsList) {
  if (entry && typeof entry.id === 'string' && typeof entry.unit_weight_g === 'number' && entry.unit_weight_g > 0) {
    weightById.set(entry.id, entry.unit_weight_g);
  }
}

const seed = JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));
let updated = 0;
for (const entry of seed) {
  const w = weightById.get(entry.id);
  if (w !== undefined) {
    entry.unit_weight_g = w;
    updated++;
  }
}

fs.writeFileSync(SEED_PATH, JSON.stringify(seed, null, 2) + '\n', 'utf8');
console.log(`Updated ${updated} ingredients with unit_weight_g (from ${weightById.size} weights)`);
