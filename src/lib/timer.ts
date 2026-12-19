/** Task timer: pure math on wall-clock timestamps (survives throttled/backgrounded tabs and reloads). */
export const ALARM_EVERY_MS = 5 * 60_000;
const KEY = 'routine.timer.v1';

export interface TimerState {
  /** Occurrence key (`itemId|originDate`). */
  key: string;
  title: string;
  startedAt: number;
  /** Planned duration; 0 = open-ended stopwatch (no alarm). */
  durationMin: number;
  /** How many alarms were already rung. */
  alarms: number;
  /** Таймер є у Worker (його бачать інші пристрої); лише такий можна прибрати, коли Worker його скасував. */
  synced?: boolean;
}

/** Таймер з Worker → локальний стан (сигнали, що вже мали пролунати, не дзвенять повторно на цьому пристрої). */
export function fromRemote(r: { key: string; title: string; startedAt?: number; endAt: number | null }, now: number): TimerState | null {
  if (typeof r.startedAt !== 'number') return null;
  const durationMin = r.endAt === null ? 0 : Math.max(0, Math.round((r.endAt - r.startedAt) / 60_000));
  const t: TimerState = { key: r.key, title: r.title, startedAt: r.startedAt, durationMin, alarms: 0, synced: true };
  return { ...t, alarms: alarmsDue(t, now) };
}

export const startTimer = (key: string, title: string, durationMin: number, now: number): TimerState => ({ key, title, startedAt: now, durationMin, alarms: 0 });

/**
 * Скільки хвилин лишилось до плану, щоб продовжити справу таймером: план − уже витрачене (мінімум 1 хв).
 * 0 = продовжити секундоміром (план уже виконано або тривалості немає).
 */
export function remainingPlanMin(durationMin: number, spentSec = 0): number {
  if (durationMin <= 0) return 0;
  const left = durationMin * 60 - spentSec;
  return left <= 0 ? 0 : Math.max(1, Math.ceil(left / 60));
}

export const elapsedSec = (t: TimerState, now: number) => Math.max(0, Math.round((now - t.startedAt) / 1000));

/** Seconds left; negative = overtime. null for a stopwatch. */
export const remainingSec = (t: TimerState, now: number): number | null =>
  t.durationMin > 0 ? Math.round((t.startedAt + t.durationMin * 60_000 - now) / 1000) : null;

/** Alarms that should have rung by `now`: one at the end, then every 5 minutes until finished. */
export function alarmsDue(t: TimerState, now: number): number {
  if (t.durationMin <= 0) return 0;
  const end = t.startedAt + t.durationMin * 60_000;
  return now < end ? 0 : Math.floor((now - end) / ALARM_EVERY_MS) + 1;
}

export const fmtClock = (sec: number) => {
  const s = Math.abs(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const p = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s % 60)}` : `${p(m)}:${p(s % 60)}`;
};

export const fmtSpent = (sec: number) => {
  const m = Math.round(sec / 60);
  if (m < 1) return sec > 0 ? '<1 хв' : '0 хв';
  return m >= 60 ? `${Math.floor(m / 60)} год ${m % 60} хв` : `${m} хв`;
};

export function loadTimer(): TimerState | null {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) ?? 'null') as TimerState | null;
    return t && typeof t.key === 'string' && typeof t.startedAt === 'number' ? t : null;
  } catch { return null; }
}

export function saveTimer(t: TimerState | null) {
  try { if (t) localStorage.setItem(KEY, JSON.stringify(t)); else localStorage.removeItem(KEY); } catch { /* ignore */ }
}
