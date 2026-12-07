import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AUTO_SYNC_MS } from './lib/autosync';
import { DriveError } from './lib/drive';
import { today } from './lib/date';
import { pushNotice } from './lib/notice';
import { buildOcc } from './lib/schedule';
import { createCard, getCard, listBoards, listCards, listLists, planTrello, putCard, whoAmI, type TrelloBoard, type TrelloCard, type TrelloList } from './lib/trello';
import { useStore } from './store';

const KEY = 'routine.trello.v1';
export type TrelloStatus = 'off' | 'idle' | 'syncing' | 'needs-auth' | 'offline' | 'error';
interface Cfg {
  enabled: boolean; key: string; token: string; boards: string[]; targetList?: string;
  knownBoards: TrelloBoard[]; knownLists: TrelloList[]; lastSync?: number;
}
export interface TrelloResult { imported: number; pulled: number; pushed: number; created: number; removed: number }

interface Api {
  status: TrelloStatus; message?: string; cfg: Cfg; last?: TrelloResult;
  connect(key: string, token: string): Promise<void>;
  disconnect(): void;
  /** Open cards without a due date on the synced boards. */
  undated: (TrelloCard & { listName?: string })[];
  assignDue(card: TrelloCard, when: 'today' | 'tomorrow'): Promise<void>;
  toggleBoard(id: string): void;
  setTargetList(id: string): void;
  refreshMeta(): void;
  syncNow(): void;
}

const empty: Cfg = { enabled: false, key: '', token: '', boards: [], knownBoards: [], knownLists: [] };
const load = (): Cfg => {
  try { const c = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Cfg> | null; if (c) return { ...empty, ...c }; } catch { /* ignore */ }
  return empty;
};

const Ctx = createContext<Api | null>(null);

async function pool<T>(jobs: (() => Promise<T>)[], size = 4) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, jobs.length) }, async () => { while (i < jobs.length) await jobs[i++]!(); }));
}

export function TrelloProvider({ children }: { children: ReactNode }) {
  const { data, move, setStatus: setOccStatus, upsertItem, deleteItem } = useStore();
  const [cfg, setCfg] = useState<Cfg>(load);
  const [status, setStatus] = useState<TrelloStatus>(cfg.enabled ? 'idle' : 'off');
  const [message, setMessage] = useState<string>();
  const [last, setLast] = useState<TrelloResult>();
  const [undatedCards, setUndated] = useState<TrelloCard[]>([]);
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

  const fail = useCallback((e: unknown) => {
    const err = e instanceof DriveError ? e : new DriveError(e instanceof Error ? e.message : 'Помилка Trello', 'api');
    setMessage(err.message);
    setStatus(err.kind === 'auth' ? 'needs-auth' : err.kind === 'offline' ? 'offline' : 'error');
  }, []);

  const run = useCallback(async () => {
    const c = cfgRef.current;
    if (!c.enabled || !c.key || !c.token || statusRef.current === 'needs-auth') return;
    if (running.current) { queued.current = true; return; }
    running.current = true; setStatus('syncing'); setMessage(undefined);
    const auth = { key: c.key, token: c.token };
    try {
      const target = c.knownLists.find((l) => l.id === c.targetList);
      const boardIds = [...new Set([...c.boards, ...(target ? [target.boardId] : [])])];
      const cards: TrelloCard[] = [];
      await pool(boardIds.map((b) => async () => { cards.push(...(await listCards(auth, b))); }));

      setUndated(cards.filter((x) => !x.due && !x.closed));

      // Linked tasks whose card is no longer in the open lists: archived, moved to another board, or deleted.
      const present = new Set(cards.map((x) => x.id));
      const missing = dataRef.current.items.filter((i) => i.trelloId && !present.has(i.trelloId)).map((i) => i.trelloId!);
      await pool(missing.map((id) => async () => {
        try { cards.push(await getCard(auth, id)); }
        catch (e) { if (e instanceof DriveError && e.kind === 'notfound') cards.push({ id, name: '', due: null, dueComplete: false, closed: true, dateLastActivity: '', gone: true }); else throw e; }
      }));

      const d = dataRef.current;
      const plan = planTrello(d.items, d.overrides, d.deleted, cards, today(), c.targetList);
      const r: TrelloResult = { imported: 0, pulled: 0, pushed: 0, created: 0, removed: 0 };

      await pool(plan.patches.map((p) => async () => { await putCard(auth, p.id, p.body); r.pushed++; }));
      await pool(plan.creates.map((p) => async () => { const card = await createCard(auth, p.body); upsertItem({ ...p.item, trelloId: card.id, ...(card.shortUrl ? { link: card.shortUrl } : {}), ...(card.idBoard ? { trelloBoard: card.idBoard } : {}) }); r.created++; }));

      const fresh: string[] = [];
      for (const a of plan.actions) {
        if (a.t === 'importItem') {
          upsertItem(a.item);
          if (a.done) setOccStatus([buildOcc(a.item, a.item.startDate, undefined)], 'done');
          if (!dataRef.current.items.some((i) => i.id === a.item.id)) { r.imported++; fresh.push(a.item.title); } else r.pulled++;
        } else if (a.t === 'link') upsertItem(a.item);
        else if (a.t === 'move') { move([a.occ], a.date, a.time); r.pulled++; }
        else if (a.t === 'status') { setOccStatus([a.occ], a.status); r.pulled++; }
        else { deleteItem(a.id); r.removed++; }
      }
      if (fresh.length) pushNotice({ title: '📋 Нова задача з Trello', body: fresh.length <= 3 ? fresh.join(' · ') : `${fresh.slice(0, 2).join(' · ')} і ще ${fresh.length - 2}` });

      setLast(r);
      save({ lastSync: Date.now() });
      setStatus('idle');
    } catch (e) { fail(e); }
    finally {
      running.current = false;
      if (queued.current) { queued.current = false; void run(); }
    }
  }, [save, fail, move, setOccStatus, upsertItem, deleteItem]);

  const refreshMeta = useCallback(() => {
    const c = cfgRef.current;
    if (!c.key || !c.token) return;
    void (async () => {
      try {
        const auth = { key: c.key, token: c.token };
        const knownBoards = await listBoards(auth);
        const wanted = new Set([...cfgRef.current.boards]);
        const lists = (await Promise.all(knownBoards.filter((b) => wanted.has(b.id)).map((b) => listLists(auth, b.id)))).flat();
        save({ knownBoards, knownLists: lists });
        setMessage(undefined);
      } catch (e) { fail(e); }
    })();
  }, [save, fail]);

  useEffect(() => {
    if (!cfg.enabled) return;
    const t = setTimeout(() => void run(), 4000);
    return () => clearTimeout(t);
  }, [data.items, data.overrides, cfg.enabled, cfg.boards, cfg.targetList, run]);

  useEffect(() => {
    if (!cfg.enabled) return;
    const kick = () => { if (document.visibilityState === 'visible') void run(); };
    kick();
    const iv = setInterval(kick, AUTO_SYNC_MS);
    document.addEventListener('visibilitychange', kick);
    window.addEventListener('online', kick);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', kick); window.removeEventListener('online', kick); };
  }, [cfg.enabled, run]);

  const api = useMemo<Api>(() => ({
    status: cfg.enabled ? status : 'off', message, cfg, last,
    undated: undatedCards.map((c) => ({ ...c, listName: cfg.knownLists.find((l) => l.id === c.idList)?.name })),
    assignDue: async (card, when) => {
      const c = cfgRef.current;
      const d = new Date(); d.setDate(d.getDate() + (when === 'tomorrow' ? 1 : 0)); d.setHours(12, 0, 0, 0);
      try { await putCard({ key: c.key, token: c.token }, card.id, { due: d.toISOString() }); setUndated((p) => p.filter((x) => x.id !== card.id)); void run(); }
      catch (e) { fail(e); }
    },
    connect: async (key, token) => {
      const auth = { key: key.trim(), token: token.trim() };
      setMessage(undefined);
      try {
        await whoAmI(auth);
        save({ ...auth, enabled: true });
        setStatus('idle');
        refreshMeta();
      } catch (e) { fail(e); setStatus('off'); }
    },
    disconnect: () => { save({ ...empty }); setStatus('off'); setMessage(undefined); },
    toggleBoard: (id) => {
      const cur = cfgRef.current.boards;
      save({ boards: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] });
      setTimeout(refreshMeta, 0);
    },
    setTargetList: (id) => save({ targetList: id || undefined }),
    refreshMeta,
    syncNow: () => { if (statusRef.current === 'needs-auth') { statusRef.current = 'idle'; setStatus('idle'); } void run(); },
  }), [cfg, status, message, last, undatedCards, save, refreshMeta, run, fail]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useTrello(): Api {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTrello outside TrelloProvider');
  return v;
}
