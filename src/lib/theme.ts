export type Theme = 'light' | 'dark';

/** Той самий ключ читає inline-скрипт в index.html (щоб не було спалаху світлої теми). */
export const THEME_KEY = 'routine.theme';
/** Колір системної панелі браузера для кожної теми. */
export const THEME_COLOR: Record<Theme, string> = { light: '#4f46e5', dark: '#0f172a' };

export const parseTheme = (raw: string | null): Theme => (raw === 'dark' ? 'dark' : 'light');

export function loadTheme(): Theme {
  try { return parseTheme(localStorage.getItem(THEME_KEY)); } catch { return 'light'; }
}

/** Ставить тему на сторінку: клас `dark` і колір системної панелі. */
export function applyTheme(theme: Theme, doc: Document = document): void {
  doc.documentElement.classList.toggle('dark', theme === 'dark');
  doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
}

/** Застосовує й запамʼятовує тему; без доступу до сховища тема діє до перезавантаження. */
export function setTheme(theme: Theme): void {
  applyTheme(theme);
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
}
