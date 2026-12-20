import { describe, expect, it, vi } from 'vitest';
import { mockHttp, status } from '../test/http';
import { createCard, listCards, listLists, putCard, whoAmI } from './trello';

const auth = { key: 'K', token: 'T' };

describe('Trello API', () => {
  it('ключ і токен у параметрах; списки дошки отримують boardId', async () => {
    const seen = mockHttp([['GET', /boards\/b1\/lists/, [{ id: 'l1', name: 'To do' }]]]);
    expect(await listLists(auth, 'b1')).toEqual([{ id: 'l1', name: 'To do', boardId: 'b1' }]);
    expect(seen[0]!.url).toMatch(/key=K&token=T|token=T.*key=K|key=K.*token=T/);
    expect(seen[0]!.url).toContain('filter=open');
  });
  it('PUT/POST карток передають поля в параметрах', async () => {
    const seen = mockHttp([['PUT', /cards\/c1/, { id: 'c1' }], ['POST', /\/cards\?/, { id: 'c2' }]]);
    await putCard(auth, 'c1', { dueComplete: 'true' });
    await createCard(auth, { idList: 'l1', name: 'Нова' });
    expect(seen[0]!.url).toContain('dueComplete=true');
    expect(decodeURIComponent(seen[1]!.url)).toContain('name=Нова');
  });
  it.each([
    [401, 'auth'],
    [404, 'notfound'],
    [429, 'rate'],
    [500, 'api'],
  ])('статус %i → %s', async (code, kind) => {
    mockHttp([['GET', /members\/me/, status(code)]]);
    await expect(whoAmI(auth)).rejects.toMatchObject({ kind });
  });
  it('немає мережі / домен не дозволено → offline з підказкою', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(listCards(auth, 'b1')).rejects.toMatchObject({ kind: 'offline', message: expect.stringMatching(/Allowed origins/) });
  });
});
