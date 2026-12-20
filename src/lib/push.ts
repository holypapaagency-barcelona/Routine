import { storeWindow, validWindow, type NotifyWindow } from './quiet';
import type { Item, Override } from '../types';
import { addDays, isTimeStr, parseDate, timeToMin } from './date';
import { getToken } from './drive';
import { savedClientId } from './gate';
import { requestPermission } from './notify';
import { DEFAULT_PICKS_PREFS, PICKS_KEY, REMIND_LEAD_MIN, reminderId, reminderText, storeLead, validLead, type PicksPrefs } from './reminders';
import { occurrencesInRange } from './schedule';
import type { LabInfusion } from '../lab';

/** Адреса Worker; якщо задана, усі сповіщення йдуть push від Routine VdM, а Google Календар мовчить. */
export const PUSH_URL = ((import.meta.env.VITE_PUSH_URL as string | undefined) ?? '').trim().replace(/\/$/, '');
export const pushConfigured = PUSH_URL !== '';
/** На скільки днів уперед публікуємо розклад нагадувань у Worker. */
export const PUSH_HORIZON_DAYS = 14;
const ON_KEY = 'routine.push.on';

/** Запис розкладу для Worker (див. push-worker/src/core.ts `Entry`). */
export interface PushEntry { id: string; at: number; title: string; body: string; key: string; tag: string; /** лише на телефони */ to?: 'phone' }

/** Браузер уміє Web Push (на iPhone — лише з іконки «На екрані Додому»). */
export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined';
/** Push увімкнено на цьому пристрої. */
export const pushEnabled = () => pushConfigured && localStorage.getItem(ON_KEY) === '1';

/** Чиста функція: нагадування на найближчі дні — по одному на кожну невиконану справу з часом (`remindBefore: null` — без нього). */
export function buildPushSchedule(items: Item[], overrides: Record<string, Override>, from: string, days: number, nowMs: number, picks: PicksPrefs = DEFAULT_PICKS_PREFS, lead = REMIND_LEAD_MIN): PushEntry[] {
  const { occurrences } = occurrencesInRange(items, overrides, from, addDays(from, days));
  const out: PushEntry[] = [];
  for (const o of occurrences) {
    if (o.ghost || o.status !== 'pending' || !o.time || o.item.remindBefore === null || o.item.category === 'birthday') continue;
    const start = parseDate(o.date);
    const min = timeToMin(o.time);
    start.setHours(Math.floor(min / 60), min % 60, 0, 0);
    const at = start.getTime() - lead * 60_000;
    if (at < nowMs - 10 * 60_000) continue;
    const id = reminderId(o);
    out.push({ id, at, ...reminderText(o), key: o.key, tag: id });
  }
  // Щодня в обраний час: «оберіть рутини на сьогодні» лише на телефон (якщо ввімкнено, список рутин не порожній і на цей день ще нічого не обрано).
  if (picks.on && items.some((i) => i.recurrence.type === 'pick' && !i.archived)) {
    const chosen = new Set(occurrences.filter((o) => !o.ghost && o.item.recurrence.type === 'pick').map((o) => o.date));
    const min = timeToMin(picks.time);
    for (let d = from; d <= addDays(from, days); d = addDays(d, 1)) {
      if (chosen.has(d)) continue;
      const at = parseDate(d);
      at.setHours(Math.floor(min / 60), min % 60, 0, 0);
      if (at.getTime() < nowMs - 10 * 60_000) continue;
      const id = `picks@${d}`;
      out.push({ id, at: at.getTime(), title: '🎯 Рутини на вибір', body: 'Оберіть, що робите сьогодні', key: PICKS_KEY, tag: id, to: 'phone' });
    }
  }
  return out;
}

async function call(method: string, path: string, body?: unknown): Promise<Response> {
  const cid = savedClientId();
  if (!cid) throw new Error('Немає Google Client ID — увійдіть у Google');
  const token = await getToken(cid, false);
  const res = await fetch(`${PUSH_URL}${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error(res.status === 401 ? 'Сервер push не впустив: перевірте вхід у Google' : `Сервер push: ${res.status}`);
  return res;
}

const b64ToBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));

/** Підписує цей пристрій (викликати з дотику) і реєструє його у Worker. */
export async function enablePush(): Promise<void> {
  if (!pushConfigured) throw new Error('Push не налаштовано (VITE_PUSH_URL)');
  if (!pushSupported()) throw new Error('Цей браузер не підтримує push. На iPhone: спершу «На екран Додому», iOS 16.4+');
  if ((await requestPermission()) !== 'granted') throw new Error('Сповіщення заборонені в налаштуваннях пристрою');
  await registerSubscription();
  localStorage.setItem(ON_KEY, '1');
}

/** Створює підписку, якщо її немає, і (пере)реєструє; безпечно повторювати. */
export async function registerSubscription(): Promise<void> {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const { publicKey } = (await (await fetch(`${PUSH_URL}/config`)).json()) as { publicKey: string };
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
  }
  await call('POST', '/subscribe', { subscription: sub.toJSON(), device: isPhoneDevice() ? 'phone' : 'desktop', tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
}

/** Вимикає push на цьому пристрої й видаляє підписку у Worker. */
export async function disablePush(): Promise<void> {
  localStorage.removeItem(ON_KEY);
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (!sub) return;
  await call('POST', '/unsubscribe', { endpoint: sub.endpoint }).catch(() => undefined);
  await sub.unsubscribe();
}

/** Замінює розклад нагадувань у Worker. */
export const publishSchedule = (entries: PushEntry[]) => call('PUT', '/schedule', { items: entries }).then(() => undefined);
/** Сповіщення Laboratory, які notifier.py на макбуку надіслав у Worker (для телефона). */
export const fetchLab = async (): Promise<{ generated: number; items: { id: string; level: 'critical' | 'warning'; title: string; body: string }[]; infusions?: LabInfusion[] }> => (await call('GET', '/lab')).json();
/** Телефон (а не комп'ютер/планшет): на нього адресуються сповіщення «лише на телефон». */
export const isPhoneDevice = () => typeof navigator !== 'undefined' && /iPhone|iPod|Android.+Mobile/i.test(navigator.userAgent);

const PICKS_PREFS_KEY = 'routine.picks.prefs';
/** Перевіряє налаштування нагадування рутин із будь-якого джерела; некоректні → null. */
const parsePicks = (raw: unknown): PicksPrefs | null => {
  const p = raw as Partial<PicksPrefs> | null;
  return p && typeof p.on === 'boolean' && isTimeStr(p.time) ? { on: p.on, time: p.time } : null;
};
/** Налаштування нагадування рутин на цьому пристрої (типові, якщо ще не змінювались). */
export function loadPicksPrefs(): PicksPrefs {
  try { return parsePicks(JSON.parse(localStorage.getItem(PICKS_PREFS_KEY) ?? 'null')) ?? DEFAULT_PICKS_PREFS; } catch { return DEFAULT_PICKS_PREFS; }
}
/** Зберігає налаштування тут і у Worker (спільні для всіх пристроїв); подія будить usePushSync, щоб перебудувати розклад. */
export async function savePicksPrefs(p: PicksPrefs): Promise<void> {
  try { localStorage.setItem(PICKS_PREFS_KEY, JSON.stringify(p)); } catch { /* ignore */ }
  window.dispatchEvent(new Event('routine-picks-prefs'));
  if (remoteTimerOn()) await call('PUT', '/prefs', p);
}
/** Налаштування з Worker (можливо змінені на іншому пристрої); null — немає чи офлайн. */
export const fetchPicksPrefs = async (): Promise<PicksPrefs | null> => {
  if (!remoteTimerOn()) return null;
  try {
    const p = parsePicks(await (await call('GET', '/prefs')).json());
    if (p) try { localStorage.setItem(PICKS_PREFS_KEY, JSON.stringify(p)); } catch { /* сховище недоступне: діє до перезапуску */ }
    return p;
  } catch { return null; }
};

/** Коридор сповіщень: зберігає тут і у Worker (спільний для всіх пристроїв). */
export async function saveWindow(w: NotifyWindow): Promise<void> {
  storeWindow(w);
  if (remoteTimerOn()) await call('PUT', '/window', w);
}
/** Коридор із Worker (міг змінитися на іншому пристрої); null — немає чи офлайн. */
export const fetchWindow = async (): Promise<NotifyWindow | null> => {
  if (!remoteTimerOn()) return null;
  try {
    const w = (await (await call('GET', '/window')).json()) as unknown;
    if (!validWindow(w)) return null;
    storeWindow(w);
    return { start: w.start, end: w.end };
  } catch { return null; }
};

/** Тестовий push на всі пристрої (приходить навіть у тихий режим). */
/** «Нагадати за»: зберігає тут і у Worker (спільне для всіх пристроїв). */
export async function saveLead(n: number): Promise<void> {
  storeLead(n);
  if (remoteTimerOn()) await call('PUT', '/lead', { lead: n });
}
/** «Нагадати за» з Worker (могли змінити на іншому пристрої); null — немає чи офлайн. */
export const fetchLead = async (): Promise<number | null> => {
  if (!remoteTimerOn()) return null;
  try {
    const r = (await (await call('GET', '/lead')).json()) as { lead?: unknown } | null;
    if (!validLead(r?.lead)) return null;
    storeLead(r.lead);
    return r.lead;
  } catch { return null; }
};

export const sendTestPush = () => call('POST', '/test', {}).then(() => undefined);

/** Спільний таймер між пристроями (макбук ↔ телефон-пульт) працює, поки є адреса Worker і вхід у Google. */
export const remoteTimerOn = () => pushConfigured && !!savedClientId();
/** Повертає true, якщо Worker прийняв таймер. */
export const publishTimer = (key: string, title: string, startedAt: number, endAt: number | null) => (remoteTimerOn() ? call('PUT', '/timer', { key, title, startedAt, endAt }).then(() => true, () => false) : Promise.resolve(false));
/** Знімає таймер справи у Worker (і на інших пристроях). */
export const clearTimer = (key: string) => (remoteTimerOn() ? call('DELETE', `/timer?key=${encodeURIComponent(key)}`).then(() => undefined, () => undefined) : Promise.resolve());
/** Таймер у Worker: `endAt: null` — секундомір. */
export interface RemoteTimer { key: string; title: string; startedAt?: number; endAt: number | null }
/** Усі запущені таймери з Worker; undefined = не вдалося дізнатися (офлайн). Старий формат (один обʼєкт) теж розуміємо. */
export const fetchTimers = async (): Promise<RemoteTimer[] | undefined> => {
  if (!remoteTimerOn()) return undefined;
  try {
    const r = (await (await call('GET', '/timer')).json()) as RemoteTimer[] | RemoteTimer | null;
    return Array.isArray(r) ? r : r ? [r] : [];
  } catch { return undefined; }
};

