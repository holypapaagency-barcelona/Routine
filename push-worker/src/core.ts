/** Чиста логіка розкладу push (без Cloudflare-типів — тестується у Vitest). */
export interface Entry { id: string; at: number; title: string; body: string; key: string; tag: string }
export interface TimerState { key: string; title: string; endAt: number; /** скільки сигналів уже надіслано */ n: number }
export interface Message { title: string; body: string; key: string; tag: string; ring?: boolean }

/** Запізнілі більш ніж на стільки push не надсилаємо. */
export const LATE_MS = 10 * 60_000;
export const ALARM_EVERY_MS = 5 * 60_000;
const SENT_TTL_MS = 2 * 24 * 3600_000;

export const dueEntries = (schedule: Entry[], sent: Record<string, number>, now: number): Entry[] =>
  schedule.filter((e) => e.at <= now && now - e.at <= LATE_MS && !sent[e.id]);

export const pruneSent = (sent: Record<string, number>, now: number): Record<string, number> =>
  Object.fromEntries(Object.entries(sent).filter(([, t]) => now - t < SENT_TTL_MS));

export const toMessage = (e: Entry): Message => ({ title: e.title, body: e.body, key: e.key, tag: e.tag });

/** Сигнал таймера: один на момент завершення, далі кожні 5 хв, поки таймер не скасовано. Пропущені сигнали зливаються в один. */
export function timerAlarm(t: TimerState | null, now: number): { message: Message; next: TimerState } | null {
  if (!t) return null;
  const due = now < t.endAt ? 0 : Math.floor((now - t.endAt) / ALARM_EVERY_MS) + 1;
  if (due <= t.n) return null;
  return {
    message: { title: `⏰ Час вийшов: ${t.title}`, body: due === 1 ? 'Натисніть, щоб завершити.' : `Сигнал кожні 5 хв, поки не завершите (+${(due - 1) * 5} хв).`, key: t.key, tag: 'timer-alarm', ring: true },
    next: { ...t, n: due },
  };
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function validEntries(raw: unknown): Entry[] | null {
  if (!Array.isArray(raw) || raw.length > 1000) return null;
  const ok = raw.every((e) => e && typeof e.id === 'string' && Number.isFinite(e.at) && typeof e.title === 'string' && typeof e.body === 'string' && typeof e.key === 'string' && typeof e.tag === 'string');
  return ok ? (raw as Entry[]) : null;
}
