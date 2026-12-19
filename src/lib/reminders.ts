import type { Occurrence } from '../types';
import { timeToMin } from './date';

/** Every reminder (in-app, push, calendar) comes this many minutes before the start. */
export const REMIND_LEAD_MIN = 5;
/** Щоденне нагадування обрати рутини на день (push лише на телефон, дотик відкриває Routine → День зі списком). */
export const PICKS_REMIND_TIME = '11:00';
export interface PicksPrefs { on: boolean; time: string }
export const DEFAULT_PICKS_PREFS: PicksPrefs = { on: true, time: PICKS_REMIND_TIME };
/** Службовий `key` такого push; не збігається з ключем справи (`id|дата`). */
export const PICKS_KEY = 'picks';

/** How long after the start time a missed reminder is still worth showing. */
export const GRACE_MIN = 60;

/**
 * Pure: which pending, timed occurrences of today are due for a reminder now?
 * Due = reminder moment (start − REMIND_LEAD_MIN) has passed and start + grace has not. `remindBefore: null` disables the reminder.
 */
export function dueReminders(todayOccs: Occurrence[], nowMin: number, fired: ReadonlySet<string>): Occurrence[] {
  return todayOccs.filter((o) => {
    if (o.ghost || o.status !== 'pending' || !o.time || o.item.remindBefore === null) return false;
    const id = `${o.key}@${o.date}@${o.time}`;
    if (fired.has(id)) return false;
    const start = timeToMin(o.time);
    return nowMin >= start - REMIND_LEAD_MIN && nowMin <= start + GRACE_MIN;
  });
}

/** Title/body of a reminder notification (same text in-app and in push). */
export const reminderText = (o: Occurrence) => ({
  title: `${o.item.trelloId ? '📋 ' : ''}${o.item.title}`,
  body: `${o.time}${o.durationMin ? ` · ${o.durationMin} хв` : ''}`,
});

export const reminderId = (o: Occurrence) => `${o.key}@${o.date}@${o.time}`;

export const overdueId = (o: Occurrence, day: string) => `${o.key}@overdue@${day}`;

/**
 * Trello-linked tasks that are still pending after their due time: reminded once per day until done/moved.
 * `occs` should cover the last few weeks up to today.
 */
export function overdueTasks(occs: Occurrence[], today: string, nowMin: number, fired: ReadonlySet<string>): Occurrence[] {
  return occs.filter((o) => {
    if (o.ghost || !o.item.trelloId || o.status !== 'pending' || fired.has(overdueId(o, today))) return false;
    if (o.date < today) return true;
    return o.date === today && !!o.time && nowMin > timeToMin(o.time) + GRACE_MIN;
  });
}
