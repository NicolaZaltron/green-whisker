// A new user item whose name is already a seed item (seed wins, decision 9 of docs/plan-sync-supabase.md).
// The message is the code the UI checks: 'seed_name_conflict'.
export class SeedNameConflictError extends Error {
  constructor(public readonly seedId: string) {
    super('seed_name_conflict');
  }
}
