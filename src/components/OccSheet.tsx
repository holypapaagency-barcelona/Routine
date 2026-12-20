import { useState } from 'react';
import type { Occurrence, Status } from '../types';
import { addDays, fmtDay, isDateStr, isTimeStr } from '../lib/date';
import { STATUS_LABEL } from '../lib/schedule';
import { useStore } from '../store';
import { fmtSpent, remainingPlanMin } from '../lib/timer';
import { Btn, Field, Modal, STATUS_STYLE, cx, inputCls } from './ui';

const STATUSES: Status[] = ['done', 'partial', 'skipped', 'pending'];

/**
 * Картка однієї справи: статус, перенесення на інший день/час, тривалість.
 * `onContinue` — запустити таймер на решту запланованого часу; витрачене додається до вже записаного.
 */
export function OccSheet({ occ, onClose, onEditItem, onContinue, running }: { occ: Occurrence; onClose: () => void; onEditItem: (id: string) => void; onContinue?: (o: Occurrence) => void; running?: boolean }) {
  const { setStatus, move, resetMove, patch } = useStore();
  const [date, setDate] = useState(occ.date);
  const [time, setTime] = useState(occ.time ?? '');
  const [dur, setDur] = useState(String(occ.durationMin));

  const timeOk = time === '' || isTimeStr(time);
  const durN = Number(dur);
  const durOk = Number.isFinite(durN) && durN >= 0 && durN <= 1440;
  const dateOk = isDateStr(date);
  // «Почати» / «Продовжити»: таймер на решту плану (0 = секундомір).
  const left = remainingPlanMin(occ.durationMin, occ.spentSec);
  const canRun = !!onContinue && !occ.ghost && occ.status !== 'skipped' && (!!occ.spentSec || occ.status === 'pending');

  const apply = () => {
    if (!timeOk || !durOk || !dateOk) return;
    if (durN !== occ.durationMin) patch(occ, { durationMin: durN });
    if (date !== occ.date || (time || undefined) !== occ.time) {
      if (occ.movedFrom || date !== occ.date) move([occ], date, time || undefined);
      else patch(occ, { time: time || undefined });
    }
    onClose();
  };

  return (
    <Modal title={occ.item.title} onClose={onClose}>
      <div className="mb-4 grid grid-cols-4 gap-2">
        {STATUSES.map((s) => (
          <button
            key={s}
            onClick={() => { setStatus([occ], s); onClose(); }}
            className={cx('flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl border text-xs font-medium', occ.status === s ? 'border-indigo-500 ring-2 ring-indigo-100' : 'border-slate-200')}
          >
            <span className={cx('grid size-7 place-items-center rounded-full text-sm', STATUS_STYLE[s].chip)}>{STATUS_STYLE[s].icon}</span>
            {STATUS_LABEL[s]}
          </button>
        ))}
      </div>

      {occ.spentSec ? <p className="mb-3 text-sm text-slate-500">⏱ Витрачено: <b>{fmtSpent(occ.spentSec)}</b>{occ.durationMin ? ` з ${occ.durationMin} хв` : ''}</p> : null}
      {canRun && (
        <Btn variant="primary" className="mb-3 min-h-12 w-full text-base" disabled={running} onClick={() => { onContinue?.({ ...occ, durationMin: left }); onClose(); }}>
          ▶ {running ? 'Таймер уже йде' : occ.spentSec ? `Продовжити${left ? ` · ще ${left} хв` : ' · секундомір'}` : 'Почати'}
        </Btn>
      )}
      <div className="mb-3 flex gap-2">
        <Btn variant="soft" className="flex-1" onClick={() => { move([occ], addDays(occ.date, 1), occ.time); onClose(); }}>→ Завтра</Btn>
        <Btn variant="soft" className="flex-1" onClick={() => { move([occ], addDays(occ.date, 7), occ.time); onClose(); }}>→ +7 днів</Btn>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Дата"><input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Час"><input type="time" className={inputCls} value={time} onChange={(e) => setTime(e.target.value)} /></Field>
      </div>
      <Field label="Тривалість, хв"><input type="number" min={0} max={1440} inputMode="numeric" className={inputCls} value={dur} onChange={(e) => setDur(e.target.value)} /></Field>
      {(!timeOk || !durOk || !dateOk) && <p className="mb-2 text-sm text-rose-600">Перевірте дату, час і тривалість.</p>}
      {occ.movedFrom && (
        <p className="mb-3 text-sm text-slate-500">Перенесено з {fmtDay(occ.movedFrom)}. <button className="text-indigo-600 underline" onClick={() => { resetMove([occ]); onClose(); }}>Повернути</button></p>
      )}
      <div className="flex gap-2">
        <Btn variant="ghost" onClick={() => onEditItem(occ.item.id)}>Редагувати справу</Btn>
        <Btn variant="primary" className="flex-1" disabled={!timeOk || !durOk || !dateOk} onClick={apply}>Зберегти</Btn>
      </div>
    </Modal>
  );
}
