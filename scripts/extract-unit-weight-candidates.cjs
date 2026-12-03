#!/usr/bin/env node
/**
 * Extracts ingredients (fruit, vegetables, and items commonly counted by piece)
 * from src/data/ingredients.seed.json into work/unit-weight-candidates.json
 * so unit_weight_g can be populated externally.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SEED_PATH = path.join(ROOT, 'src/data/ingredients.seed.json');
const OUT_PATH = path.join(ROOT, 'work/unit-weight-candidates.json');

const PRODUCE_TYPES = new Set(['frutta', 'verdura']);
const PIECE_UNITS = new Set(['pz', 'pezzo', 'pezzi', 'uovo', 'uova', 'spicchio', 'spicchi', 'fetta', 'fette']);

const seed = JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));

const candidates = seed
  .filter((entry) => {
    if (PRODUCE_TYPES.has(entry.type)) return true;
    const defUnit = String(entry.default_unit || '').toLowerCase().trim();
    const purUnit = String(entry.purchase_unit || '').toLowerCase().trim();
    return PIECE_UNITS.has(defUnit) || PIECE_UNITS.has(purUnit);
  })
  .map((entry) => ({
    id: entry.id,
    name: entry.name,
    type: entry.type,
  }));

fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
fs.writeFileSync(OUT_PATH, JSON.stringify(candidates, null, 2) + '\n', 'utf8');
console.log(`Extracted ${candidates.length} ingredients to ${path.relative(ROOT, OUT_PATH)}`);
