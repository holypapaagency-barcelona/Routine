import { describe, expect, it } from 'vitest';
import { dueReminders } from './reminders';
import type { Occurrence } from '../types';

const occ = (over: Partial<Occurrence> = {}, remind: number | null = 10): Occurrence => ({
  key: 'a|2026-01-01', origin: '2026-01-01', date: '2026-01-01', time: '10:00', durationMin: 30, status: 'pending',
  item: { id: 'a', title: 'A', category: 'work', startDate: '2026-01-01', recurrence: { type: 'daily' }, durationMin: 30, remindBefore: remind },
  ...over,
});

describe('dueReminders', () => {
  it('fires from remindBefore until grace ends', () => {
    expect(dueReminders([occ()], 9 * 60 + 49, new Set())).toHaveLength(0);
    expect(dueReminders([occ()], 9 * 60 + 50, new Set())).toHaveLength(1);
    expect(dueReminders([occ()], 11 * 60, new Set())).toHaveLength(1);
    expect(dueReminders([occ()], 11 * 60 + 1, new Set())).toHaveLength(0);
  });
  it('skips done, untimed, disabled, ghost and already-fired', () => {
    expect(dueReminders([occ({ status: 'done' })], 600, new Set())).toHaveLength(0);
    expect(dueReminders([occ({ time: undefined })], 600, new Set())).toHaveLength(0);
    expect(dueReminders([occ({}, null)], 600, new Set())).toHaveLength(0);
    expect(dueReminders([occ({ ghost: { to: 'x' } })], 600, new Set())).toHaveLength(0);
    expect(dueReminders([occ()], 600, new Set(['a|2026-01-01@2026-01-01@10:00']))).toHaveLength(0);
  });
});
