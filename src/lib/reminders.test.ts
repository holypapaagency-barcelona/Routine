import { describe, expect, it } from 'vitest';
import { dueReminders } from './reminders';
import type { Occurrence } from '../types';

const occ = (over: Partial<Occurrence> = {}, remind: number | null = 10): Occurrence => ({
  key: 'a|2026-01-01', origin: '2026-01-01', date: '2026-01-01', time: '10:00', durationMin: 30, status: 'pending',
  item: { id: 'a', title: 'A', category: 'work', startDate: '2026-01-01', recurrence: { type: 'daily' }, durationMin: 30, remindBefore: remind },
  ...over,
});

describe('dueReminders', () => {
  it('fires 5 min before start until grace ends', () => {
    expect(dueReminders([occ()], 9 * 60 + 54, new Set())).toHaveLength(0);
    expect(dueReminders([occ()], 9 * 60 + 55, new Set())).toHaveLength(1);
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

import { overdueTasks } from './reminders';
describe('overdueTasks', () => {
  const t = (over: Partial<Occurrence>): Occurrence => ({ ...occ(), item: { ...occ().item, trelloId: 'c1' }, ...over });
  it('flags pending Trello tasks past due, once per day', () => {
    expect(overdueTasks([t({ date: '2025-12-30' })], '2026-01-01', 600, new Set())).toHaveLength(1);
    expect(overdueTasks([t({ date: '2026-01-01', time: '10:00' })], '2026-01-01', 10 * 60 + 61, new Set())).toHaveLength(1);
    expect(overdueTasks([t({ date: '2026-01-01', time: '10:00' })], '2026-01-01', 10 * 60 + 30, new Set())).toHaveLength(0);
    expect(overdueTasks([t({ date: '2025-12-30' })], '2026-01-01', 600, new Set(['a|2026-01-01@overdue@2026-01-01']))).toHaveLength(0);
    expect(overdueTasks([t({ date: '2025-12-30', status: 'done' })], '2026-01-01', 600, new Set())).toHaveLength(0);
    expect(overdueTasks([occ({ date: '2025-12-30' })], '2026-01-01', 600, new Set())).toHaveLength(0); // not a Trello task
  });
});
