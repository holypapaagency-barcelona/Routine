import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AUTO_SYNC_MS } from './lib/autosync';
import { BIRTHDAYS_ID, isWritable, listCalendars, purgeCalendar, syncCalendar, type CalInfo, type CalResult } from './lib/calendar';
import { addDays, today } from './lib/date';
import { DriveError, getToken } from './lib/drive';
import { savedClientId } from './lib/gate';
import { useStore } from './store';

const KEY = 'routine.cal.v1';
export type CalStatus = 'off' | 'idle' | 'syncing' | 'needs-auth' | 'offline' | 'error';
interface Cfg { enabled: boolean; days: number; lastSync?: number; /** extra calendars to read (besides primary) */ calendars: string[]; known: CalInfo[] }

interface CalApi {
  status: CalStatus; message?: string; cfg: Cfg; last?: CalResult;
  enable(): void;
  toggleCalendar(id: string): void;
  refreshCalendars(): void;
  disable(purge: boolean): Promise<void>;
  setDays(n: number): void;
  syncNow(): void;
}

const load = (): Cfg => {
  try { const c = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Cfg> | null; if (c) return { enabled: !!c.enabled, days: c.days === 14 || c.days === 60 ? c.days : 30, lastSync: c.lastSync, calendars: Array.isArray(c.calendars) ? c.calendars : [], known: Array.isArray(c.known) ? c.known : [] }; } catch { /* ignore */ }
  return { enabled: false, days: 30, calendars: [], known: [] };
};

const Ctx = createContext<CalApi | null>(null);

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
      // Keep the list of calendars fresh on every run, so newly created calendars show up in the picker.
      // The very first listing also selects Birthdays by default; later the user's choice is respected.
      const first = c.known.length === 0;
      const known = await listCalendars(cid);
      const calendars = first && cfgRef.current.calendars.length === 0 ? known.filter((k) => k.id === BIRTHDAYS_ID).map((k) => k.id) : cfgRef.current.calendars;
      save({ known, calendars });
      const extra = cfgRef.current.calendars.map((id) => ({ id, writable: isWritable(cfgRef.current.known.find((k) => k.id === id)?.role) }));
      const d = dataRef.current;
      const { result, actions } = await syncCalendar(cid, d.items, d.overrides, d.deleted, from, addDays(from, c.days), extra);
      if (result.warn) setMessage(result.warn);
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
      const err = e instanceof DriveError ? e : new DriveError(e instanceof Error ? e.message : 'Помилка календаря', 'api');
      setMessage(err.message);
      setStatus(err.kind === 'auth' ? 'needs-auth' : err.kind === 'offline' ? 'offline' : 'error');
    } finally {
      running.current = false;
      if (queued.current) { queued.current = false; void run(); }
    }
  }, [save, move, patch, setOccStatus, upsertItem, deleteItem]);

  useEffect(() => {
    if (!cfg.enabled) return;
    const t = setTimeout(() => void run(), 4000);
    return () => clearTimeout(t);
  }, [data.items, data.overrides, cfg.enabled, cfg.days, cfg.calendars, run]);

  useEffect(() => {
    if (!cfg.enabled) return;
    const kick = () => { if (document.visibilityState === 'visible') void run(); };
    document.addEventListener('visibilitychange', kick);
    window.addEventListener('online', kick);
    const iv = setInterval(kick, AUTO_SYNC_MS);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', kick); window.removeEventListener('online', kick); };
  }, [cfg.enabled, run]);

  // Stable identity: the settings screen calls this from an effect.
  const refreshCalendars = useCallback(() => {
    const cid = savedClientId();
    if (!cid) return;
    void (async () => {
      try { await getToken(cid, false); save({ known: await listCalendars(cid) }); setMessage(undefined); }
      catch (e) { setMessage(e instanceof Error ? e.message : 'Не вдалося отримати список календарів'); }
    })();
  }, [save]);

  const api = useMemo<CalApi>(() => ({
    status: cfg.enabled ? status : 'off', message, cfg, last,
    enable: () => { save({ enabled: true }); setStatus('idle'); void run(true); },
    toggleCalendar: (id) => { const cur = cfgRef.current.calendars; save({ calendars: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] }); },
    refreshCalendars,
    disable: async (purge) => {
      const cid = savedClientId();
      save({ enabled: false, lastSync: undefined, known: [] }); setStatus('off'); setMessage(undefined);
      if (purge && cid) {
        try { await getToken(cid, false); await purgeCalendar(cid); }
        catch (e) { setMessage(e instanceof Error ? `Події не вдалося видалити: ${e.message}` : 'Події не вдалося видалити'); }
      }
    },
    setDays: (n) => save({ days: n }),
    syncNow: () => void run(statusRef.current === 'needs-auth'),
  }), [cfg, status, message, last, run, save, refreshCalendars]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useCalendar(): CalApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCalendar outside CalendarProvider');
  return v;
}
