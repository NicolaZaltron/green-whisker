#!/usr/bin/env node
/**
 * Cleans unused fork-only fields (`nutrition`, `ingredients_by_section`,
 * `detailed_ingredients[].nutrition_original_index`) from a recipe JSON file
 * (either an array of recipes or a single recipe object).
 *
 * Usage:
 *   node scripts/clean-recipes.cjs <input.json> <output.json> [--archive <file>] [--dry-run]
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

require.extensions['.ts'] = (m, f) => {
  const out = ts.transpileModule(fs.readFileSync(f, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2019,
      esModuleInterop: true,
    },
  }).outputText;
  m._compile(out, f);
};

const { stripForkOnly, extractArchive } = require(path.join(ROOT, 'src/utils/recipeCleanup.ts'));

function parseArgs(argv) {
  const positional = [];
  let archivePath = null;
  let dryRun = false;

  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--archive') {
      i += 1;
      if (i >= argv.length) {
        throw new Error('--archive requires a file path');
      }
      archivePath = argv[i];
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown flag: ${arg}`);
    } else {
      positional.push(arg);
    }
  }

  if (positional.length < 2) {
    throw new Error('Usage: node scripts/clean-recipes.cjs <input.json> <output.json> [--archive <file>] [--dry-run]');
  }

  return {
    inputPath: path.resolve(positional[0]),
    outputPath: path.resolve(positional[1]),
    archivePath: archivePath ? path.resolve(archivePath) : null,
    dryRun,
  };
}

function detectIndent(raw) {
  const match = raw.match(/^[{\[]\r?\n([ \t]+)"/m);
  return match ? match[1] : 2;
}

function verifyCleaned(original, cleaned) {
  const expected = JSON.parse(JSON.stringify(original));
  delete expected.nutrition;
  delete expected.ingredients_by_section;
  if (Array.isArray(expected.detailed_ingredients)) {
    expected.detailed_ingredients = expected.detailed_ingredients.map((item) => {
      if (item && typeof item === 'object') {
        const copy = { ...item };
        delete copy.nutrition_original_index;
        return copy;
      }
      return item;
    });
  }
  assert.deepStrictEqual(JSON.parse(JSON.stringify(cleaned)), expected);
}

function main() {
  const { inputPath, outputPath, archivePath, dryRun } = parseArgs(process.argv);

  if (inputPath === outputPath) {
    throw new Error('Output path must be different from input path');
  }

  const rawText = fs.readFileSync(inputPath, 'utf8');
  const indent = detectIndent(rawText);
  const hasTrailingNewline = rawText.endsWith('\n');
  const parsed = JSON.parse(rawText);

  const isArray = Array.isArray(parsed);
  const recipes = isArray ? parsed : [parsed];

  let touched = 0;
  const archive = {};
  const cleanedList = recipes.map((recipe, idx) => {
    const cleaned = stripForkOnly(recipe);
    if (cleaned !== recipe) {
      touched += 1;
    }
    verifyCleaned(recipe, cleaned);

    if (archivePath) {
      const entry = extractArchive(recipe);
      if (entry) {
        const key = recipe && typeof recipe.id === 'string' && recipe.id ? recipe.id : `index_${idx}`;
        archive[key] = entry;
      }
    }
    return cleaned;
  });

  const outputData = isArray ? cleanedList : cleanedList[0];
  const outText = JSON.stringify(outputData, null, indent) + (hasTrailingNewline ? '\n' : '');

  const beforeBytes = Buffer.byteLength(rawText, 'utf8');
  const afterBytes = Buffer.byteLength(outText, 'utf8');
  const savedBytes = beforeBytes - afterBytes;
  const pct = beforeBytes > 0 ? ((savedBytes / beforeBytes) * 100).toFixed(2) : '0.00';

  if (!dryRun) {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, outText, 'utf8');

    if (archivePath) {
      fs.mkdirSync(path.dirname(archivePath), { recursive: true });
      fs.writeFileSync(archivePath, JSON.stringify(archive, null, 2) + '\n', 'utf8');
    }
  }

  console.log(
    `${dryRun ? '[dry-run] ' : ''}Recipes: ${recipes.length}, touched: ${touched}, bytes: ${beforeBytes} -> ${afterBytes} (saved ${savedBytes} bytes, ${pct}%)`
  );
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
