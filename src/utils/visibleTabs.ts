// Tabs the user can hide from the navigation bar ("Explore" is always visible)
export const HIDEABLE_TABS = ['favorites', 'shopping', 'planner', 'nutrition'] as const;
export type HideableTab = (typeof HIDEABLE_TABS)[number];
export type VisibleTabs = Record<HideableTab, boolean>;

export const DEFAULT_VISIBLE_TABS: VisibleTabs = { favorites: true, shopping: true, planner: true, nutrition: true };

// Keeps only boolean flags: anything missing or malformed stays visible
export function normalizeVisibleTabs(value: unknown): VisibleTabs {
  const out = { ...DEFAULT_VISIBLE_TABS };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  const source = value as Record<string, unknown>;
  for (const tab of HIDEABLE_TABS) {
    if (typeof source[tab] === 'boolean') out[tab] = source[tab] as boolean;
  }
  return out;
}

// Parses the stored JSON of the single visible tabs key
export function parseVisibleTabs(raw: string | null | undefined): VisibleTabs {
  if (!raw) return { ...DEFAULT_VISIBLE_TABS };
  try {
    return normalizeVisibleTabs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_VISIBLE_TABS };
  }
}
