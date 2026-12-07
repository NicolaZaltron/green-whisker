// Runs the shopping sync while the app is in the foreground: on resume, then every minute.
// Does nothing while sync is off or the database is not ready (syncNow skips in both cases).
import { AppState } from 'react-native';
import { invalidateIngredientsCache } from '../db/ingredientsDb';
import { notifyCatalogChanged, refreshCatalog } from './recipeCatalog';
import { syncNow } from './syncEngine';
import { keepAlivePing } from './keepAlive';
import { scheduleReengagement } from './reengagementService';
import { onSyncApplied } from './syncEvents';

const INTERVAL_MS = 60_000;

export function startSyncScheduler(): () => void {
  let timer: ReturnType<typeof setInterval> | null = null;

  // Ingredients and ready meals changed on the server: their caches and the catalog listeners follow
  const unsubscribe = onSyncApplied((entity, ids) => {
    if (entity === 'ingredient') invalidateIngredientsCache();
    if (entity === 'ingredient' || entity === 'ready_meal') notifyCatalogChanged();
    // Recipes are read into memory: a recipe that arrived from the server is loaded into the catalog
    // Only the recipes that changed are reloaded into the catalog (not the whole catalog)
    if (entity === 'recipe') void refreshCatalog(ids).catch(e => console.warn('Ricarica del catalogo non riuscita', e));
  });

  const runQuietly = () => {
    syncNow('foreground_scheduler').catch(e => console.warn('Sincronizzazione non riuscita', e));
  };
  const start = () => {
    // On every open: keep the project awake and move the reopen nudge two days ahead
    void keepAlivePing();
    void scheduleReengagement();
    if (timer) return;
    runQuietly();
    timer = setInterval(runQuietly, INTERVAL_MS);
  };
  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };

  if (AppState.currentState === 'active') start();
  const subscription = AppState.addEventListener('change', state => {
    if (state === 'active') start();
    else stop();
  });

  return () => {
    stop();
    subscription.remove();
    unsubscribe();
  };
}
