/**
 * Безпечний доступ до localStorage. Сховище може бути недоступне (приватний режим Safari, переповнення,
 * заборона браузера) — тоді читання повертає типове значення, а запис мовчки не вдається: налаштування діє до перезапуску.
 */

/** Рядок за ключем або null (немає чи сховище недоступне). */
export function readText(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

/** Записати рядок; null — видалити ключ. false — не вдалося. */
export function writeText(key: string, value: string | null): boolean {
  try {
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
    return true;
  } catch { return false; }
}

/** JSON за ключем; немає, пошкоджено чи сховище недоступне → `fallback`. Перевірку форми робить викликач. */
export function readJson<T>(key: string, fallback: T): T {
  const raw = readText(key);
  if (raw === null) return fallback;
  try { return (JSON.parse(raw) as T) ?? fallback; } catch { return fallback; }
}

/** Записати значення як JSON. false — не вдалося. */
export const writeJson = (key: string, value: unknown): boolean => writeText(key, JSON.stringify(value));
