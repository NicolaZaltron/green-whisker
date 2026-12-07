import { getSupabaseConfig, loadSupabaseConfig } from './supabaseClient';

// Keeps the free Supabase project awake: one anonymous request to the API on every app start.
// No table is read and no login is needed; a failure (offline, project paused) is ignored.
export async function keepAlivePing(): Promise<void> {
  await loadSupabaseConfig();
  const config = getSupabaseConfig();
  if (!config) return;
  try {
    await fetch(`${config.url}/rest/v1/`, { headers: { apikey: config.key } });
  } catch {
    // Offline: nothing to do
  }
}
