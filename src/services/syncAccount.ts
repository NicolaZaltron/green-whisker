// Account, household and sync activation (fase 2 di docs/plan-sync-supabase.md).
// Sync is opt-in: signing in does not start it. The user creates or joins a household, then activates
// sync explicitly. Signing out turns sync off and removes the local side tables.
import { getDatabase, isWebMode, runWrite } from '../db/database';
import { disableSync, enableSync, ensureSyncTables, isSyncEnabled } from '../db/syncSchema';
import { getSupabase, loadSupabaseConfig } from './supabaseClient';

// Never fails the state read: a missing table counts as zero (ensureSyncTables creates it on the next run)
async function deferredCountOf(db: any): Promise<number> {
  try {
    await ensureSyncTables(db);
    const row = await db.getFirstAsync('SELECT COUNT(*) AS n FROM sync_deferred');
    return row?.n ?? 0;
  } catch {
    return 0;
  }
}

export interface SyncState {
  configured: boolean;
  signedIn: boolean;
  email: string | null;
  householdId: string | null;
  householdName: string | null;
  role: 'owner' | 'member' | null;
  enabled: boolean;
  deferred: number;
}

export interface HouseholdMember {
  userId: string;
  email: string | null;
  role: 'owner' | 'member';
  joinedAt: string;
}

// Errors from the database functions arrive with their code in the message (e.g. 'invalid_invite')
export class SyncError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

function requireClient() {
  const sb = getSupabase();
  if (!sb) throw new SyncError('not_configured');
  return sb;
}

function mapError(error: { message?: string } | null): never {
  const message = error?.message ?? 'unknown';
  // Known codes raised by the functions; anything else is kept as is for the log
  const known = [
    'not_authenticated',
    'not_a_member',
    'not_owner',
    'invalid_invite',
    'invalid_ttl',
    'invalid_member',
    'invalid_household_name',
    'owner_state_invalid',
    'owner_already_exists',
  ];
  const code = known.find(k => message.includes(k));
  if (code) throw new SyncError(code);
  // Wrong email or password: an expected outcome of signing in, not an error to log
  if (message.includes('Invalid login credentials')) throw new SyncError('invalid_credentials');
  // The project does not have a function the app calls: its schema is older than the app (run supabase/schema.sql)
  if (message.includes('schema cache') || message.includes('Could not find the function')) {
    console.warn('Schema Supabase non aggiornato:', message);
    throw new SyncError('schema_outdated');
  }
  console.warn('Errore Supabase:', message);
  throw new SyncError('generic');
}

const SIGNED_OUT: SyncState = {
  configured: true, signedIn: false, email: null, householdId: null, householdName: null, role: null, enabled: false, deferred: 0,
};

let cachedState: { at: number; state: SyncState } | null = null;
export function invalidateSyncStateCache(): void { cachedState = null; }

export async function getSyncState(opts: { maxAgeMs?: number } = {}): Promise<SyncState> {
  if (opts.maxAgeMs !== undefined && cachedState && Date.now() - cachedState.at < opts.maxAgeMs) {
    return cachedState.state;
  }
  await loadSupabaseConfig();
  const sb = getSupabase();
  if (!sb) return { ...SIGNED_OUT, configured: false };
  const { data } = await sb.auth.getSession();
  const user = data.session?.user ?? null;
  if (!user) {
    const state = SIGNED_OUT;
    cachedState = { at: Date.now(), state };
    return state;
  }

  const enabledLocal = isWebMode() ? false : await isSyncEnabled(getDatabase());
  // A read error is not "no household": it must not turn sync off
  const { data: membership, error } = await sb
    .from('household_member')
    .select('household_id, role, household(name)')
    // RLS lets a household member read every row in their household; restrict this query
    // explicitly or the first member by joined_at can be mistaken for the current user.
    .eq('user_id', user.id)
    .order('joined_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  // The raw message is kept on purpose: it is shown in the settings so the cause can be read on the device
  if (error) throw new Error(`Lettura famiglia: ${error.message}`);

  if (!membership) {
    // No household left (left it, or the owner deleted it): sync must not keep running on this device
    if (enabledLocal) await deactivateSync();
    const state: SyncState = {
      configured: true, signedIn: true, email: user.email ?? null,
      householdId: null, householdName: null, role: null, enabled: false, deferred: 0,
    };
    cachedState = { at: Date.now(), state };
    return state;
  }
  // The embedded household comes back as an object (or a one-item array, depending on the client version)
  const embedded: any = membership.household;
  const name = Array.isArray(embedded) ? embedded[0]?.name : embedded?.name;
  const state: SyncState = {
    configured: true,
    signedIn: true,
    email: user.email ?? null,
    householdId: membership.household_id,
    householdName: name ?? null,
    role: membership.role,
    enabled: enabledLocal,
    deferred: enabledLocal && !isWebMode() ? await deferredCountOf(getDatabase()) : 0,
  };
  cachedState = { at: Date.now(), state };
  return state;
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  invalidateSyncStateCache();
  const { error } = await requireClient().auth.signInWithPassword({ email: email.trim(), password });
  if (error) mapError(error);
}

// With email confirmation off (plan decision) the signup returns a session straight away
export async function signUpWithEmail(email: string, password: string): Promise<void> {
  invalidateSyncStateCache();
  const { data, error } = await requireClient().auth.signUp({ email: email.trim(), password });
  if (error) mapError(error);
  if (!data.session) throw new SyncError('confirmation_required');
}

export async function createHousehold(name: string): Promise<string> {
  invalidateSyncStateCache();
  const { data, error } = await requireClient().rpc('create_household', { household_name: name.trim() });
  if (error) mapError(error);
  return data as string;
}

export async function createInviteCode(householdId: string): Promise<string> {
  const { data, error } = await requireClient().rpc('create_invite', { hid: householdId });
  if (error) mapError(error);
  return data as string;
}

export async function joinHousehold(code: string): Promise<string> {
  invalidateSyncStateCache();
  const { data, error } = await requireClient().rpc('join_household', { invite_code: code.trim().toUpperCase() });
  if (error) mapError(error);
  return data as string;
}

export async function getHouseholdMembers(householdId: string): Promise<HouseholdMember[]> {
  const { data, error } = await requireClient().rpc('list_household_members', { hid: householdId });
  if (error) mapError(error);
  return ((data ?? []) as { user_id: string; email: string | null; role: 'owner' | 'member'; joined_at: string }[])
    .map(member => ({
      userId: member.user_id,
      email: member.email,
      role: member.role,
      joinedAt: member.joined_at,
    }));
}

export async function renameHousehold(householdId: string, name: string): Promise<void> {
  invalidateSyncStateCache();
  const { error } = await requireClient().rpc('rename_household', {
    hid: householdId,
    household_name: name.trim(),
  });
  if (error) mapError(error);
}

export async function transferHouseholdOwnership(householdId: string, newOwnerId: string): Promise<void> {
  invalidateSyncStateCache();
  const { error } = await requireClient().rpc('transfer_household_owner', {
    hid: householdId,
    new_owner_id: newOwnerId,
  });
  if (error) mapError(error);
}

export async function claimHouseholdOwnership(householdId: string): Promise<void> {
  invalidateSyncStateCache();
  const { error } = await requireClient().rpc('claim_household_owner', { hid: householdId });
  if (error) mapError(error);
}

export async function removeHouseholdMember(householdId: string, memberId: string): Promise<void> {
  invalidateSyncStateCache();
  const { error } = await requireClient().rpc('remove_household_member', {
    hid: householdId,
    member_id: memberId,
  });
  if (error) mapError(error);
}

// Leaves the household. The data already on this device stays here; sync is turned off once the
// server has removed the membership (a failure leaves everything as it was).
export async function leaveHousehold(householdId: string): Promise<void> {
  invalidateSyncStateCache();
  const { error } = await requireClient().rpc('leave_household', { hid: householdId });
  if (error) mapError(error);
  await deactivateSync();
}

// Deletes the household for every member. Only the owner can do it (checked by the server).
export async function deleteHousehold(householdId: string): Promise<void> {
  invalidateSyncStateCache();
  const { error } = await requireClient().rpc('delete_household', { hid: householdId });
  if (error) mapError(error);
  await deactivateSync();
}

// Turns sync on locally: queues the rows already on the device, so the first push sends them.
// Merge policy (plan decision): local and remote data are combined, nothing is replaced.
export async function activateSync(): Promise<void> {
  invalidateSyncStateCache();
  if (isWebMode()) throw new SyncError('web_not_supported');
  const db = getDatabase();
  await runWrite(() => enableSync(db));
}

export async function deactivateSync(): Promise<void> {
  invalidateSyncStateCache();
  if (isWebMode()) return;
  const db = getDatabase();
  await runWrite(() => disableSync(db));
}

// Sign out: sync off first (triggers and outbox removed), then the session is dropped
export async function signOutAccount(): Promise<void> {
  invalidateSyncStateCache();
  await deactivateSync();
  await loadSupabaseConfig();
  const sb = getSupabase();
  if (sb) await sb.auth.signOut();
}
