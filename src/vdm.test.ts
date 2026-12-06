import { describe, expect, it } from 'vitest';
import { newIds, orderKey, type VdmOrder } from './vdm';

describe('newIds', () => {
  it('returns only ids not seen before', () => {
    expect(newIds(['a', 'b', 'c'], new Set(['b']))).toEqual(['a', 'c']);
    expect(newIds([], new Set(['x']))).toEqual([]);
  });
});

describe('orderKey', () => {
  it('does not change when only the status changes', () => {
    const o = { id: 42, status: 'on-hold' } as VdmOrder;
    expect(orderKey(o)).toBe(orderKey({ ...o, status: 'processing' }));
    expect(orderKey(o)).toBe('order:42');
  });
});
