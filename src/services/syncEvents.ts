// Tells the screens that the sync has applied rows from the server (entity = the synced table, ids = the rows
// that changed). Screens subscribe while mounted and reload their own data.
type Listener = (entity: string, ids: string[]) => void;
const listeners = new Set<Listener>();
const pantryInventoryListeners = new Set<() => void>();
const activityListeners = new Set<(active: boolean) => void>();
let activeSyncRequests = 0;

export function onSyncApplied(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitSyncApplied(entity: string, ids: string[] = []): void {
  for (const listener of listeners) listener(entity, ids);
}

/** Local pantry writes notify other mounted views before the next server sync runs. */
export function onPantryInventoryChanged(listener: () => void): () => void {
  pantryInventoryListeners.add(listener);
  return () => pantryInventoryListeners.delete(listener);
}

export function emitPantryInventoryChanged(): void {
  for (const listener of pantryInventoryListeners) listener();
}

/** Subscribe to sync runs that passed local configuration and account checks. */
export function onSyncActivity(listener: (active: boolean) => void): () => void {
  activityListeners.add(listener);
  listener(activeSyncRequests > 0);
  return () => activityListeners.delete(listener);
}

export function emitSyncActivity(started: boolean): void {
  const wasActive = activeSyncRequests > 0;
  activeSyncRequests = Math.max(0, activeSyncRequests + (started ? 1 : -1));
  const isActive = activeSyncRequests > 0;
  if (wasActive === isActive) return;
  for (const listener of activityListeners) listener(isActive);
}
