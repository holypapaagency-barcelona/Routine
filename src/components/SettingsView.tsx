import { useRef, useState } from 'react';
import { exportJson } from '../lib/storage';
import { permission, requestPermission, type Perm } from '../lib/notify';
import { today } from '../lib/date';
import { useStore } from '../store';
import { useSync } from '../sync';
import { useCalendar } from '../calendar';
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
    <section className="rounded-2xl bg-white p-4 shadow-sm">
      <h3 className="mb-1 font-semibold">Синхронізація (Google Drive)</h3>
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
    </section>
  );
}

function CalendarSection() {
  const c = useCalendar();
  const text = { off: 'Вимкнено', idle: 'Синхронізовано', syncing: 'Оновлення календаря…', 'needs-auth': 'Потрібен вхід у Google', offline: 'Немає мережі', error: 'Помилка' } as const;
  return (
    <section className="rounded-2xl bg-white p-4 shadow-sm">
      <h3 className="mb-1 font-semibold">Google Календар</h3>
      <p className="mb-3 text-sm text-slate-500">Справи з Routine зʼявляються в основному календарі вашого акаунта (колір за категорією, нагадування — нативні, працюють і при закритому додатку). Повна двостороння синхронізація: зміни справ у Routine потрапляють у календар, а перенесення, редагування та видалення в календарі — у Routine. Нові події календаря зʼявляються як разові справи. Перевірка раз на 2 хв, поки додаток відкритий.</p>
      {c.cfg.enabled ? (
        <>
          <p className="mb-1 text-sm"><b>{text[c.status]}</b>{c.cfg.lastSync && c.status === 'idle' ? ` · ${new Date(c.cfg.lastSync).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' })}` : ''}{c.last && c.status === 'idle' ? ` · у календар +${c.last.created} ~${c.last.updated} −${c.last.deleted}; з календаря: перенесено ${c.last.moved}, пропущено ${c.last.skipped}, нових ${c.last.imported}; змін у події календаря ${c.last.pushedBack}` : ''}</p>
          {c.message && <p className="mb-2 text-sm text-rose-600">{c.message}</p>}
          <div className="mb-3">
            <div className="mb-1 flex items-center justify-between text-xs font-medium text-slate-500"><span>Додаткові календарі (читання{'\u00A0'}і{'\u00A0'}запис, де дозволено)</span><button className="text-indigo-600" onClick={c.refreshCalendars}>оновити список</button></div>
            {c.cfg.known.length === 0 && <p className="text-sm text-slate-400">Список завантажиться після першої синхронізації.</p>}
            {c.cfg.known.map((k) => (
              <label key={k.id} className="flex items-center gap-2 py-1 text-sm">
                <input type="checkbox" className="size-4 accent-indigo-600" checked={c.cfg.calendars.includes(k.id)} onChange={() => c.toggleCalendar(k.id)} />
                <span className="min-w-0 flex-1 truncate">{k.summary}</span>
                <span className="text-xs text-slate-400">{k.role === 'owner' || k.role === 'writer' ? 'редагування' : 'лише читання'}</span>
              </label>
            ))}
          </div>
          <label className="mb-3 flex items-center gap-2 text-sm">Горизонт:
            <select value={c.cfg.days} onChange={(e) => c.setDays(Number(e.target.value))} className="h-10 rounded-xl border border-slate-200 bg-white px-2">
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
    </section>
  );
}

export function SettingsView() {
  const { data, importData, clearAll, loadDemo, setNotifications, persistError } = useStore();
  const [perm, setPerm] = useState<Perm>(permission());
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState<'clear' | 'demo' | null>(null);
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
      <SyncSection />
      <CalendarSection />
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h3 className="mb-2 font-semibold">Нагадування</h3>
        <label className="mb-2 flex items-center justify-between gap-3">
          <span className="text-sm">Показувати нагадування</span>
          <input type="checkbox" className="size-5 accent-indigo-600" checked={data.settings.notificationsEnabled} onChange={(e) => setNotifications(e.target.checked)} />
        </label>
        <p className="mb-3 text-sm text-slate-500">{PERM_TEXT[perm]}</p>
        {perm === 'default' && <Btn variant="soft" onClick={async () => setPerm(await requestPermission())}>Дозволити системні сповіщення</Btn>}
        <p className="mt-2 text-xs text-slate-400">Нагадування спрацьовують, поки додаток відкритий або працює у фоні. Закритий браузер сповіщень не покаже (обмеження веб-платформи без push-сервера).</p>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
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

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h3 className="mb-2 font-semibold">Стартові дані</h3>
        <div className="flex flex-wrap gap-2">
          {confirm === 'demo' ? <Btn variant="danger" onClick={() => { loadDemo(); setConfirm(null); }}>Так, замінити демо-даними</Btn> : <Btn variant="ghost" onClick={() => setConfirm('demo')}>Завантажити демо</Btn>}
          {confirm === 'clear' ? <Btn variant="danger" onClick={() => { clearAll(); setConfirm(null); }}>Так, видалити все</Btn> : <Btn variant="danger" onClick={() => setConfirm('clear')}>Очистити все</Btn>}
        </div>
      </section>
      <p className="text-center text-xs text-slate-400">{data.items.length} справ · v1</p>
    </div>
  );
}
