import type { Occurrence } from '../types';
import { timeToMin } from './date';

/** За скільки хвилин до початку приходить кожне нагадування (у додатку, push, календар). */
export const REMIND_LEAD_MIN = 5;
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
 * Пора = момент нагадування (початок − REMIND_LEAD_MIN) настав, а початок + GRACE_MIN ще ні. `remindBefore: null` вимикає нагадування.
 */
export function dueReminders(todayOccs: Occurrence[], nowMin: number, fired: ReadonlySet<string>): Occurrence[] {
  return todayOccs.filter((o) => {
    if (o.ghost || o.status !== 'pending' || !o.time || o.item.remindBefore === null) return false;
    if (fired.has(reminderId(o))) return false;
    const start = timeToMin(o.time);
    return nowMin >= start - REMIND_LEAD_MIN && nowMin <= start + GRACE_MIN;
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
