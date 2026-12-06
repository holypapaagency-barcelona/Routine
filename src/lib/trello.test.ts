import { describe, expect, it } from 'vitest';
import { planTrello, type TrelloCard } from './trello';
import type { Item } from '../types';
import { nowTime, toDateStr } from './date';

const due = '2030-03-03T10:00:00.000Z';
const d = new Date(due);
const local = { date: toDateStr(d), time: nowTime(d) };
const card = (p: Partial<TrelloCard> = {}): TrelloCard => ({ id: 'c1', name: 'Написати звіт', due, dueComplete: false, closed: false, dateLastActivity: new Date(9000).toISOString(), ...p });
const TODAY = '2026-01-01';

describe('planTrello', () => {
  it('imports cards with a future due date, once, with done flag', () => {
    const p = planTrello([], {}, {}, [card({ dueComplete: true }), card({ id: 'c2', due: null }), card({ id: 'c3', due: '2020-01-01T10:00:00.000Z' })], TODAY);
    expect(p.actions).toHaveLength(1);
    expect(p.actions[0]).toMatchObject({ t: 'importItem', done: true, item: { id: 'trello-c1', trelloId: 'c1', title: 'Написати звіт', startDate: local.date, time: local.time } });
  });

  it('respects tombstones and does not re-import', () => {
    expect(planTrello([], {}, { 'trello-c1': 10000 }, [card()], TODAY).actions).toHaveLength(0);
    expect(planTrello([], {}, { 'trello-c1': 5000 }, [card()], TODAY).actions).toHaveLength(1);
  });

  const linked: Item = { id: 'trello-c1', trelloId: 'c1', title: 'Написати звіт', category: 'work', startDate: local.date, time: local.time, recurrence: { type: 'once' }, durationMin: 30, remindBefore: 10, updatedAt: 5000 };

  it('in sync → nothing; app newer → patch card; card newer → pull', () => {
    expect(planTrello([linked], {}, {}, [card()], TODAY).patches).toHaveLength(0);
    const ovDone = { [`trello-c1|${local.date}`]: { status: 'done' as const, updatedAt: 20000 } };
    const push = planTrello([linked], ovDone, {}, [card()], TODAY);
    expect(push.patches).toEqual([{ id: 'c1', body: expect.objectContaining({ dueComplete: 'true', name: 'Написати звіт' }) }]);
    const pull = planTrello([linked], {}, {}, [card({ dueComplete: true, dateLastActivity: new Date(30000).toISOString() })], TODAY);
    expect(pull.actions).toEqual([expect.objectContaining({ t: 'status', status: 'done' })]);
    expect(pull.patches).toHaveLength(0);
  });

  it('due date moved in Trello → move in app; moved in app → new due in card', () => {
    const newDue = '2030-03-05T12:30:00.000Z';
    const pull = planTrello([linked], {}, {}, [card({ due: newDue, dateLastActivity: new Date(30000).toISOString() })], TODAY);
    expect(pull.actions[0]).toMatchObject({ t: 'move' });
    const ov = { [`trello-c1|${local.date}`]: { moveTo: { date: '2030-03-08', time: '09:15' }, updatedAt: 40000 } };
    const push = planTrello([linked], ov, {}, [card()], TODAY);
    expect(push.patches).toHaveLength(1);
    expect(new Date(push.patches[0]!.body.due!).getTime()).toBe(new Date('2030-03-08T09:15:00').getTime());
  });

  it('archived or deleted cards remove the linked task', () => {
    expect(planTrello([linked], {}, {}, [card({ closed: true })], TODAY).actions).toEqual([{ t: 'deleteItem', id: 'trello-c1' }]);
    expect(planTrello([linked], {}, {}, [card({ gone: true })], TODAY).actions).toEqual([{ t: 'deleteItem', id: 'trello-c1' }]);
  });

  it('pushes app-made one-off tasks to the target list once; links when the card already exists', () => {
    const mine: Item = { id: 'm1', title: 'Купити квіти', category: 'personal', startDate: '2030-04-01', time: '18:00', recurrence: { type: 'once' }, durationMin: 20, remindBefore: null, updatedAt: 1 };
    const p = planTrello([mine], {}, {}, [], TODAY, 'LIST');
    expect(p.creates).toHaveLength(1);
    expect(p.creates[0]!.body).toMatchObject({ idList: 'LIST', name: 'Купити квіти', desc: '[routine:m1]' });
    expect(planTrello([mine], {}, {}, [], TODAY).creates).toHaveLength(0); // no target list → nothing
    const existing = card({ id: 'cx', desc: '[routine:m1]' });
    const again = planTrello([mine], {}, {}, [existing], TODAY, 'LIST');
    expect(again.creates).toHaveLength(0);
    expect(again.actions).toEqual([{ t: 'link', item: { ...mine, trelloId: 'cx' } }]);
    const daily: Item = { ...mine, id: 'r', recurrence: { type: 'daily' } };
    const bd: Item = { ...mine, id: 'b', category: 'birthday' };
    expect(planTrello([daily, bd], {}, {}, [], TODAY, 'LIST').creates).toHaveLength(0);
  });
});

describe('card link', () => {
  it('stores the card URL on import and backfills it for older items', () => {
    const c = card({ shortUrl: 'https://trello.com/c/abc' });
    expect(planTrello([], {}, {}, [c], TODAY).actions[0]).toMatchObject({ t: 'importItem', item: { link: 'https://trello.com/c/abc' } });
    const old: Item = { id: 'trello-c1', trelloId: 'c1', title: 'Написати звіт', category: 'work', startDate: local.date, time: local.time, recurrence: { type: 'once' }, durationMin: 30, remindBefore: 10, updatedAt: 5000 };
    expect(planTrello([old], {}, {}, [c], TODAY).actions).toEqual([{ t: 'importItem', item: { ...old, link: 'https://trello.com/c/abc' } }]);
    expect(planTrello([{ ...old, link: 'https://trello.com/c/abc' }], {}, {}, [c], TODAY).actions).toHaveLength(0);
  });
});

describe('board metadata', () => {
  it('stores the board on import and backfills it for older items', () => {
    const c = card({ idBoard: 'B1', shortUrl: 'https://trello.com/c/abc' });
    expect(planTrello([], {}, {}, [c], TODAY).actions[0]).toMatchObject({ t: 'importItem', item: { trelloBoard: 'B1' } });
    const old: Item = { id: 'trello-c1', trelloId: 'c1', title: 'Написати звіт', category: 'work', startDate: local.date, time: local.time, recurrence: { type: 'once' }, durationMin: 30, remindBefore: 10, updatedAt: 5000, link: 'https://trello.com/c/abc' };
    expect(planTrello([old], {}, {}, [c], TODAY).actions).toEqual([{ t: 'importItem', item: { ...old, trelloBoard: 'B1' } }]);
    expect(planTrello([{ ...old, trelloBoard: 'B2' }], {}, {}, [c], TODAY).actions).toEqual([{ t: 'importItem', item: { ...old, trelloBoard: 'B1' } }]); // card moved to another board
  });
});
