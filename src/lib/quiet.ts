/** «Коридор сповіщень»: сповіщення дозволені лише в проміжку [start, end) за місцевим часом; поза ним — тихий режим. Типово 08:00–23:30. */
export interface NotifyWindow { start: string; end: string }
export const DEFAULT_WINDOW: NotifyWindow = { start: '08:00', end: '23:30' };

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
/** 'HH:MM' → хвилини від початку доби. */
export const toMin = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Коректний коридор: обидва часи у форматі HH:MM, початок раніше за кінець (в межах однієї доби). */
export const validWindow = (w: unknown): w is NotifyWindow => {
  const r = w as Partial<NotifyWindow> | null;
  return !!r && typeof r.start === 'string' && typeof r.end === 'string' && TIME_RE.test(r.start) && TIME_RE.test(r.end) && toMin(r.start) < toMin(r.end);
};

const WINDOW_KEY = 'routine.notify.window';
/** Коридор на цьому пристрої (копія з Worker; типовий, якщо ще немає). */
export function loadWindow(): NotifyWindow {
  try {
    const w = JSON.parse(localStorage.getItem(WINDOW_KEY) ?? 'null') as unknown;
    return validWindow(w) ? { start: w.start, end: w.end } : DEFAULT_WINDOW;
  } catch { return DEFAULT_WINDOW; }
}
/** Зберегти коридор на цьому пристрої. */
export function storeWindow(w: NotifyWindow) {
  try { localStorage.setItem(WINDOW_KEY, JSON.stringify(w)); } catch { /* ignore */ }
}

/** Чи тихий режим у момент `ms` (хвилини доби — у поясі `tz`; без поясу — пояс пристрою). */
export function isQuiet(ms: number, tz?: string, win: NotifyWindow = loadWindow()): boolean {
  let min: number;
  try {
    const p = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(tz ? { timeZone: tz } : {}) }).formatToParts(new Date(ms));
    min = Number(p.find((x) => x.type === 'hour')?.value) * 60 + Number(p.find((x) => x.type === 'minute')?.value);
  } catch { return isQuiet(ms, undefined, win); }
  return min < toMin(win.start) || min >= toMin(win.end);
}
