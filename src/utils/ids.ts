// Ids for rows that are synced between devices: time part + random part, so two devices never collide.
// The prefix keeps the existing readable shape (e.g. plan-2026-12-03-pranzo-...).
export function newId(prefix: string): string {
  const time = Date.now().toString(36);
  let rand = '';
  while (rand.length < 10) rand += Math.random().toString(36).slice(2);
  return `${prefix}-${time}${rand.slice(0, 10)}`;
}
