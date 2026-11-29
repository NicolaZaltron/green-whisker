export type PinnedFilters = Record<string, boolean>;

// Keeps only boolean entries: tolerates missing, null or malformed values
export function normalizePinnedFilters(value: unknown): PinnedFilters {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: PinnedFilters = {};
  for (const [key, flag] of Object.entries(value as Record<string, unknown>)) {
    if (typeof flag === 'boolean') out[key] = flag;
  }
  return out;
}

// Parses the stored JSON of the single pins key
export function parsePinnedFilters(raw: string | null | undefined): PinnedFilters {
  if (!raw) return {};
  try {
    return normalizePinnedFilters(JSON.parse(raw));
  } catch {
    return {};
  }
}

// Builds the map from the three legacy flags (old backups and old storage keys)
export function legacyPinnedFilters(old: { pinCategory?: unknown; pinSubcategory?: unknown; pinDiet?: unknown }): PinnedFilters {
  return {
    category: old.pinCategory === true || old.pinCategory === 'true',
    subcategory: old.pinSubcategory === true || old.pinSubcategory === 'true',
    diet: old.pinDiet === true || old.pinDiet === 'true',
  };
}

// New field wins; otherwise fall back to the legacy fields (default false)
export function pinnedFromBackupSettings(settings: { pinnedFilters?: unknown; pinCategory?: unknown; pinSubcategory?: unknown; pinDiet?: unknown }): PinnedFilters {
  if (settings.pinnedFilters && typeof settings.pinnedFilters === 'object') return normalizePinnedFilters(settings.pinnedFilters);
  return legacyPinnedFilters(settings);
}
