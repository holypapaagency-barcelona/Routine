import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { pushNotice } from './lib/notice';
import { downloadJson, findFile, uploadJson } from './lib/drive';
import { fetchLab, pushConfigured } from './lib/push';

const CFG_KEY = 'routine.lab.v1';
const SEEN_KEY = 'routine.lab.seen';
const POLL_MS = 30 * 60_000;
const RELAY_FILE = 'routine-lab.json';
const RELAY_PUSH_MS = 10 * 60_000;

interface Relay { generated: number; items: LabItem[]; infusions?: LabInfusion[] }
/** Drive sync settings (the same Google session the app already uses), or null when sync is off. */
const driveClient = (): string | null => {
  try { const c = JSON.parse(localStorage.getItem('routine.sync.v1') ?? 'null') as { enabled?: boolean; clientId?: string } | null; return c?.enabled && c.clientId ? c.clientId : null; } catch { return null; }
};

/** Активне настоювання: перебіг (лише перегляд; керується в KupazhLab на макбуку). `left` — днів до завершення, від'ємне — прострочено. */
export interface LabInfusion { id: number | string; name: string; start: string; days: number; end: string; left: number }
export interface LabItem { id: string; level: 'critical' | 'warning'; title: string; body: string }
export type LabGroup = 'stock' | 'batches';
/** Склад — залишки (`stock:*`); Заміси — настоювання, зв'язки міксів і все інше (`infusion:*`, `integrity:*`, …). */
export const groupOf = (i: LabItem): LabGroup => (i.id.startsWith('stock:') ? 'stock' : 'batches');

export type LabStatus = 'idle' | 'loading' | 'offline' | 'error';
interface Cfg { notifierUrl: string; appUrl: string }
const DEFAULTS: Cfg = { notifierUrl: 'http://127.0.0.1:8502', appUrl: 'http://127.0.0.1:8501' };

interface Api {
  items: LabItem[];
  infusions: LabInfusion[];
  status: LabStatus;
  message?: string;
  lastOk?: number;
  /** 'cloud' = notifier на макбуку надсилає список у Worker (телефон, найсвіжіше); 'drive' = резерв через Google Drive. */
  source: 'local' | 'cloud' | 'drive';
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
  const [infusions, setInfusions] = useState<LabInfusion[]>([]);
  const [status, setStatus] = useState<LabStatus>('loading');
  const [message, setMessage] = useState<string>();
  const [lastOk, setLastOk] = useState<number>();
  const [source, setSource] = useState<'local' | 'cloud' | 'drive'>('local');
  const relayId = useRef<string | null | undefined>(undefined);
  const pushed = useRef({ sig: '', at: 0 });
  const seen = useRef<Set<string>>(loadSeen());
  const cfgRef = useRef(cfg); cfgRef.current = cfg;
  const inflight = useRef(false);

  const apply = (list: LabItem[], from: 'local' | 'cloud' | 'drive', ts: number, inf: LabInfusion[] = []) => {
    setItems(list);
    setInfusions(inf);
    setSource(from);
    setStatus('idle'); setMessage(undefined); setLastOk(ts);
    const { fresh, seenNext } = pickNew(list, seen.current);
    seen.current = seenNext;
    try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seenNext])); } catch { /* ignore */ }
    // Критичні + етапи настоювань (половина / завтра / сьогодні) — як і push із Worker.
    const crit = fresh.filter((i) => i.level === 'critical' || i.id.startsWith('infusion:'));
    if (crit.length > 0 && crit.length <= 3) for (const i of crit) pushNotice({ title: `🧪 ${i.title}`, body: i.body });
    else if (crit.length > 3) pushNotice({ title: '🧪 Лабораторія: потрібна увага', body: `Нових сповіщень: ${crit.length} (склад, настоювання, зв'язки)` });
  };

  /** The computer with the notifier shares the list through Drive so the phone can read it. */
  const pushRelay = async (list: LabItem[], inf: LabInfusion[]) => {
    const id = driveClient();
    if (!id) return;
    const sig = JSON.stringify(list.map((i) => i.id));
    if (sig === pushed.current.sig && Date.now() - pushed.current.at < RELAY_PUSH_MS) return;
    try {
      if (relayId.current === undefined) relayId.current = await findFile(id, RELAY_FILE);
      relayId.current = await uploadJson(id, relayId.current, RELAY_FILE, { generated: Date.now(), items: list, infusions: inf } satisfies Relay);
      pushed.current = { sig, at: Date.now() };
    } catch { /* relay is best-effort */ }
  };

  /** Телефон: список, який notifier.py сам надсилає у Worker (працює, навіть коли Routine VdM на макбуку закрито). */
  const pullCloud = async (): Promise<boolean> => {
    if (!pushConfigured) return false;
    try {
      const r = await fetchLab();
      if (!r.generated) return false;
      apply(Array.isArray(r.items) ? r.items : [], 'cloud', r.generated, Array.isArray(r.infusions) ? r.infusions : []);
      return true;
    } catch { return false; }
  };

  const pullRelay = async (): Promise<boolean> => {
    const id = driveClient();
    if (!id) return false;
    try {
      relayId.current ??= await findFile(id, RELAY_FILE);
      if (!relayId.current) return false;
      const r = await downloadJson<Relay>(id, relayId.current);
      apply(Array.isArray(r.items) ? r.items : [], 'drive', Number(r.generated) || Date.now(), Array.isArray(r.infusions) ? r.infusions : []);
      return true;
    } catch { relayId.current = undefined; return false; }
  };

  const refresh = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    try {
      const res = await fetch(`${cfgRef.current.notifierUrl.replace(/\/$/, '')}/notifications`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`Сервер сповіщень відповів ${res.status}`);
      const j = (await res.json()) as { items?: LabItem[]; infusions?: LabInfusion[] };
      const list = Array.isArray(j.items) ? j.items : [];
      const inf = Array.isArray(j.infusions) ? j.infusions : [];
      apply(list, 'local', Date.now(), inf);
      void pushRelay(list, inf);
    } catch (e) {
      // Not running / blocked (other device, Safari, browser denied local-network access): fall back to the Drive relay.
      if (e instanceof TypeError && ((await pullCloud()) || (await pullRelay()))) return;
      setStatus(e instanceof TypeError ? 'offline' : 'error');
      setMessage(e instanceof TypeError ? (driveClient() ? 'Даних ще немає: відкрийте Routine VdM у Chrome на комп’ютері, де працює сервер сповіщень' : 'Сервер сповіщень недоступний. Увімкніть синхронізацію Google у «Ще», щоб бачити сповіщення з комп’ютера') : (e as Error).message);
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
    items, infusions, status, message, lastOk, source, cfg,
    critical: items.filter((i) => i.level === 'critical').length,
    setCfg: (c) => { setCfgState(c); try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch { /* ignore */ } },
    refresh: () => void refresh(),
  }), [items, infusions, status, message, lastOk, source, cfg, refresh]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useLab(): Api {
  const v = useContext(Ctx);
  if (!v) throw new Error('useLab outside LabProvider');
  return v;
}
