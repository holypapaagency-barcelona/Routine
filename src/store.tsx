import { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import type { AppData, DateStr, Item, Occurrence, Override, Status, TimeStr } from './types';
import { STORAGE_KEY, load, parseData, save } from './lib/storage';
import { ensureDefaultPicks, isObsolete, withoutItems } from './seed';
import { okey } from './lib/schedule';
import { merge, sameDoc, toDoc, type SyncDoc } from './lib/merge';

type Action =
  | { t: 'upsertItem'; item: Item; now: number }
  | { t: 'deleteItem'; id: string; now: number }
  | { t: 'setStatus'; occs: Occurrence[]; status: Status; now: number }
  | { t: 'pick'; itemId: string; date: DateStr; on: boolean; now: number }
  | { t: 'finish'; key: string; sec: number; now: number }
  | { t: 'move'; occs: Occurrence[]; date: DateStr; time?: TimeStr; now: number }
  | { t: 'resetMove'; occs: Occurrence[]; now: number }
  | { t: 'patch'; occ: Occurrence; patch: Pick<Override, 'time' | 'durationMin'>; now: number }
  /** Замінити все (імпорт JSON); старі записи стають tombstone, щоб інші пристрої теж їх прибрали. */
  | { t: 'reset'; data: AppData; now: number }
  /** Замінити як є (інша вкладка вже проставила час змін). */
  | { t: 'raw'; data: AppData }
  | { t: 'remote'; doc: SyncDoc }
  | { t: 'notifications'; on: boolean };

/** Корекції ніколи не видаляються (порожня — позначка «скинуто», що виграє злиття); кожен запис отримує час зміни. */
function setOv(map: Record<string, Override>, key: string, now: number, fn: (o: Override) => Override) {
  const { updatedAt: _u, ...base } = map[key] ?? {};
  const next = fn(base);
  if (next.status === 'pending') delete next.status;
  map[key] = { ...next, updatedAt: now };
}

function reducer(s: AppData, a: Action): AppData {
  switch (a.t) {
    case 'upsertItem': {
      const item = { ...a.item, updatedAt: a.now };
      const exists = s.items.some((i) => i.id === item.id);
      const { [item.id]: _d, ...deleted } = s.deleted;
      return { ...s, deleted, items: exists ? s.items.map((i) => (i.id === item.id ? item : i)) : [...s.items, item] };
    }
    case 'deleteItem': {
      const overrides = Object.fromEntries(Object.entries(s.overrides).filter(([k]) => !k.startsWith(`${a.id}|`)));
      return { ...s, items: s.items.filter((i) => i.id !== a.id), overrides, deleted: { ...s.deleted, [a.id]: a.now } };
    }
    case 'setStatus': {
      const overrides = { ...s.overrides };
      for (const o of a.occs) setOv(overrides, o.key, a.now, (x) => ({ ...x, status: a.status }));
      return { ...s, overrides };
    }
    case 'pick': {
      const overrides = { ...s.overrides };
      // Знімаючи вибір, чистимо статус і перенесення, щоб справа повністю зникла з дня.
      setOv(overrides, okey(a.itemId, a.date), a.now, ({ status: _s, moveTo: _m, time: _t, ...x }) => ({ ...x, picked: a.on }));
      return { ...s, overrides };
    }
    case 'finish': {
      const overrides = { ...s.overrides };
      setOv(overrides, a.key, a.now, (x) => ({ ...x, status: 'done', ...(a.sec > 0 ? { spentSec: (x.spentSec ?? 0) + a.sec } : {}) }));
      return { ...s, overrides };
    }
    case 'move': {
      const overrides = { ...s.overrides };
      for (const o of a.occs) {
        setOv(overrides, o.key, a.now, (x) => {
          const { time: _t, moveTo: _m, ...rest } = x;
          // Повернення на початкову дату без нового часу = скасування перенесення.
          if (a.date === o.origin && a.time === undefined) return rest;
          return { ...rest, moveTo: { date: a.date, ...(a.time ? { time: a.time } : {}) } };
        });
      }
      return { ...s, overrides };
    }
    case 'resetMove': {
      const overrides = { ...s.overrides };
      for (const o of a.occs) setOv(overrides, o.key, a.now, ({ moveTo: _m, ...r }) => r);
      return { ...s, overrides };
    }
    case 'patch': {
      const overrides = { ...s.overrides };
      setOv(overrides, a.occ.key, a.now, (x) => ({ ...x, ...a.patch }));
      return { ...s, overrides };
    }
    case 'reset': {
      const items = a.data.items.map((i) => ({ ...i, updatedAt: a.now }));
      const newIds = new Set(items.map((i) => i.id));
      const deleted = { ...s.deleted };
      for (const i of s.items) if (!newIds.has(i.id)) deleted[i.id] = a.now;
      for (const id of newIds) delete deleted[id];
      const overrides: Record<string, Override> = {};
      for (const k of Object.keys(s.overrides)) if (newIds.has(k.split('|')[0] ?? '')) overrides[k] = { updatedAt: a.now };
      for (const [k, o] of Object.entries(a.data.overrides)) overrides[k] = { ...o, updatedAt: a.now };
      return { version: 1, items, overrides, deleted, settings: s.settings };
    }
    case 'raw':
      return a.data;
    case 'remote': {
      const merged = merge(s, a.doc);
      return sameDoc(toDoc(merged), toDoc(s)) ? s : merged;
    }
    case 'notifications':
      return { ...s, settings: { ...s.settings, notificationsEnabled: a.on } };
  }
}

interface Api {
  data: AppData;
  persistError: boolean;
  upsertItem(item: Item): void;
  deleteItem(id: string): void;
  /** Обирає (on) або знімає рутину «на вибір» на день. */
  pick(itemId: string, date: DateStr, on: boolean): void;
  setStatus(occs: Occurrence[], status: Status): void;
  /** Позначає виконаною й додає секунди таймера до витраченого часу. */
  finish(key: string, sec: number): void;
  move(occs: Occurrence[], date: DateStr, time?: TimeStr): void;
  resetMove(occs: Occurrence[]): void;
  patch(occ: Occurrence, patch: Pick<Override, 'time' | 'durationMin'>): void;
  importData(raw: unknown): void;
  applyRemote(doc: SyncDoc): void;
  setNotifications(on: boolean): void;
}

const Ctx = createContext<Api | null>(null);

/** Єдине джерело даних додатка: reducer + збереження в localStorage + синхронізація між вкладками. */
export function StoreProvider({ children }: { children: ReactNode }) {
  // Під час запуску: прибрати залишки старих версій (демо, додаткові календарі) і додати базові рутини «на вибір».
  const [data, dispatch] = useReducer(reducer, undefined, () => ensureDefaultPicks(withoutItems(load(), isObsolete, Date.now())));
  const [persistError, setPersistError] = useState(false);
  const skipNext = useRef(false);

  useEffect(() => {
    if (skipNext.current) { skipNext.current = false; return; }
    setPersistError(!save(data));
  }, [data]);

  // Кілька відкритих вкладок/вікон бачать зміни одна одної.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      try {
        skipNext.current = true;
        dispatch({ t: 'raw', data: parseData(JSON.parse(e.newValue)) });
      } catch { skipNext.current = false; }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Дії стабільні (не залежать від даних): хуки, що їх використовують у useCallback, не перезапускаються на кожну зміну.
  const actions = useMemo<Omit<Api, 'data' | 'persistError'>>(() => ({
    upsertItem: (item) => dispatch({ t: 'upsertItem', item, now: Date.now() }),
    deleteItem: (id) => dispatch({ t: 'deleteItem', id, now: Date.now() }),
    pick: (itemId, date, on) => dispatch({ t: 'pick', itemId, date, on, now: Date.now() }),
    setStatus: (occs, status) => dispatch({ t: 'setStatus', occs, status, now: Date.now() }),
    finish: (key, sec) => dispatch({ t: 'finish', key, sec: Math.max(0, Math.round(sec)), now: Date.now() }),
    move: (occs, date, time) => dispatch({ t: 'move', occs, date, time, now: Date.now() }),
    resetMove: (occs) => dispatch({ t: 'resetMove', occs, now: Date.now() }),
    patch: (occ, patch) => dispatch({ t: 'patch', occ, patch, now: Date.now() }),
    importData: (raw) => dispatch({ t: 'reset', data: parseData(raw), now: Date.now() }),
    applyRemote: (doc) => dispatch({ t: 'remote', doc }),
    setNotifications: (on) => dispatch({ t: 'notifications', on }),
  }), []);
  const api = useMemo<Api>(() => ({ data, persistError, ...actions }), [data, persistError, actions]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

/** Дані й дії над ними (усередині StoreProvider). */
export function useStore(): Api {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore outside StoreProvider');
  return v;
}
