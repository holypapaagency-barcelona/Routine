import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { DriveError, forgetToken, revoke, userEmail } from '../lib/drive';
import { ALLOWED_HASH, clearVerified, enableSync, gateEnabled, markVerified, recentlyVerified, savedClientId, sha256Hex } from '../lib/gate';
import { Btn } from './ui';

type State = { s: 'checking' } | { s: 'locked'; msg?: string } | { s: 'denied' } | { s: 'ok' };

/** Екран входу: пускає лише власника (хеш пошти Google); довірений пристрій — без екрана. */
export function Gate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(!gateEnabled || recentlyVerified() ? { s: 'ok' } : { s: 'checking' });
  const [clientId, setClientId] = useState(savedClientId);

  /** `background`: the app is already open on a trusted device; only a definite «wrong account» locks it. */
  const check = useCallback(async (id: string, interactive: boolean, background = false) => {
    if (!id) { if (!background) setState({ s: 'locked' }); return; }
    if (!background) setState({ s: 'checking' });
    try {
      const email = await userEmail(id, interactive);
      if ((await sha256Hex(email)) === ALLOWED_HASH) {
        markVerified();
        enableSync(id);
        setState({ s: 'ok' });
      } else {
        revoke(); forgetToken(); clearVerified();
        setState({ s: 'denied' });
      }
    } catch (e) {
      if (background || (e instanceof DriveError && e.kind === 'offline' && recentlyVerified())) { setState({ s: 'ok' }); return; }
      setState({ s: 'locked', msg: interactive && e instanceof Error ? e.message : undefined });
    }
  }, []);

  useEffect(() => { if (gateEnabled) void check(savedClientId(), false, recentlyVerified()); }, [check]);

  if (state.s === 'ok') return <>{children}</>;
  return (
    <div className="grid h-full place-items-center p-6">
      <div className="w-full max-w-sm rounded-3xl bg-surface p-6 text-center shadow-lg">
        <div className="mb-2 text-4xl">🔒</div>
        <h1 className="mb-1 text-xl font-bold">Routine VdM</h1>
        {state.s === 'checking' && <p className="text-slate-500">Перевірка акаунта Google…</p>}
        {state.s !== 'checking' && (
          <>
            <p className="mb-4 text-sm text-slate-500">
              {state.s === 'denied' ? 'Цей акаунт Google не має доступу до додатка.' : 'Додаток відкривається лише для вашого акаунта Google.'}
            </p>
            {!savedClientId() && (
              <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="Google OAuth Client ID" className="mb-3 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-indigo-500" />
            )}
            {state.s === 'locked' && state.msg && <p className="mb-3 text-sm text-rose-600">{state.msg}</p>}
            <Btn variant="primary" className="w-full" disabled={!clientId.trim()} onClick={() => void check(clientId.trim(), true)}>
              {state.s === 'denied' ? 'Увійти з іншим акаунтом' : 'Увійти через Google'}
            </Btn>
          </>
        )}
      </div>
    </div>
  );
}
