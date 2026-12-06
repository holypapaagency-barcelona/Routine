import type { Occurrence } from '../types';
import { timeToMin } from './date';

/** How long after the start time a missed reminder is still worth showing. */
export const GRACE_MIN = 60;

/**
 * Pure: which pending, timed occurrences of today are due for a reminder now?
 * Due = reminder moment (time - remindBefore) has passed and start + grace has not.
 */
export function dueReminders(todayOccs: Occurrence[], nowMin: number, fired: ReadonlySet<string>): Occurrence[] {
  return todayOccs.filter((o) => {
    if (o.ghost || o.status !== 'pending' || !o.time || o.item.remindBefore === null) return false;
    const id = `${o.key}@${o.date}@${o.time}`;
    if (fired.has(id)) return false;
    const start = timeToMin(o.time);
    return nowMin >= start - o.item.remindBefore && nowMin <= start + GRACE_MIN;
  });
}

export const reminderId = (o: Occurrence) => `${o.key}@${o.date}@${o.time}`;
