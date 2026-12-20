// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { addDays, today } from './lib/date';
import { mockHttp, status } from './test/http';
import { StoreProvider, useStore } from './store';
import { TrelloProvider, useTrello } from './trello';

const wrapper = ({ children }: { children: ReactNode }) => <StoreProvider><TrelloProvider>{children}</TrelloProvider></StoreProvider>;
const use = () => renderHook(() => ({ store: useStore(), trello: useTrello() }), { wrapper });
const tomorrow = addDays(today(), 1);

describe('TrelloProvider', () => {
  it('імпортує картки з терміном, показує без терміну, створює картку для разової справи (з маркером)', async () => {
    localStorage.setItem('routine.trello.v1', JSON.stringify({ enabled: true, key: 'K', token: 'T', boards: ['b1'], targetList: 'l1', knownBoards: [{ id: 'b1', name: 'Дошка' }], knownLists: [{ id: 'l1', name: 'To do', boardId: 'b1' }] }));
    localStorage.setItem('routine.v1', JSON.stringify({ version: 1, items: [{ id: 'mine', title: 'Моя разова', category: 'work', startDate: tomorrow, recurrence: { type: 'once' }, time: '10:00', durationMin: 30, remindBefore: 10 }], overrides: {}, deleted: {} }));
    const seen = mockHttp([
      ['GET', /boards\/b1\/cards\/open/, [
        { id: 'c1', name: 'Макет', due: `${tomorrow}T09:00:00.000Z`, dueComplete: false, closed: false, dateLastActivity: new Date().toISOString(), idBoard: 'b1', shortUrl: 'https://trello.com/c/1' },
        { id: 'c2', name: 'Без терміну', due: null, dueComplete: false, closed: false, dateLastActivity: new Date().toISOString(), idList: 'l1', idBoard: 'b1' },
      ]],
      ['POST', /\/cards\?/, { id: 'c3', shortUrl: 'https://trello.com/c/3', idBoard: 'b1' }],
      ['GET', /members\/me\/boards/, [{ id: 'b1', name: 'Дошка' }]],
      ['GET', /boards\/b1\/lists/, [{ id: 'l1', name: 'To do' }]],
    ]);
    const { result } = use();
    await waitFor(() => expect(result.current.trello.status).toBe('idle'));
    await waitFor(() => expect(result.current.store.data.items.some((i) => i.id === 'trello-c1')).toBe(true));
    expect(result.current.store.data.items.find((i) => i.id === 'trello-c1')).toMatchObject({ title: 'Макет', link: 'https://trello.com/c/1', trelloBoard: 'b1' });
    expect(result.current.trello.undated.map((c) => [c.name, c.listName])).toEqual([['Без терміну', 'To do']]);
    const created = seen.find((s) => s.method === 'POST')!;
    expect(decodeURIComponent(created.url)).toContain('[routine:mine]');
    await waitFor(() => expect(result.current.store.data.items.find((i) => i.id === 'mine')?.trelloId).toBe('c3'));
  });

  it('підключення з недійсним ключем: зрозуміла помилка, інтеграція лишається вимкненою', async () => {
    mockHttp([['GET', /members\/me/, status(401)]]);
    const { result } = use();
    await act(() => result.current.trello.connect(' K ', ' T '));
    expect(result.current.trello.status).toBe('off');
    expect(result.current.trello.message).toMatch(/недійсні/);
    expect(result.current.trello.cfg.enabled).toBe(false);
  });
});
