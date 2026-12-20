import { parseDoc, type SyncDoc } from './merge';

const SCOPE = 'openid email https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/calendar.events';
const FILE_NAME = 'routine-data.json';

/** Вид помилки зовнішнього API (Google, Trello): від нього залежить, що показати й чи повторювати. */
export type ErrKind = 'auth' | 'offline' | 'config' | 'notfound' | 'rate' | 'api';
export class DriveError extends Error {
  constructor(message: string, public kind: ErrKind, public status?: number) { super(message); }
}

/** Стан інтеграції в інтерфейсі (Drive, Календар, Trello). */
export type SyncStatus = 'off' | 'idle' | 'syncing' | 'needs-auth' | 'offline' | 'error';

/** Будь-яку помилку → повідомлення і стан інтеграції (`fallback` — текст для невідомих помилок). */
export function failure(e: unknown, fallback: string): { message: string; status: SyncStatus } {
  const err = e instanceof DriveError ? e : new DriveError(e instanceof Error ? e.message : fallback, 'api');
  return { message: err.message, status: err.kind === 'auth' ? 'needs-auth' : err.kind === 'offline' ? 'offline' : 'error' };
}

let gis: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (typeof google !== 'undefined' && google.accounts?.oauth2) return Promise.resolve();
  gis ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { gis = null; reject(new DriveError('Не вдалося завантажити Google Sign-In (немає мережі?)', 'offline')); };
    document.head.appendChild(s);
  });
  return gis;
}

const TOKEN_KEY = 'routine.gtoken.v1';
const HINT_KEY = 'routine.gemail.v1';
type Tok = { value: string; exp: number };

/** Токен доступу живе ~1 год; зберігаємо його між запусками, щоб у цей час не входити знову. */
function loadToken(): Tok | null {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null') as Tok | null;
    return t && typeof t.value === 'string' && t.exp > Date.now() ? t : null;
  } catch { return null; }
}
let tok: Tok | null = loadToken();
const setTok = (t: Tok | null) => {
  tok = t;
  try { if (t) localStorage.setItem(TOKEN_KEY, JSON.stringify(t)); else localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
};
/** Останній акаунт: Google підтверджує вхід тихо, без вибору акаунта. */
const emailHint = () => { try { return localStorage.getItem(HINT_KEY) ?? ''; } catch { return ''; } };
const setHint = (e: string) => { try { if (e) localStorage.setItem(HINT_KEY, e); else localStorage.removeItem(HINT_KEY); } catch { /* ignore */ } };

/** Забути збережений токен (наступний запит отримає новий). */
export const forgetToken = () => setTok(null);

/** interactive=true — лише з дотику користувача (відкриває вікно Google). */
export async function getToken(clientId: string, interactive: boolean): Promise<string> {
  if (tok && tok.exp > Date.now()) return tok.value;
  await loadGis();
  return new Promise<string>((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (r) => {
        if (r.error || !r.access_token) return reject(new DriveError(r.error_description ?? r.error ?? 'Авторизація не вдалася', r.error === 'invalid_client' ? 'config' : 'auth'));
        setTok({ value: r.access_token, exp: Date.now() + (Number(r.expires_in) - 60) * 1000 });
        resolve(r.access_token);
      },
      error_callback: (e) => reject(new DriveError(e.type === 'popup_closed' ? 'Вікно входу закрито' : 'Потрібен вхід у Google', 'auth')),
    });
    const hint = emailHint();
    // Зі знайомим акаунтом вікно закривається саме; інакше Google питає, який акаунт.
    client.requestAccessToken({ prompt: interactive && !hint ? 'select_account' : '', ...(hint ? { login_hint: hint } : {}) });
  });
}

/** Запит до будь-якого Google API з токеном; HTTP-помилки → DriveError із видом помилки. */
export async function gapi(clientId: string, url: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const t = await getToken(clientId, false);
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${t}` } });
  } catch {
    throw new DriveError('Немає зʼєднання з мережею', 'offline');
  }
  if (res.ok) return res;
  const st = res.status;
  if (st === 401) {
    setTok(null);
    if (retry) return gapi(clientId, url, init, false);
    throw new DriveError('Сесію Google завершено — увійдіть знову', 'auth', st);
  }
  const text = await res.text().catch(() => '');
  if (st === 429 || (st === 403 && /rateLimitExceeded|userRateLimitExceeded|quotaExceeded/i.test(text))) throw new DriveError('Забагато запитів до Google', 'rate', st);
  if (st === 403 && /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient authentication scopes/i.test(text)) {
    setTok(null);
    throw new DriveError('Потрібен новий дозвіл (Календар) — натисніть «Увійти знову»', 'auth', st);
  }
  if (st === 404) throw new DriveError('Не знайдено', 'notfound', st);
  if (st === 403 || st === 400) throw new DriveError(`Google відмовив (${st}). Перевірте, що Google Drive API і Google Calendar API увімкнено, а акаунт доданий у Test users.`, 'config', st);
  throw new DriveError(`Google: помилка ${st}`, 'api', st);
}

const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

/** Якщо кілька пристроїв одночасно створили файл, перемагає найстаріший. */
export async function findFile(clientId: string, name = FILE_NAME): Promise<string | null> {
  const q = encodeURIComponent(`name='${name}' and trashed=false`);
  const res = await gapi(clientId, `${API}?spaces=appDataFolder&q=${q}&orderBy=createdTime&pageSize=10&fields=files(id)`);
  const j = (await res.json()) as { files?: { id: string }[] };
  return j.files?.[0]?.id ?? null;
}

/** Завантажує й перевіряє файл даних; пошкоджений — помилка (синхронізація зупиняється, дані не губляться). */
export async function download(clientId: string, fileId: string): Promise<SyncDoc> {
  const res = await gapi(clientId, `${API}/${fileId}?alt=media`);
  let raw: unknown;
  try { raw = await res.json(); } catch { throw new DriveError('Хмарний файл пошкоджено — синхронізацію зупинено, щоб не втратити дані', 'api'); }
  try { return parseDoc(raw); } catch (e) { throw new DriveError(`${e instanceof Error ? e.message : 'Хмарний файл пошкоджено'} — синхронізацію зупинено`, 'api'); }
}

/** Вивантажує файл даних (створює, якщо його ще немає); повертає id файлу. */
export const upload = (clientId: string, fileId: string | null, doc: SyncDoc) => uploadJson(clientId, fileId, FILE_NAME, doc);

/** Невеликий JSON у прихованій папці додатка на Drive (резервний канал сповіщень Laboratory VdM). */
export async function downloadJson<T>(clientId: string, fileId: string): Promise<T> {
  return (await (await gapi(clientId, `${API}/${fileId}?alt=media`)).json()) as T;
}

/** Вивантажує JSON у приховану папку додатка: оновлює за id або створює новий файл. */
export async function uploadJson(clientId: string, fileId: string | null, name: string, value: unknown): Promise<string> {
  const body = JSON.stringify(value);
  if (fileId) {
    await gapi(clientId, `${UPLOAD}/${fileId}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
    return fileId;
  }
  const b = `routine${Date.now()}`;
  const multipart =
    `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: ['appDataFolder'] })}\r\n` +
    `--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--`;
  const res = await gapi(clientId, `${UPLOAD}?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body: multipart });
  return ((await res.json()) as { id: string }).id;
}

/** Вихід: відкликає токен у Google і забуває акаунт на цьому пристрої. */
export function revoke() {
  if (tok && typeof google !== 'undefined') google.accounts.oauth2.revoke(tok.value, () => {});
  setTok(null);
  setHint('');
}

/** Підтверджена пошта акаунта Google, що видав токен. */
export async function userEmail(clientId: string, interactive: boolean): Promise<string> {
  const t = await getToken(clientId, interactive);
  let res: Response;
  try {
    res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${t}` } });
  } catch {
    throw new DriveError('Немає зʼєднання з мережею', 'offline');
  }
  if (!res.ok) { setTok(null); throw new DriveError('Не вдалося перевірити акаунт Google', 'auth'); }
  const j = (await res.json()) as { email?: string; email_verified?: boolean };
  if (!j.email || j.email_verified === false) throw new DriveError('Пошта акаунта не підтверджена', 'auth');
  setHint(j.email.toLowerCase());
  return j.email.toLowerCase();
}
