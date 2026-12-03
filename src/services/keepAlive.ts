// Keeps the free Supabase project awake: one anonymous request to the API on every app start.
// No table is read and no login is needed; a failure (offline, project paused) is ignored.
export async function keepAlivePing(): Promise<void> {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_KEY;
  if (!url || !key) return;
  try {
    await fetch(`${url}/rest/v1/`, { headers: { apikey: key } });
  } catch {
    // Offline: nothing to do
  }
}
