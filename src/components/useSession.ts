import { useCallback, useEffect, useRef, useState } from 'react';
import type { Occurrence } from '../types';
import { findOcc } from '../lib/schedule';
import { ringAlarm, unlockAudio } from '../lib/alarm';
import { systemNotify } from '../lib/notify';
import { clearTimer, publishTimer } from '../lib/push';
import { alarmsDue, elapsedSec, loadTimer, saveTimer, startTimer, type TimerState } from '../lib/timer';
import { useStore } from '../store';

/** The one running task timer: start, ring every 5 min after the planned time, finish → time is saved. */
export function useSession(onPrompt: (o: Occurrence) => void) {
  const { data, finish } = useStore();
  const [timer, setTimer] = useState<TimerState | null>(loadTimer);
  const [now, setNow] = useState(Date.now());
  const timerRef = useRef(timer);
  timerRef.current = timer;
  const dataRef = useRef(data);
  dataRef.current = data;

  const update = (t: TimerState | null) => { timerRef.current = t; saveTimer(t); setTimer(t); };

  const stop = useCallback(() => {
    const t = timerRef.current;
    if (!t) return;
    finish(t.key, elapsedSec(t, Date.now()));
    update(null);
    void clearTimer();
  }, [finish]);

  const start = useCallback((o: Occurrence) => {
    unlockAudio();
    const cur = timerRef.current;
    if (cur && cur.key !== o.key) finish(cur.key, elapsedSec(cur, Date.now())); // a new task closes the previous one
    if (cur?.key === o.key) return;
    const t = startTimer(o.key, o.item.title, o.durationMin, Date.now());
    update(t);
    if (o.durationMin > 0) void publishTimer(t.key, t.title, t.startedAt + o.durationMin * 60_000);
    else void clearTimer();
  }, [finish]);

  /** «Завершити» for a task: the running timer if it is this task, otherwise just mark it done. */
  const complete = useCallback((key: string) => {
    if (timerRef.current?.key === key) stop(); else finish(key, 0);
  }, [stop, finish]);

  // Tick + alarms (wall-clock based, so catching up after the tab slept rings once, not N times).
  useEffect(() => {
    if (!timer) return;
    const tick = () => {
      const t = timerRef.current;
      if (!t) return;
      const n = Date.now();
      setNow(n);
      const due = alarmsDue(t, n);
      if (due > t.alarms) {
        update({ ...t, alarms: due });
        ringAlarm();
        void systemNotify(`⏰ Час вийшов: ${t.title}`, due === 1 ? 'Заплановано завершено. Натисніть «Завершити».' : `Сигнал кожні 5 хв, поки не завершите (+${(due - 1) * 5} хв).`, 'timer-alarm', { key: t.key, ring: true, actions: [{ action: 'finish', title: 'Завершити' }] });
      }
    };
    tick();
    const iv = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', tick); };
  }, [timer?.key, timer?.startedAt]);

  // Keep the screen awake while timing so the signal can sound on a phone.
  useEffect(() => {
    if (!timer) return;
    let lock: WakeLockSentinel | undefined;
    const acquire = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => undefined); };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => { document.removeEventListener('visibilitychange', acquire); void lock?.release().catch(() => undefined); };
  }, [timer?.key]);

  // Taps on notification buttons (running app: message; closed app: ?act=&key= in the URL).
  useEffect(() => {
    const handle = (action: string, key: string) => {
      const occ = findOcc(dataRef.current.items, dataRef.current.overrides, key);
      if (action === 'start' && occ) start(occ);
      else if (action === 'finish') complete(key);
      else if (occ) onPrompt(occ);
    };
    const onMsg = (e: MessageEvent) => {
      const m = e.data as { type?: string; action?: string; key?: string } | null;
      if (m?.type === 'routine-action' && m.key) handle(m.action ?? 'open', m.key);
    };
    navigator.serviceWorker?.addEventListener('message', onMsg);
    const q = new URLSearchParams(location.search);
    if (q.get('act') && q.get('key')) {
      handle(q.get('act')!, q.get('key')!);
      history.replaceState(null, '', location.pathname);
    }
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg);
  }, [start, complete, onPrompt]);

  return { timer, now, start, stop, complete };
}
