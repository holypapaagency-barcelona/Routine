import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { categoryOf } from '../types';
import { WEEKDAYS_SHORT, fmtDay, fmtRange, today, weekday } from '../lib/date';
import type { DateStr } from '../types';
import { occurrencesInRange } from '../lib/schedule';
import { buckets, byCategory, countable, listCoverage, overallStreak, periodRange, periodSpans, routineStats, score, tally, timeSpent, type Period } from '../lib/stats';
import { useStore } from '../store';
import { LEVEL_LABEL, LEVEL_TEXT, levelOf, pctOf } from '../lib/progress';
import { Empty, SubTabs, cx } from './ui';
import { fmtSpent } from '../lib/timer';

const PERIODS: { id: Period; label: string }[] = [{ id: 'day', label: 'День' }, { id: 'week', label: 'Тиждень' }, { id: 'month', label: 'Місяць' }];
const MONTHS = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];

/** Підписи для кожного періоду: заголовок періоду, назви графіків і підпис стовпчика. */
const VIEW: Record<Period, { title: (from: DateStr, to: DateStr) => string; trend: string; closed: string; tick: (from: DateStr, to: DateStr) => string }> = {
  day: { title: (f) => `Сьогодні, ${fmtDay(f)}`, trend: 'Виконання справ сьогодні, %', closed: '', tick: () => '' },
  week: { title: (f, t) => `Тиждень: ${fmtRange(f, t)}`, trend: 'Виконання по днях тижня, %', closed: 'Справи по днях тижня', tick: (f) => `${WEEKDAYS_SHORT[weekday(f)]} ${Number(f.slice(8))}` },
  month: { title: (f) => `${MONTHS[Number(f.slice(5, 7)) - 1]} ${f.slice(0, 4)}`, trend: 'Виконання по тижнях місяця, %', closed: 'Справи по тижнях місяця', tick: (f, t) => `${Number(f.slice(8))}–${Number(t.slice(8))}` },
};

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="rounded-2xl bg-surface p-4 shadow-sm"><h3 className="mb-3 text-sm font-semibold text-slate-600">{title}</h3>{children}</section>
);

/** Прогрес: виконання за часом, покриття списку рутин, серії, графіки, час за таймером. */
export function StatsView() {
  const { data } = useStore();
  const [period, setPeriod] = useState<Period>('day');
  const td = today();
  const view = VIEW[period];
  const { from, to } = periodRange(period, td);

  // Усе на сторінці — лише за поточний календарний період (до сьогодні включно; майбутнє не рахується).
  const series = useMemo(() => buckets(data.items, data.overrides, periodSpans(period, td), td, view.tick), [data, period, td, view]);
  const routines = useMemo(() => routineStats(data.items, data.overrides, from, td), [data, from, td]);
  const streak = useMemo(() => overallStreak(data.items, data.overrides, td), [data, td]);
  const range = useMemo(() => countable(occurrencesInRange(data.items, data.overrides, from, td).occurrences, td), [data, from, td]);
  const total = tally(range);
  const coverage = useMemo(() => listCoverage(data.items, data.overrides, from, td), [data, from, td]);
  const cats = byCategory(range).filter((c) => c.tally.scheduled > 0).map((c) => ({ name: categoryOf(c.category).label, color: categoryOf(c.category).color, pct: pctOf(c.tally.effort ?? 0), n: c.tally.scheduled }));
  const spent = timeSpent(range);
  const maxCat = Math.max(1, ...spent.categories.map((c) => c.min));
  const hasData = total.scheduled > 0;
  // День — по справах сьогодні; тиждень — по днях; місяць — по тижнях.
  const trendData = period === 'day'
    ? range.filter((o) => o.item.category !== 'birthday').map((o) => ({ name: o.item.title, pct: Math.round(score(o) * 100), done: o.status === 'done' ? 1 : 0, total: 1, spent: Math.round((o.spentSec ?? 0) / 60) }))
    : series.map((b) => ({ name: b.label, pct: b.pct, done: b.tally.done, total: b.tally.scheduled, spent: b.spentMin }));

  return (
    <div className="mx-auto grid max-w-6xl items-start gap-4 lg:grid-cols-2">
      <SubTabs label="Період" value={period} onChange={setPeriod} className="mb-0 lg:col-span-2" tabs={PERIODS} />
      <h2 className="text-center text-lg font-semibold lg:col-span-2">{view.title(from, to)}</h2>

      {!hasData ? <div className="lg:col-span-2"><Empty title={period === 'day' ? 'Сьогодні ще немає справ' : 'За цей період ще немає справ'} hint="Оберіть рутини чи додайте справи й відмічайте виконання — прогрес зʼявиться тут." /></div> : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:col-span-2">
            {[
              { l: `Обрані справи · ${LEVEL_LABEL[levelOf(total.effort ?? 0)]}`, v: `${pctOf(total.effort ?? 0)}%`, cls: LEVEL_TEXT[levelOf(total.effort ?? 0)], hint: 'час за таймером до плану' },
              { l: 'Увесь список рутин', v: coverage.pct === null ? '—' : `${pctOf(coverage.pct)}%`, hint: coverage.pct === null ? 'списку ще немає' : `обрано ${coverage.chosen} з ${coverage.slots} можливих` },
              { l: 'Серія днів', v: `${streak.current} 🔥` },
              { l: 'Рекорд', v: String(streak.best) },
            ].map((s) => (
              <div key={s.l} className="rounded-2xl bg-surface p-3 text-center shadow-sm"><div className={cx('text-xl font-bold', 'cls' in s && s.cls)}>{s.v}</div><div className="text-xs text-slate-500">{s.l}</div>{'hint' in s && s.hint && <div className="mt-0.5 text-[10px] leading-3 text-slate-400">{s.hint}</div>}</div>
            ))}
          </div>
          <p className="-mt-2 text-xs text-slate-400 lg:col-span-2"><b>Обрані справи</b> = витрачений час / запланований (1 хв із 30 = 3%; понад 100% — перевиконання); <b>увесь список</b> = скільки з усіх рутин списку ви реально виконали (необрані дають 0, кожна справа до 100%); без таймера «виконано» = 100%, «частково» = 50%. Серія — підряд дні з виконанням ≥ 80% (кожна справа до 100%; дні без справ не рахуються).</p>

          <Card title={view.trend}>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData} margin={{ left: -20, right: 8, top: 4 }}>
                  <CartesianGrid stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 13 }} interval="preserveStartEnd" />
                  <YAxis domain={[0, (max: number) => Math.max(100, Math.ceil(max / 50) * 50)]} tick={{ fontSize: 13 }} />
                  <Tooltip formatter={(v, _n, p) => [v == null ? 'немає справ' : `${v}% (${p.payload.done}/${p.payload.total})`, 'Виконано']} />
                  <Line type="monotone" dataKey="pct" stroke="#4f46e5" strokeWidth={2.5} dot={{ r: 3 }} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>

          {period !== 'day' && <Card title={view.closed}>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trendData} margin={{ left: -20, right: 8, top: 4 }}>
                  <CartesianGrid stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 13 }} interval="preserveStartEnd" />
                  <YAxis allowDecimals={false} tick={{ fontSize: 13 }} />
                  <Tooltip />
                  <Bar dataKey="total" name="Заплановано" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="done" name="Виконано" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>}

          <div className="lg:col-span-2"><Card title={`Час із таймера: ${fmtSpent(spent.totalMin * 60)}`}>
            {spent.totalMin === 0 ? <p className="text-sm text-slate-500">Натисніть «Почати» у нагадуванні — витрачений час зʼявиться тут.</p> : (
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trendData} margin={{ left: -20, right: 8, top: 4 }}>
                      <CartesianGrid stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 13 }} interval="preserveStartEnd" />
                      <YAxis allowDecimals={false} tick={{ fontSize: 13 }} unit=" хв" />
                      <Tooltip formatter={(v) => [fmtSpent(Number(v) * 60), 'Витрачено']} />
                      <Bar dataKey="spent" name="Витрачено" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex flex-col gap-2">
                  {spent.categories.map((c) => (
                    <div key={c.category}>
                      <div className="mb-0.5 flex justify-between text-sm"><span>{categoryOf(c.category).label}</span><span className="font-medium">{fmtSpent(c.min * 60)}</span></div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${(c.min / maxCat) * 100}%`, background: categoryOf(c.category).color }} /></div>
                    </div>
                  ))}
                  <div className="mt-2 border-t border-slate-100 pt-2 text-sm">
                    {spent.tasks.map((t) => <div key={t.title} className="flex justify-between py-0.5"><span className="truncate pr-2">{t.title}</span><span className="text-slate-500">{fmtSpent(t.min * 60)}</span></div>)}
                  </div>
                </div>
              </div>
            )}
          </Card></div>

          <Card title="За категоріями, %">
            <div className="flex flex-col gap-2">
              {cats.map((c) => (
                <div key={c.name}>
                  <div className="mb-0.5 flex justify-between text-sm"><span>{c.name} <span className="text-slate-400">· {c.n}</span></span><span className={cx('font-medium', LEVEL_TEXT[levelOf(c.pct / 100)])}>{c.pct}%</span></div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${Math.min(100, c.pct)}%`, background: c.color }} /></div>
                </div>
              ))}
            </div>
          </Card>

          <div className="lg:col-span-2"><Card title="Рутини: виконання та серії">
            <div className="flex flex-col divide-y divide-slate-100">
              {routines.map((r) => (
                <div key={r.item.id} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{r.item.title}</div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${(r.tally.rate ?? 0) * 100}%`, background: categoryOf(r.item.category).color }} /></div>
                  </div>
                  <div className="w-24 text-right"><div className={cx('text-sm font-semibold', LEVEL_TEXT[levelOf(r.tally.effort ?? 0)])}>{pctOf(r.tally.effort ?? 0)}%</div><div className="text-[10px] leading-3 text-slate-500">{LEVEL_LABEL[levelOf(r.tally.effort ?? 0)]}</div></div>
                  <div className="w-14 text-right text-xs text-slate-500">{r.current}🔥 / {r.best}</div>
                </div>
              ))}
            </div>
          </Card></div>
        </>
      )}
    </div>
  );
}
