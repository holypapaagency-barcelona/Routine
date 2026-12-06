import { describe, expect, it } from 'vitest';
import { ALARM_EVERY_MS, alarmsDue, elapsedSec, fmtClock, remainingSec, startTimer } from './timer';
import { occurrencesOn } from './schedule';
import { timeSpent } from './stats';
import type { Item } from '../types';

const t0 = 1_000_000;
describe('timer', () => {
  const t = startTimer('a|2026-01-01', 'X', 10, t0);
  it('counts down and goes negative after the planned time', () => {
    expect(remainingSec(t, t0 + 60_000)).toBe(540);
    expect(remainingSec(t, t0 + 11 * 60_000)).toBe(-60);
    expect(elapsedSec(t, t0 + 90_000)).toBe(90);
  });
  it('rings at the end and every 5 minutes after', () => {
    const end = t0 + 10 * 60_000;
    expect(alarmsDue(t, end - 1)).toBe(0);
    expect(alarmsDue(t, end)).toBe(1);
    expect(alarmsDue(t, end + ALARM_EVERY_MS - 1)).toBe(1);
    expect(alarmsDue(t, end + ALARM_EVERY_MS)).toBe(2);
    expect(alarmsDue(t, end + 3 * ALARM_EVERY_MS)).toBe(4);
  });
  it('stopwatch (no duration) never rings', () => {
    const s = startTimer('k', 'S', 0, t0);
    expect(remainingSec(s, t0 + 5000)).toBeNull();
    expect(alarmsDue(s, t0 + 99 * 60_000)).toBe(0);
  });
  it('formats clock', () => { expect(fmtClock(65)).toBe('01:05'); expect(fmtClock(-3725)).toBe('1:02:05'); });
  it('time spent reaches occurrences and aggregates', () => {
    const item: Item = { id: 'i1', title: 'Читання', category: 'study', startDate: '2026-01-01', recurrence: { type: 'once' }, durationMin: 30, remindBefore: 5 };
    const { occurrences } = occurrencesOn([item], { 'i1|2026-01-01': { status: 'done', spentSec: 1500 } }, '2026-01-01');
    expect(occurrences[0]!.spentSec).toBe(1500);
    const s = timeSpent(occurrences);
    expect(s.totalMin).toBe(25);
    expect(s.categories[0]).toEqual({ category: 'study', min: 25 });
  });
});
