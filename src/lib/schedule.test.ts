import { describe, expect, it } from 'vitest';
import type { Item, Override } from '../types';
import { occurrencesInRange, okey, ruleHits, sortPicks } from './schedule';
import { addDays, addMonths, endOfMonth, startOfWeek, weekday } from './date';
import { listCoverage, overallStreak, streaks, tally } from './stats';
import { levelOf, pctOf } from './progress';
import { parseData } from './storage';
import { buildSeed, ensureDefaultPicks } from '../seed';

const item = (p: Partial<Item> = {}): Item => ({
  id: 'r', title: 'R', category: 'work', startDate: '2026-03-02', recurrence: { type: 'daily' }, durationMin: 10, remindBefore: null, ...p,
});

describe('dates', () => {
  it('weekday is Monday-based and DST-safe', () => {
    expect(weekday('2026-03-02')).toBe(0);
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30'); // EU DST switch
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
    expect(startOfWeek('2026-03-08')).toBe('2026-03-02');
    expect(endOfMonth('2026-02-10')).toBe('2026-02-28');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-01');
  });
});

describe('rules', () => {
  it('weekdays / interval / once / bounds', () => {
    expect(ruleHits(item({ recurrence: { type: 'weekdays', days: [0, 2] } }), '2026-03-04')).toBe(true);
    expect(ruleHits(item({ recurrence: { type: 'weekdays', days: [0, 2] } }), '2026-03-05')).toBe(false);
    expect(ruleHits(item({ recurrence: { type: 'interval', every: 3 } }), '2026-03-08')).toBe(true);
    expect(ruleHits(item({ recurrence: { type: 'interval', every: 3 } }), '2026-03-09')).toBe(false);
    expect(ruleHits(item({ recurrence: { type: 'once' } }), '2026-03-03')).toBe(false);
    expect(ruleHits(item({ endDate: '2026-03-05' }), '2026-03-06')).toBe(false);
    expect(ruleHits(item(), '2026-03-01')).toBe(false);
    expect(ruleHits(item({ archived: true }), '2026-03-03')).toBe(false);
  });
});

describe('moves', () => {
  const items = [item()];
  it('moves an occurrence to another day and leaves a ghost', () => {
    const ov: Record<string, Override> = { [okey('r', '2026-03-03')]: { moveTo: { date: '2026-03-05', time: '08:00' }, status: 'done' } };
    const { occurrences, ghosts } = occurrencesInRange(items, ov, '2026-03-03', '2026-03-05');
    const on3 = occurrences.filter((o) => o.date === '2026-03-03');
    expect(on3).toHaveLength(0);
    const on5 = occurrences.filter((o) => o.date === '2026-03-05');
    expect(on5).toHaveLength(2); // natural + moved-in
    expect(on5.find((o) => o.movedFrom)?.time).toBe('08:00');
    expect(ghosts).toHaveLength(1);
  });
  it('shows an occurrence moved in from outside the range', () => {
    const ov: Record<string, Override> = { [okey('r', '2026-03-03')]: { moveTo: { date: '2026-03-20' } } };
    const { occurrences } = occurrencesInRange(items, ov, '2026-03-20', '2026-03-20');
    expect(occurrences.filter((o) => o.movedFrom === '2026-03-03')).toHaveLength(1);
  });
});

describe('stats', () => {
  it('counts partial as half and ignores the future', () => {
    const t = tally([
      { status: 'done' }, { status: 'partial' }, { status: 'skipped' }, { status: 'pending' },
    ].map((x) => ({ ...x, key: 'k', origin: 'd', date: 'd', durationMin: 1, item: item() }) as never));
    expect(t.rate).toBeCloseTo(0.375);
  });
  it('streak skips unscheduled days and tolerates today being open', () => {
    const m = new Map<string, boolean | 'open'>([
      ['2026-03-01', true], ['2026-03-02', true], ['2026-03-04', true], ['2026-03-05', 'open'],
    ]);
    expect(streaks(m, '2026-03-05', '2026-03-01')).toEqual({ current: 3, best: 3 });
    m.set('2026-03-03', false);
    expect(streaks(m, '2026-03-05', '2026-03-01')).toEqual({ current: 1, best: 2 });
  });
  it('seed produces a finite overall streak', () => {
    const d = buildSeed();
    const s = overallStreak(d.items, d.overrides, addDays(new Date().toISOString().slice(0, 10), 0));
    expect(s.best).toBeGreaterThanOrEqual(0);
  });
});

describe('import validation', () => {
  it('accepts the seed and rejects junk', () => {
    expect(() => parseData(JSON.parse(JSON.stringify(buildSeed())))).not.toThrow();
    expect(() => parseData({ version: 2 })).toThrow();
    expect(() => parseData({ version: 1, items: [{ id: 1 }], overrides: {} })).toThrow();
    expect(() => parseData(null)).toThrow();
  });
});

describe('рутини «на вибір»', () => {
  const pickItem = item({ id: 'p', recurrence: { type: 'pick' }, durationMin: 20 });
  const day = '2026-03-04';

  it('без відмітки не зʼявляються в жодному дні', () => {
    expect(ruleHits(pickItem, day)).toBe(false);
    expect(occurrencesInRange([pickItem], {}, '2026-03-02', '2026-03-08').occurrences).toHaveLength(0);
  });

  it('зʼявляються лише в обраний день і несуть витрачений час', () => {
    const ov: Record<string, Override> = { [okey('p', day)]: { picked: true, status: 'done', spentSec: 600 } };
    const { occurrences } = occurrencesInRange([pickItem], ov, '2026-03-02', '2026-03-08');
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0]).toMatchObject({ date: day, status: 'done', spentSec: 600, durationMin: 20 });
    expect(occurrencesInRange([pickItem], ov, '2026-03-05', '2026-03-08').occurrences).toHaveLength(0);
  });

  it('знята відмітка (picked: false) прибирає справу, навіть із залишком перенесення', () => {
    const ov: Record<string, Override> = { [okey('p', day)]: { picked: false, moveTo: { date: '2026-03-06' } } };
    expect(occurrencesInRange([pickItem], ov, '2026-03-02', '2026-03-08').occurrences).toHaveLength(0);
  });

  it('обрана рутина може бути перенесена: привид на обраний день, справа на новий', () => {
    const ov: Record<string, Override> = { [okey('p', day)]: { picked: true, moveTo: { date: '2026-03-06' } } };
    const r = occurrencesInRange([pickItem], ov, '2026-03-04', '2026-03-06');
    expect(r.occurrences.map((o) => o.date)).toEqual(['2026-03-06']);
    expect(r.ghosts.map((o) => o.date)).toEqual([day]);
  });

  it('імпорт приймає тип pick і поле picked', () => {
    const d = parseData({ version: 1, items: [pickItem], overrides: { [okey('p', day)]: { picked: true } }, deleted: {}, settings: { weekStartsOn: 1, notificationsEnabled: true } });
    expect(d.overrides[okey('p', day)]?.picked).toBe(true);
    expect(() => parseData({ version: 1, items: [], overrides: { x: { picked: 'так' } }, deleted: {}, settings: { weekStartsOn: 1, notificationsEnabled: true } })).toThrow();
  });
});

describe('базові рутини «на вибір»', () => {
  const empty = () => parseData({ version: 1, items: [], overrides: {}, deleted: {}, settings: { weekStartsOn: 1, notificationsEnabled: true } });

  it('додає дев’ять рутин і не дублює при повторі', () => {
    const once = ensureDefaultPicks(empty());
    expect(once.items).toHaveLength(9);
    expect(once.items.every((i) => i.recurrence.type === 'pick' && i.remindBefore === null)).toBe(true);
    expect(ensureDefaultPicks(once)).toBe(once);
  });

  it('не воскрешає видалені й не чіпає змінені', () => {
    const base = ensureDefaultPicks(empty());
    const edited = { ...base, items: base.items.map((i) => (i.id === 'pick-walk' ? { ...i, title: 'Довга прогулянка' } : i)).filter((i) => i.id !== 'pick-movies'), deleted: { 'pick-movies': 5 } };
    const again = ensureDefaultPicks(edited);
    expect(again.items.find((i) => i.id === 'pick-walk')?.title).toBe('Довга прогулянка');
    expect(again.items.some((i) => i.id === 'pick-movies')).toBe(false);
  });

  it('сортує за алфавітом А→Я, враховуючи українські літери й будь-який регістр', () => {
    const titles = sortPicks([...ensureDefaultPicks(empty()).items, item({ id: 'x', title: 'абетка', recurrence: { type: 'pick' } }), item({ id: 'y', title: 'Їжа', recurrence: { type: 'pick' } })]).map((i) => i.title);
    expect(titles).toEqual(['абетка', 'Гімнастика', 'Дихання', 'Їжа', 'Ліплення', 'Малювання', 'Планування', 'Прогулянка', 'Розробка', 'Фільми', 'Читання']);
  });
});

describe('виконання за часом (прогрес)', () => {
  const mkOcc = (status: 'done' | 'partial' | 'pending' | 'skipped', durationMin: number, spentSec?: number) =>
    ({ key: 'k', item: item(), origin: '2026-03-02', date: '2026-03-02', durationMin, status, ...(spentSec !== undefined ? { spentSec } : {}) }) as Parameters<typeof tally>[0][number];

  it('1 хв із 30 — це ~3%, а не 100%', () => {
    const t = tally([mkOcc('done', 30, 60)]);
    expect(t.effort).toBeCloseTo(60 / 1800);
    expect(t.rate).toBeCloseTo(60 / 1800);
    expect(t.done).toBe(1);
  });
  it('перевиконання не обмежене в effort, але обмежене в rate', () => {
    const t = tally([mkOcc('done', 30, 45 * 60)]);
    expect(t.effort).toBeCloseTo(1.5);
    expect(t.rate).toBe(1);
  });
  it('без таймера: «виконано» = 100%, «частково» = 50%, без ліміту часу = 100%; очікує й пропущено = 0', () => {
    expect(tally([mkOcc('done', 30)]).effort).toBe(1);
    expect(tally([mkOcc('partial', 30)]).effort).toBe(0.5);
    expect(tally([mkOcc('done', 0, 600)]).effort).toBe(1);
    expect(tally([mkOcc('pending', 30), mkOcc('skipped', 30)]).effort).toBe(0);
    expect(tally([]).effort).toBeNull();
  });
  it('перевиконання одної справи не маскує недовиконання іншої в rate', () => {
    const t = tally([mkOcc('done', 30, 90 * 60), mkOcc('done', 30, 0)]);
    expect(t.rate).toBe(1);        // друга без таймера = 1
    const u = tally([mkOcc('done', 30, 90 * 60), mkOcc('done', 30, 60)]);
    expect(u.rate).toBeCloseTo((1 + 60 / 1800) / 2);
    expect(u.effort).toBeCloseTo((3 + 60 / 1800) / 2);
  });
  it('рівні: за округленим відсотком', () => {
    expect(levelOf(0.994)).toBe('under'); // 99%
    expect(levelOf(0.996)).toBe('full');  // округлюється до 100%
    expect(levelOf(1.004)).toBe('full');
    expect(levelOf(1.3)).toBe('over');
    expect(pctOf(1.3)).toBe(130);
  });
});

describe('покриття всього списку рутин', () => {
  const a = item({ id: 'a', title: 'A', recurrence: { type: 'pick' }, startDate: '2026-03-01', durationMin: 30 });
  const b = item({ id: 'b', title: 'B', recurrence: { type: 'pick' }, startDate: '2026-03-01', durationMin: 30 });
  it('необрані рутини дають 0: 1 з 2 виконана повністю за день = 50%', () => {
    const ov: Record<string, Override> = { 'a|2026-03-02': { picked: true, status: 'done', spentSec: 1800 } };
    const r = listCoverage([a, b], ov, '2026-03-02', '2026-03-02');
    expect(r.pct).toBeCloseTo(0.5);
    expect(r).toMatchObject({ chosen: 1, slots: 2 });
  });
  it('перевиконання не більше 100% на справу; недовиконання пропорційне; період кількох днів', () => {
    const ov: Record<string, Override> = {
      'a|2026-03-02': { picked: true, status: 'done', spentSec: 5400 },
      'b|2026-03-03': { picked: true, status: 'done', spentSec: 900 },
    };
    const r = listCoverage([a, b], ov, '2026-03-02', '2026-03-03');
    expect(r.slots).toBe(4);
    expect(r.pct).toBeCloseTo((1 + 0.5) / 4);
  });
  it('рутина зʼявляється в знаменнику з дня створення; без списку null', () => {
    const late = item({ id: 'c', recurrence: { type: 'pick' }, startDate: '2026-03-03' });
    expect(listCoverage([a, late], {}, '2026-03-02', '2026-03-03').slots).toBe(3);
    expect(listCoverage([item()], {}, '2026-03-02', '2026-03-03').pct).toBeNull();
  });
});
