// @vitest-environment happy-dom
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { StoreProvider } from '../store';

const publishSchedule = vi.fn(async () => undefined);
const registerSubscription = vi.fn(async () => undefined);
vi.mock('../lib/push', async (orig) => ({
  ...(await orig<typeof import('../lib/push')>()),
  pushEnabled: () => true, publishSchedule, registerSubscription,
  fetchPicksPrefs: async () => null, fetchWindow: async () => null, fetchLead: async () => null,
}));
const { usePushSync } = await import('./usePushSync');

describe('usePushSync: розклад нагадувань у Worker', () => {
  it('реєструє пристрій один раз і публікує розклад; без змін — не публікує повторно', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const d = new Date(Date.now() + 2 * 3600_000);
    const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    localStorage.setItem('routine.v1', JSON.stringify({ version: 1, items: [{ id: 'a', title: 'Справа', category: 'work', startDate: '2026-01-01', recurrence: { type: 'daily' }, time, durationMin: 30, remindBefore: 10 }], overrides: {}, deleted: {} }));
    const { rerender } = renderHook(() => usePushSync(), { wrapper: ({ children }: { children: ReactNode }) => <StoreProvider>{children}</StoreProvider> });
    await vi.advanceTimersByTimeAsync(3500);
    await waitFor(() => expect(publishSchedule).toHaveBeenCalledTimes(1));
    expect(registerSubscription).toHaveBeenCalledTimes(1);
    const entries = (publishSchedule.mock.calls[0] as unknown[])[0] as { title: string; key: string }[];
    expect(entries.some((e) => e.title === 'Справа')).toBe(true);
    rerender();
    await vi.advanceTimersByTimeAsync(3500);
    expect(publishSchedule).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
