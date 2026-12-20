import type { DateStr, Item, Occurrence, Override } from '../types';
import { addDays, endOfMonth, endOfWeek, range, startOfMonth, startOfWeek } from './date';
import { occurrencesInRange } from './schedule';

/** Вага статусу «частково» без таймера. */
export const PARTIAL_WEIGHT = 0.5;
/** Поріг «доброго дня» для серій (80%). */
export const GOOD_DAY_THRESHOLD = 0.8;

/**
 * Виконання однієї справи відносно плану (1 = 100%, може бути > 1):
 * є час із таймера й заплановано тривалість → витрачений / запланований; інакше «виконано» = 1, «частково» = 0,5; решта 0.
 */
export function score(o: Occurrence): number {
  if (o.status === 'pending' || o.status === 'skipped') return 0;
  if (o.spentSec && o.durationMin > 0) return o.spentSec / (o.durationMin * 60);
  return o.status === 'done' ? 1 : PARTIAL_WEIGHT;
}

/** Підсумок за набором справ: кількості за статусами й середнє виконання. */
export interface Tally {
  scheduled: number;
  done: number;
  partial: number;
  skipped: number;
  pending: number;
  /** 0..1: середнє виконання, кожна справа обмежена 100% (смуги, серії); null, коли нічого не заплановано. */
  rate: number | null;
  /** Середнє виконання за часом без обмеження: 1 = за планом, > 1 перевиконання; null, коли нічого не заплановано. */
  effort: number | null;
}

/** Підсумок за справами (дні народження не рахуються). */
export function tally(occs: Occurrence[]): Tally {
  const t = { scheduled: 0, done: 0, partial: 0, skipped: 0, pending: 0 };
  let capped = 0;
  let raw = 0;
  for (const o of occs) {
    if (o.item.category === 'birthday') continue; // інформаційні, не справа
    t.scheduled++;
    t[o.status]++;
    const s = score(o);
    raw += s;
    capped += Math.min(s, 1);
  }
  return { ...t, rate: t.scheduled ? capped / t.scheduled : null, effort: t.scheduled ? raw / t.scheduled : null };
}

/** Час за таймером і запланований для тих же справ (лише справи, де є таймер і план): для підпису «⏱ 12 з 60 хв». */
export function timeTotals(occs: Occurrence[]): { spentSec: number; plannedSec: number } {
  let spentSec = 0;
  let plannedSec = 0;
  for (const o of occs) {
    if (o.item.category === 'birthday' || !o.spentSec || o.durationMin <= 0) continue;
    spentSec += o.spentSec;
    plannedSec += o.durationMin * 60;
  }
  return { spentSec, plannedSec };
}

/**
 * У прогрес рахуються лише справи до `today` включно — майбутнє не «провалене».
 * Невідмічені справи минулих днів рахуються невиконаними.
 */
export const countable = (occs: Occurrence[], today: DateStr) => occs.filter((o) => o.date <= today);

/** Один проміжок графіка (день, тиждень чи місяць). */
export interface Bucket {
  label: string;
  from: DateStr;
  to: DateStr;
  tally: Tally;
  /** Відсоток виконання за часом (може бути > 100) або null. */
  pct: number | null;
  /** Хвилини за таймером у цьому проміжку. */
  spentMin: number;
}

export type Period = 'day' | 'week' | 'month';

/** Календарний період, що містить `today`: день — сьогодні, тиждень — пн–нд, місяць — з 1-го до останнього числа. */
export function periodRange(period: Period, today: DateStr): { from: DateStr; to: DateStr } {
  if (period === 'day') return { from: today, to: today };
  if (period === 'week') return { from: startOfWeek(today), to: endOfWeek(today) };
  return { from: startOfMonth(today), to: endOfMonth(today) };
}

/**
 * Проміжки для графіків усередині періоду: день — один (сьогодні), тиждень — 7 днів,
 * місяць — тижні (пн–нд), обрізані межами місяця.
 */
export function periodSpans(period: Period, today: DateStr): { from: DateStr; to: DateStr }[] {
  const { from, to } = periodRange(period, today);
  if (period === 'day') return [{ from, to }];
  if (period === 'week') return range(from, to).map((d) => ({ from: d, to: d }));
  const spans: { from: DateStr; to: DateStr }[] = [];
  for (let s = from; s <= to; s = addDays(endOfWeek(s), 1)) spans.push({ from: s, to: endOfWeek(s) < to ? endOfWeek(s) : to });
  return spans;
}

/** Підсумок і час за таймером для кожного проміжку; майбутнє не рахується (pct = null, поки справ немає). */
export function buckets(
  items: Item[],
  overrides: Record<string, Override>,
  spans: { from: DateStr; to: DateStr }[],
  today: DateStr,
  labeler: (from: DateStr, to: DateStr) => string,
): Bucket[] {
  if (!spans.length) return [];
  const { occurrences } = occurrencesInRange(items, overrides, spans[0]!.from, spans[spans.length - 1]!.to);
  const counted = countable(occurrences, today);
  return spans.map(({ from, to }) => {
    const inSpan = counted.filter((o) => o.date >= from && o.date <= to);
    const t = tally(inSpan);
    const spentMin = Math.round(inSpan.reduce((s, o) => s + (o.spentSec ?? 0), 0) / 60);
    return { label: labeler(from, to), from, to, tally: t, pct: t.effort === null ? null : Math.round(t.effort * 100), spentMin };
  });
}

/**
 * Серія за результатами днів: іде назад від `today`, рахуючи поспіль дні зі справами, що
 * пройшли поріг. Дні без справ пропускаються (не рвуть серію). Сьогодні, поки не закрите, теж не рве.
 */
export function streaks(dayPass: Map<DateStr, boolean | 'open'>, today: DateStr, earliest: DateStr) {
  let current = 0;
  let best = 0;
  let run = 0;
  let currentFrozen = false;
  // рекорд: прохід уперед
  for (const d of range(earliest, today)) {
    const v = dayPass.get(d);
    if (v === undefined) continue;
    if (v === true) { run++; best = Math.max(best, run); }
    else if (v === false) run = 0;
    else if (d !== today) run = 0;
  }
  for (let d = today; d >= earliest; d = addDays(d, -1)) {
    const v = dayPass.get(d);
    if (v === undefined) continue;
    if (v === 'open' && d === today) continue;
    if (v === true && !currentFrozen) current++;
    else { currentFrozen = true; break; }
  }
  return { current, best };
}

/**
 * Покриття всього списку «Рутини на вибір»: за кожен день періоду (до `today` включно) у знаменнику вся активна
 * на цей день кількість рутин зі списку, у чисельнику — виконання обраних (кожна до 100%). Необрані рутини дають 0.
 * `pct` = null, коли списку не було. Це відповідає на питання «яку частину свого списку я реально роблю».
 */
export function listCoverage(items: Item[], overrides: Record<string, Override>, from: DateStr, today: DateStr) {
  const picks = items.filter((i) => i.recurrence.type === 'pick' && !i.archived);
  if (picks.length === 0 || from > today) return { pct: null as number | null, chosen: 0, slots: 0 };
  const { occurrences } = occurrencesInRange(picks, overrides, from, today);
  let slots = 0;
  for (const d of range(from, today)) slots += picks.filter((i) => i.startDate <= d).length;
  const done = occurrences.reduce((s, o) => s + Math.min(score(o), 1), 0);
  return { pct: slots ? done / slots : null, chosen: occurrences.length, slots };
}

/** Виконання й серія кожної повторюваної справи за період [from, today]. */
export function routineStats(
  items: Item[],
  overrides: Record<string, Override>,
  from: DateStr,
  today: DateStr,
) {
  const { occurrences } = occurrencesInRange(items, overrides, from, today);
  return items
    .filter((i) => !i.archived && i.recurrence.type !== 'once')
    .map((item) => {
      const mine = occurrences.filter((o) => o.item.id === item.id);
      const t = tally(mine);
      const dayPass = new Map<DateStr, boolean | 'open'>();
      for (const o of mine) {
        dayPass.set(o.date, o.status === 'pending' ? 'open' : score(o) >= GOOD_DAY_THRESHOLD);
      }
      return { item, tally: t, ...streaks(dayPass, today, from) };
    })
    .filter((r) => r.tally.scheduled > 0)
    .sort((a, b) => (b.tally.rate ?? 0) - (a.tally.rate ?? 0));
}

/** Загальна серія: дні поспіль (з ≥1 справою), де виконання досягло GOOD_DAY_THRESHOLD. */
export function overallStreak(items: Item[], overrides: Record<string, Override>, today: DateStr, lookback = 120) {
  const from = addDays(today, -(lookback - 1));
  const { occurrences } = occurrencesInRange(items, overrides, from, today);
  const perDay = new Map<DateStr, Occurrence[]>();
  for (const o of occurrences) perDay.set(o.date, [...(perDay.get(o.date) ?? []), o]);
  const dayPass = new Map<DateStr, boolean | 'open'>();
  for (const [d, occs] of perDay) {
    const t = tally(occs);
    if (d === today && t.pending > 0 && (t.rate ?? 0) < GOOD_DAY_THRESHOLD) dayPass.set(d, 'open');
    else dayPass.set(d, (t.rate ?? 0) >= GOOD_DAY_THRESHOLD);
  }
  return streaks(dayPass, today, from);
}

/** Підсумок за кожною категорією. */
export function byCategory(occs: Occurrence[]) {
  const m = new Map<string, Occurrence[]>();
  for (const o of occs) m.set(o.item.category, [...(m.get(o.item.category) ?? []), o]);
  return [...m.entries()].map(([category, list]) => ({ category, tally: tally(list) }));
}

/** Хвилини за таймером по категоріях і справах, від найбільшого. */
export function timeSpent(occs: Occurrence[]) {
  const cat = new Map<string, number>();
  const task = new Map<string, { title: string; category: string; sec: number }>();
  let total = 0;
  for (const o of occs) {
    const s = o.spentSec ?? 0;
    if (!s) continue;
    total += s;
    cat.set(o.item.category, (cat.get(o.item.category) ?? 0) + s);
    const t = task.get(o.item.id) ?? { title: o.item.title, category: o.item.category, sec: 0 };
    t.sec += s;
    task.set(o.item.id, t);
  }
  const byMin = (sec: number) => Math.round(sec / 60);
  return {
    totalMin: byMin(total),
    categories: [...cat.entries()].map(([category, sec]) => ({ category, min: byMin(sec) })).sort((a, b) => b.min - a.min),
    tasks: [...task.values()].map((t) => ({ ...t, min: byMin(t.sec) })).sort((a, b) => b.min - a.min).slice(0, 8),
  };
}
