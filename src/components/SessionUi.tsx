import type { Occurrence } from '../types';
import { elapsedSec, fmtClock, remainingSec, type TimerState } from '../lib/timer';
import { Btn, Modal, cx } from './ui';

/** Popup for a due reminder: «Почати» runs the countdown, «Завершити» closes the task. */
export function ReminderDialog({ occ, running, onStart, onFinish, onClose }: { occ: Occurrence; running: boolean; onStart: () => void; onFinish: () => void; onClose: () => void }) {
  return (
    <Modal title="🔔 Нагадування" onClose={onClose}>
      <div className="mb-1 text-xl font-semibold">{occ.item.title}</div>
      <div className="mb-5 text-slate-500">{[occ.time, occ.durationMin > 0 ? `${occ.durationMin} хв` : 'без ліміту часу'].filter(Boolean).join(' · ')}</div>
      <div className="flex gap-2">
        <Btn variant="primary" className="min-h-14 flex-1 text-base" onClick={onStart}>▶ {running ? 'Триває' : 'Почати'}</Btn>
        <Btn variant="ghost" className="min-h-14 flex-1 text-base" onClick={onFinish}>✓ Завершити</Btn>
      </div>
      <button onClick={onClose} className="mt-3 w-full text-center text-sm text-slate-400">Пізніше</button>
    </Modal>
  );
}

/** Панель запущених таймерів (їх може бути кілька): відлік кожного, червоніє й сигналить кожні 5 хв після часу, «Завершити» окремо. */
export function TimerBars({ timers, now, onFinish }: { timers: readonly TimerState[]; now: number; onFinish: (key: string) => void }) {
  return (
    <div className="fixed inset-x-2 bottom-[4.5rem] z-40 flex max-h-[45vh] flex-col gap-2 overflow-y-auto md:bottom-4 md:left-auto md:right-4 md:w-96" aria-live="off">
      {timers.map((timer) => {
        const rem = remainingSec(timer, now);
        const over = rem !== null && rem <= 0;
        return (
          <div key={timer.key} className={cx('flex items-center gap-3 rounded-2xl p-3 text-white shadow-xl', over ? 'animate-pulse bg-rose-600' : 'bg-indigo-700')}>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{over ? '⏰ Час вийшов · ' : ''}{timer.title}</div>
              <div className="text-3xl font-bold tabular-nums leading-tight">
                {rem === null ? fmtClock(elapsedSec(timer, now)) : `${over ? '+' : ''}${fmtClock(rem)}`}
              </div>
              {rem === null && <div className="text-xs text-indigo-200">секундомір</div>}
            </div>
            <button onClick={() => onFinish(timer.key)} className="min-h-12 rounded-xl bg-white px-4 font-semibold text-slate-900 active:scale-95">Завершити</button>
          </div>
        );
      })}
    </div>
  );
}
