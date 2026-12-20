import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import type { DateStr, Occurrence } from './types';
import { today } from './lib/date';
import { DayView } from './components/DayView';
import { WeekView } from './components/WeekView';
import { WorkView } from './components/WorkView';
import { LabView } from './components/LabView';
import { VdmView } from './components/VdmView';
import { CalendarView } from './components/CalendarView';
import { useLab } from './lab';
import { useVdm } from './vdm';
import { SettingsView } from './components/SettingsView';
import { ItemForm, type Kind } from './components/ItemForm';
import { OccSheet } from './components/OccSheet';
import { useReminders } from './components/useReminders';
import { useSession } from './components/useSession';
import { usePushSync } from './components/usePushSync';
import { ReminderDialog, TimerBars } from './components/SessionUi';
import { SubTabs, cx } from './components/ui';
import { usePhone } from './components/usePhone';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useSync } from './sync';

// Графіки (recharts) важкі — вантажимо вкладку «Прогрес» лише коли її відкрито.
const StatsView = lazy(() => import('./components/StatsView').then((m) => ({ default: m.StatsView })));

type RoutineSub = 'day' | 'week';
type WorkSub = 'trello' | 'lab' | 'vdm' | 'cal';
type Tab = 'routine' | 'work' | 'stats' | 'settings';
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'routine', label: 'Routine', icon: '✅' },
  { id: 'work', label: 'Work', icon: '💼' },
  { id: 'stats', label: 'Прогрес', icon: '📈' },
  { id: 'settings', label: 'Ще', icon: '⚙️' },
];

const ROUTINE_SUBS: { id: RoutineSub; label: string }[] = [
  { id: 'day', label: '☀️ День' },
  { id: 'week', label: '🗓️ Тиждень' },
];

/** Каркас: вкладки, нижня/бічна навігація, нагадування, таймери, модальні вікна. */
export function App() {
  const [tab, setTab] = useState<Tab>('routine');
  const phone = usePhone();
  const [routineSubChosen, setRoutineSub] = useState<RoutineSub>('day');
  const routineSub: RoutineSub = phone ? 'day' : routineSubChosen; // на телефоні лише «День»
  const [workSub, setWorkSub] = useState<WorkSub>('lab');
  const [date, setDate] = useState<DateStr>(today());
  const [occ, setOcc] = useState<Occurrence | null>(null);
  const [form, setForm] = useState<{ id?: string; category?: string; kind?: Kind } | null>(null);
  const { toasts, dismiss, prompts, closePrompt, openPrompt } = useReminders();
  const openPicks = useCallback(() => { setTab('routine'); setRoutineSub('day'); setDate(today()); }, []);
  const session = useSession(openPrompt, openPicks);
  usePushSync();
  const sync = useSync();
  const lab = useLab();
  const vdm = useVdm();

  // Після півночі «сьогодні» перемикається само, якщо додаток лишався відкритим.
  useEffect(() => {
    let last = today();
    const iv = setInterval(() => {
      const n = today();
      if (n !== last) { setDate((d) => (d === last ? n : d)); last = n; }
    }, 30_000);
    return () => clearInterval(iv);
  }, []);

  // Клавіші на комп'ютері: 1–4 — вкладки, N — нова справа, T — сьогодні.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) || occ || form) return;
      const i = Number(e.key);
      if (i >= 1 && i <= TABS.length) setTab(TABS[i - 1]!.id);
      else if (e.key === 'n') { e.preventDefault(); setForm({}); }
      else if (e.key === 't') setDate(today());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [occ, form]);

  // Бейдж Work = критичне в Laboratory + нове з сайту Val del Mar (поки не відкрито його підвкладку).
  const vdmBadge = tab === 'work' && workSub === 'vdm' ? 0 : vdm.unseen;
  const workBadge = lab.critical + vdmBadge;
  const goDay = (d: DateStr) => { setDate(d); setRoutineSub('day'); setTab('routine'); };

  return (
    <div className="mx-auto flex h-full max-w-[110rem] flex-col md:flex-row">
      <nav aria-label="Навігація" className="safe-b fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-surface/95 backdrop-blur md:static md:w-56 md:flex-col md:gap-1 md:border-r md:border-t-0 md:bg-transparent md:p-3 md:pt-6">
        <div className="hidden px-3 pb-4 text-xl font-bold text-indigo-600 md:block">Routine VdM</div>
        {TABS.map((t, i) => (
          <button key={t.id} onClick={() => setTab(t.id)} aria-current={tab === t.id} title={`Клавіша ${i + 1}`} className={cx('flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-center text-[11px] leading-tight md:min-h-11 md:flex-none md:flex-row md:justify-start md:gap-3 md:rounded-xl md:px-3 md:text-sm', tab === t.id ? 'font-semibold text-indigo-600 md:bg-indigo-50' : 'text-slate-500 md:hover:bg-slate-100')}>
            <span className="relative text-lg md:text-base">{t.icon}{t.id === 'work' && workBadge > 0 && <i className="absolute -right-2 -top-1 grid min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold not-italic leading-4 text-white">{workBadge > 99 ? '99+' : workBadge}</i>}</span>{t.label}
          </button>
        ))}
      </nav>

      <main className="safe-t flex-1 overflow-y-auto px-4 pb-28 pt-4 md:px-8 md:pb-8 md:pt-6">
        {sync.enabled && (
          <button onClick={sync.syncNow} className={cx('mb-3 ml-auto flex items-center gap-1.5 rounded-full px-3 py-1 text-xs', sync.status === 'idle' ? 'bg-emerald-50 text-emerald-700' : sync.status === 'syncing' ? 'bg-slate-100 text-slate-600' : 'bg-amber-50 text-amber-800')}>
            ☁ {{ idle: 'Синхронізовано', syncing: 'Синхронізація…', 'needs-auth': 'Увійти в Google', offline: 'Офлайн', error: 'Помилка синхронізації', off: '' }[sync.status]}
          </button>
        )}
        <ErrorBoundary key={tab}>
        {tab === 'routine' && (
          <>
            {!phone && <SubTabs label="Routine" value={routineSub} onChange={setRoutineSub} tabs={ROUTINE_SUBS} />}
            {routineSub === 'day'
              ? <DayView date={date} setDate={setDate} onOpen={setOcc} onNew={() => setForm({})} onNewPick={() => setForm({ kind: 'pick' })} onEditItem={(id) => setForm({ id })} onPrompt={openPrompt} />
              : <WeekView date={date} setDate={setDate} onOpen={setOcc} goDay={goDay} />}
          </>
        )}
        {tab === 'work' && (
          <>
            <SubTabs label="Work" value={workSub} onChange={setWorkSub} tabs={[
              { id: 'lab', label: '🧪 Laboratory VdM', badge: lab.critical },
              { id: 'vdm', label: '🎨 Val del Mar', badge: vdmBadge },
              { id: 'cal', label: '📅 Календар' },
              { id: 'trello', label: '📋 Trello' },
            ]} />
            {workSub === 'trello' && <WorkView onOpen={setOcc} onOpenSettings={() => setTab('settings')} />}
            {workSub === 'lab' && <LabView />}
            {workSub === 'vdm' && <VdmView />}
            {workSub === 'cal' && <CalendarView onOpenSettings={() => setTab('settings')} />}
          </>
        )}
        {tab === 'stats' && <Suspense fallback={<div className="p-8 text-center text-slate-400">Завантаження…</div>}><StatsView /></Suspense>}
        {tab === 'settings' && <SettingsView />}
        </ErrorBoundary>
      </main>

      {/* «+» лише в Routine; піднімається над панелями запущених таймерів. */}
      {tab === 'routine' && (
        <button aria-label="Додати справу" title="Нова справа (N)" onClick={() => setForm({})} className={cx('safe-b fixed right-4 z-30 grid size-14 place-items-center rounded-full bg-indigo-600 text-3xl text-white shadow-lg active:scale-95 md:bottom-8 md:right-8', ['bottom-20', 'bottom-40', 'bottom-[15rem]', 'bottom-[21rem]'][Math.min(session.timers.length, 3)])}>+</button>
      )}

      <div className="fixed inset-x-3 top-3 z-[60] flex flex-col gap-2 md:left-auto md:w-96" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="flex items-start gap-3 rounded-2xl bg-slate-900 p-3 text-white shadow-xl dark:bg-slate-200">
            <span className="text-xl">🔔</span>
            <div className="min-w-0 flex-1"><div className="truncate font-medium">{t.title}</div><div className="text-sm text-slate-300 dark:text-slate-700">{t.body}</div></div>
            <button aria-label="Закрити" onClick={() => dismiss(t.id)} className="px-1 text-slate-400">✕</button>
          </div>
        ))}
      </div>

      {session.timers.length > 0 && <TimerBars timers={session.timers} now={session.now} onFinish={session.stop} />}
      {prompts[0] && (
        <ReminderDialog
          occ={prompts[0]}
          running={session.timers.some((t) => t.key === prompts[0]!.key)}
          onStart={() => { session.start(prompts[0]!); closePrompt(prompts[0]!.key); }}
          onFinish={() => { session.complete(prompts[0]!.key); closePrompt(prompts[0]!.key); }}
          onClose={() => closePrompt(prompts[0]!.key)}
        />
      )}
      {occ && <OccSheet occ={occ} onClose={() => setOcc(null)} onEditItem={(id) => { setOcc(null); setForm({ id }); }} running={session.timers.some((t) => t.key === occ.key)} onContinue={(o) => session.start(o)} />}
      {form && <ItemForm itemId={form.id} defaultCategory={form.category} defaultKind={form.kind} defaultDate={date} onClose={() => setForm(null)} />}
    </div>
  );
}
