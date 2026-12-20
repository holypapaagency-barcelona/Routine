// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockGoogle, mockHttp, status } from '../test/http';

const W = 'https://worker.example';
let push: typeof import('./push');
let drive: typeof import('./drive');

beforeAll(async () => {
  vi.stubEnv('VITE_PUSH_URL', `${W}/`); // зі слешем у кінці — має обрізатись
  vi.resetModules();
  push = await import('./push');
  drive = await import('./drive');
});
beforeEach(() => {
  drive.forgetToken();
  mockGoogle({ token: 'gtok' });
  localStorage.clear();
  localStorage.setItem('routine.sync.v1', JSON.stringify({ clientId: 'cid' }));
});

describe('push: звʼязок із Worker', () => {
  it('без Client ID спільні функції вимкнені й нічого не надсилають', async () => {
    localStorage.clear();
    const seen = mockHttp([]);
    expect(push.remoteTimerOn()).toBe(false);
    expect(await push.publishTimer('k', 't', 1, null)).toBe(false);
    expect(await push.fetchTimers()).toBeUndefined();
    expect(seen).toHaveLength(0);
  });

  it('таймер: PUT з токеном Google; DELETE з закодованим ключем', async () => {
    const seen = mockHttp([['PUT', /\/timer$/, { ok: true }], ['DELETE', /\/timer\?key=/, { ok: true }]]);
    expect(await push.publishTimer('a|2026-01-02', 'Читання', 10, 70)).toBe(true);
    await push.clearTimer('a|2026-01-02');
    expect(seen[0]).toMatchObject({ method: 'PUT', url: `${W}/timer`, body: { key: 'a|2026-01-02', title: 'Читання', startedAt: 10, endAt: 70 } });
    expect(seen[0]!.headers.authorization).toBe('Bearer gtok');
    expect(seen[1]!.url).toBe(`${W}/timer?key=a%7C2026-01-02`);
  });

  it('помилка Worker не ламає додаток: publish → false, fetch → undefined (офлайн)', async () => {
    mockHttp([['*', /worker/, status(500)]]);
    expect(await push.publishTimer('k', 't', 1, null)).toBe(false);
    expect(await push.fetchTimers()).toBeUndefined();
    await expect(push.clearTimer('k')).resolves.toBeUndefined();
  });

  it('fetchTimers розуміє і масив, і старий формат (один обʼєкт)', async () => {
    mockHttp([['GET', /\/timer$/, { key: 'old', title: 'Old', endAt: null }]]);
    expect(await push.fetchTimers()).toEqual([{ key: 'old', title: 'Old', endAt: null }]);
    mockHttp([['GET', /\/timer$/, []]]);
    expect(await push.fetchTimers()).toEqual([]);
  });

  it('«Нагадати за» і коридор: беруться з Worker лише коректні значення', async () => {
    mockHttp([['GET', /\/lead$/, { lead: 20 }], ['GET', /\/window$/, { start: '09:00', end: '22:00' }]]);
    expect(await push.fetchLead()).toBe(20);
    expect(localStorage.getItem('routine.remind.lead')).toBe('20');
    expect(await push.fetchWindow()).toEqual({ start: '09:00', end: '22:00' });
    localStorage.removeItem('routine.remind.lead');
    mockHttp([['GET', /\/lead$/, { lead: 99999 }], ['GET', /\/window$/, { start: '22:00', end: '09:00' }]]);
    expect(await push.fetchLead()).toBeNull();
    expect(await push.fetchWindow()).toBeNull();
    expect(localStorage.getItem('routine.remind.lead')).toBeNull();
  });

  it('збереження налаштувань: локально одразу, у Worker — PUT; 401 → зрозуміле повідомлення', async () => {
    const seen = mockHttp([['PUT', /\/lead$/, { ok: true }], ['PUT', /\/prefs$/, status(401)]]);
    await push.saveLead(12);
    expect(localStorage.getItem('routine.remind.lead')).toBe('12');
    expect(seen[0]!.body).toEqual({ lead: 12 });
    await expect(push.savePicksPrefs({ on: false, time: '10:00' })).rejects.toThrow(/вхід у Google/);
    expect(push.loadPicksPrefs()).toEqual({ on: false, time: '10:00' }); // локально збережено попри помилку сервера
  });
});
