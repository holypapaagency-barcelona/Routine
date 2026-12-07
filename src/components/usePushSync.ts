import { useEffect, useRef } from 'react';
import { today } from '../lib/date';
import { PUSH_HORIZON_DAYS, buildPushSchedule, publishSchedule, pushEnabled, registerSubscription } from '../lib/push';
import { useStore } from '../store';

/** Keeps the Worker's reminder schedule in step with the data (debounced; skipped when nothing changed). */
export function usePushSync() {
  const { data } = useStore();
  const last = useRef('');
  const registered = useRef(false);

  useEffect(() => {
    if (!pushEnabled()) return;
    const t = setTimeout(() => {
      void (async () => {
        try {
          if (!registered.current) { await registerSubscription(); registered.current = true; }
          const entries = buildPushSchedule(data.items, data.overrides, today(), PUSH_HORIZON_DAYS, Date.now());
          const sig = JSON.stringify(entries);
          if (sig === last.current) return;
          await publishSchedule(entries);
          last.current = sig;
        } catch { /* no Google token yet / offline: retried on the next change */ }
      })();
    }, 3000);
    return () => clearTimeout(t);
  }, [data.items, data.overrides]);
}
