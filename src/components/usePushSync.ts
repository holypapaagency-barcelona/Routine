import { useEffect, useRef, useState } from 'react';
import { today } from '../lib/date';
import { PUSH_HORIZON_DAYS, buildPushSchedule, fetchPicksPrefs, fetchWindow, loadPicksPrefs, publishSchedule, pushEnabled, registerSubscription } from '../lib/push';
import { useStore } from '../store';

/** Тримає розклад нагадувань у Worker у відповідності з даними (з затримкою; без змін — нічого не надсилає). */
export function usePushSync() {
  const { data } = useStore();
  const last = useRef('');
  const registered = useRef(false);
  const [picks, setPicks] = useState(loadPicksPrefs);

  // Спільні налаштування (нагадування рутин, коридор сповіщень) підтягуємо з Worker на старті й реагуємо на зміну в «Ще».
  // Коридор потрібен тут, бо за ним додаток сам вирішує, чи показувати сповіщення й сигналити (lib/quiet.ts).
  useEffect(() => {
    const reload = () => setPicks(loadPicksPrefs());
    window.addEventListener('routine-picks-prefs', reload);
    void fetchWindow();
    if (pushEnabled()) void fetchPicksPrefs().then((p) => p && setPicks(p));
    return () => window.removeEventListener('routine-picks-prefs', reload);
  }, []);

  useEffect(() => {
    if (!pushEnabled()) return;
    const t = setTimeout(() => {
      void (async () => {
        try {
          if (!registered.current) { await registerSubscription(); registered.current = true; }
          const entries = buildPushSchedule(data.items, data.overrides, today(), PUSH_HORIZON_DAYS, Date.now(), picks);
          const sig = JSON.stringify(entries);
          if (sig === last.current) return;
          await publishSchedule(entries);
          last.current = sig;
        } catch { /* ще немає токена Google або офлайн: повтор на наступній зміні */ }
      })();
    }, 3000);
    return () => clearTimeout(t);
  }, [data.items, data.overrides, picks]);
}
