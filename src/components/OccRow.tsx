import type { Occurrence, Status } from '../types';
import { categoryOf } from '../types';
import { fmtDay, today } from '../lib/date';
import { LEVEL_LABEL, LEVEL_TEXT, levelOf, pctOf } from '../lib/progress';
import { score } from '../lib/stats';
import { STATUS_STYLE, cx } from './ui';

const NEXT: Record<Status, Status> = { pending: 'done', done: 'pending', partial: 'done', skipped: 'pending' };

/** Рядок справи: статус, час, категорія, перенесення, час за таймером, прострочення. */
export function OccRow({
  occ, onToggle, onOpen, onStart, selected, selecting, compact,
}: {
  occ: Occurrence;
  onToggle?: (o: Occurrence, s: Status) => void;
  onOpen: (o: Occurrence) => void;
  /** «▶» — відкрити вікно «Почати / Завершити» (таймер) для справи. */
  onStart?: (o: Occurrence) => void;
  selected?: boolean;
  selecting?: boolean;
  compact?: boolean;
}) {
  const cat = categoryOf(occ.item.category);
  const st = STATUS_STYLE[occ.status];
  const ghost = !!occ.ghost;
  const overdue = !ghost && occ.status === 'pending' && occ.date < today();
  /** Прострочена або пропущена: рожевий фон у червоній рамці. */
  const missed = overdue || (!ghost && occ.status === 'skipped');
  return (
    <div className={cx('flex items-center gap-2 rounded-2xl border p-2 pl-3 shadow-sm', missed ? 'border-rose-300 border-l-4 border-l-rose-500 bg-rose-50' : 'bg-surface', selected ? 'border-indigo-500 ring-2 ring-indigo-100' : !missed && 'border-slate-200', ghost && 'opacity-60')}>
      <button
        aria-label={selecting ? 'Вибрати' : 'Змінити статус'}
        disabled={ghost}
        onClick={() => onToggle?.(occ, NEXT[occ.status])}
        className={cx('grid size-10 shrink-0 place-items-center rounded-full text-base font-bold', selecting ? (selected ? 'bg-indigo-600 text-white' : 'border-2 border-slate-300 text-transparent') : st.chip)}
      >
        {selecting ? '✓' : st.icon}
      </button>
      <button onClick={() => onOpen(occ)} className="min-w-0 flex-1 py-1 text-left">
        <div className={cx('truncate font-medium', (occ.status === 'done' || ghost) && 'text-slate-400 line-through')}>{occ.item.title}</div>
        <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
          {occ.time && <span className="tabular-nums">{occ.time}</span>}
          {!compact && occ.durationMin > 0 && <span>{occ.durationMin} хв</span>}
          <span className="inline-flex items-center gap-1"><i className="inline-block size-2 rounded-full" style={{ background: cat.color }} />{cat.label}</span>
          {occ.movedFrom && <span className="text-indigo-600">↪ з {fmtDay(occ.movedFrom)}</span>}
          {ghost && <span className="text-indigo-600">→ {fmtDay(occ.ghost!.to)}{occ.ghost!.time ? ` ${occ.ghost!.time}` : ''}</span>}
          {occ.spentSec ? (
            occ.durationMin > 0 && occ.status !== 'pending' ? (
              <span className={cx('font-medium', LEVEL_TEXT[levelOf(score(occ))])}>⏱ {Math.max(1, Math.round(occ.spentSec / 60))} з {occ.durationMin} хв · {pctOf(score(occ))}% {LEVEL_LABEL[levelOf(score(occ))]}</span>
            ) : <span className="text-indigo-600">⏱ {Math.max(1, Math.round(occ.spentSec / 60))} хв</span>
          ) : null}
          {overdue && <span className="rounded-full bg-rose-100 px-2 font-medium text-rose-700">⏰ прострочено</span>}
          {occ.status === 'partial' && <span className="text-amber-600">частково</span>}
          {occ.status === 'skipped' && <span className="text-rose-600">пропущено</span>}
        </div>
      </button>
      {onStart && !selecting && !ghost && occ.status === 'pending' && (
        <button aria-label={`Почати: ${occ.item.title}`} onClick={() => onStart(occ)} className="grid size-10 shrink-0 place-items-center rounded-full bg-indigo-600 text-white active:scale-95">▶</button>
      )}
    </div>
  );
}
