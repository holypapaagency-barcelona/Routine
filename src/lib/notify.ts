import { isQuiet } from './quiet';
const ICON = `${import.meta.env.BASE_URL}pwa-192.png`;
export type Perm = 'granted' | 'denied' | 'default' | 'unsupported';

export const permission = (): Perm => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

export async function requestPermission(): Promise<Perm> {
  if (typeof Notification === 'undefined') return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/** System notification when allowed; prefers the service worker (required on Android). Returns true if shown. */
export interface NotifyExtra { key?: string; actions?: { action: string; title: string }[]; ring?: boolean }

export async function systemNotify(title: string, body: string, tag: string, extra: NotifyExtra = {}): Promise<boolean> {
  if (permission() !== 'granted' || isQuiet(Date.now())) return false; // тихий режим 23:30–08:00
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
    const opts = { body, tag, icon: ICON, badge: ICON, data: { key: extra.key }, ...(extra.ring ? { renotify: true, requireInteraction: true, vibrate: [400, 150, 400, 150, 400] } : {}) };
    if (reg) await reg.showNotification(title, { ...opts, ...(extra.actions ? { actions: extra.actions } : {}) } as NotificationOptions);
    else new Notification(title, { body, tag, icon: ICON });
    return true;
  } catch {
    return false;
  }
}
