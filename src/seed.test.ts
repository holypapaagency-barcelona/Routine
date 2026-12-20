import { describe, expect, it } from 'vitest';
import { isDemoId, isObsolete, withoutItems } from './seed';
import { buildSeed } from './testData';
import type { AppData, Item } from './types';

const own = (id: string): Item => ({ id, title: 'Моя справа', category: 'personal', startDate: '2026-12-01', recurrence: { type: 'daily' }, durationMin: 30, remindBefore: 10 });

describe('withoutItems (застарілі справи)', () => {
  it('recognises demo ids only', () => {
    expect(isDemoId('seed-3')).toBe(true);
    expect(isDemoId('seed-x')).toBe(false);
    expect(isDemoId('0b8c1f3e-5a52-4c43-9d56-1a2b3c4d5e6f')).toBe(false);
  });

  it('removes demo items, their history and tombstones them; keeps own items and history', () => {
    const seed = buildSeed();
    const mine = own('11111111-2222-3333-4444-555555555555');
    const d: AppData = { ...seed, items: [...seed.items, mine], overrides: { ...seed.overrides, [`${mine.id}|2026-12-02`]: { status: 'done' } } };
    const r = withoutItems(d, isObsolete, 1000);
    expect(r.items).toEqual([mine]);
    expect(Object.keys(r.overrides)).toEqual([`${mine.id}|2026-12-02`]);
    for (const i of seed.items) expect(r.deleted[i.id]).toBe(1000);
    expect(r.deleted[mine.id]).toBeUndefined();
  });

  it('returns the same object when there is no demo', () => {
    const d: AppData = { ...buildSeed(), items: [own('a-uuid')], overrides: {} };
    expect(withoutItems(d, isObsolete, 1)).toBe(d);
  });

  it('also removes copies of events from extra Google calendars (gcalCal)', () => {
    const extra: Item = { ...own('gcal-x-1'), gcalCal: 'team@group.calendar.google.com' };
    const d: AppData = { ...buildSeed(), items: [own('keep'), extra], overrides: {} };
    expect(withoutItems(d, isObsolete, 5).items.map((i) => i.id)).toEqual(['keep']);
  });
});
