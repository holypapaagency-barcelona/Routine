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
export async function systemNotify(title: string, body: string, tag: string): Promise<boolean> {
  if (permission() !== 'granted') return false;
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
    if (reg) await reg.showNotification(title, { body, tag, icon: ICON, badge: ICON });
    else new Notification(title, { body, tag, icon: ICON });
    return true;
  } catch {
    return false;
  }
}
