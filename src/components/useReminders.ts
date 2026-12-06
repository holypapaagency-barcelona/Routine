import { useEffect, useRef, useState } from 'react';
import { nowTime, timeToMin, today } from '../lib/date';
import { systemNotify } from '../lib/notify';
import { dueReminders, reminderId } from '../lib/reminders';
import { occurrencesOn } from '../lib/schedule';
import { useStore } from '../store';

export interface Toast { id: string; title: string; body: string }
const FIRED_KEY = 'routine.fired.v1';

function loadFired(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(FIRED_KEY) ?? '{}') as { day?: string; ids?: string[] };
    return raw.day === today() ? new Set(raw.ids) : new Set();
  } catch { return new Set(); }
}

/** Checks every 15s (and on tab focus) for due reminders; works off the local clock, so time-zone/DST changes are handled. */
export function useReminders() {
  const { data } = useStore();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const fired = useRef<Set<string>>(loadFired());
  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    const tick = () => {
      const d = dataRef.current;
      if (!d.settings.notificationsEnabled) return;
      const day = today();
      const due = dueReminders(occurrencesOn(d.items, d.overrides, day).occurrences, timeToMin(nowTime()), fired.current);
      if (!due.length) return;
      for (const o of due) {
        fired.current.add(reminderId(o));
        const title = o.item.title;
        const body = `${o.time}${o.durationMin ? ` · ${o.durationMin} хв` : ''}`;
        setToasts((p) => [...p, { id: reminderId(o), title, body }]);
        void systemNotify(title, body, reminderId(o));
      }
      try { localStorage.setItem(FIRED_KEY, JSON.stringify({ day, ids: [...fired.current] })); } catch { /* ignore */ }
    };
    tick();
    const iv = setInterval(tick, 15_000);
    const onVis = () => { if (document.visibilityState === 'visible') { if (loadFiredDayChanged()) fired.current = new Set(); tick(); } };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onVis); };
  }, []);

  return { toasts, dismiss: (id: string) => setToasts((p) => p.filter((t) => t.id !== id)) };
}

function loadFiredDayChanged() {
  try {
    const raw = JSON.parse(localStorage.getItem(FIRED_KEY) ?? '{}') as { day?: string };
    return raw.day !== undefined && raw.day !== today();
  } catch { return false; }
}
