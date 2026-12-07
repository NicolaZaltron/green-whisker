// Supabase client for the optional cloud sync (docs/plan-sync-supabase.md). Returns null when the
// project is not configured in .env: the app then works fully offline and the sync section says so.
import 'react-native-url-polyfill/auto';
// Installs a localStorage-compatible store backed by SQLite, a file separate from greenwhisker.db.
// The session token therefore stays out of the app database, the backup and kv_store.
import 'expo-sqlite/localStorage/install';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';

const STORAGE_KEY = 'greenwhisker_supabase_config';

export interface SupabaseConfig {
  url: string;
  key: string;
}

let client: SupabaseClient | null = null;
let cachedConfig: SupabaseConfig | null | undefined = undefined;

export async function loadSupabaseConfig(): Promise<void> {
  if (cachedConfig !== undefined) return;
  try {
    const raw = await SecureStore.getItemAsync(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SupabaseConfig>;
      if (parsed.url && parsed.key) {
        cachedConfig = { url: parsed.url.trim(), key: parsed.key.trim() };
        return;
      }
    }
  } catch {
    // SecureStore unavailable (e.g. web or test environment)
  }
  cachedConfig = null;
}

export async function saveSupabaseConfig(url: string, key: string): Promise<void> {
  const config: SupabaseConfig = { url: url.trim(), key: key.trim() };
  await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(config));
  cachedConfig = config;
  client = null;
}

export async function clearSupabaseConfig(): Promise<void> {
  await SecureStore.deleteItemAsync(STORAGE_KEY);
  cachedConfig = null;
  client = null;
}

export async function testSupabaseConfig(url: string, key: string): Promise<boolean> {
  try {
    const cleanUrl = url.trim().replace(/\/+$/, '');
    const cleanKey = key.trim();
    const res = await fetch(`${cleanUrl}/auth/v1/settings`, {
      headers: {
        apikey: cleanKey,
        Authorization: `Bearer ${cleanKey}`,
      },
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function getSupabaseConfig(): SupabaseConfig | null {
  if (cachedConfig?.url && cachedConfig?.key) return cachedConfig;
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_KEY;
  if (!url || !key) return null;
  return { url, key };
}

export function getSupabase(): SupabaseClient | null {
  const config = getSupabaseConfig();
  if (!config) return null;
  if (!client) {
    client = createClient(config.url, config.key, {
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
