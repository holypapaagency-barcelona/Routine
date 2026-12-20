import { useEffect, useRef, useState } from 'react';
import type { Occurrence } from '../types';
import { addDays, fmtDay, nowTime, timeToMin, today } from '../lib/date';
import { NOTICE_EVENT, type Notice } from '../lib/notice';
import { systemNotify } from '../lib/notify';
import { dueReminders, loadLead, overdueId, overdueTasks, reminderId, reminderText } from '../lib/reminders';
import { occurrencesInRange, occurrencesOn } from '../lib/schedule';
import { useStore } from '../store';

/** Плашка-повідомлення вгорі екрана. */
export interface Toast { id: string; title: string; body: string }
const FIRED_KEY = 'routine.fired.v1';

/** Які нагадування вже показано сьогодні (переживає перезавантаження; з новим днем список порожній). */
function loadFired(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(FIRED_KEY) ?? '{}') as { day?: string; ids?: string[] };
    return raw.day === today() ? new Set(raw.ids) : new Set();
  } catch { return new Set(); }
}

/** Перевіряє нагадування кожні 15 с і при поверненні на вкладку; рахує за місцевим годинником, тож зміна поясу й літній час не ламають розклад. */
export function useReminders() {
  const { data } = useStore();
  const [toasts, setToasts] = useState<Toast[]>([]);
  /** Нагадування, що чекають рішення у вікні «Почати / Завершити». */
  const [prompts, setPrompts] = useState<Occurrence[]>([]);
  const fired = useRef<Set<string>>(loadFired());
  const firedDay = useRef(today());
  const dataRef = useRef(data);
  dataRef.current = data;

  // Повідомлення з інших модулів (нові картки Trello, Laboratory, Val del Mar).
  useEffect(() => {
    const on = (e: Event) => {
      const n = (e as CustomEvent<Notice>).detail;
      const id = `notice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((p) => [...p, { id, title: n.title, body: n.body }]);
      void systemNotify(n.title, n.body, id);
    };
    window.addEventListener(NOTICE_EVENT, on);
    return () => window.removeEventListener(NOTICE_EVENT, on);
  }, []);

  useEffect(() => {
    const tick = () => {
      const d = dataRef.current;
      if (!d.settings.notificationsEnabled) return;
      const day = today();
      if (day !== firedDay.current) { fired.current = new Set(); firedDay.current = day; } // новий день — нові нагадування
      const nowMin = timeToMin(nowTime());
      const due = dueReminders(occurrencesOn(d.items, d.overrides, day).occurrences, nowMin, fired.current, loadLead());
      const past = occurrencesInRange(d.items, d.overrides, addDays(day, -30), day).occurrences;
      const overdue = overdueTasks(past, day, nowMin, fired.current);
      if (!due.length && !overdue.length) return;
      const raise = (id: string, title: string, body: string) => {
        fired.current.add(id);
        setToasts((p) => [...p, { id, title, body }]);
        void systemNotify(title, body, id);
      };
      // Нагадування про справу відкриває вікно «Почати / Завершити»; кнопки в системному сповіщенні — те саме.
      for (const o of due) {
        const { title, body } = reminderText(o);
        fired.current.add(reminderId(o));
        setPrompts((p) => (p.some((x) => x.key === o.key) ? p : [...p, o]));
        void systemNotify(title, body, reminderId(o), { key: o.key, actions: [{ action: 'start', title: 'Почати' }, { action: 'finish', title: 'Завершити' }] });
      }
      for (const o of overdue) raise(overdueId(o, day), `⏰ Прострочено: ${o.item.title}`, `Trello · було ${fmtDay(o.date)}${o.time ? ` ${o.time}` : ''}`);
      try { localStorage.setItem(FIRED_KEY, JSON.stringify({ day, ids: [...fired.current] })); } catch { /* ignore */ }
    };
    tick();
    const iv = setInterval(tick, 15_000);
    const onVis = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onVis); };
  }, []);

  return {
    toasts,
    dismiss: (id: string) => setToasts((p) => p.filter((t) => t.id !== id)),
    prompts,
    closePrompt: (key: string) => setPrompts((p) => p.filter((x) => x.key !== key)),
    openPrompt: (o: Occurrence) => setPrompts((p) => (p.some((x) => x.key === o.key) ? p : [...p, o])),
  };
}
