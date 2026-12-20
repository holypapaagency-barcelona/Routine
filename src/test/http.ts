import { vi } from 'vitest';

/** Запит, який побачив підроблений сервер. */
export interface Seen { method: string; url: string; body: unknown; headers: Record<string, string> }
type Reply = Response | object | null | ((req: Seen) => Response | object | null | Promise<Response | object | null>);

const toResponse = (r: Response | object | null) => (r instanceof Response ? r : new Response(r === null ? null : JSON.stringify(r), { status: r === null ? 204 : 200, headers: { 'Content-Type': 'application/json' } }));

/** Заголовки запиту → об'єкт з ключами в нижньому регістрі (однаково в node і happy-dom). */
function lowerHeaders(h: RequestInit['headers']): Record<string, string> {
  const out: Record<string, string> = {};
  if (h instanceof Headers) h.forEach((v, k) => { out[k.toLowerCase()] = v; });
  else if (Array.isArray(h)) for (const [k, v] of h) out[k!.toLowerCase()] = v!;
  else if (h) for (const [k, v] of Object.entries(h)) out[k.toLowerCase()] = String(v);
  return out;
}

/**
 * Підробляє fetch: маршрути «МЕТОД шаблон-адреси» → відповідь (об'єкт = JSON 200, Response = як є, функція = динамічно).
 * Невідомий маршрут — 599, щоб тест одразу показав незапланований запит. Повертає журнал запитів.
 */
export function mockHttp(routes: [string, RegExp, Reply][]): Seen[] {
  const seen: Seen[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = (init.method ?? 'GET').toUpperCase();
    let body: unknown = init.body ?? null;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { /* не JSON (multipart) — лишаємо рядок */ } }
    const req: Seen = { method, url, body, headers: lowerHeaders(init.headers) };
    seen.push(req);
    const hit = routes.find(([m, re]) => (m === '*' || m === method) && re.test(url));
    if (!hit) return new Response(`unexpected ${method} ${url}`, { status: 599 });
    const r = hit[2];
    return toResponse(typeof r === 'function' ? await r(req) : r);
  }));
  return seen;
}

/** Відповідь із довільним статусом і текстом (для помилок API). */
export const status = (code: number, text = '') => new Response(text, { status: code });

/** Підроблений Google Identity Services: видає токен одразу (або помилку, якщо `fail`). */
export function mockGoogle(opts: { token?: string; fail?: string } = {}) {
  const revoke = vi.fn();
  const requests: { prompt?: string; login_hint?: string }[] = [];
  vi.stubGlobal('google', {
    accounts: {
      oauth2: {
        initTokenClient: (cfg: { callback: (r: { access_token?: string; expires_in?: number; error?: string }) => void }) => ({
          requestAccessToken: (o: { prompt?: string; login_hint?: string }) => {
            requests.push(o);
            cfg.callback(opts.fail ? { error: opts.fail } : { access_token: opts.token ?? 'tok', expires_in: 3600 });
          },
        }),
        revoke,
      },
    },
  });
  return { revoke, requests };
}
