import { describe, expect, it } from 'vitest';
import type { Item } from '../types';
import { buildPushSchedule } from './push';
import { ALARM_EVERY_MS, dueEntries, pruneSent, timerAlarm, validEntries } from '../../push-worker/src/core';

const item = (over: Partial<Item> = {}): Item => ({ id: 'a', title: 'Зарядка', category: 'health', startDate: '2026-01-01', recurrence: { type: 'daily' }, time: '10:00', durationMin: 20, remindBefore: 10, ...over });
const at = (d: string, h: number, m: number) => new Date(`${d}T00:00:00`).setHours(h, m, 0, 0);

describe('buildPushSchedule', () => {
  const now = at('2026-01-01', 8, 0);
  it('one entry per pending timed occurrence, 5 min before start', () => {
    const s = buildPushSchedule([item()], {}, '2026-01-01', 2, now);
    expect(s.map((e) => e.at)).toEqual([at('2026-01-01', 9, 55), at('2026-01-02', 9, 55), at('2026-01-03', 9, 55)]);
    expect(s[0]).toMatchObject({ key: 'a|2026-01-01', title: 'Зарядка', tag: s[0]!.id });
  });
  it('skips done, untimed, disabled and long-past reminders', () => {
    expect(buildPushSchedule([item()], { 'a|2026-01-01': { status: 'done' } }, '2026-01-01', 0, now)).toHaveLength(0);
    expect(buildPushSchedule([item({ time: undefined })], {}, '2026-01-01', 0, now)).toHaveLength(0);
    expect(buildPushSchedule([item({ remindBefore: null })], {}, '2026-01-01', 0, now)).toHaveLength(0);
    expect(buildPushSchedule([item()], {}, '2026-01-01', 0, at('2026-01-01', 12, 0))).toHaveLength(0);
  });
});

describe('worker core', () => {
  const e = { id: 'x', at: 1000, title: 't', body: 'b', key: 'k', tag: 'x' };
  it('sends once, not too late, not early', () => {
    expect(dueEntries([e], {}, 999)).toHaveLength(0);
    expect(dueEntries([e], {}, 1000)).toHaveLength(1);
    expect(dueEntries([e], { x: 1 }, 1000)).toHaveLength(0);
    expect(dueEntries([e], {}, 1000 + 10 * 60_000 + 1)).toHaveLength(0);
  });
  it('prunes old sent marks', () => {
    expect(pruneSent({ old: 0, fresh: 3 * 24 * 3600_000 }, 3 * 24 * 3600_000 + 1)).toEqual({ fresh: 3 * 24 * 3600_000 });
  });
  it('timer rings at the end and every 5 min, merging missed ones', () => {
    const t = { key: 'k', title: 'X', endAt: 1_000_000, n: 0 };
    expect(timerAlarm(t, t.endAt - 1)).toBeNull();
    expect(timerAlarm(t, t.endAt)?.next.n).toBe(1);
    expect(timerAlarm({ ...t, n: 1 }, t.endAt + ALARM_EVERY_MS - 1)).toBeNull();
    expect(timerAlarm({ ...t, n: 1 }, t.endAt + ALARM_EVERY_MS)?.next.n).toBe(2);
    expect(timerAlarm({ ...t, n: 1 }, t.endAt + 4 * ALARM_EVERY_MS)?.next.n).toBe(5);
    expect(timerAlarm(null, 1)).toBeNull();
  });
  it('validates the schedule payload', () => {
    expect(validEntries([e])).toHaveLength(1);
    expect(validEntries([{ id: 1 }])).toBeNull();
    expect(validEntries('x')).toBeNull();
  });
});
