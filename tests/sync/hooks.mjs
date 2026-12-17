// Test-only module hooks: let the sync modules of src/ run under Node without React Native.
// - extensionless relative imports resolve to .ts files
// - the three modules that touch React Native / the network are replaced by stubs (tests/sync/stubs)
// - JSON files are loaded as modules (the seed files)
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const STUBS = {
  'src/db/database.ts': 'tests/sync/stubs/database.ts',
  'src/db/connection.ts': 'tests/sync/stubs/connection.ts',
  'src/db/ingredientsDb.ts': 'tests/sync/stubs/ingredientsDb.ts',
  'src/theme/categoryColors.ts': 'tests/sync/stubs/categoryColors.ts',
  'src/services/supabaseClient.ts': 'tests/sync/stubs/supabaseClient.ts',
  'src/services/syncAccount.ts': 'tests/sync/stubs/syncAccount.ts',
};

export async function resolve(specifier, context, nextResolve) {
  if (!specifier.startsWith('.') || !context.parentURL) return nextResolve(specifier, context);
  const base = fileURLToPath(new URL(specifier, context.parentURL));
  if (/\.(json|mjs|ts)$/.test(base)) {
    const rel = path.relative(REPO, base).split(path.sep).join('/');
    if (STUBS[rel]) return { url: pathToFileURL(path.join(REPO, STUBS[rel])).href, shortCircuit: true };
    return nextResolve(specifier, context);
  }
  const target = existsSync(base + '.ts') ? base + '.ts' : base;
  const rel = path.relative(REPO, target).split(path.sep).join('/');
  if (STUBS[rel]) return { url: pathToFileURL(path.join(REPO, STUBS[rel])).href, shortCircuit: true };
  return { url: pathToFileURL(target).href, shortCircuit: true };
}

export async function load(url, context, nextLoad) {
  if (url.endsWith('.json')) {
    const source = `export default ${readFileSync(fileURLToPath(url), 'utf8')};`;
    return { format: 'module', source, shortCircuit: true };
  }
  return nextLoad(url, context);
}
