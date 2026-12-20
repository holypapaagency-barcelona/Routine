/** Вхід: додаток відкривається лише для акаунта Google, чий хеш пошти в VITE_ALLOWED_EMAIL_SHA256. */
export const ALLOWED_HASH = ((import.meta.env.VITE_ALLOWED_EMAIL_SHA256 as string | undefined) ?? '').trim().toLowerCase();
/** Екран входу ввімкнено, якщо в збірці задано хеш пошти власника. */
export const gateEnabled = ALLOWED_HASH.length === 64;

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const OK_KEY = 'routine.gate.ok';
const SYNC_KEY = 'routine.sync.v1';
/** Довірений пристрій: після входу додаток відкривається без екрана входу стільки часу (подовжується з кожною успішною фоновою перевіркою). */
const TRUST_MS = 90 * 24 * 3600 * 1000;

export const markVerified = () => { try { localStorage.setItem(OK_KEY, String(Date.now())); } catch { /* ignore */ } };
export const clearVerified = () => { try { localStorage.removeItem(OK_KEY); } catch { /* ignore */ } };
/** Чи пристрій ще довірений (вхід був не довше TRUST_MS тому). */
export const recentlyVerified = () => {
  const t = Number(localStorage.getItem(OK_KEY));
  return Number.isFinite(t) && t > 0 && Date.now() - t < TRUST_MS;
};

/** Google OAuth Client ID: збережений на пристрої або зі збірки. */
export const savedClientId = (): string => {
  try { return (JSON.parse(localStorage.getItem(SYNC_KEY) ?? 'null') as { clientId?: string } | null)?.clientId || (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || ''; }
  catch { return (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? ''; }
};

/** Client ID, якщо синхронізацію Drive увімкнено на цьому пристрої; інакше null. */
export const driveClientId = (): string | null => {
  try {
    const c = JSON.parse(localStorage.getItem(SYNC_KEY) ?? 'null') as { enabled?: boolean; clientId?: string } | null;
    return c?.enabled && c.clientId ? c.clientId : null;
  } catch { return null; }
};

/** Після входу та сама сесія Google вмикає синхронізацію Drive на цьому пристрої. */
export const enableSync = (clientId: string) => {
  try {
    const cur = JSON.parse(localStorage.getItem(SYNC_KEY) ?? '{}') as Record<string, unknown>;
    localStorage.setItem(SYNC_KEY, JSON.stringify({ ...cur, clientId, enabled: true }));
  } catch { /* ignore */ }
};
