// Usage: node scripts/test_recipe_card_size.js
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-cardsize-'));
execFileSync(
  path.join(root, 'node_modules/.bin/tsc'),
  ['--ignoreConfig', path.join(root, 'src/utils/recipeCardSize.ts'),
   '--rootDir', path.join(root, 'src'),
   '--outDir', outDir, '--module', 'commonjs', '--target', 'es2019', '--skipLibCheck'],
  { stdio: 'inherit' }
);
const { parseRecipeCardSize, RECIPE_CARD_IMAGE_HEIGHT, DEFAULT_RECIPE_CARD_SIZE } = require(path.join(outDir, 'utils/recipeCardSize.js'));
fs.rmSync(outDir, { recursive: true, force: true });

let failed = 0;
const check = (label, fn) => {
  try { fn(); console.log('ok  ', label); } catch (e) { failed++; console.log('FAIL', label, '\n     ', e.message); }
};

check('il default è grande', () => assert.strictEqual(DEFAULT_RECIPE_CARD_SIZE, 'large'));
check('valori salvati validi vengono letti', () => {
  assert.strictEqual(parseRecipeCardSize('small'), 'small');
  assert.strictEqual(parseRecipeCardSize('medium'), 'medium');
  assert.strictEqual(parseRecipeCardSize('large'), 'large');
});
check('valore mancante o sconosciuto: default grande', () => {
  assert.strictEqual(parseRecipeCardSize(null), 'large');
  assert.strictEqual(parseRecipeCardSize('huge'), 'large');
});
check('la media è circa due terzi della grande, la piccola non ha foto', () => {
  assert.strictEqual(RECIPE_CARD_IMAGE_HEIGHT.large, 160);
  assert.ok(Math.abs(RECIPE_CARD_IMAGE_HEIGHT.medium - (160 * 2) / 3) < 2);
  assert.strictEqual(RECIPE_CARD_IMAGE_HEIGHT.small, 0);
});

if (failed > 0) process.exit(1);
console.log('\nTest passati');
