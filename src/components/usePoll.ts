import { useEffect, useRef } from 'react';

/**
 * Періодичне оновлення, поки додаток на екрані: кожні `ms`, при поверненні на вкладку й після відновлення мережі.
 * У фоні не опитує (економить батарею й ліміти API). `immediate` — запустити й одразу при підключенні.
 */
export function usePoll(fn: () => void, ms: number, enabled = true, immediate = true): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!enabled) return;
    const kick = () => { if (document.visibilityState === 'visible') ref.current(); };
    if (immediate) kick();
    const iv = setInterval(kick, ms);
    document.addEventListener('visibilitychange', kick);
    window.addEventListener('online', kick);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', kick); window.removeEventListener('online', kick); };
  }, [ms, enabled, immediate]);
}
