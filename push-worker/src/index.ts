import { buildPushPayload, type PushSubscription } from '@block65/webcrypto-web-push';
import { DEFAULT_TZ, DEFAULT_WINDOW, validLead, validWindow, isQuiet, dueEntries, validPrefs, wantsMessage, labMessages, pruneSent, sha256Hex, removeTimer, timersTick, toMessage, upsertTimer, validEntries, validInfusions, validLab, type Entry, type LabInfusion, type LabItem, type Message, type TimerState } from './core';

/** Збережена підписка + тип пристрою. */
type Sub = PushSubscription & { device?: string; tz?: string };

interface Env {
  STATE: KVNamespace;
  VAPID_PUBLIC: string;
  VAPID_PRIVATE: string;
  VAPID_SUBJECT: string;
  ALLOWED_EMAIL_SHA256: string;
  /** Спільний секрет notifier.py (лише для PUT /lab). */
  NOTIFIER_SECRET?: string;
  ALLOWED_ORIGINS: string;
}

const get = async <T>(env: Env, key: string, fallback: T): Promise<T> => ((await env.STATE.get(key, 'json')) as T | null) ?? fallback;
const put = (env: Env, key: string, v: unknown) => env.STATE.put(key, JSON.stringify(v));

const cors = (env: Env, req: Request) => {
  const o = req.headers.get('Origin') ?? '';
  const ok = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).includes(o);
  return { 'Access-Control-Allow-Origin': ok ? o : 'null', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS', Vary: 'Origin' };
};
const json = (env: Env, req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors(env, req) } });

/** Доступ лише власнику: Google access token → пошта → SHA-256 збігається з ALLOWED_EMAIL_SHA256. */
const okTokens = new Map<string, number>();
async function authorized(env: Env, req: Request): Promise<boolean> {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  if (!token || !env.ALLOWED_EMAIL_SHA256) return false;
  if ((okTokens.get(token) ?? 0) > Date.now()) return true;
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return false;
  const u = (await res.json()) as { email?: string; email_verified?: boolean };
  if (!u.email || u.email_verified === false) return false;
  const ok = (await sha256Hex(u.email.toLowerCase())) === env.ALLOWED_EMAIL_SHA256.toLowerCase();
  if (ok) okTokens.set(token, Date.now() + 5 * 60_000);
  return ok;
}

/** Секрет notifier.py: порівняння хешів у сталий час. */
async function notifierAuthorized(env: Env, req: Request): Promise<boolean> {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  if (!token || !env.NOTIFIER_SECRET) return false;
  const [a, b] = await Promise.all([sha256Hex(token), sha256Hex(env.NOTIFIER_SECRET)]);
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/** Надсилає повідомлення всім підпискам (поза коридором — нікому, крім `force`); мертві (404/410) видаляє. */
async function broadcast(env: Env, messages: Message[], force = false): Promise<void> {
  if (!messages.length) return;
  const all = await get<Sub[]>(env, 'subs', []);
  const nowMs = Date.now();
  // Тихий режим 23:30–08:00 (за поясом пристрою): повідомлення в цей час не надсилаються і не відкладаються.
  const win = await get(env, 'window', DEFAULT_WINDOW);
  const subs = force ? all : all.filter((s) => !isQuiet(nowMs, s.tz ?? DEFAULT_TZ, win));
  const vapid = { subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC, privateKey: env.VAPID_PRIVATE };
  const dead = new Set<string>();
  await Promise.all(subs.flatMap((s) => messages.filter((m) => wantsMessage(m, s)).map(async (m) => {
    try {
      const payload = await buildPushPayload({ data: JSON.stringify(m), options: { ttl: 600, urgency: 'high' } }, s, vapid);
      const r = await fetch(s.endpoint, payload);
      // Статус пишемо завжди (без тіла повідомлення й ключів): так видно, чи прийняв push-сервіс повідомлення для кожного пристрою.
      console.log(`push ${r.status} ${new URL(s.endpoint).host} ${s.device ?? '-'} ${m.tag}${r.ok ? '' : `: ${(await r.text()).slice(0, 300)}`}`);
      if (r.status === 404 || r.status === 410) dead.add(s.endpoint);
    } catch (e) { console.log('push error', String(e)); }
  })));
  if (dead.size) await put(env, 'subs', all.filter((s) => !dead.has(s.endpoint)));
}

/** Усі запущені таймери (їх може бути кілька). Старий єдиний `timer` читаємо як список із одного. */
async function getTimers(env: Env): Promise<TimerState[]> {
  const list = await get<TimerState[] | null>(env, 'timers', null);
  if (list) return list;
  const legacy = await get<TimerState | null>(env, 'timer', null);
  return legacy ? [legacy] : [];
}
const putTimers = (env: Env, list: TimerState[]) => put(env, 'timers', list);

async function tick(env: Env): Promise<void> {
  const now = Date.now();
  const [schedule, sent, timers] = await Promise.all([get<Entry[]>(env, 'schedule', []), get<Record<string, number>>(env, 'sent', {}), getTimers(env)]);
  const due = dueEntries(schedule, sent, now);
  const alarms = timersTick(timers, now);
  if (!due.length && !alarms.messages.length) return;
  await broadcast(env, [...due.map(toMessage), ...alarms.messages]);
  if (due.length) await put(env, 'sent', { ...pruneSent(sent, now), ...Object.fromEntries(due.map((e) => [e.id, now])) });
  // Перечитуємо перед записом: таймер, зупинений за цей час, не повинен воскреснути.
  if (alarms.messages.length) await putTimers(env, (await getTimers(env)).map((t) => alarms.updates[t.key] ?? t));
}

export default {
  scheduled: (_e: ScheduledController, env: Env, ctx: ExecutionContext) => { ctx.waitUntil(tick(env)); },

  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, req) });
    const { pathname } = new URL(req.url);
    if (pathname === '/health') return json(env, req, { ok: true });
    if (pathname === '/config') return json(env, req, { publicKey: env.VAPID_PUBLIC });
    if (pathname === '/lab' && req.method === 'PUT') {
      if (!(await notifierAuthorized(env, req))) return json(env, req, { error: 'unauthorized' }, 401);
      const body = (await req.json().catch(() => null)) as { items?: unknown; infusions?: unknown } | null;
      const items = validLab(body?.items);
      if (!items) return json(env, req, { error: 'bad lab' }, 400);
      const { messages, seenNext } = labMessages(items, await get<string[] | null>(env, 'labSeen', null));
      await Promise.all([put(env, 'lab', { generated: Date.now(), items, infusions: validInfusions(body?.infusions) }), put(env, 'labSeen', seenNext)]);
      await broadcast(env, messages);
      return json(env, req, { ok: true, sent: messages.length });
    }
    if (!(await authorized(env, req))) return json(env, req, { error: 'unauthorized' }, 401);

    const body = req.method === 'GET' || req.method === 'DELETE' ? null : await req.json().catch(() => null) as Record<string, unknown> | null;

    if (pathname === '/lab' && req.method === 'GET') return json(env, req, await get<{ generated: number; items: LabItem[]; infusions?: LabInfusion[] }>(env, 'lab', { generated: 0, items: [] }));

    if (pathname === '/subscribe' && req.method === 'POST') {
      const s = body?.subscription as PushSubscription | undefined;
      if (!s?.endpoint?.startsWith('https://') || !s.keys?.p256dh || !s.keys.auth) return json(env, req, { error: 'bad subscription' }, 400);
      const subs = (await get<Sub[]>(env, 'subs', [])).filter((x) => x.endpoint !== s.endpoint);
      const device = body?.device === 'phone' ? 'phone' : 'desktop';
      const tz = typeof body?.tz === 'string' && body.tz.length < 64 ? body.tz : undefined;
      await put(env, 'subs', [...subs, { ...s, device, ...(tz ? { tz } : {}) }]);
      return json(env, req, { ok: true, devices: subs.length + 1 });
    }
    if (pathname === '/lead' && req.method === 'GET') return json(env, req, { lead: await get<number | null>(env, 'lead', null) });
    if (pathname === '/lead' && req.method === 'PUT') {
      const lead = validLead(body);
      if (lead === null) return json(env, req, { error: 'bad lead' }, 400);
      await put(env, 'lead', lead);
      return json(env, req, { ok: true });
    }
    if (pathname === '/window' && req.method === 'GET') return json(env, req, await get(env, 'window', DEFAULT_WINDOW));
    if (pathname === '/window' && req.method === 'PUT') {
      const w = validWindow(body);
      if (!w) return json(env, req, { error: 'bad window' }, 400);
      await put(env, 'window', w);
      return json(env, req, { ok: true });
    }
    if (pathname === '/prefs' && req.method === 'GET') return json(env, req, await get(env, 'prefs', null));
    if (pathname === '/prefs' && req.method === 'PUT') {
      const prefs = validPrefs(body);
      if (!prefs) return json(env, req, { error: 'bad prefs' }, 400);
      await put(env, 'prefs', prefs);
      return json(env, req, { ok: true });
    }
    if (pathname === '/unsubscribe' && req.method === 'POST') {
      const subs = (await get<Sub[]>(env, 'subs', [])).filter((x) => x.endpoint !== body?.endpoint);
      await put(env, 'subs', subs);
      return json(env, req, { ok: true, devices: subs.length });
    }
    if (pathname === '/schedule' && req.method === 'PUT') {
      const items = validEntries(body?.items);
      if (!items) return json(env, req, { error: 'bad schedule' }, 400);
      await put(env, 'schedule', items);
      return json(env, req, { ok: true, count: items.length });
    }
    if (pathname === '/timer' && req.method === 'PUT') {
      const endAt = body?.endAt === null || body?.endAt === undefined ? null : Number(body.endAt);
      const startedAt = body?.startedAt === undefined ? undefined : Number(body.startedAt);
      if (typeof body?.key !== 'string' || typeof body.title !== 'string' || (endAt !== null && !Number.isFinite(endAt)) || (startedAt !== undefined && !Number.isFinite(startedAt))) return json(env, req, { error: 'bad timer' }, 400);
      await putTimers(env, upsertTimer(await getTimers(env), { key: body.key, title: body.title, ...(startedAt !== undefined ? { startedAt } : {}), endAt, n: 0 }));
      await env.STATE.delete('timer');
      return json(env, req, { ok: true });
    }
    if (pathname === '/timer' && req.method === 'GET') return json(env, req, await getTimers(env));
    if (pathname === '/timer' && req.method === 'DELETE') {
      await putTimers(env, removeTimer(await getTimers(env), new URL(req.url).searchParams.get('key') ?? undefined));
      await env.STATE.delete('timer');
      return json(env, req, { ok: true });
    }
    if (pathname === '/test' && req.method === 'POST') {
      await broadcast(env, [{ title: 'Routine VdM', body: 'Тестове сповіщення: push працює ✓', key: '', tag: 'push-test' }], true); // тест натискають вручну — він має прийти навіть у тихий режим
      return json(env, req, { ok: true });
    }
    return json(env, req, { error: 'not found' }, 404);
  },
};
