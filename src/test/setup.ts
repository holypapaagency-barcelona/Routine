import { afterEach, vi } from 'vitest';

// Тести ніколи не ходять у мережу: будь-який fetch, якого тест явно не підмінив, — помилка мережі.
vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('network disabled in tests'))));

// DOM-тести (happy-dom): прибрати відрендерене й сховище між тестами.
if (typeof document !== 'undefined') {
  const { cleanup } = await import('@testing-library/react');
  afterEach(() => { cleanup(); localStorage.clear(); });
}
