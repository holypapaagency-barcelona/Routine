import { describe, expect, it } from 'vitest';
import { mergeDocs, sameDoc, type SyncDoc } from './merge';
import type { Item } from '../types';

const it_ = (id: string, updatedAt: number, title = id): Item => ({ id, title, category: 'work', startDate: '2026-01-01', recurrence: { type: 'daily' }, durationMin: 5, remindBefore: null, updatedAt });
const doc = (p: Partial<SyncDoc>): SyncDoc => ({ version: 1, items: [], overrides: {}, deleted: {}, ...p });

describe('mergeDocs', () => {
  it('unions items from two devices', () => {
    const m = mergeDocs(doc({ items: [it_('a', 1)] }), doc({ items: [it_('b', 1)] }));
    expect(m.items.map((i) => i.id).sort()).toEqual(['a', 'b']);
  });
  it('newest edit wins, both directions', () => {
    const a = doc({ items: [it_('a', 5, 'new')] });
    const b = doc({ items: [it_('a', 3, 'old')] });
    expect(mergeDocs(a, b).items[0]?.title).toBe('new');
    expect(mergeDocs(b, a).items[0]?.title).toBe('new');
  });
  it('tombstone beats older edit, but a newer edit resurrects', () => {
    const del = doc({ deleted: { a: 10 } });
    expect(mergeDocs(doc({ items: [it_('a', 5)] }), del).items).toHaveLength(0);
    expect(mergeDocs(doc({ items: [it_('a', 11)] }), del).items).toHaveLength(1);
  });
  it('overrides: last write wins, orphaned overrides dropped', () => {
    const k = 'a|2026-01-02';
    const m = mergeDocs(
      doc({ items: [it_('a', 1)], overrides: { [k]: { status: 'done', updatedAt: 2 }, 'x|2026-01-02': { status: 'done', updatedAt: 9 } } }),
      doc({ items: [it_('a', 1)], overrides: { [k]: { updatedAt: 3 } } }),
    );
    expect(m.overrides[k]?.status).toBeUndefined();
    expect(m.overrides['x|2026-01-02']).toBeUndefined();
  });
  it('is idempotent', () => {
    const a = doc({ items: [it_('a', 2)], overrides: { 'a|2026-01-01': { status: 'done', updatedAt: 2 } }, deleted: { z: 1 } });
    const b = doc({ items: [it_('b', 3)] });
    const m = mergeDocs(a, b);
    expect(sameDoc(mergeDocs(m, b), m)).toBe(true);
    expect(sameDoc(mergeDocs(b, a), m)).toBe(true);
  });
});
