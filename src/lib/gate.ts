/** Access gate: the app opens only for the Google account whose email hash is in VITE_ALLOWED_EMAIL_SHA256. */
export const ALLOWED_HASH = ((import.meta.env.VITE_ALLOWED_EMAIL_SHA256 as string | undefined) ?? '').trim().toLowerCase();
export const gateEnabled = ALLOWED_HASH.length === 64;

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const OK_KEY = 'routine.gate.ok';
const SYNC_KEY = 'routine.sync.v1';
/** Trusted device: a successful sign-in lets the app open without the login screen for this long (renewed on every successful background check). */
export const TRUST_MS = 90 * 24 * 3600 * 1000;
export const OFFLINE_GRACE_MS = TRUST_MS;

export const markVerified = () => { try { localStorage.setItem(OK_KEY, String(Date.now())); } catch { /* ignore */ } };
export const clearVerified = () => { try { localStorage.removeItem(OK_KEY); } catch { /* ignore */ } };
export const recentlyVerified = () => {
  const t = Number(localStorage.getItem(OK_KEY));
  return Number.isFinite(t) && t > 0 && Date.now() - t < OFFLINE_GRACE_MS;
};

export const savedClientId = (): string => {
  try { return (JSON.parse(localStorage.getItem(SYNC_KEY) ?? 'null') as { clientId?: string } | null)?.clientId || (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || ''; }
  catch { return (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? ''; }
};

/** After a successful sign-in the same Google session powers Drive sync on this device. */
export const enableSync = (clientId: string) => {
  try {
    const cur = JSON.parse(localStorage.getItem(SYNC_KEY) ?? '{}') as Record<string, unknown>;
    localStorage.setItem(SYNC_KEY, JSON.stringify({ ...cur, clientId, enabled: true }));
  } catch { /* ignore */ }
};
