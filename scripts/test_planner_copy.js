// Usage: node scripts/test_planner_copy.js
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-copy-'));
execFileSync(
  path.join(root, 'node_modules/.bin/tsc'),
  ['--ignoreConfig', path.join(root, 'src/utils/plannerCopy.ts'),
   '--rootDir', path.join(root, 'src'),
   '--outDir', outDir, '--module', 'commonjs', '--target', 'es2019', '--skipLibCheck'],
  { stdio: 'inherit' }
);
const { buildEntryCopies, entriesWithSameEntry } = require(path.join(outDir, 'utils/plannerCopy.js'));
fs.rmSync(outDir, { recursive: true, force: true });

let passed = 0;
let failed = 0;
const check = (label, fn) => {
  try {
    fn();
    passed++;
    console.log('ok  ', label);
  } catch (e) {
    failed++;
    console.log('FAIL', label, '\n     ', e.message);
  }
};

// Targets on the entry's own meal, one per date
const onSameMeal = dates => dates.map(date => ({ date, slot: 'pranzo' }));

const entry = {
  id: 'plan-2026-12-01-pranzo-abc',
  date: '2026-12-01',
  slot: 'pranzo',
  kind: 'ingredient',
  ingredient_id: 'cooked_chickpeas',
  amount: 100,
  unit: 'g',
  servings: 2,
  created_at: 1,
};

check('una copia per ogni giorno scelto, stesso pasto e stesso contenuto', () => {
  const copies = buildEntryCopies(entry, onSameMeal(['2026-12-02', '2026-12-04']), 1000);
  assert.strictEqual(copies.length, 2);
  assert.deepStrictEqual(copies.map(c => c.date), ['2026-12-02', '2026-12-04']);
  for (const c of copies) {
    assert.strictEqual(c.slot, 'pranzo');
    assert.strictEqual(c.ingredient_id, 'cooked_chickpeas');
    assert.strictEqual(c.amount, 100);
    assert.strictEqual(c.unit, 'g');
  }
});

check('gli id delle copie sono diversi tra loro e dall\'originale', () => {
  const copies = buildEntryCopies(entry, onSameMeal(['2026-12-02', '2026-12-03', '2026-12-04']), 1000);
  const ids = new Set([entry.id, ...copies.map(c => c.id)]);
  assert.strictEqual(ids.size, 4);
});

check('il giorno dell\'originale viene saltato (non sovrascriverebbe la voce)', () => {
  const copies = buildEntryCopies(entry, onSameMeal(['2026-12-01', '2026-12-02']), 1000);
  assert.deepStrictEqual(copies.map(c => c.date), ['2026-12-02']);
});

check('giorni duplicati producono una sola copia', () => {
  const copies = buildEntryCopies(entry, onSameMeal(['2026-12-02', '2026-12-02']), 1000);
  assert.strictEqual(copies.length, 1);
});

check('stesso giorno, altro pasto: la copia è ammessa (pranzo -> cena)', () => {
  const copies = buildEntryCopies(entry, [{ date: '2026-12-01', slot: 'cena' }], 1000);
  assert.deepStrictEqual(copies.map(c => [c.date, c.slot]), [['2026-12-01', 'cena']]);
});

check('stesso pasto e giorno dell\'originale: nessuna copia', () => {
  assert.strictEqual(buildEntryCopies(entry, [{ date: '2026-12-01', slot: 'pranzo' }], 1000).length, 0);
});

check('nessun giorno scelto: nessuna copia', () => {
  assert.deepStrictEqual(buildEntryCopies(entry, [], 1000), []);
});

check('l\'originale non viene modificato', () => {
  buildEntryCopies(entry, onSameMeal(['2026-12-02']), 1000);
  assert.strictEqual(entry.date, '2026-12-01');
  assert.strictEqual(entry.id, 'plan-2026-12-01-pranzo-abc');
});

check('giorni in cui la stessa voce è già nello stesso pasto vengono rilevati', () => {
  const plans = [
    { ...entry, id: 'a', date: '2026-12-02' },                 // stessa voce, stesso pasto
    { ...entry, id: 'b', date: '2026-12-03', slot: 'cena' },   // stesso ingrediente, altro pasto
    { ...entry, id: 'c', date: '2026-12-04', ingredient_id: 'altro' }, // altro prodotto
  ];
  const found = entriesWithSameEntry(entry, plans, ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
  assert.deepStrictEqual(found.map(e => e.id), ['a']);
});

check('ready e recipe con lo stesso id numerico non sono considerati la stessa voce', () => {
  const ready = { ...entry, id: 'r', kind: 'ready', ready_meal_id: 'x', ingredient_id: undefined };
  const plans = [{ ...entry, id: 'p', date: '2026-12-02', kind: 'ingredient', ingredient_id: 'x' }];
  assert.strictEqual(entriesWithSameEntry(ready, plans, ['2026-12-02']).length, 0);
});

console.log(`\n${passed} test passati, ${failed} falliti`);
if (failed > 0) process.exit(1);
