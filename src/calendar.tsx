import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AUTO_SYNC_MS } from './lib/autosync';
import { purgeCalendar, syncCalendar, type CalResult } from './lib/calendar';
import { addDays, today } from './lib/date';
import { failure, getToken, type SyncStatus } from './lib/drive';
import { usePoll } from './components/usePoll';
import { savedClientId } from './lib/gate';
import { useStore } from './store';

const KEY = 'routine.cal.v1';
export type CalStatus = SyncStatus;
interface Cfg { enabled: boolean; days: number; lastSync?: number }

interface CalApi {
  status: CalStatus; message?: string; cfg: Cfg; last?: CalResult;
  enable(): void;
  disable(purge: boolean): Promise<void>;
  setDays(n: number): void;
  syncNow(): void;
}

const load = (): Cfg => {
  try { const c = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Cfg> | null; if (c) return { enabled: !!c.enabled, days: c.days === 14 || c.days === 60 ? c.days : 30, lastSync: c.lastSync }; } catch { /* ignore */ }
  return { enabled: false, days: 30 };
};

const Ctx = createContext<CalApi | null>(null);

/** Синхронізація з основним Google Календарем: автоматично (після змін і кожні 5 хв) і вручну. */
export function CalendarProvider({ children }: { children: ReactNode }) {
  const { data, move, patch, setStatus: setOccStatus, upsertItem, deleteItem } = useStore();
  const [cfg, setCfg] = useState<Cfg>(load);
  const [status, setStatus] = useState<CalStatus>(cfg.enabled ? 'idle' : 'off');
  const [message, setMessage] = useState<string>();
  const [last, setLast] = useState<CalResult>();
  const dataRef = useRef(data); dataRef.current = data;
  const cfgRef = useRef(cfg); cfgRef.current = cfg;
  const statusRef = useRef(status); statusRef.current = status;
  const running = useRef(false);
  const queued = useRef(false);

  const save = useCallback((patch: Partial<Cfg>) => {
    const n = { ...cfgRef.current, ...patch };
    cfgRef.current = n; setCfg(n);
    try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* ignore */ }
  }, []);

  const run = useCallback(async (interactive = false) => {
    const c = cfgRef.current;
    const cid = savedClientId();
    if (!c.enabled || !cid) return;
    if (!interactive && statusRef.current === 'needs-auth') return;
    if (running.current) { queued.current = true; return; }
    running.current = true; setStatus('syncing'); setMessage(undefined);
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
    } finally {
      running.current = false;
      if (queued.current) { queued.current = false; void run(); }
    }
  }, [save, move, patch, setOccStatus, upsertItem, deleteItem]);

  useEffect(() => {
    if (!cfg.enabled) return;
    const t = setTimeout(() => void run(), 4000);
    return () => clearTimeout(t);
  }, [data.items, data.overrides, cfg.enabled, cfg.days, run]);

  // Перший запуск робить ефект вище (через 4 с), тож тут без негайного виклику.
  usePoll(() => void run(), AUTO_SYNC_MS, cfg.enabled, false);

  const api = useMemo<CalApi>(() => ({
    status: cfg.enabled ? status : 'off', message, cfg, last,
    enable: () => { save({ enabled: true }); setStatus('idle'); void run(true); },
    disable: async (purge) => {
      const cid = savedClientId();
      save({ enabled: false, lastSync: undefined }); setStatus('off'); setMessage(undefined);
      if (purge && cid) {
        try { await getToken(cid, false); await purgeCalendar(cid); }
        catch (e) { setMessage(e instanceof Error ? `Події не вдалося видалити: ${e.message}` : 'Події не вдалося видалити'); }
      }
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
