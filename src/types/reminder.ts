// Presets offered in the reminders modal; the ids are stored in the reminder and used to detect configured presets
export const REMINDER_PRESET_IDS = ['b12', 'omega3', 'water', 'scheduled_reengagement'] as const;
export type ReminderPresetId = (typeof REMINDER_PRESET_IDS)[number];

export interface Reminder {
  id: string;
  name: string;
  presetId?: ReminderPresetId;
  enabled: boolean;
  times: string[]; // "HH:MM", e.g. ["09:00", "20:00"]
  days: number[];  // 1-7, where 1 = Sunday, 2 = Monday, ..., 7 = Saturday (Expo & JS conventions)
}
