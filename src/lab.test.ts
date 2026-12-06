import { describe, expect, it } from 'vitest';
import { groupOf, pickNew, type LabItem } from './lab';

const it1 = (id: string, level: LabItem['level'] = 'critical'): LabItem => ({ id, level, title: id, body: '' });

describe('pickNew', () => {
  it('returns only ids not seen before and remembers the full current set', () => {
    const r = pickNew([it1('a'), it1('b')], new Set(['a']));
    expect(r.fresh.map((i) => i.id)).toEqual(['b']);
    expect([...r.seenNext].sort()).toEqual(['a', 'b']);
  });
  it('forgets resolved alerts so they fire again when they return', () => {
    const afterResolve = pickNew([], new Set(['a'])).seenNext;
    expect(pickNew([it1('a')], afterResolve).fresh).toHaveLength(1);
  });
  it('treats an overdue infusion going from "done" to "late" as a new alert', () => {
    const seen = pickNew([it1('infusion:3:done', 'warning')], new Set()).seenNext;
    expect(pickNew([it1('infusion:3:late')], seen).fresh.map((i) => i.id)).toEqual(['infusion:3:late']);
  });
});

describe('groupOf', () => {
  it('splits stock alerts from batch-related ones', () => {
    expect(groupOf(it1('stock:TT-11:low'))).toBe('stock');
    expect(groupOf(it1('infusion:3:late'))).toBe('batches');
    expect(groupOf(it1('integrity:123'))).toBe('batches');
  });
});
