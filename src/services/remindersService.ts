import { getKV, setKV } from '../db/database';
import { REMINDER_PRESET_IDS, type Reminder, type ReminderPresetId } from '../types/reminder';
import { parseTime } from '../utils/reminderTriggers';

export const REMINDERS_KV_KEY = 'reminders_list_v1';

// All 7 days in Expo format: 1 (Sun), 2 (Mon), 3 (Tue), 4 (Wed), 5 (Thu), 6 (Fri), 7 (Sat)
export const ALL_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

// Standard days for twice a week: Monday (2) and Thursday (5)
export const TWICE_A_WEEK_DAYS = [2, 5];

export function createB12Preset(name: string, frequency: 'twice_weekly' | 'daily' = 'twice_weekly'): Reminder {
  return {
    id: 'b12',
    presetId: 'b12',
    name,
    enabled: true,
    times: ['09:00'],
    days: frequency === 'twice_weekly' ? [...TWICE_A_WEEK_DAYS] : [...ALL_WEEKDAYS],
  };
}

export function createOmega3Preset(name: string): Reminder {
  return {
    id: 'omega3',
    presetId: 'omega3',
    name,
    enabled: true,
    times: ['09:00'],
    days: [...ALL_WEEKDAYS],
  };
}

// Water, herbal teas and tea: every day at three times, editable like any other reminder
export function createWaterPreset(name: string): Reminder {
  return {
    id: 'water',
    presetId: 'water',
    name,
    enabled: true,
    times: ['10:00', '15:00', '18:00'],
    days: [...ALL_WEEKDAYS],
  };
}

export function createScheduledReengagementPreset(name: string): Reminder {
  return {
    id: 'scheduled_reengagement',
    presetId: 'scheduled_reengagement',
    name,
    enabled: true,
    times: ['12:00'],
    days: [...ALL_WEEKDAYS],
  };
}

export function createCustomReminder(name: string): Reminder {
  return {
    id: 'reminder_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name,
    enabled: true,
    times: ['09:00'],
    days: [...ALL_WEEKDAYS],
  };
}

// Validates and cleans a raw object into a safe Reminder
export function normalizeReminder(raw: unknown): Reminder | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : null;
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : null;
  if (!id || !name) return null;

  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : false;

  let presetId: ReminderPresetId | undefined;
  if (typeof obj.presetId === 'string' && (REMINDER_PRESET_IDS as readonly string[]).includes(obj.presetId)) {
    presetId = obj.presetId as ReminderPresetId;
  }

  // Parse & deduplicate times
  const times: string[] = [];
  if (Array.isArray(obj.times)) {
    const seenTimes = new Set<string>();
    for (const t of obj.times) {
      if (typeof t === 'string') {
        const parsed = parseTime(t);
        if (parsed) {
          const hh = parsed.hour.toString().padStart(2, '0');
          const mm = parsed.minute.toString().padStart(2, '0');
          const norm = `${hh}:${mm}`;
          if (!seenTimes.has(norm)) {
            seenTimes.add(norm);
            times.push(norm);
          }
        }
      }
    }
  }

  // Filter & deduplicate days (1-7)
  const days: number[] = [];
  if (Array.isArray(obj.days)) {
    const seenDays = new Set<number>();
    for (const d of obj.days) {
      if (typeof d === 'number' && d >= 1 && d <= 7 && !seenDays.has(d)) {
        seenDays.add(d);
        days.push(d);
      }
    }
    days.sort();
  }

  return {
    id,
    name,
    presetId,
    enabled,
    times: times.length > 0 ? times : ['09:00'],
    days: days.length > 0 ? days : [...ALL_WEEKDAYS],
  };
}

export function parseReminders(raw: string | null | undefined): Reminder[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const list: Reminder[] = [];
    for (const item of parsed) {
      const norm = normalizeReminder(item);
      if (norm) list.push(norm);
    }
    return list;
  } catch {
    return [];
  }
}

export async function loadReminders(): Promise<Reminder[]> {
  try {
    const raw = await getKV(REMINDERS_KV_KEY);
    return parseReminders(raw);
  } catch (e) {
    console.warn('Caricamento promemoria fallito:', e);
    return [];
  }
}

export async function saveReminders(reminders: Reminder[]): Promise<void> {
  const cleanList = reminders.map(normalizeReminder).filter((r): r is Reminder => r !== null);
  await setKV(REMINDERS_KV_KEY, JSON.stringify(cleanList));
}
