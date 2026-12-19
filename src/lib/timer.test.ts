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

import { fromRemote } from './timer';
import { timerAlarm } from '../../push-worker/src/core';

describe('спільний таймер (пульт)', () => {
  it('відновлює таймер з Worker і не дзвенить повторно за сигнали, що вже були', () => {
    const t = fromRemote({ key: 'a|2026-01-01', title: 'T', startedAt: 0, endAt: 10 * 60_000 }, 22 * 60_000);
    expect(t).toMatchObject({ durationMin: 10, synced: true, startedAt: 0 });
    expect(t!.alarms).toBe(alarmsDue(t!, 22 * 60_000));
    expect(t!.alarms).toBe(3);
  });
  it('секундомір (endAt: null) без сигналів; без startedAt — не підхоплюємо', () => {
    expect(fromRemote({ key: 'k', title: 'T', startedAt: 5, endAt: null }, 99_999_999)).toMatchObject({ durationMin: 0, alarms: 0 });
    expect(fromRemote({ key: 'k', title: 'T', endAt: 1 }, 0)).toBeNull();
  });
  it('Worker не шле сигналів для секундоміра', () => {
    expect(timerAlarm({ key: 'k', title: 'T', startedAt: 0, endAt: null, n: 0 }, 1e12)).toBeNull();
  });
});

import { remainingPlanMin } from './timer';
describe('продовження справи', () => {
  it('решта плану в хвилинах (округлення вгору, мінімум 1)', () => {
    expect(remainingPlanMin(30, 60)).toBe(29);
    expect(remainingPlanMin(30, 61)).toBe(29);
    expect(remainingPlanMin(30, 1790)).toBe(1);
    expect(remainingPlanMin(30)).toBe(30);
  });
  it('план виконано або без тривалості — секундомір (0)', () => {
    expect(remainingPlanMin(30, 1800)).toBe(0);
    expect(remainingPlanMin(30, 2700)).toBe(0);
    expect(remainingPlanMin(0, 100)).toBe(0);
  });
});

import { loadTimers, saveTimers, withTimer, withoutTimer } from './timer';
describe('кілька таймерів: сховище', () => {
  const store: Record<string, string> = {};
  const ls = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
  it('зберігає список і переносить старий єдиний таймер', () => {
    (globalThis as { localStorage?: unknown }).localStorage = ls;
    store['routine.timer.v1'] = JSON.stringify({ key: 'a|2026-01-01', title: 'A', startedAt: 1, durationMin: 5, alarms: 0 });
    expect(loadTimers().map((t) => t.key)).toEqual(['a|2026-01-01']);
    saveTimers([startTimer('a|1', 'A', 5, 1), startTimer('b|1', 'B', 0, 2)]);
    expect(store['routine.timer.v1']).toBeUndefined();
    expect(loadTimers().map((t) => t.key)).toEqual(['a|1', 'b|1']);
    saveTimers([]);
    expect(loadTimers()).toEqual([]);
  });
  it('withTimer зберігає порядок запуску й оновлює за ключем', () => {
    const l = withTimer(withTimer([], startTimer('a', 'A', 5, 1)), startTimer('b', 'B', 5, 2));
    expect(withTimer(l, { ...l[0]!, alarms: 3 }).map((t) => [t.key, t.alarms])).toEqual([['a', 3], ['b', 0]]);
    expect(withoutTimer(l, 'a').map((t) => t.key)).toEqual(['b']);
  });
});
