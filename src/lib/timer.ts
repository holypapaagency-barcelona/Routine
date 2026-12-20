/** Таймер справи: чиста арифметика на мітках часу (переживає сон вкладки й перезавантаження). */
export const ALARM_EVERY_MS = 5 * 60_000;

/** Запущений таймер справи (зберігається локально, синхронізується через Worker). */
export interface TimerState {
  /** Ключ повторення (`itemId|originDate`). */
  key: string;
  title: string;
  startedAt: number;
  /** Запланована тривалість; 0 = секундомір (без сигналів). */
  durationMin: number;
  /** Скільки сигналів уже пролунало. */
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

/** Новий таймер від моменту `now`. */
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

/** Скільки секунд минуло від старту. */
export const elapsedSec = (t: TimerState, now: number) => Math.max(0, Math.round((now - t.startedAt) / 1000));

/** Скільки секунд лишилось; від'ємне — перевищення; null для секундоміра. */
export const remainingSec = (t: TimerState, now: number): number | null =>
  t.durationMin > 0 ? Math.round((t.startedAt + t.durationMin * 60_000 - now) / 1000) : null;

/** Скільки сигналів мало пролунати до `now`: один у кінці, далі кожні 5 хв до завершення. */
export function alarmsDue(t: TimerState, now: number): number {
  if (t.durationMin <= 0) return 0;
  const end = t.startedAt + t.durationMin * 60_000;
  return now < end ? 0 : Math.floor((now - end) / ALARM_EVERY_MS) + 1;
}

/** Секунди → 'MM:SS' або 'Г:MM:SS'. */
export const fmtClock = (sec: number) => {
  const s = Math.abs(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const p = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s % 60)}` : `${p(m)}:${p(s % 60)}`;
};

/** Секунди → «N хв» / «Г год N хв». */
export const fmtSpent = (sec: number) => {
  const m = Math.round(sec / 60);
  if (m < 1) return sec > 0 ? '<1 хв' : '0 хв';
  return m >= 60 ? `${Math.floor(m / 60)} год ${m % 60} хв` : `${m} хв`;
};

const LEGACY_KEY = 'routine.timer.v1';
const LIST_KEY = 'routine.timers.v1';
const validTimer = (t: unknown): t is TimerState => !!t && typeof t === 'object' && typeof (t as TimerState).key === 'string' && typeof (t as TimerState).startedAt === 'number';

/** Запущені таймери (їх може бути кілька). Старий формат з одним таймером підхоплюється й переноситься. */
export function loadTimers(): TimerState[] {
  try {
    const list = JSON.parse(localStorage.getItem(LIST_KEY) ?? 'null') as unknown;
    if (Array.isArray(list)) return list.filter(validTimer);
    const old = JSON.parse(localStorage.getItem(LEGACY_KEY) ?? 'null') as unknown;
    return validTimer(old) ? [old] : [];
  } catch { return []; }
}

/** Зберігає список таймерів (і прибирає старий формат). */
export function saveTimers(list: readonly TimerState[]) {
  try {
    localStorage.removeItem(LEGACY_KEY);
    if (list.length) localStorage.setItem(LIST_KEY, JSON.stringify(list)); else localStorage.removeItem(LIST_KEY);
  } catch { /* ignore */ }
}

/** Додає/оновлює таймер за ключем, зберігаючи порядок запуску. */
export const withTimer = (list: readonly TimerState[], t: TimerState): TimerState[] =>
  list.some((x) => x.key === t.key) ? list.map((x) => (x.key === t.key ? t : x)) : [...list, t];
/** Список без таймера справи `key`. */
export const withoutTimer = (list: readonly TimerState[], key: string): TimerState[] => list.filter((x) => x.key !== key);
