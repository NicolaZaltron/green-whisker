export type ReminderPresetId = 'b12' | 'omega3';

export interface Reminder {
  id: string;
  name: string;
  presetId?: ReminderPresetId;
  enabled: boolean;
  times: string[]; // "HH:MM", e.g. ["09:00", "20:00"]
  days: number[];  // 1-7, where 1 = Sunday, 2 = Monday, ..., 7 = Saturday (Expo & JS conventions)
}
