import { isQuiet } from './quiet';
const ICON = `${import.meta.env.BASE_URL}pwa-192.png`;
/** Дозвіл на сповіщення; 'unsupported' — браузер їх не вміє. */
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

/** Додаткові поля системного сповіщення: ключ справи, кнопки, «дзвінок» (вібрація, не зникає саме). */
export interface NotifyExtra { key?: string; actions?: { action: string; title: string }[]; ring?: boolean }

/** Системне сповіщення, якщо дозволено й зараз не тихий режим; через service worker (на Android інакше не можна). true — показано. */
export async function systemNotify(title: string, body: string, tag: string, extra: NotifyExtra = {}): Promise<boolean> {
  if (permission() !== 'granted' || isQuiet(Date.now())) return false; // поза коридором сповіщень — тихо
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
