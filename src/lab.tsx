import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { pushNotice } from './lib/notice';

const CFG_KEY = 'routine.lab.v1';
const SEEN_KEY = 'routine.lab.seen';
const POLL_MS = 60_000;

export interface LabItem { id: string; level: 'critical' | 'warning'; title: string; body: string }
export type LabGroup = 'stock' | 'batches';
/** Склад — залишки (`stock:*`); Заміси — настоювання, зв'язки міксів і все інше (`infusion:*`, `integrity:*`, …). */
export const groupOf = (i: LabItem): LabGroup => (i.id.startsWith('stock:') ? 'stock' : 'batches');

export type LabStatus = 'idle' | 'loading' | 'offline' | 'error';
interface Cfg { notifierUrl: string; appUrl: string }
const DEFAULTS: Cfg = { notifierUrl: 'http://127.0.0.1:8502', appUrl: 'http://127.0.0.1:8501' };

interface Api {
  items: LabItem[];
  status: LabStatus;
  message?: string;
  lastOk?: number;
  cfg: Cfg;
  /** number of critical notifications (tab badge) */
  critical: number;
  setCfg(c: Cfg): void;
  refresh(): void;
}

const loadCfg = (): Cfg => {
  try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(CFG_KEY) ?? '{}') as Partial<Cfg>) }; } catch { return DEFAULTS; }
};
const loadSeen = (): Set<string> => {
  try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[]); } catch { return new Set(); }
};

/** Notifications not seen in the previous poll; `seenNext` is the full current id set (so a resolved-then-returning alert fires again). */
export function pickNew(items: LabItem[], seen: ReadonlySet<string>): { fresh: LabItem[]; seenNext: Set<string> } {
  return { fresh: items.filter((i) => !seen.has(i.id)), seenNext: new Set(items.map((i) => i.id)) };
}

const Ctx = createContext<Api | null>(null);

export function LabProvider({ children }: { children: ReactNode }) {
  const [cfg, setCfgState] = useState<Cfg>(loadCfg);
  const [items, setItems] = useState<LabItem[]>([]);
  const [status, setStatus] = useState<LabStatus>('loading');
  const [message, setMessage] = useState<string>();
  const [lastOk, setLastOk] = useState<number>();
  const seen = useRef<Set<string>>(loadSeen());
  const cfgRef = useRef(cfg); cfgRef.current = cfg;
  const inflight = useRef(false);

  const refresh = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    try {
      const res = await fetch(`${cfgRef.current.notifierUrl.replace(/\/$/, '')}/notifications`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`Сервер сповіщень відповів ${res.status}`);
      const j = (await res.json()) as { items?: LabItem[] };
      const list = Array.isArray(j.items) ? j.items : [];
      setItems(list);
      setStatus('idle'); setMessage(undefined); setLastOk(Date.now());

      const { fresh, seenNext } = pickNew(list, seen.current);
      seen.current = seenNext;
      try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seenNext])); } catch { /* ignore */ }
      const crit = fresh.filter((i) => i.level === 'critical');
      if (crit.length > 0 && crit.length <= 3) for (const i of crit) pushNotice({ title: `🧪 ${i.title}`, body: i.body });
      else if (crit.length > 3) pushNotice({ title: '🧪 Лабораторія: потрібна увага', body: `Нових критичних сповіщень: ${crit.length} (склад, настоювання, зв'язки)` });
    } catch (e) {
      // Not running / blocked (other device, Safari, browser denied local-network access).
      setStatus(e instanceof TypeError ? 'offline' : 'error');
      setMessage(e instanceof TypeError ? 'Сервер сповіщень недоступний (працює лише на комп’ютері з KupazhLab)' : (e as Error).message);
    } finally { inflight.current = false; }
  }, []);

  useEffect(() => {
    const kick = () => { if (document.visibilityState === 'visible') void refresh(); };
    kick();
    const iv = setInterval(kick, POLL_MS);
    document.addEventListener('visibilitychange', kick);
    window.addEventListener('online', kick);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', kick); window.removeEventListener('online', kick); };
  }, [refresh, cfg.notifierUrl]);

  const api = useMemo<Api>(() => ({
    items, status, message, lastOk, cfg,
    critical: items.filter((i) => i.level === 'critical').length,
    setCfg: (c) => { setCfgState(c); try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch { /* ignore */ } },
    refresh: () => void refresh(),
  }), [items, status, message, lastOk, cfg, refresh]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useLab(): Api {
  const v = useContext(Ctx);
  if (!v) throw new Error('useLab outside LabProvider');
  return v;
}
