/** Чиста логіка розкладу push (без Cloudflare-типів — тестується у Vitest). */
/** `to: 'phone'` — надсилати лише на телефони (пристрої, що зареєструвались із `device: 'phone'`). */
export type Target = 'phone';
/** Запис розкладу push: коли (`at`, мс) і що надіслати; `id` — щоб не надіслати двічі. */
export interface Entry { id: string; at: number; title: string; body: string; key: string; tag: string; to?: Target }
/** Спільний таймер справи: `endAt: null` = секундомір (без сигналів). `startedAt` потрібен іншим пристроям, щоб показати той самий відлік. */
export interface TimerState { key: string; title: string; startedAt?: number; endAt: number | null; /** скільки сигналів уже надіслано */ n: number }
/** Готове повідомлення для push; `ring` — «дзвінок» (вібрація, не зникає саме). */
export interface Message { title: string; body: string; key: string; tag: string; ring?: boolean; to?: Target }

/** Підписка на push; `device` — що це за пристрій (для адресних сповіщень). */
export const isPhone = (s: { device?: string }): boolean => s.device === 'phone';
/** Чи треба слати повідомлення на цю підписку. */
export const wantsMessage = (m: Message, s: { device?: string }): boolean => m.to === undefined || (m.to === 'phone' && isPhone(s));

/** Налаштування нагадування «оберіть рутини», спільні для всіх пристроїв. */
export interface PicksPrefs { on: boolean; time: string }
/** Перевіряє налаштування нагадування рутин із запиту; некоректні → null. */
export function validPrefs(raw: unknown): PicksPrefs | null {
  const r = raw as { on?: unknown; time?: unknown } | null;
  return r && typeof r.on === 'boolean' && typeof r.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) ? { on: r.on, time: r.time } : null;
}

/** «Нагадати за» (хв до початку), спільне для всіх пристроїв: ціле 0…1440; інакше null. */
export function validLead(raw: unknown): number | null {
  const n = (raw as { lead?: unknown } | null)?.lead;
  return Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 1440 ? (n as number) : null;
}

/** Запізнілі більш ніж на стільки push не надсилаємо. */
export const LATE_MS = 10 * 60_000;
/** Інтервал повторних сигналів таймера після завершення часу. */
export const ALARM_EVERY_MS = 5 * 60_000;
const SENT_TTL_MS = 2 * 24 * 3600_000;

/** Записи, час яких настав (не пізніше LATE_MS тому) і які ще не надсилались. */
export const dueEntries = (schedule: Entry[], sent: Record<string, number>, now: number): Entry[] =>
  schedule.filter((e) => e.at <= now && now - e.at <= LATE_MS && !sent[e.id]);

/** Прибирає з журналу надісланого записи, старші за SENT_TTL_MS. */
export const pruneSent = (sent: Record<string, number>, now: number): Record<string, number> =>
  Object.fromEntries(Object.entries(sent).filter(([, t]) => now - t < SENT_TTL_MS));

/** Запис розкладу → повідомлення push. */
export const toMessage = (e: Entry): Message => ({ title: e.title, body: e.body, key: e.key, tag: e.tag, ...(e.to ? { to: e.to } : {}) });

/** Сигнал таймера: один на момент завершення, далі кожні 5 хв, поки таймер не скасовано. Пропущені сигнали зливаються в один. */
export function timerAlarm(t: TimerState | null, now: number): { message: Message; next: TimerState } | null {
  if (!t || t.endAt === null) return null;
  const due = now < t.endAt ? 0 : Math.floor((now - t.endAt) / ALARM_EVERY_MS) + 1;
  if (due <= t.n) return null;
  return {
    message: { title: `⏰ Час вийшов: ${t.title}`, body: due === 1 ? 'Натисніть, щоб завершити.' : `Сигнал кожні 5 хв, поки не завершите (+${(due - 1) * 5} хв).`, key: t.key, tag: `timer-alarm:${t.key}`, ring: true },
    next: { ...t, n: due },
  };
}

/** Сповіщення Laboratory VdM (їх надсилає notifier.py з макбука). */
export interface LabItem { id: string; level: 'critical' | 'warning'; title: string; body: string }

/** Перевіряє список сповіщень Laboratory від notifier.py; некоректний → null. */
export function validLab(raw: unknown): LabItem[] | null {
  if (!Array.isArray(raw) || raw.length > 500) return null;
  const ok = raw.every((i) => i && typeof i.id === 'string' && (i.level === 'critical' || i.level === 'warning') && typeof i.title === 'string' && typeof i.body === 'string');
  return ok ? (raw as LabItem[]) : null;
}

/** Активне настоювання (лише для показу перебігу). `left` днів до завершення, від'ємне — прострочено. */
export interface LabInfusion { id: number | string; name: string; start: string; days: number; end: string; left: number }

/** Залишає лише коректні записи настоювань (некоректні відкидає, а не відхиляє весь запит). */
export function validInfusions(raw: unknown): LabInfusion[] {
  if (!Array.isArray(raw) || raw.length > 200) return [];
  return raw.filter((i): i is LabInfusion => !!i && (typeof i.id === 'number' || typeof i.id === 'string') && typeof i.name === 'string' && typeof i.start === 'string' && typeof i.end === 'string' && Number.isFinite(i.days) && Number.isFinite(i.left));
}

/** Максимум окремих push за раз; більше — одне зведене повідомлення. */
export const LAB_MAX_SINGLE = 3;

/** Що надсилати push: усі критичні + етапи перебігу настоювань (`infusion:*`, зокрема попередження «половина», «завтра», «сьогодні»). */
export const isPushable = (i: LabItem): boolean => i.level === 'critical' || i.id.startsWith('infusion:');

/**
 * Нові push-сповіщення (яких не було в попередньому наборі) → повідомлення. `seen` = id з минулого разу;
 * зниклі й повернені сповіщення спрацьовують знову, а новий етап настоювання має нове id. Без `seen` (перший запуск) усе вважається новим.
 */
export function labMessages(items: LabItem[], seen: readonly string[] | null): { messages: Message[]; seenNext: string[] } {
  const crit = items.filter(isPushable);
  const known = new Set(seen ?? []);
  const fresh = crit.filter((i) => !known.has(i.id));
  const messages: Message[] =
    fresh.length === 0 ? []
      : fresh.length <= LAB_MAX_SINGLE ? fresh.map((i) => ({ title: `🧪 ${i.title}`, body: i.body, key: '', tag: `lab:${i.id}` }))
        : [{ title: '🧪 Laboratory VdM: потрібна увага', body: `Нових сповіщень: ${fresh.length} (склад, настоювання, зв'язки)`, key: '', tag: 'lab-summary' }];
  return { messages, seenNext: crit.map((i) => i.id) };
}

/** Скільки таймерів може йти одночасно (запобіжник від сміття). */
export const MAX_TIMERS = 20;

/** Додає або оновлює таймер за ключем; старі витісняються понад MAX_TIMERS. */
export const upsertTimer = (list: readonly TimerState[], t: TimerState): TimerState[] =>
  [...list.filter((x) => x.key !== t.key), t].slice(-MAX_TIMERS);

/** Прибирає таймер за ключем; без ключа — усі. */
export const removeTimer = (list: readonly TimerState[], key?: string): TimerState[] => (key ? list.filter((x) => x.key !== key) : []);

/** Сигнали всіх таймерів одразу: повідомлення й оновлені лічильники (за ключем). */
export function timersTick(list: readonly TimerState[], now: number): { messages: Message[]; updates: Record<string, TimerState> } {
  const messages: Message[] = [];
  const updates: Record<string, TimerState> = {};
  for (const t of list) {
    const a = timerAlarm(t, now);
    if (a) { messages.push(a.message); updates[t.key] = a.next; }
  }
  return { messages, updates };
}

/** SHA-256 у hex (для перевірки пошти й секрету без зберігання їх у відкритому вигляді). */
export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Перевіряє розклад від застосунку; некоректний → null. */
export function validEntries(raw: unknown): Entry[] | null {
  if (!Array.isArray(raw) || raw.length > 1000) return null;
  const ok = raw.every((e) => e && typeof e.id === 'string' && Number.isFinite(e.at) && typeof e.title === 'string' && typeof e.body === 'string' && typeof e.key === 'string' && typeof e.tag === 'string' && (e.to === undefined || e.to === 'phone'));
  return ok ? (raw as Entry[]) : null;
}

/** Коридор сповіщень: дозволено лише в [start, end) за місцевим часом пристрою, поза ним — тихий режим. */
export interface NotifyWindow { start: string; end: string }
/** Коридор за замовчуванням: 08:00–23:30. */
export const DEFAULT_WINDOW: NotifyWindow = { start: '08:00', end: '23:30' };
/** Пояс за замовчуванням для підписок, що ще не повідомили свій. */
export const DEFAULT_TZ = 'Europe/Madrid';
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMin = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Коректний коридор: HH:MM, початок раніше за кінець; інакше null. */
export function validWindow(raw: unknown): NotifyWindow | null {
  const r = raw as Partial<NotifyWindow> | null;
  return r && typeof r.start === 'string' && typeof r.end === 'string' && TIME_RE.test(r.start) && TIME_RE.test(r.end) && toMin(r.start) < toMin(r.end) ? { start: r.start, end: r.end } : null;
}

/** Чи момент `ms` поза коридором у поясі `tz` (тихий режим). */
export function isQuiet(ms: number, tz: string = DEFAULT_TZ, win: NotifyWindow = DEFAULT_WINDOW): boolean {
  let min: number;
  try {
    const p = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).formatToParts(new Date(ms));
    min = Number(p.find((x) => x.type === 'hour')?.value) * 60 + Number(p.find((x) => x.type === 'minute')?.value);
  } catch { return isQuiet(ms, DEFAULT_TZ, win); }
  return min < toMin(win.start) || min >= toMin(win.end);
}
