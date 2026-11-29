// Usage: NODE_PATH=$PWD/node_modules node scripts/test_nutrient_scale.js
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-nutrient-'));
execFileSync(
  path.join(root, 'node_modules/.bin/tsc'),
  ['--ignoreConfig', path.join(root, 'src/utils/nutrientScale.ts'),
   '--outDir', outDir, '--module', 'commonjs', '--target', 'es2019', '--skipLibCheck'],
  { stdio: 'inherit' }
);
const { scaleNutrients, nutrientRows, formatNutrientValue, parseGrams } =
  require(path.join(outDir, 'utils/nutrientScale.js'));

// NUTRIENTS order from the source of truth (type-only import in the util, so read it here)
const catalogSrc = fs.readFileSync(path.join(root, 'src/types/catalog.ts'), 'utf8');
const nutrientsMatch = catalogSrc.match(/export const NUTRIENTS = \[([^\]]+)\]/);
const NUTRIENTS = nutrientsMatch[1].split(',').map(s => s.trim().replace(/'/g, ''));

let passed = 0;
const check = (label, fn) => { fn(); passed++; console.log('ok  ', label); };
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

check('scaleNutrients: 150 g su valori per 100 g', () => {
  const out = scaleNutrients({ kcal: 52, fibre: 2.4 }, 150);
  near(out.kcal, 78);
  near(out.fibre, 3.6);
});

check('scaleNutrients: zero preservato', () => {
  assert.strictEqual(scaleNutrients({ grassi: 0 }, 100).grassi, 0);
});

check('scaleNutrients: chiave mancante resta assente', () => {
  const out = scaleNutrients({ kcal: 52 }, 100);
  assert.ok(!('fibre' in out));
});

check('scaleNutrients: grams 0 e -5 -> {}', () => {
  assert.deepEqual(scaleNutrients({ kcal: 52 }, 0), {});
  assert.deepEqual(scaleNutrients({ kcal: 52 }, -5), {});
});

check('parseGrams: virgola decimale', () => {
  assert.strictEqual(parseGrams('100,5'), 100.5);
});

check('parseGrams: vuoto e non numerico -> null', () => {
  assert.strictEqual(parseGrams(''), null);
  assert.strictEqual(parseGrams('abc'), null);
});

check('nutrientRows: 16 righe nell\'ordine di NUTRIENTS', () => {
  const rows = nutrientRows({ kcal: 52 }, 100);
  assert.strictEqual(rows.length, 16);
  assert.deepEqual(rows.map(r => r.key), NUTRIENTS);
  assert.strictEqual(rows.find(r => r.key === 'kcal').value, 52);
  assert.strictEqual(rows.find(r => r.key === 'kcal').unit, 'kcal');
  assert.strictEqual(rows.find(r => r.key === 'fibre').value, undefined);
});

check('formatNutrientValue: kcal con unità', () => {
  const s = formatNutrientValue(78, 'kcal', 'it-IT');
  assert.ok(s.includes('78'), s);
  assert.ok(s.includes('kcal'), s);
});

console.log(`\n${passed} test passati`);
