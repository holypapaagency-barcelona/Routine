/** Тихий режим: сповіщення дозволені лише з 08:00 до 23:30 за місцевим часом, з 23:30 до 08:00 — жодних. */
export const QUIET_FROM_MIN = 23 * 60 + 30;
export const QUIET_TO_MIN = 8 * 60;

/** Чи тихий режим у момент `ms` (хвилини доби беруться у часовому поясі `tz`; без поясу — пояс пристрою). */
export function isQuiet(ms: number, tz?: string): boolean {
  let h: number, m: number;
  try {
    const p = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(tz ? { timeZone: tz } : {}) }).formatToParts(new Date(ms));
    h = Number(p.find((x) => x.type === 'hour')?.value);
    m = Number(p.find((x) => x.type === 'minute')?.value);
  } catch { return isQuiet(ms); } // невідомий пояс → пояс пристрою
  const min = h * 60 + m;
  return min >= QUIET_FROM_MIN || min < QUIET_TO_MIN;
}
