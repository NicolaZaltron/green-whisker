// Cloud sync engine (fasi 3, 4 e 5 di docs/plan-sync-supabase.md). One code path for every synced entity.
// Push: the outbox entries are sent, the last operation per row wins; deletes are soft (deleted_at).
// Pull: rows changed since the cursor are applied locally, with the outbox triggers off (runRemoteApply).
// A row with a local change not yet pushed is not overwritten by the pull: the local change goes first.
import { getDatabase, isWebMode, runQueuedTransaction } from '../db/database';
import { ensureSyncTables, isSyncEnabled, runRemoteApply } from '../db/syncSchema';
import { getSupabase, loadSupabaseConfig } from './supabaseClient';
import { getSyncState } from './syncAccount';
import { SKIP, SYNC_ENTITY_CONFIGS, type EntityConfig } from './syncEntities';
import { emitSyncActivity, emitSyncApplied } from './syncEvents';
import { resolveMergedId } from '../db/ingredientMerge';
import { startPerformanceSpan } from '../utils/performanceLogging';

const PAGE = 500;
// Rows committed late with an older updated_at are still read: the cursor is moved back by this margin
const OVERLAP_MS = 10_000;

export interface SyncResult {
  skipped?: 'web' | 'not_configured' | 'inactive';
  pushed: number;
  pulled: number;
}

// Calls run one after the other: a push and a pull never overlap
let chain: Promise<unknown> = Promise.resolve();

export function syncNow(source = 'unspecified'): Promise<SyncResult> {
  const requestedAt = Date.now();
  const span = startPerformanceSpan('sync', 'sync_now', { source });
  const runQueuedSync = async () => {
    span.mark('sync_queue_released', { queueWaitMs: Date.now() - requestedAt });
    let activityStarted = false;
    try {
      const result = await runSync(() => {
        activityStarted = true;
        emitSyncActivity(true);
      });
      span.finish({
        ok: true,
        skipped: result.skipped ?? null,
        pushed: result.pushed,
        pulled: result.pulled,
      });
      return result;
    } catch (error) {
      span.finish({ ok: false, error: error instanceof Error ? error.message : String(error) });
      throw error;
    } finally {
      if (activityStarted) emitSyncActivity(false);
    }
  };
  const next = chain.then(runQueuedSync, runQueuedSync);
  chain = next.catch(() => undefined);
  return next;
}

export interface SyncStatus {
  at: number;
  ok: boolean;
  errors: string[];
}
let lastStatus: SyncStatus | null = null;

/** Outcome of the last sync run that actually ran (null before the first one). Shown in the settings. */
export function getLastSyncStatus(): SyncStatus | null {
  return lastStatus;
}

async function runSync(onActivityStart: () => void): Promise<SyncResult> {
  if (isWebMode()) return { skipped: 'web', pushed: 0, pulled: 0 };
  await loadSupabaseConfig();
  const sb = getSupabase();
  if (!sb) return { skipped: 'not_configured', pushed: 0, pulled: 0 };
  // Local check first: with sync off there is no network call (the scheduler runs every minute)
  if (!(await isSyncEnabled(getDatabase()))) return { skipped: 'inactive', pushed: 0, pulled: 0 };
  const state = await getSyncState({ maxAgeMs: 10 * 60_000 });
  if (!state.signedIn || !state.householdId || !state.enabled) {
    return { skipped: 'inactive', pushed: 0, pulled: 0 };
  }
  onActivityStart();
  const db = getDatabase();
  await ensureSyncTables(db);
  let pushed = 0;
  let pulled = 0;
  const errors: string[] = [];
  // Each step is isolated: a failure in one entity or in a pull does not stop the others
  const attempt = async (label: string, step: () => Promise<number>): Promise<number> => {
    try {
      return await step();
    } catch (e: any) {
      const message = `${label}: ${e?.message ?? String(e)}`;
      console.warn('Sincronizzazione', message);
      errors.push(message);
      return 0;
    }
  };
  for (const config of SYNC_ENTITY_CONFIGS) {
    pushed += await attempt(`invio ${config.table}`, async () => {
      const result = await push(sb, db, state.householdId as string, config);
      errors.push(...result.errors);
      return result.sent;
    });
    pulled += await attempt(`ricezione ${config.table}`, () => pull(sb, db, state.householdId as string, config));
    // Whatever the pull queued (e.g. the removal of a merged duplicate) goes out in the same run
    pushed += await attempt(`invio ${config.table}`, async () => {
      const result = await push(sb, db, state.householdId as string, config);
      errors.push(...result.errors);
      return result.sent;
    });
  }
  // Deferred rows whose references arrived in this run (or earlier) are applied now. A few passes: an
  // applied row can unblock another one (e.g. a planner entry waiting for a recipe that waited for an ingredient)
  for (let pass = 0; pass < 3; pass++) {
    if ((await attempt('righe in attesa', () => retryDeferred(db))) === 0) break;
  }
  lastStatus = { at: Date.now(), ok: errors.length === 0, errors };
  return { pushed, pulled };
}

// Sends the outbox of one entity. A batch that fails is sent row by row, so one bad row never holds back the
// others. Only the rows the server accepted leave the outbox: the others are kept and retried on the next run.
async function push(
  sb: any,
  db: any,
  householdId: string,
  config: EntityConfig,
): Promise<{ sent: number; errors: string[] }> {
  const pending: { seq: number; row_id: string; op: string }[] = await db.getAllAsync(
    'SELECT seq, row_id, op FROM sync_outbox WHERE entity = ? ORDER BY seq',
    [config.entity],
  );
  const errors: string[] = [];
  if (pending.length === 0) return { sent: 0, errors };
  // Only entries up to this seq are removed at the end: entries queued during the push stay for the next run
  const maxSeq = pending[pending.length - 1].seq;
  const lastOp = new Map<string, string>();
  for (const p of pending) lastOp.set(p.row_id, p.op);

  const upserts: Record<string, unknown>[] = [];
  const deletes: string[] = [];
  const skipped = new Set<string>();
  for (const [id, op] of lastOp) {
    if (op === 'delete') {
      deletes.push(id);
      continue;
    }
    const payload = await config.load(db, id);
    if (payload === SKIP) {
      skipped.add(id);
      continue;
    }
    // An upsert whose row is gone locally is followed by a delete entry: treat it as a delete
    if (payload === null) {
      deletes.push(id);
      continue;
    }
    upserts.push({ ...payload, household_id: householdId, deleted_at: null });
  }

  const accepted = new Set<string>(skipped);
  // The server returns the updated_at of each row it wrote: recorded, so our own write is not read back as a change
  const serverStamps = new Map<string, string>();
  const onConflict = { onConflict: 'household_id,id' };
  for (let i = 0; i < upserts.length; i += PAGE) {
    const chunk = upserts.slice(i, i + PAGE);
    const { data, error } = await sb.from(config.table).upsert(chunk, onConflict).select('id, updated_at');
    if (!error) {
      for (const d of data ?? []) serverStamps.set(d.id, d.updated_at);
      for (const row of chunk) accepted.add(row.id as string);
      continue;
    }
    for (const row of chunk) {
      const { data: rowData, error: rowError } = await sb.from(config.table).upsert([row], onConflict).select('id, updated_at');
      if (rowError) errors.push(`${config.table} ${row.id}: ${rowError.message}`);
      else {
        for (const d of rowData ?? []) serverStamps.set(d.id, d.updated_at);
        accepted.add(row.id as string);
      }
    }
  }
  const now = new Date().toISOString();
  for (let i = 0; i < deletes.length; i += PAGE) {
    const chunk = deletes.slice(i, i + PAGE);
    const { data, error } = await sb.from(config.table).update({ deleted_at: now }).eq('household_id', householdId).in('id', chunk).select('id, updated_at');
    if (!error) {
      for (const d of data ?? []) serverStamps.set(d.id, d.updated_at);
      for (const id of chunk) accepted.add(id);
      continue;
    }
    for (const id of chunk) {
      const { data: rowData, error: rowError } = await sb.from(config.table).update({ deleted_at: now }).eq('household_id', householdId).eq('id', id).select('id, updated_at');
      if (rowError) errors.push(`${config.table} ${id}: ${rowError.message}`);
      else {
        for (const d of rowData ?? []) serverStamps.set(d.id, d.updated_at);
        accepted.add(id);
      }
    }
  }

  // One queued transaction: these writes never mix with a transaction opened by the screens, and the
  // server stamps and the outbox cleanup are recorded together (or not at all)
  if (serverStamps.size > 0 || accepted.size > 0) {
    await runQueuedTransaction(db, async () => {
      for (const [id, stamp] of serverStamps) {
        await db.runAsync('INSERT OR REPLACE INTO sync_state (entity, row_id, server_updated_at) VALUES (?, ?, ?)', [config.entity, id, stamp]);
      }
      for (const id of accepted) {
        await db.runAsync('DELETE FROM sync_outbox WHERE entity = ? AND row_id = ? AND seq <= ?', [config.entity, id, maxSeq]);
      }
    });
  }
  return { sent: accepted.size, errors };
}

// Value quoted for a PostgREST or() filter: commas, dots, colons and parentheses are reserved there
function pgrstQuote(v: string): string {
  return '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

// Pages through the rows changed since the cursor with a keyset on (updated_at, id): each page starts strictly
// after the last row of the previous one, so the loop always moves forward even when many rows share the
// overlap window (e.g. 500+ rows written by one upsert). The overlap is applied once, to the first page.
async function pull(sb: any, db: any, householdId: string, config: EntityConfig): Promise<number> {
  const cursor = await db.getFirstAsync('SELECT updated_at FROM sync_cursor WHERE entity = ?', [config.entity]);
  const since: string = cursor?.updated_at ?? '1970-01-01T00:00:00.000Z';
  let keyTs = new Date(parseTs(since) - OVERLAP_MS).toISOString();
  let keyId = '';
  let newestSeen = since;
  let total = 0;
  const changedIds: string[] = [];
  for (;;) {
    const { data, error } = await sb
      .from(config.table)
      .select('*')
      .eq('household_id', householdId)
      .or(`updated_at.gt.${pgrstQuote(keyTs)},and(updated_at.eq.${pgrstQuote(keyTs)},id.gt.${pgrstQuote(keyId)})`)
      .order('updated_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(PAGE);
    if (error) throw error;
    const rows = (data ?? []) as Record<string, any>[];
    if (rows.length === 0) break;
    const last = rows[rows.length - 1];
    // The cursor never moves back: the overlap window re-reads rows already applied
    if (last.updated_at > newestSeen) newestSeen = last.updated_at;
    const applied = await applyRemote(db, config, rows, newestSeen);
    total += applied.changed.length;
    changedIds.push(...applied.changed);
    if (rows.length < PAGE) break;
    // Raw server value (microseconds kept): the next page starts right after this row
    keyTs = last.updated_at;
    keyId = last.id;
  }
  if (total > 0) emitSyncApplied(config.entity, changedIds);
  return total;
}

// Server timestamps have microseconds; JS dates keep milliseconds
function parseTs(ts: string): number {
  return Date.parse(ts.slice(0, 23) + 'Z');
}

// Applies a page of remote rows. Returns how many rows actually changed here: a row already applied with the
// same server updated_at (a re-read from the overlap window) is skipped, and a deferred row is not a change yet.
async function applyRemote(db: any, config: EntityConfig, rows: Record<string, any>[], cursorTs: string): Promise<{ changed: string[] }> {
  const changed: string[] = [];
  await runQueuedTransaction(db, () =>
    runRemoteApply(db, async () => {
      for (const r of rows) {
        const known = await db.getFirstAsync(
          'SELECT server_updated_at FROM sync_state WHERE entity = ? AND row_id = ?',
          [config.entity, r.id],
        );
        if (known && known.server_updated_at === r.updated_at) continue;
        const pending = await db.getFirstAsync(
          'SELECT 1 AS found FROM sync_outbox WHERE entity = ? AND row_id = ? LIMIT 1',
          [config.entity, r.id],
        );
        if (pending) continue;
        if (r.deleted_at) {
          await config.remove(db, r.id);
          await db.runAsync('DELETE FROM sync_deferred WHERE entity = ? AND row_id = ?', [config.entity, r.id]);
        } else {
          // false: a reference this device does not have yet. The row is kept and retried on every run, so it is never lost
          const applied = await config.apply(db, r);
          if (!applied) {
            await db.runAsync('INSERT OR REPLACE INTO sync_deferred (entity, row_id, payload) VALUES (?, ?, ?)', [config.entity, r.id, JSON.stringify(r)]);
            continue;
          }
          await db.runAsync('DELETE FROM sync_deferred WHERE entity = ? AND row_id = ?', [config.entity, r.id]);
        }
        changed.push(r.id);
        await db.runAsync(
          'INSERT OR REPLACE INTO sync_state (entity, row_id, server_updated_at) VALUES (?, ?, ?)',
          [config.entity, r.id, r.updated_at],
        );
      }
      await db.runAsync(
        'INSERT OR REPLACE INTO sync_cursor (entity, updated_at) VALUES (?, ?)',
        [config.entity, cursorTs],
      );
    }),
  );
  return { changed };
}

// Applies the deferred rows of every entity, in the entity order. Returns how many were applied.
async function retryDeferred(db: any): Promise<number> {
  let applied = 0;
  for (const config of SYNC_ENTITY_CONFIGS) {
    const rows: { row_id: string; payload: string }[] = await db.getAllAsync(
      'SELECT row_id, payload FROM sync_deferred WHERE entity = ?',
      [config.entity],
    );
    if (rows.length === 0) continue;
    await runQueuedTransaction(db, () =>
      runRemoteApply(db, async () => {
        for (const d of rows) {
          const r = JSON.parse(d.payload);
          if (await config.apply(db, r)) {
            await db.runAsync('DELETE FROM sync_deferred WHERE entity = ? AND row_id = ?', [config.entity, d.row_id]);
            applied++;
          }
        }
      }),
    );
  }
  return applied;
}


// ----- Details of the deferred rows (shown in the settings, to see what each one is waiting for) -----

export interface DeferredItem {
  entity: string;
  rowId: string;
  label: string;
  missing: string[];
}

async function isPresent(db: any, table: string, id: string | null | undefined): Promise<boolean> {
  if (!id) return true;
  const resolved = await resolveMergedId(db, id);
  const row = await db.getFirstAsync(`SELECT 1 AS found FROM ${table} WHERE id = ? LIMIT 1`, [resolved]);
  return !!row;
}

// The references a deferred row is missing, as "kind id" (the ids are the ones the other device created)
async function missingFor(db: any, entity: string, r: Record<string, any>): Promise<string[]> {
  const missing: string[] = [];
  const check = async (kind: string, table: string, id: string | null | undefined) => {
    if (id && !(await isPresent(db, table, id))) missing.push(`${kind} ${id}`);
  };
  if (entity === 'meal_plan') {
    await check('ricetta', 'recipe', r.recipe_id);
    await check('ingrediente', 'ingredient', r.ingredient_id);
    await check('piatto pronto', 'ready_meal', r.ready_meal_id);
  } else if (entity === 'recipe') {
    // The recipe content is in the document (recipe_doc): doc.ingredients
    for (const line of r.doc?.ingredients ?? []) await check('ingrediente', 'ingredient', line.ingredient_id);
  } else if (entity === 'favorite' || entity === 'recipe_note') {
    await check('ricetta', 'recipe', r.id);
  }
  return missing;
}

function labelFor(entity: string, r: Record<string, any>): string {
  if (entity === 'meal_plan') return `pasto del ${r.date}, ${r.slot}`;
  if (entity === 'recipe') return `ricetta "${r.doc?.summary?.title ?? r.id}"`;
  if (entity === 'ingredient') return `ingrediente "${r.name ?? r.id}"`;
  if (entity === 'ready_meal') return `piatto pronto "${r.name ?? r.id}"`;
  if (entity === 'favorite') return 'preferito';
  if (entity === 'recipe_note') return 'nota di ricetta';
  return entity;
}

/** Every row waiting for a reference, with the references it is missing. Read-only. */
export async function deferredItems(db: any): Promise<DeferredItem[]> {
  const rows: { entity: string; row_id: string; payload: string }[] = await db.getAllAsync(
    'SELECT entity, row_id, payload FROM sync_deferred ORDER BY entity, row_id LIMIT 300',
  );
  const items: DeferredItem[] = [];
  for (const d of rows) {
    const r = JSON.parse(d.payload);
    items.push({ entity: d.entity, rowId: d.row_id, label: labelFor(d.entity, r), missing: await missingFor(db, d.entity, r) });
  }
  return items;
}

/** For the settings screen: the details of the waiting rows on this device. */
export async function getDeferredDetails(): Promise<DeferredItem[]> {
  if (isWebMode()) return [];
  return deferredItems(getDatabase());
}
