import type { AppData, Item, Override, Recurrence, Status } from '../types';
import { isDateStr, isTimeStr } from './date';

const KEY = 'routine.v1';

/** Порожні дані (перший запуск). */
export const emptyData = (): AppData => ({
  version: 1,
  items: [],
  overrides: {},
  deleted: {},
  settings: { weekStartsOn: 1, notificationsEnabled: true },
});

const STATUSES: Status[] = ['pending', 'done', 'partial', 'skipped'];

function validRecurrence(r: unknown): r is Recurrence {
  if (!r || typeof r !== 'object') return false;
  const x = r as Record<string, unknown>;
  if (x.type === 'once' || x.type === 'daily' || x.type === 'yearly' || x.type === 'pick') return true;
  if (x.type === 'weekdays') return Array.isArray(x.days) && x.days.every((d) => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6);
  if (x.type === 'interval') return Number.isInteger(x.every) && (x.every as number) >= 1;
  return false;
}

function validItem(i: unknown): i is Item {
  if (!i || typeof i !== 'object') return false;
  const x = i as Record<string, unknown>;
  return (
    typeof x.id === 'string' && typeof x.title === 'string' && typeof x.category === 'string' &&
    isDateStr(x.startDate) && (x.endDate === undefined || isDateStr(x.endDate)) &&
    validRecurrence(x.recurrence) && (x.time === undefined || isTimeStr(x.time)) &&
    typeof x.durationMin === 'number' && x.durationMin >= 0 &&
    (x.remindBefore === null || typeof x.remindBefore === 'number') &&
    (x.updatedAt === undefined || typeof x.updatedAt === 'number') &&
    (x.gcalId === undefined || typeof x.gcalId === 'string') &&
    (x.gcalCal === undefined || typeof x.gcalCal === 'string') &&
    (x.trelloId === undefined || typeof x.trelloId === 'string') &&
    (x.link === undefined || typeof x.link === 'string') &&
    (x.trelloBoard === undefined || typeof x.trelloBoard === 'string')
  );
}

function validOverride(o: unknown): o is Override {
  if (!o || typeof o !== 'object') return false;
  const x = o as Record<string, unknown>;
  if (x.status !== undefined && !STATUSES.includes(x.status as Status)) return false;
  if (x.time !== undefined && !isTimeStr(x.time)) return false;
  if (x.updatedAt !== undefined && typeof x.updatedAt !== 'number') return false;
  if (x.spentSec !== undefined && (typeof x.spentSec !== 'number' || x.spentSec < 0)) return false;
  if (x.picked !== undefined && typeof x.picked !== 'boolean') return false;
  if (x.moveTo !== undefined) {
    const m = x.moveTo as Record<string, unknown> | null;
    if (!m || !isDateStr(m.date) || (m.time !== undefined && !isTimeStr(m.time))) return false;
  }
  return true;
}

/** Перевіряє довільний JSON і повертає AppData; при помилці кидає зрозуміле повідомлення. */
export function parseData(raw: unknown): AppData {
  if (!raw || typeof raw !== 'object') throw new Error('Невірний формат файлу');
  const x = raw as Record<string, unknown>;
  if (x.version !== 1) throw new Error('Непідтримувана версія даних');
  if (!Array.isArray(x.items) || !x.items.every(validItem)) throw new Error('Некоректний список справ');
  const ov = x.overrides;
  if (!ov || typeof ov !== 'object' || !Object.values(ov).every(validOverride)) throw new Error('Некоректні корекції розкладу');
  const del = (x.deleted ?? {}) as Record<string, unknown>;
  if (typeof del !== 'object' || !Object.values(del).every((v) => typeof v === 'number')) throw new Error('Некоректні дані видалень');
  const s = (x.settings ?? {}) as Record<string, unknown>;
  return {
    version: 1,
    items: x.items as Item[],
    overrides: ov as Record<string, Override>,
    deleted: del as Record<string, number>,
    settings: { weekStartsOn: 1, notificationsEnabled: s.notificationsEnabled !== false },
  };
}

/** Дані з localStorage; пошкоджені — копія в окремий ключ і порожні дані. */
export function load(): AppData {
  try {
    const txt = localStorage.getItem(KEY);
    if (txt === null) return emptyData();
    return parseData(JSON.parse(txt));
  } catch {
    // Пошкоджене сховище: зберігаємо копію, а не мовчки знищуємо.
    try {
      const bad = localStorage.getItem(KEY);
      if (bad) localStorage.setItem(`${KEY}.corrupt.${Date.now()}`, bad);
    } catch { /* ignore */ }
    return emptyData();
  }
}

/** false — не вдалося зберегти (переповнене сховище / приватний режим). */
export function save(data: AppData): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export const STORAGE_KEY = KEY;

/** Резервна копія в JSON (кнопка «Експорт»). */
export function exportJson(data: AppData): string {
  return JSON.stringify(data, null, 2);
}
