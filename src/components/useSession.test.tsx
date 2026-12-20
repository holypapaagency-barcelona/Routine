// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RemoteTimer } from '../lib/push';
import { buildOcc } from '../lib/schedule';
import { StoreProvider, useStore } from '../store';
import type { Item } from '../types';

// Підроблений Worker: таймери «на сервері» лежать у `remote`; додаток бачить його як справжній.
let remote: RemoteTimer[] | undefined = [];
const publishTimer = vi.fn(async (key: string, title: string, startedAt: number, endAt: number | null) => { remote = [...(remote ?? []).filter((t) => t.key !== key), { key, title, startedAt, endAt }]; return true; });
const clearTimer = vi.fn(async (key: string) => { remote = (remote ?? []).filter((t) => t.key !== key); });
vi.mock('../lib/push', async (orig) => ({ ...(await orig<typeof import('../lib/push')>()), remoteTimerOn: () => true, publishTimer, clearTimer, fetchTimers: async () => remote }));
const notify = vi.fn(async () => true);
vi.mock('../lib/notify', async (orig) => ({ ...(await orig<typeof import('../lib/notify')>()), systemNotify: (...a: unknown[]) => notify(...(a as [])) }));
const { useSession } = await import('./useSession');

const item: Item = { id: 'r', title: 'Читання', category: 'personal', startDate: '2026-01-01', recurrence: { type: 'daily' }, durationMin: 1, remindBefore: null };
const occ = buildOcc(item, '2026-01-02', undefined);
const wrapper = ({ children }: { children: ReactNode }) => <StoreProvider>{children}</StoreProvider>;
const use = () => renderHook(() => ({ s: useSession(() => {}, () => {}), store: useStore() }), { wrapper });

beforeEach(() => { remote = []; publishTimer.mockClear(); clearTimer.mockClear(); notify.mockClear(); });

describe('useSession: таймери між пристроями', () => {
  it('запуск публікує таймер у Worker (з кінцем за планом) і позначає його синхронізованим', async () => {
    const { result } = use();
    act(() => result.current.s.start(occ));
    expect(publishTimer).toHaveBeenCalledWith(occ.key, 'Читання', expect.any(Number), expect.any(Number));
    const [, , startedAt, endAt] = publishTimer.mock.calls[0]!;
    expect(endAt! - startedAt).toBe(60_000);
    await waitFor(() => expect(result.current.s.timers[0]?.synced).toBe(true));
  });

  it('таймер, запущений на іншому пристрої, зʼявляється тут', async () => {
    remote = [{ key: 'x|2026-01-02', title: 'З телефона', startedAt: Date.now() - 5000, endAt: null }];
    const { result } = use();
    await waitFor(() => expect(result.current.s.timers.map((t) => t.title)).toEqual(['З телефона']));
    expect(result.current.s.timers[0]).toMatchObject({ durationMin: 0, synced: true });
  });

  it('зупинений на іншому пристрої — тихо зникає тут (час уже записав той пристрій)', async () => {
    const { result, rerender } = use();
    act(() => result.current.s.start(occ));
    await waitFor(() => expect(result.current.s.timers[0]?.synced).toBe(true));
    remote = [];
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(result.current.s.timers).toHaveLength(0));
    rerender();
    expect(result.current.store.data.overrides[occ.key]?.status).toBeUndefined(); // не позначено виконаним тут
  });

  it('офлайн-запуск: Worker недоступний — таймер лишається локальним і публікується пізніше', async () => {
    remote = undefined; // fetchTimers не вдався
    publishTimer.mockResolvedValueOnce(false);
    const { result } = use();
    act(() => result.current.s.start(occ));
    await waitFor(() => expect(publishTimer).toHaveBeenCalledTimes(1));
    expect(result.current.s.timers[0]?.synced).toBeFalsy();
    remote = [];
    act(() => { window.dispatchEvent(new Event('online')); });
    await waitFor(() => expect(publishTimer).toHaveBeenCalledTimes(2));
  });

  it('«Завершити» записує час, знімає таймер тут і у Worker; інші таймери йдуть далі', async () => {
    const other = buildOcc({ ...item, id: 'o', title: 'Інша' }, '2026-01-02', undefined);
    const { result } = use();
    act(() => { result.current.s.start(occ); result.current.s.start(other); });
    expect(result.current.s.timers).toHaveLength(2);
    act(() => result.current.s.stop(occ.key));
    expect(clearTimer).toHaveBeenCalledWith(occ.key);
    expect(result.current.s.timers.map((t) => t.key)).toEqual([other.key]);
    expect(result.current.store.data.overrides[occ.key]?.status).toBe('done');
  });

  it('час вийшов — сповіщення з тегом конкретного таймера', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 0, 2, 12, 0, 0)); // полудень — усередині коридору сповіщень
    const { result } = use();
    act(() => result.current.s.start(occ));
    await act(async () => { await vi.advanceTimersByTimeAsync(61_000); });
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('Читання'), expect.any(String), `timer-alarm:${occ.key}`, expect.objectContaining({ ring: true }));
    vi.useRealTimers();
  });
});
