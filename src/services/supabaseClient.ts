// Supabase client for the optional cloud sync (docs/plan-sync-supabase.md). Returns null when the
// project is not configured in .env: the app then works fully offline and the sync section says so.
import 'react-native-url-polyfill/auto';
// Installs a localStorage-compatible store backed by SQLite, a file separate from greenwhisker.db.
// The session token therefore stays out of the app database, the backup and kv_store.
import 'expo-sqlite/localStorage/install';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_KEY;
  if (!url || !key) return null;
  if (!client) {
    client = createClient(url, key, {
      auth: {
        storage: (globalThis as any).localStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    });
  }
  return client;
}
