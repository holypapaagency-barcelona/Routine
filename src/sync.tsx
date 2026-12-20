import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AUTO_SYNC_MS } from './lib/autosync';
import { DriveError, download, failure, findFile, forgetToken, getToken, revoke, upload, type SyncStatus } from './lib/drive';
import { readJson } from './lib/local';
import { merge, sameDoc, toDoc, type SyncDoc } from './lib/merge';
import { serial } from './lib/serial';
import { usePoll } from './components/usePoll';
import { useStoredConfig } from './components/useStoredConfig';
import { useStore } from './store';

const CFG_KEY = 'routine.sync.v1';
const ENV_CLIENT = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? '';

interface Config { enabled: boolean; clientId: string; fileId?: string; lastSync?: number }

interface SyncApi {
  status: SyncStatus;
  message?: string;
  lastSync?: number;
  clientId: string;
  enabled: boolean;
  /** Викликати лише з обробника натискання (відкриває вікно входу Google). */
  connect(clientId: string): void;
  disconnect(): void;
  syncNow(): void;
}

const loadCfg = (): Config => {
  const c = readJson<Partial<Config> | null>(CFG_KEY, null);
  return c && typeof c.clientId === 'string'
    ? { enabled: !!c.enabled, clientId: c.clientId || ENV_CLIENT, fileId: c.fileId, lastSync: c.lastSync }
    : { enabled: false, clientId: ENV_CLIENT };
};

const Ctx = createContext<SyncApi | null>(null);

/** Синхронізація даних через Google Drive (прихована папка додатка), злиття за часом змін. */
export function SyncProvider({ children }: { children: ReactNode }) {
  const { data, applyRemote } = useStore();
  const [cfg, cfgRef, save] = useStoredConfig(CFG_KEY, loadCfg);
  const [status, setStatus] = useState<SyncStatus>(cfg.enabled ? 'idle' : 'off');
  const [message, setMessage] = useState<string>();
  const dataRef = useRef(data); dataRef.current = data;
  const statusRef = useRef(status); statusRef.current = status;

  // Один цикл: завантажити файл → злити з локальним → застосувати віддалене → вивантажити, якщо щось змінилось.
  const sync = useMemo(() => serial<boolean>(async (interactive = false) => {
    const { enabled, clientId } = cfgRef.current;
    if (!enabled || !clientId || (!interactive && statusRef.current === 'needs-auth')) return;
    setStatus('syncing'); setMessage(undefined);
    try {
      await getToken(clientId, interactive);
      let fileId = cfgRef.current.fileId ?? (await findFile(clientId));
      let remote: SyncDoc | null = null;
      if (fileId) {
        try { remote = await download(clientId, fileId); } catch (e) {
          if (!(e instanceof DriveError && e.kind === 'notfound')) throw e;
          fileId = await findFile(clientId); // збережений id застарів (файл видалено)
          remote = fileId ? await download(clientId, fileId) : null;
        }
      }
      const local = dataRef.current;
      const mergedDoc = toDoc(remote ? merge(local, remote) : local);
      if (remote && !sameDoc(mergedDoc, toDoc(local))) applyRemote(remote);
      if (!remote || !sameDoc(mergedDoc, remote)) fileId = await upload(clientId, fileId, mergedDoc);
      save({ fileId: fileId ?? undefined, lastSync: Date.now() });
      setStatus('idle');
    } catch (e) {
      const f = failure(e, 'Помилка синхронізації');
      setMessage(f.message); setStatus(f.status);
    }
  }), [applyRemote, cfgRef, save]);

  // Підтягуємо зміни на старті, при поверненні на вкладку, після відновлення мережі й кожні 5 хв.
  usePoll(() => void sync(), AUTO_SYNC_MS, cfg.enabled);

  // Браузер відкриває вікно входу Google лише після дотику: коли вхід потрібен, його робить наступний дотик будь-де в додатку
  // (зі збереженим акаунтом вікно закривається саме), тож кнопку шукати не треба.
  useEffect(() => {
    if (!cfg.enabled || status !== 'needs-auth') return;
    const on = () => void sync(true);
    document.addEventListener('pointerup', on, { once: true, capture: true });
    return () => document.removeEventListener('pointerup', on, { capture: true });
  }, [cfg.enabled, status, sync]);

  // Невдовзі після локальних змін — вивантажити.
  useEffect(() => {
    if (!cfg.enabled) return;
    const t = setTimeout(() => void sync(), 2500);
    return () => clearTimeout(t);
  }, [data.items, data.overrides, data.deleted, cfg.enabled, sync]);

  const api = useMemo<SyncApi>(() => ({
    status: cfg.enabled ? status : 'off',
    message,
    lastSync: cfg.lastSync,
    clientId: cfg.clientId,
    enabled: cfg.enabled,
    connect: (clientId) => {
      const id = clientId.trim();
      if (!id) return;
      forgetToken();
      save({ enabled: true, clientId: id, fileId: undefined });
      setStatus('idle');
      void sync(true);
    },
    disconnect: () => { revoke(); save({ enabled: false, fileId: undefined, lastSync: undefined }); setStatus('off'); setMessage(undefined); },
    syncNow: () => void sync(statusRef.current === 'needs-auth'),
  }), [cfg, status, message, sync, save]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

/** Стан і дії синхронізації Drive (усередині SyncProvider). */
export function useSync(): SyncApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSync outside SyncProvider');
  return v;
}
