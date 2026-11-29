// Usage: NODE_PATH=$PWD/node_modules node scripts/test_ingredient_search.js
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-ingsearch-'));
execFileSync(
  path.join(root, 'node_modules/.bin/tsc'),
  ['--ignoreConfig',
   path.join(root, 'src/utils/ingredientSearch.ts'),
   path.join(root, 'src/utils/catalogNameMatch.ts'),
   '--rootDir', path.join(root, 'src'),
   '--outDir', outDir, '--module', 'commonjs', '--target', 'es2019', '--skipLibCheck'],
  { stdio: 'inherit' }
);
const { searchIngredients } = require(path.join(outDir, 'utils/ingredientSearch.js'));

let passed = 0;
const check = (label, fn) => { fn(); passed++; console.log('ok  ', label); };

const ing = (id, name, aliases = []) => ({
  id,
  name,
  aliases,
  type: 'altro',
  tags: [],
  edible_alone: true,
  default_amount: null,
  default_unit: '',
  purchase_amount: null,
  purchase_unit: '',
  density_g_per_ml: null,
  nutrients: {},
  created_at: 0,
  updated_at: 0,
});

const list = [
  ing('1', 'Mela'),
  ing('2', 'Fagioli neri'),
  ing('3', 'Tofu'),
  ing('4', 'Purè di patate'),
  ing('5', 'Pomodoro', ['pomodori']),
];
const d = i => i.name;
const names = query => searchIngredients(list, query, d).map(i => i.name);

check('query "mela": Mela per primo', () => {
  assert.equal(names('mela')[0], 'Mela');
});

check('query "mele" (plurale): restituisce Mela', () => {
  assert.equal(names('mele')[0], 'Mela');
});

check('query "fagioli": Fagioli neri tra i primi', () => {
  assert.ok(names('fagioli').slice(0, 3).includes('Fagioli neri'));
});

check('query "tofu": Tofu per primo', () => {
  assert.equal(names('tofu')[0], 'Tofu');
});

check('query "pure" (senza accenti): Purè di patate', () => {
  assert.ok(names('pure').includes('Purè di patate'));
});

check('query "pomodori": Pomodoro via alias', () => {
  assert.deepEqual(names('pomodori'), ['Pomodoro']);
});

check('query vuota: []', () => {
  assert.deepEqual(searchIngredients(list, '', d), []);
  assert.deepEqual(searchIngredients(list, '   ', d), []);
});

check('query "xyz": []', () => {
  assert.deepEqual(names('xyz'), []);
});

check('limit rispettato', () => {
  assert.ok(searchIngredients(list, 'o', d, 2).length <= 2);
});

console.log(`\n${passed} test passati`);
