import { describe, expect, it } from 'vitest';
import type { Item } from '../types';
import { buildPushSchedule } from './push';
import { ALARM_EVERY_MS, MAX_TIMERS, validLead as workerLead, dueEntries, pruneSent, removeTimer, timerAlarm, timersTick, upsertTimer, validEntries } from '../../push-worker/src/core';

const item = (over: Partial<Item> = {}): Item => ({ id: 'a', title: 'Зарядка', category: 'health', startDate: '2026-01-01', recurrence: { type: 'daily' }, time: '10:00', durationMin: 20, remindBefore: 10, ...over });
const at = (d: string, h: number, m: number) => new Date(`${d}T00:00:00`).setHours(h, m, 0, 0);

describe('buildPushSchedule', () => {
  const now = at('2026-01-01', 8, 0);
  it('one entry per pending timed occurrence, 5 min before start', () => {
    const s = buildPushSchedule([item()], {}, '2026-01-01', 2, now);
    expect(s.map((e) => e.at)).toEqual([at('2026-01-01', 9, 55), at('2026-01-02', 9, 55), at('2026-01-03', 9, 55)]);
    expect(s[0]).toMatchObject({ key: 'a|2026-01-01', title: 'Зарядка', tag: s[0]!.id });
  });
  it('skips done, untimed, disabled and long-past reminders', () => {
    expect(buildPushSchedule([item()], { 'a|2026-01-01': { status: 'done' } }, '2026-01-01', 0, now)).toHaveLength(0);
    expect(buildPushSchedule([item({ time: undefined })], {}, '2026-01-01', 0, now)).toHaveLength(0);
    expect(buildPushSchedule([item({ remindBefore: null })], {}, '2026-01-01', 0, now)).toHaveLength(0);
    expect(buildPushSchedule([item()], {}, '2026-01-01', 0, at('2026-01-01', 12, 0))).toHaveLength(0);
  });
});

describe('worker core', () => {
  const e = { id: 'x', at: 1000, title: 't', body: 'b', key: 'k', tag: 'x' };
  it('sends once, not too late, not early', () => {
    expect(dueEntries([e], {}, 999)).toHaveLength(0);
    expect(dueEntries([e], {}, 1000)).toHaveLength(1);
    expect(dueEntries([e], { x: 1 }, 1000)).toHaveLength(0);
    expect(dueEntries([e], {}, 1000 + 10 * 60_000 + 1)).toHaveLength(0);
  });
  it('prunes old sent marks', () => {
    expect(pruneSent({ old: 0, fresh: 3 * 24 * 3600_000 }, 3 * 24 * 3600_000 + 1)).toEqual({ fresh: 3 * 24 * 3600_000 });
  });
  it('timer rings at the end and every 5 min, merging missed ones', () => {
    const t = { key: 'k', title: 'X', endAt: 1_000_000, n: 0 };
    expect(timerAlarm(t, t.endAt - 1)).toBeNull();
    expect(timerAlarm(t, t.endAt)?.next.n).toBe(1);
    expect(timerAlarm({ ...t, n: 1 }, t.endAt + ALARM_EVERY_MS - 1)).toBeNull();
    expect(timerAlarm({ ...t, n: 1 }, t.endAt + ALARM_EVERY_MS)?.next.n).toBe(2);
    expect(timerAlarm({ ...t, n: 1 }, t.endAt + 4 * ALARM_EVERY_MS)?.next.n).toBe(5);
    expect(timerAlarm(null, 1)).toBeNull();
  });
  it('validates the schedule payload', () => {
    expect(validEntries([e])).toHaveLength(1);
    expect(validEntries([{ id: 1 }])).toBeNull();
    expect(validEntries('x')).toBeNull();
  });
});

import { labMessages, validLab, validPrefs, wantsMessage, type LabItem } from '../../push-worker/src/core';

describe('Laboratory → push', () => {
  const it_ = (id: string, level: LabItem['level'] = 'critical'): LabItem => ({ id, level, title: `T ${id}`, body: `B ${id}` });
  it('етапи настоювання (навіть «попередження») теж надсилаються, окремий етап — окремий push', () => {
    const stage = (s: string): LabItem => ({ id: `infusion:7:${s}`, level: 'warning', title: `Н ${s}`, body: 'b' });
    const a = labMessages([stage('half')], []);
    expect(a.messages.map((m) => m.tag)).toEqual(['lab:infusion:7:half']);
    expect(labMessages([stage('half')], a.seenNext).messages).toHaveLength(0);
    expect(labMessages([stage('tomorrow')], a.seenNext).messages.map((m) => m.tag)).toEqual(['lab:infusion:7:tomorrow']);
  });
  it('шле лише нові критичні; звичайні попередження ігнорує', () => {
    const r = labMessages([it_('a'), it_('b', 'warning'), it_('c')], ['a']);
    expect(r.messages.map((m) => m.tag)).toEqual(['lab:c']);
    expect(r.seenNext).toEqual(['a', 'c']);
  });
  it('зниклі й повернені спрацьовують знову', () => {
    const first = labMessages([it_('a')], null);
    expect(first.messages).toHaveLength(1);
    const gone = labMessages([], first.seenNext);
    expect(gone.seenNext).toEqual([]);
    expect(labMessages([it_('a')], gone.seenNext).messages).toHaveLength(1);
  });
  it('понад три нових — одне зведене повідомлення; без змін — тиша', () => {
    const many = labMessages([it_('1'), it_('2'), it_('3'), it_('4')], []);
    expect(many.messages).toHaveLength(1);
    expect(many.messages[0]!.body).toContain('4');
    expect(labMessages([it_('1')], ['1']).messages).toHaveLength(0);
  });
  it('перевіряє форму даних', () => {
    expect(validLab([it_('a')])).not.toBeNull();
    expect(validLab([{ id: 'a', level: 'info', title: '', body: '' }])).toBeNull();
    expect(validLab('x')).toBeNull();
  });
});

describe('щоденне нагадування обрати рутини', () => {
  const pick = (over: Partial<Item> = {}): Item => ({ id: 'p', title: 'Читання', category: 'personal', startDate: '2026-01-01', recurrence: { type: 'pick' }, durationMin: 30, remindBefore: null, ...over });
  const now = at('2026-01-01', 8, 0);
  const picks = (items: Item[], ov = {}, n = now) => buildPushSchedule(items, ov, '2026-01-01', 2, n).filter((e) => e.key === 'picks');

  it('щодня о 11:00, поки є рутини; дотик відкриває список (key=picks)', () => {
    const s = picks([pick()]);
    expect(s.map((e) => e.at)).toEqual([at('2026-01-01', 11, 0), at('2026-01-02', 11, 0), at('2026-01-03', 11, 0)]);
    expect(s[0]).toMatchObject({ title: '🎯 Рутини на вибір', key: 'picks', id: 'picks@2026-01-01', to: 'phone' });
  });
  it('без рутин або з архівними — нічого', () => {
    expect(picks([])).toHaveLength(0);
    expect(picks([pick({ archived: true })])).toHaveLength(0);
  });
  it('на день, коли вже щось обрано, не нагадує; минулі години не надсилає', () => {
    expect(picks([pick()], { 'p|2026-01-01': { picked: true } }).map((e) => e.id)).toEqual(['picks@2026-01-02', 'picks@2026-01-03']);
    expect(picks([pick()], {}, at('2026-01-01', 12, 0)).map((e) => e.id)).toEqual(['picks@2026-01-02', 'picks@2026-01-03']);
  });
});

describe('нагадування рутин: налаштування й адресат', () => {
  const pick: Item = { id: 'p', title: 'Читання', category: 'personal', startDate: '2026-01-01', recurrence: { type: 'pick' }, durationMin: 30, remindBefore: null };
  const now = at('2026-01-01', 8, 0);
  it('власний час і вимкнення', () => {
    const s = buildPushSchedule([pick], {}, '2026-01-01', 1, now, { on: true, time: '07:30' }).filter((e) => e.key === 'picks');
    expect(s.map((e) => e.at)).toEqual([at('2026-01-02', 7, 30)]); // сьогоднішні 07:30 уже минули
    expect(buildPushSchedule([pick], {}, '2026-01-01', 1, now, { on: false, time: '11:00' }).filter((e) => e.key === 'picks')).toHaveLength(0);
  });
  it('адресні сповіщення йдуть лише на телефони; решта — на всі', () => {
    const m = { title: 't', body: 'b', key: 'picks', tag: 'x', to: 'phone' as const };
    expect(wantsMessage(m, { device: 'phone' })).toBe(true);
    expect(wantsMessage(m, { device: 'desktop' })).toBe(false);
    expect(wantsMessage(m, {})).toBe(false); // старі підписки без позначки не вважаємо телефоном
    expect(wantsMessage({ ...m, to: undefined }, {})).toBe(true);
  });
  it('перевіряє налаштування й поле to у розкладі', () => {
    expect(validPrefs({ on: true, time: '11:00' })).toEqual({ on: true, time: '11:00' });
    expect(validPrefs({ on: 'так', time: '11:00' })).toBeNull();
    expect(validPrefs({ on: true, time: '25:00' })).toBeNull();
    const e = { id: 'x', at: 1, title: 't', body: 'b', key: 'k', tag: 'x' };
    expect(validEntries([{ ...e, to: 'phone' }])).not.toBeNull();
    expect(validEntries([{ ...e, to: 'everyone' }])).toBeNull();
  });
});

describe('кілька таймерів одночасно', () => {
  const T = (key: string, endAt: number | null = 1000, n = 0) => ({ key, title: `T ${key}`, startedAt: 0, endAt, n });
  it('upsert за ключем, видалення одного або всіх, запобіжник', () => {
    const list = upsertTimer(upsertTimer([], T('a')), T('b'));
    expect(list.map((x) => x.key)).toEqual(['a', 'b']);
    expect(upsertTimer(list, { ...T('a'), endAt: 5 }).map((x) => [x.key, x.endAt])).toEqual([['b', 1000], ['a', 5]]);
    expect(removeTimer(list, 'a').map((x) => x.key)).toEqual(['b']);
    expect(removeTimer(list)).toEqual([]);
    let big: ReturnType<typeof upsertTimer> = [];
    for (let i = 0; i < MAX_TIMERS + 5; i++) big = upsertTimer(big, T(`k${i}`));
    expect(big).toHaveLength(MAX_TIMERS);
  });
  it('сигнали кожного таймера окремо, з окремими тегами; секундомір мовчить', () => {
    const r = timersTick([T('a', 1000), T('b', 2_000_000), T('c', null), T('d', 1000, 1)], 1000 + 10);
    expect(r.messages.map((m) => m.tag)).toEqual(['timer-alarm:a']);
    expect(r.updates.a?.n).toBe(1);
    expect(Object.keys(r.updates)).toEqual(['a']);
  });
});

describe('«Нагадати за» у розкладі push', () => {
  const now = at('2026-01-01', 8, 0);
  it('розклад зсувається на власне значення', () => {
    expect(buildPushSchedule([item()], {}, '2026-01-01', 0, now, undefined, 15).map((e) => e.at)).toEqual([at('2026-01-01', 9, 45)]);
    expect(buildPushSchedule([item()], {}, '2026-01-01', 0, now, undefined, 0).map((e) => e.at)).toEqual([at('2026-01-01', 10, 0)]);
  });
  it('Worker перевіряє значення', () => {
    expect(workerLead({ lead: 30 })).toBe(30);
    expect(workerLead({ lead: 0 })).toBe(0);
    expect(workerLead({ lead: 1441 })).toBeNull();
    expect(workerLead({ lead: '5' })).toBeNull();
    expect(workerLead(null)).toBeNull();
  });
});
