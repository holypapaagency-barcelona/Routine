import { useState } from 'react';
import { groupOf, useLab, type LabGroup } from '../lab';
import { Btn, cx } from './ui';

export function LabView() {
  const lab = useLab();
  const [notifierUrl, setNotifierUrl] = useState(lab.cfg.notifierUrl);
  const [appUrl, setAppUrl] = useState(lab.cfg.appUrl);
  const [group, setGroup] = useState<LabGroup>('batches');
  const GROUPS: { id: LabGroup; label: string }[] = [{ id: 'batches', label: '⚗️ Заміси' }, { id: 'stock', label: '📦 Склад' }];
  const inGroup = (g: LabGroup) => lab.items.filter((i) => groupOf(i) === g);
  const shown = inGroup(group);
  const crit = shown.filter((i) => i.level === 'critical');
  const warn = shown.filter((i) => i.level === 'warning');
  const state = { idle: 'Підключено', loading: 'Підключення…', offline: 'Недоступно', error: 'Помилка' }[lab.status];

  const list = (title: string, color: string, items: typeof lab.items) => items.length > 0 && (
    <section className="mb-4">
      <h2 className={cx('mb-2 text-sm font-semibold', color)}>{title} ({items.length})</h2>
      <div className="flex flex-col gap-2">
        {items.map((i) => (
          <div key={i.id} className="rounded-2xl border border-slate-200 bg-surface p-3 shadow-sm">
            <div className="font-medium">{i.title}</div>
            <div className="text-sm text-slate-500">{i.body}</div>
          </div>
        ))}
      </div>
    </section>
  );

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">🧪 Laboratory VdM</h1>
        <a href={lab.cfg.appUrl} target="_blank" rel="noreferrer" className="text-sm text-indigo-600">Відкрити KupazhLab ↗</a>
      </div>

      <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl bg-surface p-3 text-sm shadow-sm">
        <div className="min-w-0">
          <div className="font-medium">Сповіщення · {state}</div>
          <div className="truncate text-xs text-slate-500">
            {lab.status === 'idle' && lab.lastOk ? `оновлено ${new Date(lab.lastOk).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' })}${lab.source === 'cloud' ? ' · з комп’ютера через хмару' : lab.source === 'drive' ? ' · з комп’ютера через Google Drive' : ' · кожні 30 хв'}` : lab.message ?? ''}
          </div>
        </div>
        <Btn variant="soft" onClick={lab.refresh}>↻</Btn>
      </div>

      <div role="tablist" className="mb-4 flex gap-1 rounded-xl bg-slate-100 p-1">
        {GROUPS.map((g) => {
          const all = inGroup(g.id);
          const nCrit = all.filter((i) => i.level === 'critical').length;
          return (
            <button key={g.id} role="tab" aria-selected={group === g.id} onClick={() => setGroup(g.id)}
              className={cx('flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg text-sm', group === g.id ? 'bg-surface font-semibold text-indigo-600 shadow-sm' : 'text-slate-500')}>
              {g.label}
              {all.length > 0 && <span className={cx('rounded-full px-2 text-xs font-bold', nCrit > 0 ? 'bg-rose-500 text-white' : 'bg-amber-100 text-amber-700')}>{all.length}</span>}
            </button>
          );
        })}
      </div>

      {lab.status === 'idle' && shown.length === 0 && <p className="mb-4 rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-700">{group === 'stock' ? 'Склад у нормі — сповіщень немає.' : 'Настоювання й зв’язки в нормі — сповіщень немає.'}</p>}
      {list('Критичні', 'text-rose-600', crit)}
      {list('Увага', 'text-amber-600', warn)}

      {lab.status === 'offline' && (
        <div className="mb-4 rounded-2xl bg-amber-50 p-3 text-sm text-amber-800">
          Запустіть сервер сповіщень у папці Laboratory: <code className="rounded bg-surface px-1">.venv/bin/python notifier.py</code> (автозапуск описано в DEV.md).
          Chrome може попросити дозвіл на доступ до локальної мережі, його треба дозволити. На телефоні сповіщення приходять через Google Drive (потрібна увімкнена синхронізація).
        </div>
      )}

      <details className="text-sm">
        <summary className="cursor-pointer text-slate-500">Адреси</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <input value={appUrl} onChange={(e) => setAppUrl(e.target.value)} className="h-11 rounded-xl border border-slate-200 px-3" aria-label="Адреса KupazhLab" />
          <input value={notifierUrl} onChange={(e) => setNotifierUrl(e.target.value)} className="h-11 rounded-xl border border-slate-200 px-3" aria-label="Адреса сповіщень" />
        </div>
        <Btn className="mt-2" variant="ghost" onClick={() => lab.setCfg({ appUrl: appUrl.trim(), notifierUrl: notifierUrl.trim() })}>Зберегти</Btn>
      </details>
    </div>
  );
}
