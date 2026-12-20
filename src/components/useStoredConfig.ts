import { useCallback, useRef, useState, type MutableRefObject } from 'react';
import { writeJson } from '../lib/local';

/**
 * Налаштування інтеграції, що зберігаються в localStorage. `ref` завжди містить актуальне значення
 * (для асинхронних синхронізацій, що не повинні залежати від рендеру); `save` зливає зміни й записує.
 */
export function useStoredConfig<T extends object>(key: string, load: () => T): [T, MutableRefObject<T>, (patch: Partial<T>) => void] {
  const [cfg, setCfg] = useState<T>(load);
  const ref = useRef(cfg);
  ref.current = cfg;
  const save = useCallback((patch: Partial<T>) => {
    const next = { ...ref.current, ...patch };
    ref.current = next;
    setCfg(next);
    writeJson(key, next);
  }, [key]);
  return [cfg, ref, save];
}
