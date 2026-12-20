import { useCallback, useEffect, useRef, useState } from 'react';
import type { Occurrence } from '../types';
import { findOcc } from '../lib/schedule';
import { PICKS_KEY } from '../lib/reminders';
import { ringAlarm, unlockAudio } from '../lib/alarm';
import { systemNotify } from '../lib/notify';
import { clearTimer, fetchTimers, publishTimer, remoteTimerOn } from '../lib/push';
import { alarmsDue, elapsedSec, fromRemote, loadTimers, saveTimers, startTimer, withTimer, withoutTimer, type TimerState } from '../lib/timer';
import { useStore } from '../store';

/** Запущені таймери справ (можна кілька одночасно): сигнал кожні 5 хв після запланованого часу, «Завершити» зберігає витрачений час. */
export function useSession(onPrompt: (o: Occurrence) => void, onPicks: () => void) {
  const { data, finish } = useStore();
  const [timers, setTimers] = useState<TimerState[]>(loadTimers);
  const [now, setNow] = useState(Date.now());
  const timersRef = useRef(timers);
  timersRef.current = timers;
  const dataRef = useRef(data);
  dataRef.current = data;

  const update = (list: TimerState[]) => { timersRef.current = list; saveTimers(list); setTimers(list); };

  /** Публікує таймер у Worker (його бачать і можуть зупинити інші пристрої); успіх → `synced`. */
  const publish = useCallback(async (t: TimerState) => {
    const ok = await publishTimer(t.key, t.title, t.startedAt, t.durationMin > 0 ? t.startedAt + t.durationMin * 60_000 : null);
    const cur = timersRef.current.find((x) => x.key === t.key);
    if (ok && cur && cur.startedAt === t.startedAt && !cur.synced) update(withTimer(timersRef.current, { ...cur, synced: true }));
  }, []);

  /** Зупиняє таймер справи: час записується, таймер зникає тут і в інших пристроїв. */
  const stop = useCallback((key: string) => {
    const t = timersRef.current.find((x) => x.key === key);
    if (!t) return;
    finish(t.key, elapsedSec(t, Date.now()));
    update(withoutTimer(timersRef.current, key));
    void clearTimer(key);
  }, [finish]);

  /** Запускає таймер справи; інші запущені таймери продовжують іти. */
  const start = useCallback((o: Occurrence) => {
    unlockAudio();
    if (timersRef.current.some((x) => x.key === o.key)) return;
    const t = startTimer(o.key, o.item.title, o.durationMin, Date.now());
    update(withTimer(timersRef.current, t));
    void publish(t);
  }, [publish]);

  /** «Завершити» для справи: якщо її таймер іде — зупиняє його, інакше просто позначає виконаною. */
  const complete = useCallback((key: string) => {
    if (timersRef.current.some((x) => x.key === key)) stop(key); else finish(key, 0);
  }, [stop, finish]);

  // Тік і сигнали (за годинником, тож після сну вкладки пролунає один сигнал, а не N). Один інтервал на всі таймери.
  const running = timers.length > 0;
  useEffect(() => {
    if (!running) return;
    const tick = () => {
      const n = Date.now();
      setNow(n);
      let list = timersRef.current;
      for (const t of list) {
        const due = alarmsDue(t, n);
        if (due <= t.alarms) continue;
        list = withTimer(list, { ...t, alarms: due });
        ringAlarm();
        void systemNotify(`⏰ Час вийшов: ${t.title}`, due === 1 ? 'Заплановано завершено. Натисніть «Завершити».' : `Сигнал кожні 5 хв, поки не завершите (+${(due - 1) * 5} хв).`, `timer-alarm:${t.key}`, { key: t.key, ring: true, actions: [{ action: 'finish', title: 'Завершити' }] });
      }
      if (list !== timersRef.current) update(list);
    };
    tick();
    const iv = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', tick); };
  }, [running]);

  // Пульт: звіряємо з Worker. Чужі таймери показуємо тут; зупинені деінде (там час уже записано) тихо знімаємо.
  useEffect(() => {
    if (!remoteTimerOn()) return;
    let stopped = false;
    const sync = async () => {
      if (document.visibilityState !== 'visible') return;
      const remote = await fetchTimers();
      if (stopped || remote === undefined) return;
      let list = timersRef.current;
      for (const r of remote) {
        const cur = list.find((x) => x.key === r.key);
        if (cur && cur.startedAt === r.startedAt) { if (!cur.synced) list = withTimer(list, { ...cur, synced: true }); continue; }
        const adopted = fromRemote(r, Date.now());
        if (adopted) list = withTimer(list, adopted);
      }
      const remoteKeys = new Set(remote.map((r) => r.key));
      for (const cur of list) {
        if (remoteKeys.has(cur.key)) continue;
        if (cur.synced) list = withoutTimer(list, cur.key); // зупинений на іншому пристрої
        else void publish(cur); // запущений офлайн: Worker ще не знає
      }
      if (list !== timersRef.current) update(list);
    };
    void sync();
    const iv = setInterval(() => void sync(), 15_000);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('online', sync);
    return () => { stopped = true; clearInterval(iv); document.removeEventListener('visibilitychange', sync); window.removeEventListener('online', sync); };
  }, [publish]);

  // Поки йде таймер, екран не гасне — щоб сигнал пролунав і на телефоні.
  useEffect(() => {
    if (!running) return;
    let lock: WakeLockSentinel | undefined;
    const acquire = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => undefined); };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => { document.removeEventListener('visibilitychange', acquire); void lock?.release().catch(() => undefined); };
  }, [running]);

  // Дотики по кнопках сповіщень (додаток відкритий — повідомлення від SW; закритий — ?act=&key= в адресі).
  useEffect(() => {
    const handle = (action: string, key: string) => {
      if (key === PICKS_KEY) { onPicks(); return; }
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
  }, [start, complete, onPrompt, onPicks]);

  return { timers, now, start, stop, complete };
}
