import { useEffect, useRef, useState } from 'react';
import { exportJson } from '../lib/storage';
import { loadTheme, setTheme, type Theme } from '../lib/theme';
import { permission, requestPermission, type Perm } from '../lib/notify';
import { today } from '../lib/date';
import { useStore } from '../store';
import { useSync } from '../sync';
import { useCalendar } from '../calendar';
import { authorizeUrl } from '../lib/trello';
import { useTrello } from '../trello';
import { fetchWindow, saveWindow, disablePush, enablePush, fetchPicksPrefs, loadPicksPrefs, pushConfigured, pushEnabled, pushSupported, savePicksPrefs, sendTestPush } from '../lib/push';
import { isTimeStr } from '../lib/date';
import { loadWindow, validWindow, type NotifyWindow } from '../lib/quiet';
import type { PicksPrefs } from '../lib/reminders';
import { Btn } from './ui';

const PERM_TEXT: Record<Perm, string> = {
  granted: 'Системні сповіщення дозволено.',
  denied: 'Сповіщення заблоковано в браузері — нагадування показуватимуться лише всередині додатка. Дозвольте їх у налаштуваннях сайту.',
  default: 'Дозвіл ще не надано.',
  unsupported: 'Цей браузер не підтримує сповіщення — працюють внутрішні нагадування в додатку.',
};

const SYNC_TEXT = { off: 'Вимкнено', idle: 'Синхронізовано', syncing: 'Синхронізація…', 'needs-auth': 'Потрібен вхід у Google', offline: 'Немає мережі — синхронізується пізніше', error: 'Помилка' } as const;

function SyncSection() {
  const s = useSync();
  const [id, setId] = useState(s.clientId);
  return (
    <details className="group pb-2">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 font-semibold [&::-webkit-details-marker]:hidden"><span>☁️ Google Drive (синхронізація)</span><span className="text-slate-400 transition-transform group-open:rotate-90" aria-hidden>›</span></summary>
      <p className="mb-3 text-sm text-slate-500">Усі пристрої, де ви увійшли в один акаунт Google, працюють з однією базою. Дані лежать у прихованій папці додатка на вашому Drive.</p>
      {s.enabled ? (
        <>
          <p className="mb-1 text-sm"><b>{SYNC_TEXT[s.status]}</b>{s.lastSync && s.status === 'idle' ? ` · ${new Date(s.lastSync).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' })}` : ''}</p>
          {s.message && <p className="mb-2 text-sm text-rose-600">{s.message}</p>}
          <div className="flex flex-wrap gap-2">
            <Btn variant="soft" disabled={s.status === 'syncing'} onClick={s.syncNow}>{s.status === 'needs-auth' ? 'Увійти знову' : '↻ Синхронізувати'}</Btn>
            <Btn variant="ghost" onClick={s.disconnect}>Відключити</Btn>
          </div>
        </>
      ) : (
        <>
          <label className="mb-1 block text-xs font-medium text-slate-500">Google OAuth Client ID</label>
          <input value={id} onChange={(e) => setId(e.target.value)} placeholder="xxxx.apps.googleusercontent.com" className="mb-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-indigo-500" />
          <Btn variant="primary" disabled={!id.trim()} onClick={() => s.connect(id)}>Підключити Google Drive</Btn>
          <p className="mt-2 text-xs text-slate-400">Як отримати Client ID — у README (розділ «Синхронізація»). Той самий ID вводиться на кожному пристрої.</p>
        </>
      )}
    </details>
  );
}

/** Щоденне нагадування обрати рутини: перемикач і час; приходить лише на телефон, налаштування спільні для всіх пристроїв. */
function PicksReminderSection() {
  const [prefs, setPrefs] = useState<PicksPrefs>(loadPicksPrefs);
  const [msg, setMsg] = useState<string>();
  useEffect(() => { void fetchPicksPrefs().then((p) => p && setPrefs(p)); }, []);
  const apply = (next: PicksPrefs) => {
    if (!isTimeStr(next.time)) return;
    setPrefs(next); setMsg(undefined);
    savePicksPrefs(next).catch((e) => setMsg(e instanceof Error ? `Збережено лише тут: ${e.message}` : 'Збережено лише тут'));
  };
  const [time, setTime] = useState(prefs.time);
  useEffect(() => setTime(prefs.time), [prefs.time]);
  return (
    <section className="rounded-2xl bg-surface p-4 shadow-sm">
      <h3 className="mb-1 font-semibold">🎯 Нагадування обрати рутини</h3>
      <p className="mb-3 text-sm text-slate-500">Щодня в обраний час на <b>телефон</b> приходить push «Оберіть, що робите сьогодні»; дотик відкриває список рутин у додатку, де ви відмічаєте потрібні. Якщо на цей день уже щось обрано, не надсилається. Налаштування спільні для всіх пристроїв; телефон має відкрити додаток хоча б раз після оновлення.</p>
      <label className="mb-2 flex items-center justify-between gap-3">
        <span className="text-sm">Надсилати щодня</span>
        <input type="checkbox" className="size-5 accent-indigo-600" checked={prefs.on} onChange={(e) => apply({ ...prefs, on: e.target.checked })} />
      </label>
      <label className="flex items-center justify-between gap-3">
        <span className="text-sm">Час</span>
        <input type="time" value={time} disabled={!prefs.on} onChange={(e) => { setTime(e.target.value); if (isTimeStr(e.target.value)) apply({ ...prefs, time: e.target.value }); }} className="h-11 rounded-xl border border-slate-200 bg-surface px-3 disabled:opacity-50" aria-label="Час нагадування про рутини" />
      </label>
      {msg && <p className="mt-2 text-sm text-amber-700">{msg}</p>}
    </section>
  );
}

/** Коридор сповіщень: початок і кінець; поза ним — тихий режим (нічого не приходить і не лунає). Спільний для всіх пристроїв. */
function WindowSection() {
  const [win, setWin] = useState<NotifyWindow>(loadWindow);
  const [msg, setMsg] = useState<string>();
  useEffect(() => { void fetchWindow().then((w) => w && setWin(w)); }, []);
  const change = (patch: Partial<NotifyWindow>) => {
    const next = { ...win, ...patch };
    setWin(next);
    if (!validWindow(next)) { setMsg('Початок має бути раніше за кінець (в межах однієї доби).'); return; }
    setMsg(undefined);
    saveWindow(next).catch((e) => setMsg(e instanceof Error ? `Збережено лише тут: ${e.message}` : 'Збережено лише тут'));
  };
  return (
    <div>
      <h4 className="mb-1 text-sm font-semibold">🌙 Коридор сповіщень</h4>
      <p className="mb-3 text-sm text-slate-500">Сповіщення приходять лише з початку до кінця коридору; поза ним — тихий режим: жодних push, системних сповіщень і звуків. Пропущене вночі зранку не повторюється. Налаштування спільні для всіх пристроїв.</p>
      <div className="flex items-center justify-between gap-3">
        <label className="flex flex-1 flex-col gap-1 text-sm">Початок
          <input type="time" value={win.start} onChange={(e) => change({ start: e.target.value })} className="h-11 rounded-xl border border-slate-200 bg-surface px-3" aria-label="Початок коридору сповіщень" />
        </label>
        <label className="flex flex-1 flex-col gap-1 text-sm">Кінець
          <input type="time" value={win.end} onChange={(e) => change({ end: e.target.value })} className="h-11 rounded-xl border border-slate-200 bg-surface px-3" aria-label="Кінець коридору сповіщень" />
        </label>
      </div>
      {msg && <p className="mt-2 text-sm text-amber-700">{msg}</p>}
    </div>
  );
}

/** Один блок «Сповіщення»: push, коридор і показ нагадувань у додатку. */
function NotificationsSection() {
  const { data, setNotifications } = useStore();
  const [perm, setPerm] = useState<Perm>(permission());
  return (
    <section className="flex flex-col gap-5 rounded-2xl bg-surface p-4 shadow-sm">
      <h3 className="font-semibold">🔔 Сповіщення</h3>
      <PushSection />
      <hr className="border-slate-200" />
      <WindowSection />
      <hr className="border-slate-200" />
      <div>
        <h4 className="mb-2 text-sm font-semibold">Нагадування в додатку</h4>
        <label className="mb-2 flex items-center justify-between gap-3">
          <span className="text-sm">Показувати нагадування</span>
          <input type="checkbox" className="size-5 accent-indigo-600" checked={data.settings.notificationsEnabled} onChange={(e) => setNotifications(e.target.checked)} />
        </label>
        <p className="mb-3 text-sm text-slate-500">{PERM_TEXT[perm]}</p>
        {perm === 'default' && <Btn variant="soft" onClick={async () => setPerm(await requestPermission())}>Дозволити системні сповіщення</Btn>}
        <p className="mt-2 text-xs text-slate-400">Усередині додатка нагадування показуються самі; коли він закритий, їх надсилає push.</p>
      </div>
    </section>
  );
}

function PushSection() {
  const [on, setOn] = useState(pushEnabled);
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<void>, done: string) => {
    setBusy(true); setMsg(undefined);
    try { await f(); setMsg({ ok: true, text: done }); } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Помилка' }); }
    setOn(pushEnabled()); setBusy(false);
  };
  return (
    <div>
      <h4 className="mb-1 text-sm font-semibold">Push (коли додаток закритий)</h4>
      <p className="mb-3 text-sm text-slate-500">Усі нагадування (за 5 хв до початку) і сигнали таймера приходять від Routine VdM на кожен ввімкнений пристрій, навіть коли додаток закритий; Apple Watch дублює їх з iPhone. Календар Google при цьому мовчить.</p>
      {!pushConfigured ? <p className="text-sm text-amber-700">Не налаштовано: збірка без адреси сервера push (VITE_PUSH_URL), див. README.</p>
        : !pushSupported() ? <p className="text-sm text-amber-700">Тут push недоступний. На iPhone спершу додайте додаток «На екран Додому» (iOS 16.4+) і відкрийте його з іконки.</p>
        : (
          <>
            <p className="mb-2 text-sm"><b>{on ? 'Увімкнено на цьому пристрої' : 'Вимкнено на цьому пристрої'}</b></p>
            <div className="flex flex-wrap gap-2">
              {on ? (
                <>
                  <Btn variant="soft" disabled={busy} onClick={() => void run(sendTestPush, 'Тест надіслано — він має прийти за кілька секунд')}>Надіслати тест</Btn>
                  <Btn variant="ghost" disabled={busy} onClick={() => void run(disablePush, 'Вимкнено')}>Вимкнути</Btn>
                </>
              ) : <Btn variant="primary" disabled={busy} onClick={() => void run(enablePush, 'Увімкнено')}>Увімкнути push на цьому пристрої</Btn>}
            </div>
          </>
        )}
      {msg && <p className={`mt-2 text-sm ${msg.ok ? 'text-emerald-700' : 'text-rose-600'}`}>{msg.text}</p>}
    </div>
  );
}

function CalendarSection() {
  const c = useCalendar();
  const text = { off: 'Вимкнено', idle: 'Синхронізовано', syncing: 'Оновлення календаря…', 'needs-auth': 'Потрібен вхід у Google', offline: 'Немає мережі', error: 'Помилка' } as const;
  return (
    <details className="group pb-2">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 font-semibold [&::-webkit-details-marker]:hidden"><span>📅 Google Календар</span><span className="text-slate-400 transition-transform group-open:rotate-90" aria-hidden>›</span></summary>
      <p className="mb-3 text-sm text-slate-500">Справи з Routine VdM зʼявляються в основному календарі вашого акаунта (колір за категорією, сповіщення — від Routine VdM, календар їх не дублює). Повна двостороння синхронізація: зміни справ у Routine потрапляють у календар, а перенесення, редагування та видалення в календарі — у Routine. Нові події календаря зʼявляються як разові справи. Автоматична перевірка кожні 5 хв, поки додаток відкритий (кнопка «↻» — вручну).</p>
      {c.cfg.enabled ? (
        <>
          <p className="mb-1 text-sm"><b>{text[c.status]}</b>{c.cfg.lastSync && c.status === 'idle' ? ` · ${new Date(c.cfg.lastSync).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' })}` : ''}{c.last && c.status === 'idle' ? ` · у календар +${c.last.created} ~${c.last.updated} −${c.last.deleted}; з календаря: перенесено ${c.last.moved}, пропущено ${c.last.skipped}, нових ${c.last.imported}; змін у події календаря ${c.last.pushedBack}` : ''}</p>
          {c.message && <p className="mb-2 text-sm text-rose-600">{c.message}</p>}
          <label className="mb-3 flex items-center gap-2 text-sm">Горизонт:
            <select value={c.cfg.days} onChange={(e) => c.setDays(Number(e.target.value))} className="h-10 rounded-xl border border-slate-200 bg-surface px-2">
              <option value={14}>14 днів</option><option value={30}>30 днів</option><option value={60}>60 днів</option>
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            <Btn variant="soft" disabled={c.status === 'syncing'} onClick={c.syncNow}>{c.status === 'needs-auth' ? 'Увійти знову' : '↻ Оновити'}</Btn>
            <Btn variant="ghost" onClick={() => void c.disable(false)}>Вимкнути</Btn>
            <Btn variant="danger" onClick={() => void c.disable(true)}>Вимкнути й видалити події</Btn>
          </div>
        </>
      ) : (
        <Btn variant="primary" onClick={c.enable}>Підключити Google Календар</Btn>
      )}
    </details>
  );
}

function TrelloSection() {
  const t = useTrello();
  const [key, setKey] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const { enabled } = t.cfg;
  const { refreshMeta } = t;
  useEffect(() => { if (enabled) refreshMeta(); }, [enabled, refreshMeta]);
  const text = { off: 'Вимкнено', idle: 'Синхронізовано', syncing: 'Синхронізація…', 'needs-auth': 'Ключ або токен недійсні', offline: 'Немає мережі', error: 'Помилка' } as const;
  const input = 'mb-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-indigo-500';
  return (
    <details className="group pb-2">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 font-semibold [&::-webkit-details-marker]:hidden"><span>📋 Trello</span><span className="text-slate-400 transition-transform group-open:rotate-90" aria-hidden>›</span></summary>
      <p className="mb-3 text-sm text-slate-500">Картки з терміном зʼявляються як справи (з нагадуваннями), позначка «виконано» і перенесення синхронізуються в обидва боки. Прострочені картки нагадують раз на день. Додаток нічого не видаляє й не архівує в Trello.</p>
      {t.cfg.enabled ? (
        <>
          <p className="mb-1 text-sm"><b>{text[t.status]}</b>{t.cfg.lastSync && t.status === 'idle' ? ` · ${new Date(t.cfg.lastSync).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' })}` : ''}{t.last && t.status === 'idle' ? ` · нових ${t.last.imported}, змін з Trello ${t.last.pulled}, у Trello ${t.last.pushed + t.last.created}` : ''}</p>
          {t.message && <p className="mb-2 text-sm text-rose-600">{t.message}</p>}
          <div className="mb-3">
            <div className="mb-1 flex items-center justify-between text-xs font-medium text-slate-500"><span>Дошки для синхронізації</span><button className="text-indigo-600" onClick={t.refreshMeta}>оновити список</button></div>
            {t.cfg.knownBoards.length === 0 && <p className="text-sm text-slate-400">Завантаження дошок…</p>}
            {t.cfg.knownBoards.map((b) => (
              <label key={b.id} className="flex items-center gap-2 py-1 text-sm">
                <input type="checkbox" className="size-4 accent-indigo-600" checked={t.cfg.boards.includes(b.id)} onChange={() => t.toggleBoard(b.id)} />
                <span className="min-w-0 flex-1 truncate">{b.name}</span>
              </label>
            ))}
          </div>
          <label className="mb-3 block text-sm">
            <span className="mb-1 block text-xs font-medium text-slate-500">Список для нових справ із Routine VdM (необовʼязково)</span>
            <select value={t.cfg.targetList ?? ''} onChange={(e) => t.setTargetList(e.target.value)} className="h-11 w-full rounded-xl border border-slate-200 bg-surface px-2">
              <option value="">Не створювати картки в Trello</option>
              {t.cfg.knownBoards.filter((b) => t.cfg.boards.includes(b.id)).map((b) => (
                <optgroup key={b.id} label={b.name}>
                  {t.cfg.knownLists.filter((l) => l.boardId === b.id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            <Btn variant="soft" disabled={t.status === 'syncing'} onClick={t.syncNow}>↻ Синхронізувати</Btn>
            <Btn variant="ghost" onClick={t.disconnect}>Відключити</Btn>
          </div>
        </>
      ) : (
        <>
          <ol className="mb-3 list-decimal pl-5 text-sm text-slate-600">
            <li>На <a className="text-indigo-600 underline" href="https://trello.com/power-ups/admin" target="_blank" rel="noreferrer">trello.com/power-ups/admin</a> створіть Power-Up (назва Routine VdM), відкрийте <b>API key</b> → Generate a new API Key.</li>
            <li>У полі <b>Allowed origins</b> додайте адресу цього додатка ({location.origin}).</li>
            <li>Вставте API key нижче, натисніть «Отримати токен», дозвольте доступ і скопіюйте токен.</li>
          </ol>
          <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="API key" className={input} />
          <a className={`mb-2 block text-sm ${key.trim() ? 'text-indigo-600 underline' : 'pointer-events-none text-slate-300'}`} href={key.trim() ? authorizeUrl(key.trim()) : undefined} target="_blank" rel="noreferrer">Отримати токен →</a>
          <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="Token" className={input} />
          {t.message && <p className="mb-2 text-sm text-rose-600">{t.message}</p>}
          <Btn variant="primary" disabled={!key.trim() || !token.trim() || busy} onClick={async () => { setBusy(true); await t.connect(key, token); setBusy(false); }}>Підключити Trello</Btn>
          <p className="mt-2 text-xs text-slate-400">Ключ і токен зберігаються лише в цьому браузері; на кожному пристрої вводяться окремо. Відкликати доступ: Trello → Settings → Applications.</p>
        </>
      )}
    </details>
  );
}

function ThemeSection() {
  const [theme, setState] = useState<Theme>(loadTheme);
  const pick = (t: Theme) => { setTheme(t); setState(t); };
  return (
    <section className="rounded-2xl bg-surface p-4 shadow-sm">
      <h3 className="mb-2 font-semibold">Тема</h3>
      <div role="group" aria-label="Тема" className="flex gap-1 rounded-xl bg-slate-200/70 p-1">
        {([['light', '☀️ Світла'], ['dark', '🌙 Темна']] as const).map(([id, label]) => (
          <button key={id} aria-pressed={theme === id} onClick={() => pick(id)} className={`min-h-11 flex-1 rounded-lg text-sm ${theme === id ? 'bg-surface font-semibold shadow-sm' : 'text-slate-500'}`}>{label}</button>
        ))}
      </div>
    </section>
  );
}

/** Інтеграції списком: Google Drive, Календар, Trello — кожна розгортається по дотику. */
function IntegrationsSection() {
  return (
    <section className="rounded-2xl bg-surface px-4 py-2 shadow-sm">
      <h3 className="pt-2 font-semibold">🔗 Інтеграції</h3>
      <div className="divide-y divide-slate-200">
        <SyncSection />
        <CalendarSection />
        <TrelloSection />
      </div>
    </section>
  );
}

export function SettingsView() {
  const { data, importData, persistError } = useStore();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const download = () => {
    const url = URL.createObjectURL(new Blob([exportJson(data)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `routine-${today()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      importData(JSON.parse(await f.text()));
      setMsg({ ok: true, text: 'Дані імпортовано.' });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Не вдалося імпортувати файл' });
    }
    if (file.current) file.current.value = '';
  };

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {persistError && <div className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">Не вдалося зберегти дані у браузері (сховище заповнене або вимкнене). Зробіть експорт у JSON.</div>}
      <ThemeSection />
      <NotificationsSection />
      <PicksReminderSection />
      <IntegrationsSection />
      <section className="rounded-2xl bg-surface p-4 shadow-sm">
        <h3 className="mb-2 font-semibold">Дані</h3>
        <p className="mb-3 text-sm text-slate-500">Копія зберігається локально в цьому браузері й працює офлайн. Резервна копія — експорт/імпорт JSON.</p>
        <div className="flex flex-wrap gap-2">
          <Btn variant="ghost" onClick={download}>⬇ Експорт JSON</Btn>
          <Btn variant="ghost" onClick={() => file.current?.click()}>⬆ Імпорт JSON</Btn>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        </div>
        {msg && <p className={`mt-2 text-sm ${msg.ok ? 'text-emerald-600' : 'text-rose-600'}`}>{msg.text}</p>}
        <p className="mt-2 text-xs text-slate-400">Імпорт замінює всі поточні дані (і на синхронізованих пристроях теж).</p>
      </section>
      <p className="text-center text-xs text-slate-400">{data.items.length} справ · v1</p>
    </div>
  );
}
