import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AUTO_SYNC_MS } from './lib/autosync';
import { purgeCalendar, syncCalendar, type CalResult } from './lib/calendar';
import { addDays, today } from './lib/date';
import { failure, getToken, type SyncStatus } from './lib/drive';
import { savedClientId } from './lib/gate';
import { readJson } from './lib/local';
import { serial } from './lib/serial';
import { usePoll } from './components/usePoll';
import { useStoredConfig } from './components/useStoredConfig';
import { useStore } from './store';

const KEY = 'routine.cal.v1';
interface Cfg { enabled: boolean; days: number; lastSync?: number }

interface CalApi {
  status: SyncStatus; message?: string; cfg: Cfg; last?: CalResult;
  enable(): void;
  disable(purge: boolean): Promise<void>;
  setDays(n: number): void;
  syncNow(): void;
}

/** Горизонт синхронізації: 14, 30 (типово) або 60 днів. */
const load = (): Cfg => {
  const c = readJson<Partial<Cfg> | null>(KEY, null);
  return { enabled: !!c?.enabled, days: c?.days === 14 || c?.days === 60 ? c.days : 30, lastSync: c?.lastSync };
};

const Ctx = createContext<CalApi | null>(null);

/** Синхронізація з основним Google Календарем: автоматично (після змін і кожні 5 хв) і вручну. */
export function CalendarProvider({ children }: { children: ReactNode }) {
  const { data, move, patch, setStatus: setOccStatus, upsertItem, deleteItem } = useStore();
  const [cfg, cfgRef, save] = useStoredConfig(KEY, load);
  const [status, setStatus] = useState<SyncStatus>(cfg.enabled ? 'idle' : 'off');
  const [message, setMessage] = useState<string>();
  const [last, setLast] = useState<CalResult>();
  const dataRef = useRef(data); dataRef.current = data;
  const statusRef = useRef(status); statusRef.current = status;

  const run = useMemo(() => serial<boolean>(async (interactive = false) => {
    const c = cfgRef.current;
    const cid = savedClientId();
    if (!c.enabled || !cid || (!interactive && statusRef.current === 'needs-auth')) return;
    setStatus('syncing'); setMessage(undefined);
    try {
      await getToken(cid, interactive);
      const from = today();
      const d = dataRef.current;
      const { result, actions } = await syncCalendar(cid, d.items, d.overrides, d.deleted, from, addDays(from, c.days));
      for (const a of actions) {
        if (a.t === 'move') { move([a.occ], a.date, a.time); if (a.durationMin) patch(a.occ, { durationMin: a.durationMin }); }
        else if (a.t === 'skip') setOccStatus([a.occ], 'skipped');
        else if (a.t === 'importItem') upsertItem(a.item);
        else deleteItem(a.id);
      }
      setLast(result);
      save({ lastSync: Date.now() });
      setStatus('idle');
    } catch (e) {
      const f = failure(e, 'Помилка календаря');
      setMessage(f.message); setStatus(f.status);
    }
  }), [cfgRef, save, move, patch, setOccStatus, upsertItem, deleteItem]);

  // Після змін у даних — синхронізувати з затримкою 4 с (кілька змін поспіль зливаються в один запуск).
  useEffect(() => {
    if (!cfg.enabled) return;
    const t = setTimeout(() => void run(), 4000);
    return () => clearTimeout(t);
  }, [data.items, data.overrides, cfg.enabled, cfg.days, run]);

  // Перший запуск робить ефект вище, тож тут без негайного виклику.
  usePoll(() => void run(), AUTO_SYNC_MS, cfg.enabled, false);

  const api = useMemo<CalApi>(() => ({
    status: cfg.enabled ? status : 'off', message, cfg, last,
    enable: () => { save({ enabled: true }); setStatus('idle'); void run(true); },
    disable: async (purge) => {
      const cid = savedClientId();
      save({ enabled: false, lastSync: undefined }); setStatus('off'); setMessage(undefined);
      if (!purge || !cid) return;
      try { await getToken(cid, false); await purgeCalendar(cid); }
      catch (e) { setMessage(`Події не вдалося видалити: ${e instanceof Error ? e.message : 'помилка'}`); }
    },
    setDays: (n) => save({ days: n }),
    syncNow: () => void run(statusRef.current === 'needs-auth'),
  }), [cfg, status, message, last, run, save]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

/** Стан і дії синхронізації календаря (усередині CalendarProvider). */
export function useCalendar(): CalApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCalendar outside CalendarProvider');
  return v;
}
