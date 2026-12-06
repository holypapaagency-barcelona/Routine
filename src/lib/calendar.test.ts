import { describe, expect, it } from 'vitest';
import { buildEvents } from './calendar';
import type { Item } from '../types';

const base: Item = { id: 'a', title: 'Run', category: 'health', startDate: '2026-03-02', recurrence: { type: 'once' }, durationMin: 30, remindBefore: 10, time: '09:00' };
const tz = 'Europe/Kyiv';

describe('buildEvents', () => {
  it('timed event with reminder and stable id', async () => {
    const a = await buildEvents([base], {}, '2026-03-02', '2026-03-02', tz);
    const b = await buildEvents([base], {}, '2026-03-01', '2026-03-05', tz);
    const [id, ev] = [...a][0]!;
    expect(b.has(id)).toBe(true);
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(ev.start).toEqual({ dateTime: '2026-03-02T09:00:00', timeZone: tz });
    expect(ev.end).toEqual({ dateTime: '2026-03-02T09:30:00', timeZone: tz });
    expect(ev.reminders.overrides).toEqual([{ method: 'popup', minutes: 10 }]);
  });
  it('all-day when untimed; status prefix; skipped omitted; moved follows override', async () => {
    const untimed = { ...base, time: undefined };
    const ev1 = [...(await buildEvents([untimed], {}, '2026-03-02', '2026-03-02', tz)).values()][0]!;
    expect(ev1.start).toEqual({ date: '2026-03-02' });
    expect(ev1.end).toEqual({ date: '2026-03-03' });
    const done = [...(await buildEvents([base], { 'a|2026-03-02': { status: 'done' } }, '2026-03-02', '2026-03-02', tz)).values()][0]!;
    expect(done.summary).toBe('✓ Run');
    expect((await buildEvents([base], { 'a|2026-03-02': { status: 'skipped' } }, '2026-03-02', '2026-03-02', tz)).size).toBe(0);
    const moved = await buildEvents([base], { 'a|2026-03-02': { moveTo: { date: '2026-03-04', time: '10:00' } } }, '2026-03-04', '2026-03-04', tz);
    expect([...moved.values()][0]?.start).toEqual({ dateTime: '2026-03-04T10:00:00', timeZone: tz });
  });
  it('event crossing midnight ends on the next day; signature changes with content', async () => {
    const late = { ...base, time: '23:50', durationMin: 30 };
    const ev = [...(await buildEvents([late], {}, '2026-03-02', '2026-03-02', tz)).values()][0]!;
    expect(ev.end).toEqual({ dateTime: '2026-03-03T00:20:00', timeZone: tz });
    const ev2 = [...(await buildEvents([{ ...late, title: 'X' }], {}, '2026-03-02', '2026-03-02', tz)).values()][0]!;
    expect(ev2.extendedProperties.private.sig).not.toBe(ev.extendedProperties.private.sig);
  });
});

import { planSync, type RemoteEvent } from './calendar';
import { sha256Hex } from './gate';

describe('planSync (two-way)', () => {
  const item: Item = { ...base, updatedAt: 1000 };
  const key = 'a|2026-03-02';
  const run = (remote: RemoteEvent[], opts: { items?: Item[]; ov?: Record<string, import('../types').Override>; del?: Record<string, number> } = {}) =>
    planSync(opts.items ?? [item], opts.ov ?? {}, opts.del ?? {}, remote, '2026-03-02', '2026-03-09', tz);

  it('pushes a missing event and removes an orphaned one of ours', async () => {
    const orphan = 'f'.repeat(64);
    const p = await run([{ id: orphan, status: 'confirmed' }]);
    expect(p.upsert).toHaveLength(1);
    expect(p.remove).toEqual([orphan]);
  });

  it('a move done in the calendar becomes a move in the app (sig unchanged)', async () => {
    const id = await sha256Hex(key);
    const { ev } = { ev: [...(await buildEvents([item], {}, '2026-03-02', '2026-03-02', tz)).values()][0]! };
    const remote: RemoteEvent = { id, status: 'confirmed', updated: new Date(5000).toISOString(), extendedProperties: { private: { sig: ev.extendedProperties.private.sig } }, start: { dateTime: '2026-03-04T11:00:00+02:00' }, end: { dateTime: '2026-03-04T12:00:00+02:00' } };
    const p = await run([remote]);
    expect(p.upsert).toHaveLength(0);
    expect(p.actions).toHaveLength(1);
    expect(p.actions[0]).toMatchObject({ t: 'move', date: '2026-03-04', time: '11:00', durationMin: 60 });
  });

  it('a deletion in the calendar marks skipped only if it is newer than the app change', async () => {
    const id = await sha256Hex(key);
    const newer = await run([{ id, status: 'cancelled', updated: new Date(5000).toISOString() }]);
    expect(newer.actions[0]?.t).toBe('skip');
    const older = await run([{ id, status: 'cancelled', updated: new Date(500).toISOString() }]);
    expect(older.actions).toHaveLength(0);
    expect(older.upsert).toHaveLength(1);
  });

  it('imports foreign events once, honours tombstones, mirrors deletions', async () => {
    const f: RemoteEvent = { id: 'abc123', status: 'confirmed', summary: 'Зустріч', updated: new Date(9000).toISOString(), start: { dateTime: '2026-03-03T10:00:00' }, end: { dateTime: '2026-03-03T11:30:00' } };
    const p = await run([f], { items: [] });
    expect(p.actions[0]).toMatchObject({ t: 'importItem', isNew: true, item: { id: 'gcal-abc123', title: 'Зустріч', time: '10:00', durationMin: 90 } });
    expect(p.upsert).toHaveLength(0);

    const imported = (p.actions[0] as { item: Item }).item;
    const again = await run([f], { items: [{ ...imported, updatedAt: 20000 }] });
    expect(again.actions).toHaveLength(0);
    expect(again.upsert).toHaveLength(0); // imported items are never pushed back

    const tomb = await run([f], { items: [], del: { 'gcal-abc123': 10000 } });
    expect(tomb.actions).toHaveLength(0);

    const gone = await run([{ ...f, status: 'cancelled', updated: new Date(30000).toISOString() }], { items: [{ ...imported, updatedAt: 20000 }] });
    expect(gone.actions).toEqual([{ t: 'deleteItem', id: 'gcal-abc123' }]);
  });

  it('ignores service event types (out of office, focus time…)', async () => {
    const p = await run([{ id: 'x1', status: 'confirmed', eventType: 'outOfOffice', start: { date: '2026-03-03' } }], { items: [] });
    expect(p.actions).toHaveLength(0);
  });

  const BDAY = 'addressbook#contacts@group.v.calendar.google.com';
  const bday: RemoteEvent = { id: 'b1_20260304', cal: BDAY, status: 'confirmed', eventType: 'birthday', summary: 'Іван', updated: new Date(9000).toISOString(), start: { date: '2026-03-04' }, end: { date: '2026-03-05' } };

  it('imports birthdays from a read-only calendar and never writes back', async () => {
    const cals = [{ id: 'primary', writable: true }, { id: BDAY, writable: false }];
    const p = await planSync([], {}, {}, [bday], '2026-03-02', '2026-03-09', tz, cals);
    expect(p.actions[0]).toMatchObject({ t: 'importItem', item: { category: 'birthday', title: '🎂 Іван', startDate: '2026-03-04', gcalCal: BDAY } });
    const imported = (p.actions[0] as { item: Item }).item;
    const edited = { ...imported, title: '🎂 Петро', updatedAt: 50000 };
    const p2 = await planSync([edited], {}, {}, [bday], '2026-03-02', '2026-03-09', tz, cals);
    expect(p2.patch).toHaveLength(0);
    expect(p2.removeForeign).toHaveLength(0);
  });

  it('pushes app edits of an imported event back when the calendar is writable and the app is newer', async () => {
    const f: RemoteEvent = { id: 'abc', status: 'confirmed', summary: 'Зустріч', updated: new Date(9000).toISOString(), start: { dateTime: '2026-03-03T10:00:00' }, end: { dateTime: '2026-03-03T11:00:00' } };
    const p = await planSync([], {}, {}, [f], '2026-03-02', '2026-03-09', tz);
    const imported = (p.actions[0] as { item: Item }).item;
    const moved = await planSync([{ ...imported, updatedAt: 20000 }], { [`${imported.id}|2026-03-03`]: { moveTo: { date: '2026-03-05', time: '12:00' }, updatedAt: 30000 } }, {}, [f], '2026-03-02', '2026-03-09', tz);
    expect(moved.patch).toHaveLength(1);
    expect(moved.patch[0]).toMatchObject({ cal: 'primary', id: 'abc', body: { start: { dateTime: '2026-03-05T12:00:00' } } });
    expect(moved.actions).toHaveLength(0);
    // …and when the calendar is newer, the app follows instead
    const newer = await planSync([{ ...imported, updatedAt: 1000 }], {}, {}, [{ ...f, summary: 'Нова назва', updated: new Date(90000).toISOString() }], '2026-03-02', '2026-03-09', tz);
    expect(newer.patch).toHaveLength(0);
    expect(newer.actions[0]).toMatchObject({ t: 'importItem', item: { title: 'Нова назва' } });
  });

  it('deleting an imported item in the app deletes the event on a writable calendar', async () => {
    const f: RemoteEvent = { id: 'abc', status: 'confirmed', summary: 'Зустріч', updated: new Date(9000).toISOString(), start: { dateTime: '2026-03-03T10:00:00' }, end: { dateTime: '2026-03-03T11:00:00' } };
    const p = await planSync([], {}, { 'gcal-abc': 10000 }, [f], '2026-03-02', '2026-03-09', tz);
    expect(p.removeForeign).toEqual([{ cal: 'primary', id: 'abc' }]);
  });
});

describe('birthdays are never removed from the calendar', () => {
  const bd: Item = { ...base, id: 'bd', title: 'Мама', category: 'birthday', time: undefined, recurrence: { type: 'yearly' }, startDate: '1970-03-04', remindBefore: null, updatedAt: 1 };

  it('app-made yearly birthdays are pushed with a keep marker', async () => {
    const evs = await buildEvents([bd], {}, '2026-03-02', '2026-03-09', 'Europe/Kyiv');
    expect(evs.size).toBe(1);
    const ev = [...evs.values()][0]!;
    expect(ev.start).toEqual({ date: '2026-03-04' });
    expect(ev.extendedProperties.private.keep).toBe('1');
  });

  it('deleting the item (or the whole database) leaves the calendar event alone', async () => {
    const id = await sha256Hex('bd|2026-03-04');
    const remote: RemoteEvent = { id, status: 'confirmed', extendedProperties: { private: { routine: '1', sig: 'x', keep: '1' } }, start: { date: '2026-03-04' } };
    const p = await planSync([], {}, { bd: 5 }, [remote], '2026-03-02', '2026-03-09', 'Europe/Kyiv');
    expect(p.remove).toHaveLength(0);
    const normal = await planSync([], {}, {}, [{ ...remote, extendedProperties: { private: { routine: '1', sig: 'x' } } }], '2026-03-02', '2026-03-09', 'Europe/Kyiv');
    expect(normal.remove).toEqual([id]);
  });

  it('Google birthdays are never patched or deleted, even on a writable calendar', async () => {
    const f: RemoteEvent = { id: 'b9', cal: 'other', eventType: 'birthday', status: 'confirmed', summary: 'Іван', updated: new Date(9000).toISOString(), start: { date: '2026-03-04' }, end: { date: '2026-03-05' } };
    const cals = [{ id: 'primary', writable: true }, { id: 'other', writable: true }];
    const p = await planSync([], {}, { 'gcal-other-b9': 10000 }, [f], '2026-03-02', '2026-03-09', 'Europe/Kyiv', cals);
    expect(p.removeForeign).toHaveLength(0);
    expect(p.actions).toHaveLength(0);
  });
});
