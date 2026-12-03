import { getDatabase, getWebData, isWebMode, runQueuedTransaction, setWebData, WEB_STORAGE_KEYS } from '../db/database';
import { getSeedVersion, setSeedVersion } from '../db/seedMeta';
import { cleanupRecipeRows, stripForkOnly } from '../utils/recipeCleanup';

export { cleanupRecipeRows, type CleanupDbLike } from '../utils/recipeCleanup';

const RECIPE_CLEANUP_VERSION = 1;
const RECIPE_CLEANUP_KEY = 'recipe_cleanup';

/**
 * One-time migration guarded by `seed_meta` (`recipe_cleanup`).
 */
export async function cleanupRecipesV1(): Promise<void> {
  if ((await getSeedVersion(RECIPE_CLEANUP_KEY)) >= RECIPE_CLEANUP_VERSION) {
    return;
  }

  if (isWebMode()) {
    const catalog = getWebData<Record<string, unknown>[]>(WEB_STORAGE_KEYS.CATALOG, []);
    let changed = false;
    const cleaned = catalog.map((recipe) => {
      const next = stripForkOnly(recipe);
      if (next !== recipe) changed = true;
      return next;
    });
    if (changed) {
      setWebData(WEB_STORAGE_KEYS.CATALOG, cleaned);
    }
  } else {
    const db = getDatabase();
    await runQueuedTransaction(db, async () => {
      await cleanupRecipeRows(db);
    });
  }

  await setSeedVersion(RECIPE_CLEANUP_KEY, RECIPE_CLEANUP_VERSION);
}
