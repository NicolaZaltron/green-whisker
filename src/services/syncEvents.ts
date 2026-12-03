// Tells the screens that the sync has applied rows from the server (entity = the synced table, ids = the rows
// that changed). Screens subscribe while mounted and reload their own data.
type Listener = (entity: string, ids: string[]) => void;
const listeners = new Set<Listener>();

export function onSyncApplied(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitSyncApplied(entity: string, ids: string[] = []): void {
  for (const listener of listeners) listener(entity, ids);
}
