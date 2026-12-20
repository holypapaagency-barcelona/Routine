import type { Occurrence } from '../types';
import { timeToMin } from './date';

/** Типово: за скільки хвилин до початку приходить кожне нагадування (у додатку, push, календар). */
export const REMIND_LEAD_MIN = 5;
/** Найбільше значення «Нагадати за» (доба). */
export const MAX_LEAD_MIN = 1440;
/** Коректне «Нагадати за»: ціле число хвилин 0…MAX_LEAD_MIN. */
export const validLead = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX_LEAD_MIN;

const LEAD_KEY = 'routine.remind.lead';
/** «Нагадати за» на цьому пристрої (копія з Worker; типове, якщо ще немає). */
export function loadLead(): number {
  try { const n = Number(localStorage.getItem(LEAD_KEY) ?? NaN); return validLead(n) ? n : REMIND_LEAD_MIN; } catch { return REMIND_LEAD_MIN; }
}
/** Зберегти «Нагадати за» на цьому пристрої й повідомити usePushSync (перебудувати розклад). */
export function storeLead(n: number): void {
  try { localStorage.setItem(LEAD_KEY, String(n)); } catch { /* сховище недоступне: діє до перезапуску */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(LEAD_EVENT));
}
/** Подія зміни «Нагадати за». */
export const LEAD_EVENT = 'routine-lead';
/** Щоденне нагадування обрати рутини на день (push лише на телефон, дотик відкриває Routine → День зі списком). */
export const PICKS_REMIND_TIME = '11:00';
/** Нагадування обрати рутини: увімкнено й о котрій. */
export interface PicksPrefs { on: boolean; time: string }
export const DEFAULT_PICKS_PREFS: PicksPrefs = { on: true, time: PICKS_REMIND_TIME };
/** Службовий `key` такого push; не збігається з ключем справи (`id|дата`). */
export const PICKS_KEY = 'picks';

/** Скільки хвилин після початку пропущене нагадування ще варто показати. */
export const GRACE_MIN = 60;

/**
 * Чиста функція: яким сьогоднішнім невиконаним справам із часом пора нагадати зараз?
 * Пора = момент нагадування (початок − `lead` хв) настав, а початок + GRACE_MIN ще ні. `remindBefore: null` вимикає нагадування.
 */
export function dueReminders(todayOccs: Occurrence[], nowMin: number, fired: ReadonlySet<string>, lead = REMIND_LEAD_MIN): Occurrence[] {
  return todayOccs.filter((o) => {
    if (o.ghost || o.status !== 'pending' || !o.time || o.item.remindBefore === null) return false;
    if (fired.has(reminderId(o))) return false;
    const start = timeToMin(o.time);
    return nowMin >= start - lead && nowMin <= start + GRACE_MIN;
  });
}

/** Заголовок і текст нагадування (однакові в додатку й у push). */
export const reminderText = (o: Occurrence) => ({
  title: `${o.item.trelloId ? '📋 ' : ''}${o.item.title}`,
  body: `${o.time}${o.durationMin ? ` · ${o.durationMin} хв` : ''}`,
});

/** Id нагадування: змінюється разом із датою/часом, тож перенесена справа нагадає знову. */
export const reminderId = (o: Occurrence) => `${o.key}@${o.date}@${o.time}`;

/** Id нагадування про прострочену задачу: одне на день. */
export const overdueId = (o: Occurrence, day: string) => `${o.key}@overdue@${day}`;

/**
 * Задачі Trello, не виконані після терміну: нагадування раз на день, доки не виконано чи не перенесено.
 * `occs` мають охоплювати останні тижні до сьогодні.
 */
export function overdueTasks(occs: Occurrence[], today: string, nowMin: number, fired: ReadonlySet<string>): Occurrence[] {
  return occs.filter((o) => {
    if (o.ghost || !o.item.trelloId || o.status !== 'pending' || fired.has(overdueId(o, today))) return false;
    if (o.date < today) return true;
    return o.date === today && !!o.time && nowMin > timeToMin(o.time) + GRACE_MIN;
  });
}
