import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { pushNotice } from './lib/notice';
import { usePoll } from './components/usePoll';

const CFG_KEY = 'routine.vdm.v1';
const NOTIFIED_KEY = 'routine.vdm.notified';
const VIEWED_KEY = 'routine.vdm.viewed';
const POLL_MS = 60 * 60_000;

/** Звернення з форми сайту Val del Mar. */
export interface VdmMessage { id: string; form: 'contact' | 'commission' | 'withdrawal' | string; name: string; email: string; lang: string; fields: Record<string, string>; at: string }
/** Замовлення WooCommerce із сайту Val del Mar. */
export interface VdmOrder {
  id: number; number: string; status: string; status_name: string; total: number; currency: string; date: string;
  name: string; email: string; country: string; payment: string; items: string[]; admin_url: string;
}
export type VdmStatus = 'unset' | 'loading' | 'idle' | 'denied' | 'offline' | 'error';
interface Cfg { siteUrl: string; token: string }
const DEFAULTS: Cfg = { siteUrl: 'https://valdelmar.com', token: '' };

interface Api {
  messages: VdmMessage[];
  orders: VdmOrder[];
  status: VdmStatus;
  message?: string;
  lastOk?: number;
  cfg: Cfg;
  /** Скільки нового ще не переглянуто на вкладці (бейдж). */
  unseen: number;
  isUnseen(id: string): boolean;
  setCfg(c: Cfg): void;
  markViewed(): void;
  refresh(): void;
}

const loadCfg = (): Cfg => {
  try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(CFG_KEY) ?? '{}') as Partial<Cfg>) }; } catch { return DEFAULTS; }
};
const loadSet = (key: string): Set<string> | null => {
  try { const raw = localStorage.getItem(key); return raw === null ? null : new Set(JSON.parse(raw) as string[]); } catch { return null; }
};
const saveSet = (key: string, s: ReadonlySet<string>) => { try { localStorage.setItem(key, JSON.stringify([...s])); } catch { /* ignore */ } };

/** Id з `ids`, яких немає в `seen`. */
export const newIds = (ids: readonly string[], seen: ReadonlySet<string>): string[] => ids.filter((i) => !seen.has(i));

/** Стабільний id замовлення (`order:` + id): зміна статусу не робить замовлення «новим». */
export const orderKey = (o: VdmOrder) => `order:${o.id}`;

/** Підписи типів форм сайту. */
export const FORM_LABEL: Record<string, string> = { contact: 'Повідомлення', commission: 'Замовлення роботи', withdrawal: 'Відмова від покупки' };

const Ctx = createContext<Api | null>(null);

/** Звернення й замовлення з сайту Val del Mar: опитування раз на годину, сповіщення про нове. */
export function VdmProvider({ children }: { children: ReactNode }) {
  const [cfg, setCfgState] = useState<Cfg>(loadCfg);
  const [messages, setMessages] = useState<VdmMessage[]>([]);
  const [orders, setOrders] = useState<VdmOrder[]>([]);
  const [status, setStatus] = useState<VdmStatus>(() => (loadCfg().token ? 'loading' : 'unset'));
  const [message, setMessage] = useState<string>();
  const [lastOk, setLastOk] = useState<number>();
  const [viewed, setViewed] = useState<Set<string>>(() => loadSet(VIEWED_KEY) ?? new Set());
  const notified = useRef<Set<string> | null>(loadSet(NOTIFIED_KEY));
  const cfgRef = useRef(cfg); cfgRef.current = cfg;
  const viewedRef = useRef(viewed); viewedRef.current = viewed;
  const hadViewed = useRef(loadSet(VIEWED_KEY) !== null);
  const inflight = useRef(false);

  const refresh = useCallback(async () => {
    const c = cfgRef.current;
    if (!c.token || inflight.current) return;
    inflight.current = true;
    try {
      const url = `${c.siteUrl.replace(/\/$/, '')}/wp-json/vdm/v1/inbox?key=${encodeURIComponent(c.token)}`;
      const res = await fetch(url, { cache: 'no-store', referrerPolicy: 'no-referrer' });
      if (res.status === 403) { setStatus('denied'); setMessage('Токен не підійшов. Скопіюйте новий: Val del Mar → Routine в адмінці сайту'); return; }
      if (!res.ok) throw new Error(`Сайт відповів ${res.status}`);
      const j = (await res.json()) as { messages?: VdmMessage[]; orders?: VdmOrder[] };
      const msgs = Array.isArray(j.messages) ? j.messages : [];
      const ords = Array.isArray(j.orders) ? j.orders : [];
      setMessages(msgs); setOrders(ords);
      setStatus('idle'); setMessage(undefined); setLastOk(Date.now());

      const ids = [...msgs.map((m) => m.id), ...ords.map(orderKey)];
      // Перший запуск: усе наявне вважаємо баченим і не сповіщаємо (щоб не завалити історією).
      if (notified.current === null) { notified.current = new Set(ids); saveSet(NOTIFIED_KEY, notified.current); }
      if (!hadViewed.current) { hadViewed.current = true; const v = new Set(ids); setViewed(v); saveSet(VIEWED_KEY, v); }
      const fresh = new Set(newIds(ids, notified.current));
      notified.current = new Set(ids); saveSet(NOTIFIED_KEY, notified.current);
      const fm = msgs.filter((m) => fresh.has(m.id));
      const fo = ords.filter((o) => fresh.has(orderKey(o)));
      if (fm.length + fo.length > 3) pushNotice({ title: '🎨 Val del Mar: нове', body: `Звернень: ${fm.length}, замовлень: ${fo.length}` });
      else {
        for (const m of fm) pushNotice({ title: `💌 ${FORM_LABEL[m.form] ?? 'Звернення'}: ${m.name}`, body: Object.values(m.fields)[0]?.slice(0, 140) ?? m.email });
        for (const o of fo) pushNotice({ title: `🛍️ Нове замовлення №${o.number}`, body: `${o.total.toLocaleString('uk')} ${o.currency} · ${o.name || o.email} · ${o.status_name}` });
      }
    } catch (e) {
      setStatus(e instanceof TypeError ? 'offline' : 'error');
      setMessage(e instanceof TypeError ? 'Сайт недоступний (немає мережі або адреса неправильна)' : (e as Error).message);
    } finally { inflight.current = false; }
  }, []);

  usePoll(() => void refresh(), POLL_MS, !!cfg.token, false);
  // Новий сайт або токен → завантажити одразу.
  useEffect(() => { void refresh(); }, [refresh, cfg.siteUrl, cfg.token]);

  const api = useMemo<Api>(() => {
    const ids = [...messages.map((m) => m.id), ...orders.map(orderKey)];
    return {
      messages, orders, status, message, lastOk, cfg,
      unseen: newIds(ids, viewed).length,
      isUnseen: (id) => !viewedRef.current.has(id),
      setCfg: (c) => {
        const changed = c.siteUrl !== cfgRef.current.siteUrl || c.token !== cfgRef.current.token;
        setCfgState(c); try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch { /* ignore */ }
        if (changed) { // інший сайт чи токен: стара історія не має сповіщати, а чужі «бачені» не мають ховати нове
          notified.current = null; hadViewed.current = false; setViewed(new Set()); setMessages([]); setOrders([]);
          try { localStorage.removeItem(NOTIFIED_KEY); localStorage.removeItem(VIEWED_KEY); } catch { /* ignore */ }
          setStatus(c.token ? 'loading' : 'unset');
        }
      },
      markViewed: () => {
        const v = new Set([...viewedRef.current, ...ids]);
        if (v.size !== viewedRef.current.size) { setViewed(v); saveSet(VIEWED_KEY, v); }
      },
      refresh: () => void refresh(),
    };
  }, [messages, orders, status, message, lastOk, cfg, viewed, refresh]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

/** Дані Val del Mar (усередині VdmProvider). */
export function useVdm(): Api {
  const v = useContext(Ctx);
  if (!v) throw new Error('useVdm outside VdmProvider');
  return v;
}
