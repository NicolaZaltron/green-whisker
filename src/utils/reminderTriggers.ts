import type { DailyTriggerInput, WeeklyTriggerInput, SchedulableTriggerInputTypes } from 'expo-notifications';
import type { Reminder } from '../types/reminder';

export interface CalculatedTrigger {
  type: 'daily' | 'weekly';
  hour: number;
  minute: number;
  weekday?: number; // 1-7, 1 = Sunday
  input: DailyTriggerInput | WeeklyTriggerInput;
}

// Parses "HH:MM" into { hour, minute } or null if invalid
export function parseTime(timeStr: string): { hour: number; minute: number } | null {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const match = timeStr.trim().match(/^([0-1]?[0-9]|2[0-3]):([0-5][0-9])$/);
  if (!match) return null;
  const hour = parseInt(match[1], 10);
  const minute = parseInt(match[2], 10);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

// Produces scheduled triggers from an active reminder
export function getTriggersForReminder(reminder: Reminder, channelId = 'supplements'): CalculatedTrigger[] {
  if (!reminder.enabled || !reminder.times || reminder.times.length === 0 || !reminder.days || reminder.days.length === 0) {
    return [];
  }

  // Filter and sort valid times
  const validTimes: { hour: number; minute: number }[] = [];
  const seenTimes = new Set<string>();
  for (const t of reminder.times) {
    const parsed = parseTime(t);
    if (!parsed) continue;
    const key = `${parsed.hour}:${parsed.minute}`;
    if (seenTimes.has(key)) continue;
    seenTimes.add(key);
    validTimes.push(parsed);
  }

  if (validTimes.length === 0) return [];

  // Filter and deduplicate days (must be 1-7)
  const validDays = Array.from(new Set(reminder.days.filter(d => typeof d === 'number' && d >= 1 && d <= 7))).sort();
  if (validDays.length === 0) return [];

  const isDaily = validDays.length === 7;
  const triggers: CalculatedTrigger[] = [];

  for (const t of validTimes) {
    if (isDaily) {
      triggers.push({
        type: 'daily',
        hour: t.hour,
        minute: t.minute,
        input: {
          type: 'daily' as SchedulableTriggerInputTypes.DAILY,
          channelId,
          hour: t.hour,
          minute: t.minute,
        },
      });
    } else {
      for (const day of validDays) {
        triggers.push({
          type: 'weekly',
          hour: t.hour,
          minute: t.minute,
          weekday: day,
          input: {
            type: 'weekly' as SchedulableTriggerInputTypes.WEEKLY,
            channelId,
            weekday: day,
            hour: t.hour,
            minute: t.minute,
          },
        });
      }
    }
  }

  return triggers;
}

// Counts total triggers across an array of reminders
export function countPendingTriggers(reminders: Reminder[]): number {
  return reminders.reduce((acc, r) => acc + getTriggersForReminder(r).length, 0);
}
