// Test stub of src/db/database.ts: the database and the transaction helper come from the test (globalThis.__stubs)
const s = () => (globalThis as any).__stubs;
export const getDatabase = () => s().getDatabase();
export const isWebMode = () => s().isWebMode();
export const runQueuedTransaction = (d: any, fn: any) => s().runQueuedTransaction(d, fn);
