import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyData, load, parseData, save } from './storage';

const mem = new Map<string, string>();
afterEach(() => { mem.clear(); vi.unstubAllGlobals(); });
const stub = () => vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
const item = { id: 'a', title: 'A', category: 'work', startDate: '2026-01-01', recurrence: { type: 'daily' }, durationMin: 30, remindBefore: null };

describe('parseData: перевірка даних (імпорт, сховище, Drive)', () => {
  it('приймає коректні дані й нормалізує налаштування', () => {
    const d = parseData({ version: 1, items: [item], overrides: { 'a|2026-01-02': { status: 'done', spentSec: 60, picked: true } } });
    expect(d.items).toHaveLength(1);
    expect(d.deleted).toEqual({});
    expect(d.settings).toEqual({ weekStartsOn: 1, notificationsEnabled: true });
  });
  it.each([
    ['не обʼєкт', 'x'],
    ['інша версія', { version: 2, items: [], overrides: {} }],
    ['поганий час', { version: 1, items: [{ ...item, time: '25:00' }], overrides: {} }],
    ['погане правило', { version: 1, items: [{ ...item, recurrence: { type: 'interval', every: 0 } }], overrides: {} }],
    ['дні тижня поза 0–6', { version: 1, items: [{ ...item, recurrence: { type: 'weekdays', days: [7] } }], overrides: {} }],
    ['від’ємний час таймера', { version: 1, items: [item], overrides: { k: { spentSec: -1 } } }],
    ['поганий статус', { version: 1, items: [item], overrides: { k: { status: 'maybe' } } }],
    ['погане перенесення', { version: 1, items: [item], overrides: { k: { moveTo: { date: 'завтра' } } } }],
    ['погані tombstone', { version: 1, items: [], overrides: {}, deleted: { a: 'x' } }],
  ])('відхиляє: %s', (_n, raw) => { expect(() => parseData(raw)).toThrow(); });
});

describe('load / save', () => {
  it('перший запуск — порожні дані; збережене читається назад', () => {
    stub();
    expect(load()).toEqual(emptyData());
    const d = { ...emptyData(), items: [item as never] };
    expect(save(d)).toBe(true);
    expect(load().items).toHaveLength(1);
  });
  it('пошкоджене сховище: копія в окремий ключ, а не тихе знищення', () => {
    stub();
    mem.set('routine.v1', '{битий json');
    expect(load()).toEqual(emptyData());
    const backup = [...mem.keys()].find((k) => k.startsWith('routine.v1.corrupt.'));
    expect(backup && mem.get(backup)).toBe('{битий json');
  });
});
