// Lists the ingredients that are NOT edible alone (edible_alone = 0), grouped by type, to re-check them quickly.
// Usage:
//   node scripts/list_non_edible_alone.js <greenwhisker.db>   read the SQLite database of the app (table ingredient)
//   node scripts/list_non_edible_alone.js --seed              read src/data/ingredients.seed.json (bundled seed only)
// Add --json to print JSON instead of text.
// The device database is a single file: copy it together with greenwhisker.db-wal, if present, or recent edits are missed.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const asJson = args.includes('--json');
const useSeed = args.includes('--seed');
const dbArg = args.find(a => !a.startsWith('--'));

if (!useSeed && !dbArg) {
  console.error('Usage: node scripts/list_non_edible_alone.js <greenwhisker.db> | --seed [--json]');
  process.exit(1);
}

function fromDatabase(file) {
  const sql = `SELECT id, name, type, tags, default_amount, default_unit, source
    FROM ingredient WHERE edible_alone = 0 ORDER BY type, name COLLATE NOCASE;`;
  const out = execFileSync('sqlite3', ['-readonly', '-json', file, sql], { encoding: 'utf-8' }).trim();
  const rows = out ? JSON.parse(out) : [];
  return rows.map(r => ({ ...r, tags: safeTags(r.tags) }));
}

function fromSeed(file) {
  const seed = JSON.parse(fs.readFileSync(file, 'utf-8'));
  return seed
    .filter(e => e.edible_alone === false)
    .map(e => ({
      id: e.id,
      name: e.name,
      type: e.type,
      tags: e.tags ?? [],
      default_amount: e.default_amount ?? null,
      default_unit: e.default_unit ?? '',
      source: 'seed',
    }))
    .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name, 'it'));
}

function safeTags(raw) {
  try {
    return JSON.parse(raw || '[]');
  } catch {
    return [];
  }
}

const items = useSeed
  ? fromSeed(path.join(root, 'src/data/ingredients.seed.json'))
  : fromDatabase(dbArg);

if (asJson) {
  console.log(JSON.stringify(items, null, 2));
  process.exit(0);
}

const byType = new Map();
for (const item of items) {
  if (!byType.has(item.type)) byType.set(item.type, []);
  byType.get(item.type).push(item);
}

console.log(`Ingredienti non edible alone: ${items.length}`);
for (const [type, list] of byType) {
  console.log(`\n## ${type} (${list.length})`);
  for (const item of list) {
    const portion = item.default_amount != null ? ` · ${item.default_amount} ${item.default_unit}`.trimEnd() : '';
    const tags = item.tags.length ? ` · ${item.tags.join(', ')}` : '';
    const origin = item.source === 'user' ? ' [utente]' : '';
    console.log(`- ${item.name}  [${item.id}]${origin}${portion}${tags}`);
  }
}
