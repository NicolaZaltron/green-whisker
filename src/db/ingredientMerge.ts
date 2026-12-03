// Seed wins (decision 9 in docs/plan-sync-supabase.md): a user ingredient with the same name as a seed
// ingredient is merged into the seed one. The user row is removed; its planner references and its
// aliases move to the seed row. With sync on, the merge is recorded so that other devices do the same.
import { isSyncEnabled } from './syncSchema';

/**
 * Merges the user ingredient `userId` into the seed ingredient `seedId`.
 * remote = true: called by the pull. The outbox triggers are off there, so the delete is queued by hand,
 * and the planner remap is local only (each device does its own).
 * remote = false: called by the seed update on this device. The triggers queue the changes.
 */
export async function mergeUserIntoSeed(db: any, userId: string, seedId: string, remote: boolean): Promise<void> {
  if (userId === seedId) return;
  if (await isSyncEnabled(db)) {
    await db.runAsync('INSERT OR REPLACE INTO sync_remap (from_id, to_id) VALUES (?, ?)', [userId, seedId]);
  }
  await db.runAsync('UPDATE meal_plan SET ingredient_id = ? WHERE ingredient_id = ?', [seedId, userId]);
  // Recipe ingredient lines would be deleted by the cascade below: they move to the seed too
  await db.runAsync('UPDATE recipe_ingredient SET ingredient_id = ? WHERE ingredient_id = ?', [seedId, userId]);
  // User aliases move to the seed row. An alias key already owned by the seed (or another ingredient) is kept as is
  await db.runAsync(
    `INSERT OR IGNORE INTO ingredient_alias (alias_key, ingredient_id, source)
     SELECT alias_key, ?, 'user' FROM ingredient_alias WHERE ingredient_id = ? AND source = 'user'`,
    [seedId, userId],
  );
  // Cascades to the user row's nutrition and aliases
  const existing = await db.getFirstAsync('SELECT id FROM ingredient WHERE id = ?', [userId]);
  if (existing) await db.runAsync('DELETE FROM ingredient WHERE id = ?', [userId]);
  if (remote && (await isSyncEnabled(db))) {
    await db.runAsync(
      "INSERT INTO sync_outbox (entity, row_id, op, queued_at) VALUES ('ingredient', ?, 'delete', CAST(strftime('%s', 'now') AS INTEGER) * 1000)",
      [userId],
    );
  }
}

/** The id a device-local reference should use: the merged-into id when the row was merged away. */
export async function resolveMergedId(db: any, id: string | null | undefined): Promise<string | null> {
  if (!id) return null;
  const row = await db.getFirstAsync('SELECT to_id FROM sync_remap WHERE from_id = ?', [id]);
  return row ? row.to_id : id;
}

/**
 * Same as mergeUserIntoSeed, for a ready meal: the planner entries that use the user meal move to the seed
 * meal, then the user meal is removed (with the same remote and local rules).
 */
export async function mergeReadyMealIntoSeed(db: any, userId: string, seedId: string, remote: boolean): Promise<void> {
  if (userId === seedId) return;
  const enabled = await isSyncEnabled(db);
  if (enabled) {
    await db.runAsync('INSERT OR REPLACE INTO sync_remap (from_id, to_id) VALUES (?, ?)', [userId, seedId]);
  }
  await db.runAsync('UPDATE meal_plan SET ready_meal_id = ? WHERE ready_meal_id = ?', [seedId, userId]);
  const existing = await db.getFirstAsync('SELECT id FROM ready_meal WHERE id = ?', [userId]);
  if (existing) await db.runAsync('DELETE FROM ready_meal WHERE id = ?', [userId]);
  if (remote && enabled) {
    await db.runAsync(
      "INSERT INTO sync_outbox (entity, row_id, op, queued_at) VALUES ('ready_meal', ?, 'delete', CAST(strftime('%s', 'now') AS INTEGER) * 1000)",
      [userId],
    );
  }
}

/**
 * A user recipe with the title of a bundled recipe is merged into the bundled one (seed wins). Its planner
 * entries move to the bundled recipe. The cascade removes the user recipe's body and ingredient lines.
 */
export async function mergeRecipeIntoSeed(db: any, userId: string, seedId: string, remote: boolean): Promise<void> {
  if (userId === seedId) return;
  const enabled = await isSyncEnabled(db);
  if (enabled) {
    await db.runAsync('INSERT OR REPLACE INTO sync_remap (from_id, to_id) VALUES (?, ?)', [userId, seedId]);
  }
  await db.runAsync('UPDATE meal_plan SET recipe_id = ? WHERE recipe_id = ?', [seedId, userId]);
  // Favorite and note of the user recipe move to the seed one (the cascade below would drop them)
  await db.runAsync(
    'INSERT OR IGNORE INTO favorite (recipe_id, created_at) SELECT ?, created_at FROM favorite WHERE recipe_id = ?',
    [seedId, userId],
  );
  const userNote = await db.getFirstAsync('SELECT notes FROM recipe_note WHERE recipe_id = ?', [userId]);
  if (userNote && userNote.notes.trim()) {
    const seedNote = await db.getFirstAsync('SELECT notes FROM recipe_note WHERE recipe_id = ?', [seedId]);
    if (seedNote && seedNote.notes.trim()) {
      await db.runAsync('UPDATE recipe_note SET notes = notes || char(10) || ?, updated_at = ? WHERE recipe_id = ?', [userNote.notes, Date.now(), seedId]);
    } else {
      await db.runAsync(
        'INSERT INTO recipe_note (recipe_id, notes, updated_at) VALUES (?, ?, ?) ON CONFLICT(recipe_id) DO UPDATE SET notes = excluded.notes, updated_at = excluded.updated_at',
        [seedId, userNote.notes, Date.now()],
      );
    }
  }
  const existing = await db.getFirstAsync('SELECT id FROM recipe WHERE id = ?', [userId]);
  if (existing) await db.runAsync('DELETE FROM recipe WHERE id = ?', [userId]);
  if (remote && enabled) {
    await db.runAsync(
      "INSERT INTO sync_outbox (entity, row_id, op, queued_at) VALUES ('recipe', ?, 'delete', CAST(strftime('%s', 'now') AS INTEGER) * 1000)",
      [userId],
    );
  }
}
