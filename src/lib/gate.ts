import { readJson, readText, writeJson, writeText } from './local';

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

export const markVerified = () => writeText(OK_KEY, String(Date.now()));
export const clearVerified = () => writeText(OK_KEY, null);
/** Чи пристрій ще довірений (вхід був не довше TRUST_MS тому). */
export const recentlyVerified = () => {
  const t = Number(readText(OK_KEY));
  return Number.isFinite(t) && t > 0 && Date.now() - t < TRUST_MS;
};

/** Google OAuth Client ID: збережений на пристрої або зі збірки. */
const ENV_CLIENT = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? '';
/** Налаштування синхронізації Drive на пристрої (ключ спільний із sync.tsx). */
const syncCfg = () => readJson<{ enabled?: boolean; clientId?: string } | null>(SYNC_KEY, null);
export const savedClientId = (): string => syncCfg()?.clientId || ENV_CLIENT;

/** Client ID, якщо синхронізацію Drive увімкнено на цьому пристрої; інакше null. */
export const driveClientId = (): string | null => {
  const c = syncCfg();
  return c?.enabled && c.clientId ? c.clientId : null;
};

/** Після входу та сама сесія Google вмикає синхронізацію Drive на цьому пристрої. */
export const enableSync = (clientId: string) => writeJson(SYNC_KEY, { ...readJson<Record<string, unknown>>(SYNC_KEY, {}), clientId, enabled: true });
