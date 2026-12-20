// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { buildOcc } from './lib/schedule';
import { StoreProvider, useStore } from './store';
import type { Item } from './types';

const wrapper = ({ children }: { children: ReactNode }) => <StoreProvider>{children}</StoreProvider>;
const daily: Item = { id: 'd1', title: 'Зарядка', category: 'health', startDate: '2026-01-01', recurrence: { type: 'daily' }, durationMin: 30, remindBefore: null };
const setup = () => renderHook(() => useStore(), { wrapper });

describe('store: дії над даними', () => {
  it('перший запуск: базові рутини «на вибір», без демо', () => {
    const { result } = setup();
    expect(result.current.data.items.filter((i) => i.recurrence.type === 'pick')).toHaveLength(9);
    expect(result.current.data.items.some((i) => i.id.startsWith('seed-'))).toBe(false);
  });

  it('залишки старих версій прибираються під час запуску (демо, додаткові календарі) з tombstone', () => {
    localStorage.setItem('routine.v1', JSON.stringify({ version: 1, items: [{ ...daily, id: 'seed-1' }, { ...daily, id: 'gcal-x', gcalCal: 'team' }, daily], overrides: {}, deleted: {} }));
    const { result } = setup();
    const ids = result.current.data.items.map((i) => i.id);
    expect(ids).toContain('d1');
    expect(ids).not.toContain('seed-1');
    expect(ids).not.toContain('gcal-x');
    expect(result.current.data.deleted['seed-1']).toBeTypeOf('number');
  });

  it('finish додає секунди таймера до вже витрачених і ставить «виконано»', () => {
    const { result } = setup();
    act(() => result.current.upsertItem(daily));
    act(() => result.current.finish('d1|2026-01-02', 60));
    act(() => result.current.finish('d1|2026-01-02', 90.4));
    expect(result.current.data.overrides['d1|2026-01-02']).toMatchObject({ status: 'done', spentSec: 150 });
  });

  it('pick: зняття вибору прибирає статус і перенесення', () => {
    const { result } = setup();
    act(() => result.current.pick('pick-reading', '2026-01-02', true));
    act(() => result.current.finish('pick-reading|2026-01-02', 0));
    act(() => result.current.pick('pick-reading', '2026-01-02', false));
    const ov = result.current.data.overrides['pick-reading|2026-01-02']!;
    expect(ov.picked).toBe(false);
    expect(ov.status).toBeUndefined();
  });

  it('move на початкову дату без часу скасовує перенесення', () => {
    const { result } = setup();
    act(() => result.current.upsertItem(daily));
    const o = buildOcc(daily, '2026-01-02', undefined);
    act(() => result.current.move([o], '2026-01-03'));
    expect(result.current.data.overrides[o.key]?.moveTo).toEqual({ date: '2026-01-03' });
    act(() => result.current.move([o], '2026-01-02'));
    expect(result.current.data.overrides[o.key]?.moveTo).toBeUndefined();
  });

  it('deleteItem: tombstone і прибирання історії; upsert знову — tombstone знято', () => {
    const { result } = setup();
    act(() => result.current.upsertItem(daily));
    act(() => result.current.setStatus([buildOcc(daily, '2026-01-02', undefined)], 'done'));
    act(() => result.current.deleteItem('d1'));
    expect(result.current.data.items.some((i) => i.id === 'd1')).toBe(false);
    expect(Object.keys(result.current.data.overrides).some((k) => k.startsWith('d1|'))).toBe(false);
    expect(result.current.data.deleted.d1).toBeTypeOf('number');
    act(() => result.current.upsertItem(daily));
    expect(result.current.data.deleted.d1).toBeUndefined();
  });

  it('дії стабільні між змінами даних (не перезапускають синхронізації)', () => {
    const { result } = setup();
    const before = result.current.finish;
    act(() => result.current.upsertItem(daily));
    expect(result.current.finish).toBe(before);
  });

  it('зберігається в localStorage', () => {
    const { result } = setup();
    act(() => result.current.upsertItem(daily));
    expect(JSON.parse(localStorage.getItem('routine.v1')!).items.some((i: Item) => i.id === 'd1')).toBe(true);
  });
});
