// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { mockGoogle, mockHttp, status } from '../test/http';
import type { SyncDoc } from './merge';
import { DriveError, download, failure, findFile, forgetToken, gapi, getToken, revoke, upload, uploadJson, userEmail } from './drive';

const CID = 'cid.apps.googleusercontent.com';
const API = /googleapis\.com\/drive\/v3\/files/;
const doc: SyncDoc = { version: 1, items: [], overrides: {}, deleted: {} };

beforeEach(() => { forgetToken(); localStorage.clear(); });

describe('getToken: вхід Google', () => {
  it('без знайомого акаунта питає вибір; токен кешується й переживає перезапуск', async () => {
    const g = mockGoogle({ token: 'T1' });
    expect(await getToken(CID, true)).toBe('T1');
    expect(g.requests[0]).toMatchObject({ prompt: 'select_account' });
    expect(await getToken(CID, false)).toBe('T1');
    expect(g.requests).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem('routine.gtoken.v1')!).value).toBe('T1');
  });
  it('зі знайомим акаунтом — тихо, з підказкою пошти', async () => {
    localStorage.setItem('routine.gemail.v1', 'me@example.com');
    const g = mockGoogle();
    await getToken(CID, true);
    expect(g.requests[0]).toEqual({ prompt: '', login_hint: 'me@example.com' });
  });
  it('неправильний Client ID → помилка налаштування; інша відмова → потрібен вхід', async () => {
    mockGoogle({ fail: 'invalid_client' });
    await expect(getToken(CID, true)).rejects.toMatchObject({ kind: 'config' });
    mockGoogle({ fail: 'access_denied' });
    await expect(getToken(CID, true)).rejects.toMatchObject({ kind: 'auth' });
  });
});

describe('gapi: відповідь Google → вид помилки', () => {
  beforeEach(() => mockGoogle());
  it.each([
    [429, '', 'rate'],
    [403, '{"reason":"userRateLimitExceeded"}', 'rate'],
    [403, 'insufficient authentication scopes', 'auth'],
    [404, '', 'notfound'],
    [400, '', 'config'],
    [403, 'forbidden', 'config'],
    [500, '', 'api'],
  ])('%i %s → %s', async (code, text, kind) => {
    mockHttp([['GET', /x/, status(code, text)]]);
    await expect(gapi(CID, 'https://x')).rejects.toMatchObject({ kind, status: code });
  });
  it('немає мережі → offline', async () => {
    const { vi } = await import('vitest');
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(gapi(CID, 'https://x')).rejects.toMatchObject({ kind: 'offline' });
  });
  it('401: токен оновлюється й запит повторюється один раз', async () => {
    let n = 0;
    const seen = mockHttp([['GET', /x/, () => (++n === 1 ? status(401) : { ok: 1 })]]);
    expect(await (await gapi(CID, 'https://x')).json()).toEqual({ ok: 1 });
    expect(seen).toHaveLength(2);
    expect(seen[0]!.headers.authorization).toBe('Bearer tok');
  });
  it('401 двічі → «увійдіть знову»', async () => {
    mockHttp([['GET', /x/, status(401)]]);
    await expect(gapi(CID, 'https://x')).rejects.toMatchObject({ kind: 'auth', status: 401 });
  });
});

describe('Drive: файл даних у прихованій папці', () => {
  beforeEach(() => mockGoogle());
  it('findFile — найстаріший з кількох; немає → null', async () => {
    const seen = mockHttp([['GET', API, { files: [{ id: 'old' }, { id: 'new' }] }]]);
    expect(await findFile(CID)).toBe('old');
    expect(decodeURIComponent(seen[0]!.url)).toContain("name='routine-data.json'");
    expect(seen[0]!.url).toContain('orderBy=createdTime');
    mockHttp([['GET', API, { files: [] }]]);
    expect(await findFile(CID)).toBeNull();
  });
  it('download перевіряє вміст; пошкоджений файл зупиняє синхронізацію', async () => {
    mockHttp([['GET', API, doc]]);
    expect(await download(CID, 'f1')).toEqual(doc);
    mockHttp([['GET', API, new Response('{not json')]]);
    await expect(download(CID, 'f1')).rejects.toThrow(/пошкоджено/);
    mockHttp([['GET', API, { version: 2 }]]);
    await expect(download(CID, 'f1')).rejects.toThrow(/синхронізацію зупинено/);
  });
  it('upload: новий файл — multipart у appDataFolder; наявний — PATCH за id', async () => {
    let seen = mockHttp([['POST', /upload.*uploadType=multipart/, { id: 'new-id' }]]);
    expect(await upload(CID, null, doc)).toBe('new-id');
    expect(String(seen[0]!.body)).toContain('"parents":["appDataFolder"]');
    seen = mockHttp([['PATCH', /upload\/drive\/v3\/files\/f1\?uploadType=media/, {}]]);
    expect(await uploadJson(CID, 'f1', 'x.json', { a: 1 })).toBe('f1');
    expect(seen[0]!.body).toEqual({ a: 1 });
  });
});

describe('userEmail / revoke / failure', () => {
  it('пошта в нижньому регістрі запам’ятовується як підказка; непідтверджена — відмова', async () => {
    mockGoogle();
    mockHttp([['GET', /userinfo/, { email: 'Me@Example.com', email_verified: true }]]);
    expect(await userEmail(CID, false)).toBe('me@example.com');
    expect(localStorage.getItem('routine.gemail.v1')).toBe('me@example.com');
    mockHttp([['GET', /userinfo/, { email: 'x@y.z', email_verified: false }]]);
    await expect(userEmail(CID, false)).rejects.toMatchObject({ kind: 'auth' });
  });
  it('revoke відкликає токен у Google і забуває акаунт', async () => {
    const g = mockGoogle();
    localStorage.setItem('routine.gemail.v1', 'me@example.com');
    await getToken(CID, false);
    revoke();
    expect(g.revoke).toHaveBeenCalledWith('tok', expect.any(Function));
    expect(localStorage.getItem('routine.gemail.v1')).toBeNull();
    expect(localStorage.getItem('routine.gtoken.v1')).toBeNull();
  });
  it('failure: вид помилки → стан інтеграції', () => {
    expect(failure(new DriveError('x', 'auth'), '').status).toBe('needs-auth');
    expect(failure(new DriveError('x', 'offline'), '').status).toBe('offline');
    expect(failure(new DriveError('x', 'rate'), '').status).toBe('error');
    expect(failure('дивне', 'запасний текст')).toEqual({ message: 'запасний текст', status: 'error' });
  });
});
