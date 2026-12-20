import { useState } from 'react';
import type { Item, Recurrence } from '../types';
import { CATEGORIES } from '../types';
import { WEEKDAYS_SHORT, isTimeStr, today } from '../lib/date';
import { useStore } from '../store';
import { Btn, Field, Modal, cx, inputCls } from './ui';

/** Вид справи у формі (збігається з `Recurrence['type']`). */
export type Kind = 'once' | 'daily' | 'weekdays' | 'interval' | 'yearly' | 'pick';
const KINDS: { id: Kind; label: string }[] = [
  { id: 'once', label: 'Одноразова' },
  { id: 'daily', label: 'Щодня' },
  { id: 'weekdays', label: 'За днями' },
  { id: 'interval', label: 'Кожні N днів' },
  { id: 'yearly', label: 'Щороку' },
  { id: 'pick', label: '🎯 На вибір' },
];
const REMIND = [
  { v: '', label: 'Без нагадування' },
  { v: '0', label: 'У момент початку' },
  { v: '5', label: 'За 5 хв' },
  { v: '10', label: 'За 10 хв' },
  { v: '30', label: 'За 30 хв' },
  { v: '60', label: 'За годину' },
];

/** Створення й редагування справи; для «На вибір» без дат, часу й нагадувань. */
export function ItemForm({ itemId, defaultDate, defaultCategory, defaultKind, onClose }: { itemId?: string; defaultDate: string; defaultCategory?: string; defaultKind?: Kind; onClose: () => void }) {
  const { data, upsertItem, deleteItem } = useStore();
  const existing = data.items.find((i) => i.id === itemId);
  const [title, setTitle] = useState(existing?.title ?? '');
  const [category, setCategory] = useState(existing?.category ?? defaultCategory ?? 'personal');
  const [kind, setKind] = useState<Kind>(existing?.recurrence.type ?? defaultKind ?? (defaultCategory === 'work' ? 'once' : 'daily'));
  const [days, setDays] = useState<number[]>(existing?.recurrence.type === 'weekdays' ? existing.recurrence.days : [0, 1, 2, 3, 4]);
  const [every, setEvery] = useState(String(existing?.recurrence.type === 'interval' ? existing.recurrence.every : 2));
  const [start, setStart] = useState(existing?.startDate ?? defaultDate);
  const [end, setEnd] = useState(existing?.endDate ?? '');
  const [time, setTime] = useState(existing?.time ?? '');
  const [dur, setDur] = useState(String(existing?.durationMin ?? 30));
  const [remind, setRemind] = useState(existing ? (existing.remindBefore === null ? '' : String(existing.remindBefore)) : '10');
  const [confirmDel, setConfirmDel] = useState(false);

  const errors: string[] = [];
  if (!title.trim()) errors.push('Вкажіть назву.');
  if (time && !isTimeStr(time)) errors.push('Невірний час.');
  if (!(Number(dur) >= 0 && Number(dur) <= 1440)) errors.push('Тривалість 0–1440 хв.');
  if (kind === 'weekdays' && days.length === 0) errors.push('Оберіть хоча б один день тижня.');
  if (kind === 'interval' && !(Number.isInteger(Number(every)) && Number(every) >= 1 && Number(every) <= 365)) errors.push('Інтервал 1–365 днів.');
  if (kind !== 'pick' && !start) errors.push('Вкажіть дату початку.');
  if (kind !== 'pick' && end && start && end < start) errors.push('Дата завершення раніше за початок.');
  if (kind !== 'pick' && remind !== '' && !time) errors.push('Для нагадування вкажіть час.');

  const save = () => {
    if (errors.length) return;
    const recurrence: Recurrence =
      kind === 'weekdays' ? { type: 'weekdays', days: [...days].sort() } : kind === 'interval' ? { type: 'interval', every: Number(every) } : { type: kind };
    const pick = kind === 'pick'; // без дат, часу й нагадувань: справа з'являється в день, коли її обрано
    const item: Item = {
      id: existing?.id ?? crypto.randomUUID(),
      title: title.trim(),
      category,
      startDate: pick ? (existing?.startDate ?? today()) : start,
      recurrence,
      durationMin: Number(dur),
      remindBefore: pick || remind === '' ? null : Number(remind),
      ...(!pick && kind !== 'once' && end ? { endDate: end } : {}),
      ...(!pick && time ? { time } : {}),
    };
    upsertItem(item);
    onClose();
  };

  return (
    <Modal title={existing ? 'Редагувати справу' : 'Нова справа'} onClose={onClose}>
      <Field label="Назва"><input autoFocus className={inputCls} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="Наприклад: Пробіжка" /></Field>
      <div className="mb-3 flex flex-wrap gap-2">
        {CATEGORIES.map((c) => (
          <button key={c.id} onClick={() => setCategory(c.id)} className={cx('rounded-full border px-3 py-1.5 text-sm', category === c.id ? 'border-transparent text-white' : 'border-slate-200 text-slate-600')} style={category === c.id ? { background: c.color } : undefined}>{c.label}</button>
        ))}
      </div>
      <div className="mb-3 grid grid-cols-2 gap-2">
        {KINDS.filter((k) => k.id !== 'yearly' || existing?.recurrence.type === 'yearly').map((k) => (
          <button key={k.id} onClick={() => setKind(k.id)} className={cx('min-h-10 rounded-xl border text-sm', kind === k.id ? 'border-indigo-500 bg-indigo-50 font-medium text-indigo-700' : 'border-slate-200')}>{k.label}</button>
        ))}
      </div>
      {kind === 'weekdays' && (
        <div className="mb-3 flex gap-1.5">
          {WEEKDAYS_SHORT.map((d, i) => (
            <button key={d} onClick={() => setDays((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]))} className={cx('h-10 flex-1 rounded-xl border text-sm', days.includes(i) ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-200')}>{d}</button>
          ))}
        </div>
      )}
      {kind === 'interval' && <Field label="Повторювати кожні N днів"><input type="number" min={1} max={365} inputMode="numeric" className={inputCls} value={every} onChange={(e) => setEvery(e.target.value)} /></Field>}
      {kind === 'pick' && <p className="mb-3 text-sm text-slate-500">Рутина зʼявляється в списку «Рутини на вибір» у вкладці День. Ви самі відмічаєте її на потрібний день; тоді вона потрапляє в розклад дня й запускається з таймером.</p>}
      <div className="grid grid-cols-2 gap-3">
        {kind !== 'pick' && <Field label={kind === 'once' ? 'Дата' : 'Починаючи з'}><input type="date" className={inputCls} value={start} onChange={(e) => setStart(e.target.value)} /></Field>}
        {kind !== 'once' && kind !== 'pick' && <Field label="До (необовʼязково)"><input type="date" className={inputCls} value={end} onChange={(e) => setEnd(e.target.value)} /></Field>}
        {kind !== 'pick' && <Field label="Час"><input type="time" className={inputCls} value={time} onChange={(e) => setTime(e.target.value)} /></Field>}
        <Field label="Тривалість, хв"><input type="number" min={0} max={1440} inputMode="numeric" className={inputCls} value={dur} onChange={(e) => setDur(e.target.value)} /></Field>
      </div>
      {kind !== 'pick' && (
        <Field label="Нагадування">
          <select className={inputCls} value={remind} onChange={(e) => setRemind(e.target.value)}>
            {REMIND.map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}
          </select>
        </Field>
      )}
      {errors.length > 0 && <ul className="mb-3 list-disc pl-5 text-sm text-rose-600">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <div className="flex gap-2">
        {existing && (
          confirmDel
            ? <Btn variant="danger" onClick={() => { deleteItem(existing.id); onClose(); }}>Точно видалити</Btn>
            : <Btn variant="danger" onClick={() => setConfirmDel(true)}>Видалити</Btn>
        )}
        <Btn variant="primary" className="flex-1" disabled={errors.length > 0} onClick={save}>Зберегти</Btn>
      </div>
      {existing && <p className="mt-2 text-xs text-slate-400">Зміни правил діють на всі дні; історія відміток зберігається.</p>}
    </Modal>
  );
}
