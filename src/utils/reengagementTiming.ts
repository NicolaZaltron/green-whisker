// Timing of the reopen nudge: two days after the last open, at a random time between 11:00 and 21:59.
// Pure functions (no React Native): tested in tests/sync.
export const REENGAGEMENT_DAYS = 2;
export const HOOK_COUNT = 10;
export const FOOD_COUNT = 8;

/** A random integer in [0, count), from the given random source. */
export function randomIndex(count: number, random: () => number = Math.random): number {
  return Math.min(count - 1, Math.floor(random() * count));
}

/** The moment of the nudge: `days` after `from`, between 11:00 and 21:59 local time. */
export function nextReengagementDate(from: Date, random: () => number = Math.random, days: number = REENGAGEMENT_DAYS): Date {
  const date = new Date(from);
  date.setDate(date.getDate() + Math.max(1, Math.round(days)));
  const hour = 11 + randomIndex(11, random); // 11..21
  const minute = randomIndex(60, random);
  date.setHours(hour, minute, 0, 0);
  return date;
}
