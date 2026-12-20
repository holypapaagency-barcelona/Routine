import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Шифрування push не перевіряємо (бібліотека) — лише те, кому й що Worker надсилає.
vi.mock('@block65/webcrypto-web-push', () => ({ buildPushPayload: vi.fn(async (m: { data: string }) => ({ method: 'POST', body: m.data })) }));
const { default: worker } = await import('./index');
const { sha256Hex } = await import('./core');

const ORIGIN = 'https://app.example';
const EMAIL = 'owner@example.com';
const PUSH = 'https://push.example/sub1';

/** KV у пам'яті з тим самим API, що в Cloudflare. */
const kv = () => {
  const m = new Map<string, string>();
  return { m, get: async (k: string) => (m.has(k) ? JSON.parse(m.get(k)!) : null), put: async (k: string, v: string) => void m.set(k, v), delete: async (k: string) => void m.delete(k) };
};
let store: ReturnType<typeof kv>;
let env: Record<string, unknown>;
let pushes: { url: string; body: string }[];

beforeEach(async () => {
  store = kv();
  env = { STATE: store, VAPID_PUBLIC: 'pub', VAPID_PRIVATE: 'priv', VAPID_SUBJECT: ORIGIN, ALLOWED_EMAIL_SHA256: await sha256Hex(EMAIL), NOTIFIER_SECRET: 's3cret', ALLOWED_ORIGINS: ORIGIN };
  pushes = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string; headers?: Record<string, string> }) => {
    if (url.startsWith('https://www.googleapis.com/oauth2/v3/userinfo')) {
      const ok = init?.headers?.Authorization === 'Bearer good';
      return new Response(JSON.stringify(ok ? { email: EMAIL, email_verified: true } : {}), { status: ok ? 200 : 401 });
    }
    pushes.push({ url, body: String(init?.body ?? '') });
    return new Response('', { status: 201 });
  }));
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-06-01T12:00:00Z')); // 12:00 UTC — усередині коридору
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const call = async (method: string, path: string, body?: unknown, token = 'good') => {
  const res = await worker.fetch(new Request(`https://w.example${path}`, { method, headers: { Origin: ORIGIN, Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }), env as never);
  return { status: res.status, json: await res.json().catch(() => null), headers: res.headers };
};
const subscribe = (tz = 'UTC') => call('POST', '/subscribe', { subscription: { endpoint: PUSH, keys: { p256dh: 'p', auth: 'a' } }, device: 'phone', tz });
const tick = async () => { let job: Promise<unknown> = Promise.resolve(); worker.scheduled({} as never, env as never, { waitUntil: (p: Promise<unknown>) => { job = p; } } as never); await job; };

describe('Worker: доступ і CORS', () => {
  it('OPTIONS і відповіді — CORS лише для дозволеного походження', async () => {
    const res = await worker.fetch(new Request('https://w.example/schedule', { method: 'OPTIONS', headers: { Origin: ORIGIN } }), env as never);
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    const other = await worker.fetch(new Request('https://w.example/health', { headers: { Origin: 'https://evil.example' } }), env as never);
    expect(other.headers.get('Access-Control-Allow-Origin')).toBe('null');
  });
  it('відкриті /health і /config; решта — лише власнику', async () => {
    expect((await call('GET', '/health', undefined, '')).json).toEqual({ ok: true });
    expect((await call('GET', '/config', undefined, '')).json).toEqual({ publicKey: 'pub' });
    expect((await call('GET', '/timer', undefined, 'bad')).status).toBe(401);
    expect((await call('GET', '/timer')).status).toBe(200);
  });
  it('PUT /lab — лише із секретом notifier', async () => {
    expect((await call('PUT', '/lab', { items: [] }, 'wrong')).status).toBe(401);
    expect((await call('PUT', '/lab', { items: [] }, 's3cret')).status).toBe(200);
  });
});

describe('Worker: дані', () => {
  it('кілька таймерів: додати, оновити за ключем, зняти один, зняти всі', async () => {
    await call('PUT', '/timer', { key: 'a', title: 'A', startedAt: 1, endAt: null });
    await call('PUT', '/timer', { key: 'b', title: 'B', startedAt: 2, endAt: 99 });
    await call('PUT', '/timer', { key: 'a', title: 'A2', startedAt: 3, endAt: null });
    expect((await call('GET', '/timer')).json.map((t: { key: string; title: string }) => `${t.key}:${t.title}`)).toEqual(['b:B', 'a:A2']);
    await call('DELETE', '/timer?key=b');
    expect((await call('GET', '/timer')).json).toHaveLength(1);
    await call('DELETE', '/timer');
    expect((await call('GET', '/timer')).json).toEqual([]);
    expect((await call('PUT', '/timer', { key: 1, title: 'x' })).status).toBe(400);
  });
  it('старий єдиний таймер у KV читається як список', async () => {
    store.m.set('timer', JSON.stringify({ key: 'old', title: 'Old', endAt: null, n: 0 }));
    expect((await call('GET', '/timer')).json.map((t: { key: string }) => t.key)).toEqual(['old']);
  });
  it('/lead, /window, /prefs: перевірка значень', async () => {
    expect((await call('GET', '/lead')).json).toEqual({ lead: null });
    expect((await call('PUT', '/lead', { lead: 2000 })).status).toBe(400);
    await call('PUT', '/lead', { lead: 15 });
    expect((await call('GET', '/lead')).json).toEqual({ lead: 15 });
    expect((await call('PUT', '/window', { start: '23:00', end: '08:00' })).status).toBe(400);
    expect((await call('PUT', '/prefs', { on: true, time: '25:00' })).status).toBe(400);
  });
});

describe('Worker: надсилання push', () => {
  it('настав час запису розкладу → push один раз (повторний cron не дублює)', async () => {
    await subscribe();
    await call('PUT', '/schedule', { items: [{ id: 'r1', at: Date.now() - 60_000, title: 'Зарядка', body: '12:05', key: 'a|x', tag: 'r1' }] });
    await tick();
    await tick();
    expect(pushes).toHaveLength(1);
    expect(JSON.parse(pushes[0]!.body)).toMatchObject({ title: 'Зарядка', tag: 'r1' });
  });
  it('сигнал таймера після завершення часу — з власним тегом, раз на 5 хв', async () => {
    await subscribe();
    await call('PUT', '/timer', { key: 'a|x', title: 'Читання', startedAt: Date.now() - 31 * 60_000, endAt: Date.now() - 60_000 });
    await tick();
    await tick();
    expect(pushes.map((p) => JSON.parse(p.body).tag)).toEqual(['timer-alarm:a|x']);
    vi.setSystemTime(Date.now() + 5 * 60_000);
    await tick();
    expect(pushes).toHaveLength(2);
  });
  it('поза коридором (за поясом пристрою) — тиша; ручний /test приходить завжди', async () => {
    await subscribe('Asia/Tokyo'); // 12:00 UTC = 21:00 у Токіо
    await call('PUT', '/window', { start: '08:00', end: '20:00' });
    await call('PUT', '/schedule', { items: [{ id: 'r2', at: Date.now(), title: 'T', body: '', key: 'k', tag: 'r2' }] });
    await tick();
    expect(pushes).toHaveLength(0);
    await call('POST', '/test', {});
    expect(pushes).toHaveLength(1);
  });
  it('мертва підписка (410) видаляється', async () => {
    await subscribe();
    vi.mocked(fetch).mockImplementation(async (url) => new Response('', { status: String(url).startsWith(PUSH) ? 410 : 200 }));
    await call('POST', '/test', {});
    expect(JSON.parse(store.m.get('subs')!)).toEqual([]);
  });
  it('Laboratory: нові критичні — push; ті самі вдруге — ні', async () => {
    await subscribe();
    const items = [{ id: 'stock:1', level: 'critical', title: 'Закінчується', body: 'Тютюн A' }, { id: 'stock:2', level: 'warning', title: 'Мало', body: 'B' }];
    await call('PUT', '/lab', { items }, 's3cret');
    await call('PUT', '/lab', { items }, 's3cret');
    expect(pushes.map((p) => JSON.parse(p.body).tag)).toEqual(['lab:stock:1']);
  });
});
