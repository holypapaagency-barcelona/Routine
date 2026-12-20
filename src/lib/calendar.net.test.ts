// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockGoogle, mockHttp, status } from '../test/http';
import type { Item } from '../types';
import { listWindow, purgeCalendar, syncCalendar } from './calendar';
import { forgetToken } from './drive';

const CID = 'cid';
const EV = /calendar\/v3\/calendars\/primary\/events/;
const task: Item = { id: 't1', title: 'Зустріч', category: 'work', startDate: '2026-03-03', recurrence: { type: 'once' }, time: '10:00', durationMin: 30, remindBefore: 10, updatedAt: 1 };

beforeEach(() => { forgetToken(); mockGoogle(); });

describe('Календар: мережа', () => {
  it('listWindow збирає всі сторінки й позначає календар', async () => {
    let page = 0;
    const seen = mockHttp([['GET', EV, () => (++page === 1 ? { items: [{ id: 'a' }], nextPageToken: 'p2' } : { items: [{ id: 'b' }] })]]);
    const evs = await listWindow(CID, 'primary', '2026-03-01', '2026-03-07');
    expect(evs.map((e) => [e.id, e.cal])).toEqual([['a', 'primary'], ['b', 'primary']]);
    expect(seen[1]!.url).toContain('pageToken=p2');
    expect(seen[0]!.url).toContain('showDeleted=true');
  });

  it('нова справа → PUT; якщо події ще немає (404) — POST; гонка (409) — знову PUT', async () => {
    let puts = 0;
    const seen = mockHttp([
      ['GET', EV, { items: [] }],
      ['PUT', EV, () => (++puts === 1 ? status(404) : {})],
      ['POST', EV, status(409)],
    ]);
    const { result } = await syncCalendar(CID, [task], {}, {}, '2026-03-01', '2026-03-07');
    expect(result.created).toBe(1);
    expect(seen.map((s) => s.method)).toEqual(['GET', 'PUT', 'POST', 'PUT']);
    const body = seen[1]!.body as { summary: string; start: { dateTime: string }; extendedProperties: { private: { routine: string } } };
    expect(body.summary).toBe('Зустріч');
    expect(body.start.dateTime).toBe('2026-03-03T10:00:00');
    expect(body.extendedProperties.private.routine).toBe('1');
  });

  it('ліміт запитів Google (429) — повтор із паузою, а не провал синхронізації', async () => {
    vi.useFakeTimers();
    let gets = 0;
    mockHttp([['GET', EV, () => (++gets === 1 ? status(429) : { items: [] })]]);
    const run = syncCalendar(CID, [], {}, {}, '2026-03-01', '2026-03-07');
    await vi.advanceTimersByTimeAsync(2000);
    await expect(run).resolves.toMatchObject({ result: { created: 0 } });
    expect(gets).toBe(2);
    vi.useRealTimers();
  });

  it('зміни з календаря повертаються як дії для додатка (нова подія → нова справа)', async () => {
    mockHttp([['GET', EV, { items: [{ id: 'foreign1', status: 'confirmed', summary: 'Лікар', updated: new Date(5).toISOString(), start: { dateTime: '2026-03-04T09:00:00Z' }, end: { dateTime: '2026-03-04T09:30:00Z' } }] }]]);
    const { actions, result } = await syncCalendar(CID, [], {}, {}, '2026-03-01', '2026-03-07');
    expect(actions[0]).toMatchObject({ t: 'importItem', item: { id: 'gcal-foreign1', title: 'Лікар', durationMin: 30 } });
    expect(result.imported).toBe(1);
  });

  it('purgeCalendar видаляє лише наші події, не дні народження; вже видалені (410) — не помилка', async () => {
    const seen = mockHttp([
      ['GET', EV, { items: [{ id: 'a' }, { id: 'b', extendedProperties: { private: { keep: '1' } } }, { id: 'c' }] }],
      ['DELETE', /events\/a/, null],
      ['DELETE', /events\/c/, status(410)],
    ]);
    expect(await purgeCalendar(CID)).toBe(2);
    expect(seen.filter((s) => s.method === 'DELETE').map((s) => s.url.split('/').pop())).toEqual(['a', 'c']);
    expect(seen[0]!.url).toContain('privateExtendedProperty=routine%3D1');
  });
});
