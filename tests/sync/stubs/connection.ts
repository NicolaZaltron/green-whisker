// Test-only local storage mode for services that depend on the database connection module.
const s = () => (globalThis as any).__stubs;
export const getDatabase = () => s().getDatabase?.() ?? null;
export const isWebMode = () => s().isWebMode?.() ?? true;
export const runQueuedTransaction = (db: any, fn: any) => s().runQueuedTransaction(db, fn);
export const runWrite = (fn: any) => s().runWrite ? s().runWrite(fn) : fn();
