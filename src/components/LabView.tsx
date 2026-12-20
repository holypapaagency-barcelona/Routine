import { useState } from 'react';
import { groupOf, useLab, type LabGroup } from '../lab';
import { Btn, StatusCard, SubTabs, cx, hhmm } from './ui';

const GROUPS: { id: LabGroup; label: string }[] = [{ id: 'batches', label: '⚗️ Заміси' }, { id: 'stock', label: '📦 Склад' }];
/** Звідки прийшов список: локальний notifier, Worker чи Google Drive. */
const SOURCE_TEXT = { local: 'кожні 30 хв', cloud: 'з комп’ютера через хмару', drive: 'з комп’ютера через Google Drive' } as const;

/** Work → Laboratory VdM: сповіщення KupazhLab (заміси/склад) і перебіг настоювань. Лише перегляд. */
export function LabView() {
  const lab = useLab();
  const [notifierUrl, setNotifierUrl] = useState(lab.cfg.notifierUrl);
  const [appUrl, setAppUrl] = useState(lab.cfg.appUrl);
  const [group, setGroup] = useState<LabGroup>('batches');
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

      <StatusCard
        title={`Сповіщення · ${state}`}
        detail={lab.status === 'idle' && lab.lastOk ? `оновлено ${hhmm(lab.lastOk)} · ${SOURCE_TEXT[lab.source]}` : lab.message}
        onRefresh={lab.refresh}
      />

      <SubTabs label="Laboratory" value={group} onChange={setGroup} className="" tabs={GROUPS.map((g) => {
        const all = inGroup(g.id);
        return { ...g, badge: all.some((i) => i.level === 'critical') ? all.length : 0, count: all.length };
      })} />

      {group === 'batches' && lab.infusions.length > 0 && (
        <section className="mb-4" aria-label="Настоювання в процесі">
          <h2 className="mb-2 text-sm font-semibold text-slate-600">⏳ Настоювання в процесі ({lab.infusions.length})</h2>
          <div className="flex flex-col gap-2">
            {lab.infusions.map((i) => {
              const done = Math.min(i.days, Math.max(0, i.days - i.left));
              const pct = i.days > 0 ? Math.round((done / i.days) * 100) : 100;
              const late = i.left < 0;
              return (
                <div key={i.id} className={cx('rounded-2xl border p-3 shadow-sm', late ? 'border-rose-300 bg-rose-50' : 'border-slate-200 bg-surface')}>
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="min-w-0 truncate font-medium">{i.name}</div>
                    <div className={cx('shrink-0 text-sm font-semibold', late ? 'text-rose-600' : i.left === 0 ? 'text-emerald-700' : 'text-slate-600')}>
                      {late ? `прострочено на ${-i.left} дн.` : i.left === 0 ? 'готово сьогодні' : `ще ${i.left} дн.`}
                    </div>
                  </div>
                  <div className="my-1.5 h-2 overflow-hidden rounded-full bg-slate-100"><div className={cx('h-full rounded-full', late ? 'bg-rose-500' : 'bg-indigo-500')} style={{ width: `${pct}%` }} /></div>
                  <div className="text-xs text-slate-500">старт {i.start} · {i.days} дн. · завершення {i.end}</div>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {lab.status === 'idle' && shown.length === 0 && <p className="mb-4 rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-700">{group === 'stock' ? 'Склад у нормі — сповіщень немає.' : 'Настоювання й зв’язки в нормі — сповіщень немає.'}</p>}
      {list('Критичні', 'text-rose-600', crit)}
      {list('Увага', 'text-amber-600', warn)}

      {lab.status === 'offline' && (
        <div className="mb-4 rounded-2xl bg-amber-50 p-3 text-sm text-amber-800">
          Запустіть сервер сповіщень у папці Laboratory: <code className="rounded bg-surface px-1">.venv/bin/python notifier.py</code> (автозапуск описано в DEV.md).
          Chrome може попросити дозвіл на доступ до локальної мережі, його треба дозволити. На телефон сповіщення приходять push через сервер Routine VdM (notifier сам надсилає список кожні 5 хв).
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
