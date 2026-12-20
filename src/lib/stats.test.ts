import { describe, expect, it } from 'vitest';
import type { Item, Occurrence, Override } from '../types';
import { buckets, byCategory, countable, listCoverage, overallStreak, periodRange, periodSpans, routineStats, score, streaks, tally, timeSpent, timeTotals } from './stats';

const item = (p: Partial<Item> = {}): Item => ({ id: 'a', title: 'A', category: 'work', startDate: '2026-01-01', recurrence: { type: 'daily' }, durationMin: 30, remindBefore: null, ...p });
const occ = (p: Partial<Occurrence> = {}, i: Partial<Item> = {}): Occurrence => ({ key: 'a|2026-01-05', item: item(i), origin: '2026-01-05', date: '2026-01-05', durationMin: 30, status: 'pending', ...p });

describe('score: виконання однієї справи', () => {
  it('за таймером — витрачений / запланований, без обмеження', () => {
    expect(score(occ({ status: 'done', spentSec: 60 }))).toBeCloseTo(1 / 30);
    expect(score(occ({ status: 'done', spentSec: 45 * 60 }))).toBe(1.5);
  });
  it('без таймера: виконано 1, частково 0.5, очікує/пропущено 0, без ліміту часу 1', () => {
    expect(score(occ({ status: 'done' }))).toBe(1);
    expect(score(occ({ status: 'partial' }))).toBe(0.5);
    expect(score(occ({ status: 'skipped', spentSec: 600 }))).toBe(0);
    expect(score(occ({ status: 'pending' }))).toBe(0);
    expect(score(occ({ status: 'done', spentSec: 600, durationMin: 0 }))).toBe(1);
  });
});

describe('tally / timeTotals / countable', () => {
  const list = [occ({ status: 'done', spentSec: 60 * 60 }), occ({ status: 'pending' }), occ({ status: 'done' }, { category: 'birthday' })];
  it('rate обмежує справу 100%, effort — ні; дні народження не рахуються', () => {
    const t = tally(list);
    expect(t.scheduled).toBe(2);
    expect(t.rate).toBe(0.5); // min(2,1) + 0
    expect(t.effort).toBe(1); // 2 + 0
    expect(tally([]).rate).toBeNull();
  });
  it('час лише для справ із таймером і планом', () => {
    expect(timeTotals(list)).toEqual({ spentSec: 3600, plannedSec: 1800 });
  });
  it('майбутнє не рахується', () => {
    expect(countable([occ({ date: '2026-01-04' }), occ({ date: '2026-01-06' })], '2026-01-05')).toHaveLength(1);
  });
});

describe('streaks: серії', () => {
  it('поточна — від сьогодні назад, дні без справ не рвуть, відкрите сьогодні не рве', () => {
    const m = new Map<string, boolean | 'open'>([['2026-01-01', true], ['2026-01-02', false], ['2026-01-03', true], ['2026-01-05', true], ['2026-01-06', 'open']]);
    expect(streaks(m, '2026-01-06', '2026-01-01')).toEqual({ current: 2, best: 2 });
  });
  it('провал сьогодні обнуляє поточну, рекорд лишається', () => {
    const m = new Map<string, boolean | 'open'>([['2026-01-01', true], ['2026-01-02', true], ['2026-01-03', true], ['2026-01-04', false]]);
    expect(streaks(m, '2026-01-04', '2026-01-01')).toEqual({ current: 0, best: 3 });
  });
});

describe('buckets / routineStats / overallStreak', () => {
  const items = [item()];
  const ov: Record<string, Override> = { 'a|2026-01-04': { status: 'done' }, 'a|2026-01-05': { status: 'done', spentSec: 15 * 60 } };
  it('день — лише сьогодні; тиждень — пн–нд; місяць — 1-ше…останнє число', () => {
    expect(periodRange('day', '2026-01-07')).toEqual({ from: '2026-01-07', to: '2026-01-07' });
    expect(periodRange('week', '2026-01-07')).toEqual({ from: '2026-01-05', to: '2026-01-11' });
    expect(periodRange('month', '2026-02-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
  it('проміжки графіків: день — 1, тиждень — 7 днів, місяць — тижні, обрізані межами місяця', () => {
    expect(periodSpans('day', '2026-01-07')).toEqual([{ from: '2026-01-07', to: '2026-01-07' }]);
    expect(periodSpans('week', '2026-01-07').map((s) => s.from)).toEqual(['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09', '2026-01-10', '2026-01-11']);
    // січень 2026: чт 1 — нд 4, далі повні тижні, останній 26–31
    expect(periodSpans('month', '2026-01-15').map((s) => `${s.from.slice(8)}–${s.to.slice(8)}`)).toEqual(['01–04', '05–11', '12–18', '19–25', '26–31']);
  });
  it('підсумок по днях тижня: минуле рахується, майбутнє — порожнє (null), а не «провалене»', () => {
    const b = buckets(items, ov, periodSpans('week', '2026-01-05'), '2026-01-05', (f) => f);
    expect(b[0]).toMatchObject({ from: '2026-01-05', pct: 50, spentMin: 15 });
    expect(b.slice(1).every((x) => x.pct === null && x.tally.scheduled === 0)).toBe(true);
  });
  it('рутина: виконання й серія; разові не враховуються', () => {
    const r = routineStats([...items, item({ id: 'o', recurrence: { type: 'once' } })], ov, '2026-01-04', '2026-01-05');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ current: 0, best: 1 }); // 04 — 100%, а 05 — 15 з 30 хв = 50% < 80% рве серію
  });
  it('загальна серія — дні з виконанням ≥ 80%', () => {
    expect(overallStreak(items, { 'a|2026-01-04': { status: 'done' }, 'a|2026-01-05': { status: 'done' } }, '2026-01-05', 3)).toEqual({ current: 2, best: 2 });
  });
});

describe('listCoverage: частка всього списку рутин', () => {
  const picks = [item({ id: 'p1', recurrence: { type: 'pick' } }), item({ id: 'p2', recurrence: { type: 'pick' } })];
  it('знаменник — усі рутини × дні; необрані дають 0; кожна справа до 100%', () => {
    const ov: Record<string, Override> = { 'p1|2026-01-05': { picked: true, status: 'done', spentSec: 60 * 60 } };
    expect(listCoverage(picks, ov, '2026-01-05', '2026-01-05')).toEqual({ pct: 0.5, chosen: 1, slots: 2 });
  });
  it('немає списку або період у майбутньому → null', () => {
    expect(listCoverage([], {}, '2026-01-01', '2026-01-05').pct).toBeNull();
    expect(listCoverage(picks, {}, '2026-01-06', '2026-01-05').pct).toBeNull();
  });
});

describe('byCategory / timeSpent', () => {
  it('групує за категорією й сумує час, від найбільшого', () => {
    const list = [occ({ status: 'done', spentSec: 600 }), occ({ status: 'done', spentSec: 1800 }, { id: 'b', title: 'B', category: 'health' })];
    expect(byCategory(list).map((c) => c.category).sort()).toEqual(['health', 'work']);
    const t = timeSpent(list);
    expect(t.totalMin).toBe(40);
    expect(t.categories[0]).toEqual({ category: 'health', min: 30 });
    expect(t.tasks.map((x) => x.title)).toEqual(['B', 'A']);
  });
});
