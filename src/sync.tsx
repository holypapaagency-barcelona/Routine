import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AUTO_SYNC_MS } from './lib/autosync';
import { DriveError, download, findFile, forgetToken, getToken, revoke, upload } from './lib/drive';
import { merge, sameDoc, toDoc } from './lib/merge';
import { useStore } from './store';

const CFG_KEY = 'routine.sync.v1';
const ENV_CLIENT = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? '';

interface Config { enabled: boolean; clientId: string; fileId?: string; lastSync?: number }
export type SyncStatus = 'off' | 'idle' | 'syncing' | 'needs-auth' | 'offline' | 'error';

interface SyncApi {
  status: SyncStatus;
  message?: string;
  lastSync?: number;
  clientId: string;
  enabled: boolean;
  /** Must be called from a click handler. */
  connect(clientId: string): void;
  disconnect(): void;
  syncNow(): void;
}

function loadCfg(): Config {
  try {
    const c = JSON.parse(localStorage.getItem(CFG_KEY) ?? 'null') as Partial<Config> | null;
    if (c && typeof c.clientId === 'string') return { enabled: !!c.enabled, clientId: c.clientId || ENV_CLIENT, fileId: c.fileId, lastSync: c.lastSync };
  } catch { /* ignore */ }
  return { enabled: false, clientId: ENV_CLIENT };
}

const Ctx = createContext<SyncApi | null>(null);

export function SyncProvider({ children }: { children: ReactNode }) {
  const { data, applyRemote } = useStore();
  const [cfg, setCfg] = useState<Config>(loadCfg);
  const [status, setStatus] = useState<SyncStatus>(cfg.enabled ? 'idle' : 'off');
  const [message, setMessage] = useState<string>();

  const dataRef = useRef(data); dataRef.current = data;
  const cfgRef = useRef(cfg); cfgRef.current = cfg;
  const statusRef = useRef(status); statusRef.current = status;
  const running = useRef(false);
  const queued = useRef(false);

  const updateCfg = useCallback((patch: Partial<Config>) => {
    const next = { ...cfgRef.current, ...patch };
    cfgRef.current = next;
    setCfg(next);
    try { localStorage.setItem(CFG_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  }, []);

  const sync = useCallback(async (interactive = false) => {
    const { enabled, clientId } = cfgRef.current;
    if (!enabled || !clientId) return;
    if (!interactive && statusRef.current === 'needs-auth') return;
    if (running.current) { queued.current = true; return; }
    running.current = true;
    setStatus('syncing');
    setMessage(undefined);
    try {
      await getToken(clientId, interactive);
      let fileId = cfgRef.current.fileId ?? (await findFile(clientId));
      let remote = null;
      if (fileId) {
        try { remote = await download(clientId, fileId); }
        catch (e) {
          if (!(e instanceof DriveError && e.kind === 'notfound')) throw e;
          fileId = await findFile(clientId); // cached id went stale (file removed)
          remote = fileId ? await download(clientId, fileId) : null;
        }
      }
      const local = dataRef.current;
      const merged = remote ? merge(local, remote) : local;
      const mergedDoc = toDoc(merged);
      if (remote && !sameDoc(mergedDoc, toDoc(local))) applyRemote(remote);
      if (!remote || !sameDoc(mergedDoc, remote)) fileId = await upload(clientId, fileId, mergedDoc);
      updateCfg({ fileId: fileId ?? undefined, lastSync: Date.now() });
      setStatus('idle');
    } catch (e) {
      const err = e instanceof DriveError ? e : new DriveError(e instanceof Error ? e.message : 'Помилка синхронізації', 'api');
      setMessage(err.message);
      setStatus(err.kind === 'auth' ? 'needs-auth' : err.kind === 'offline' ? 'offline' : 'error');
    } finally {
      running.current = false;
      if (queued.current) { queued.current = false; void sync(); }
    }
  }, [applyRemote, updateCfg]);

  // Pull on start, when returning to the tab, after reconnecting, and every 5 minutes while visible.
  useEffect(() => {
    if (!cfg.enabled) return;
    const kick = () => { if (document.visibilityState === 'visible') void sync(); };
    kick();
    const iv = setInterval(kick, AUTO_SYNC_MS);
    document.addEventListener('visibilitychange', kick);
    window.addEventListener('online', kick);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', kick); window.removeEventListener('online', kick); };
  }, [cfg.enabled, sync]);

  // Browsers only open Google's sign-in popup from a tap: when it is needed, the very next tap anywhere in the app does it
  // (with the saved account the popup closes by itself), so there is no button to hunt for.
  useEffect(() => {
    if (!cfg.enabled || status !== 'needs-auth') return;
    const on = () => void sync(true);
    document.addEventListener('pointerup', on, { once: true, capture: true });
    return () => document.removeEventListener('pointerup', on, { capture: true });
  }, [cfg.enabled, status, sync]);

  // Push shortly after local edits.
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
      updateCfg({ enabled: true, clientId: id, fileId: undefined });
      setStatus('idle');
      void sync(true);
    },
    disconnect: () => { revoke(); updateCfg({ enabled: false, fileId: undefined, lastSync: undefined }); setStatus('off'); setMessage(undefined); },
    syncNow: () => void sync(statusRef.current === 'needs-auth'),
  }), [cfg, status, message, sync, updateCfg]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useSync(): SyncApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSync outside SyncProvider');
  return v;
}
