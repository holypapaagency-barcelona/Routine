import type { DateStr, Item, Occurrence, Override } from '../types';
import { addDays, endOfMonth, endOfWeek, range, startOfMonth, startOfWeek } from './date';
import { occurrencesInRange } from './schedule';

export const PARTIAL_WEIGHT = 0.5;
export const GOOD_DAY_THRESHOLD = 0.8;

export interface Tally {
  scheduled: number;
  done: number;
  partial: number;
  skipped: number;
  pending: number;
  /** 0..1, partial counts as 0.5; null when nothing scheduled. */
  rate: number | null;
}

export function tally(occs: Occurrence[]): Tally {
  const t = { scheduled: 0, done: 0, partial: 0, skipped: 0, pending: 0 };
  for (const o of occs) {
    if (o.item.category === 'birthday') continue; // informational, not a task
    t.scheduled++;
    t[o.status]++;
  }
  const rate = t.scheduled ? (t.done + PARTIAL_WEIGHT * t.partial) / t.scheduled : null;
  return { ...t, rate };
}

/**
 * Only occurrences up to and including `today` count toward progress — the future is not "failed".
 * Pending items on past days count as not completed.
 */
export const countable = (occs: Occurrence[], today: DateStr) => occs.filter((o) => o.date <= today);

export interface Bucket {
  label: string;
  from: DateStr;
  to: DateStr;
  tally: Tally;
  /** percent 0..100 or null */
  pct: number | null;
  /** Minutes actually spent (task timer) in the bucket. */
  spentMin: number;
}

export type Period = 'day' | 'week' | 'month';

export function buckets(
  items: Item[],
  overrides: Record<string, Override>,
  period: Period,
  today: DateStr,
  count: number,
  labeler: (from: DateStr, to: DateStr) => string,
): Bucket[] {
  const spans: { from: DateStr; to: DateStr }[] = [];
  for (let i = count - 1; i >= 0; i--) {
    if (period === 'day') {
      const d = addDays(today, -i);
      spans.push({ from: d, to: d });
    } else if (period === 'week') {
      const s = startOfWeek(addDays(today, -7 * i));
      spans.push({ from: s, to: endOfWeek(s) });
    } else {
      const d = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - i, 1, 12);
      const s = startOfMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`);
      spans.push({ from: s, to: endOfMonth(s) });
    }
  }
  const { occurrences } = occurrencesInRange(items, overrides, spans[0]!.from, spans[spans.length - 1]!.to);
  return spans.map(({ from, to }) => {
    const t = tally(countable(occurrences.filter((o) => o.date >= from && o.date <= to), today));
    const spentMin = Math.round(occurrences.filter((o) => o.date >= from && o.date <= to && o.date <= today).reduce((s, o) => s + (o.spentSec ?? 0), 0) / 60);
    return { label: labeler(from, to), from, to, tally: t, pct: t.rate === null ? null : Math.round(t.rate * 100), spentMin };
  });
}

/**
 * Streak for a set of day-results: walks back from `today`, counting consecutive scheduled days that
 * pass. Days with nothing scheduled are skipped (don't break). Today still pending doesn't break it.
 */
export function streaks(dayPass: Map<DateStr, boolean | 'open'>, today: DateStr, earliest: DateStr) {
  let current = 0;
  let best = 0;
  let run = 0;
  let currentFrozen = false;
  // best: forward scan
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

/** Per-routine rate & streak over the last `days` days (recurring items only). */
export function routineStats(
  items: Item[],
  overrides: Record<string, Override>,
  today: DateStr,
  days: number,
) {
  const from = addDays(today, -(days - 1));
  const { occurrences } = occurrencesInRange(items, overrides, from, today);
  return items
    .filter((i) => !i.archived && i.recurrence.type !== 'once')
    .map((item) => {
      const mine = occurrences.filter((o) => o.item.id === item.id);
      const t = tally(mine);
      const dayPass = new Map<DateStr, boolean | 'open'>();
      for (const o of mine) {
        dayPass.set(o.date, o.status === 'done' ? true : o.status === 'pending' ? 'open' : false);
      }
      return { item, tally: t, ...streaks(dayPass, today, from) };
    })
    .filter((r) => r.tally.scheduled > 0)
    .sort((a, b) => (b.tally.rate ?? 0) - (a.tally.rate ?? 0));
}

/** Overall streak: consecutive days (with ≥1 scheduled) reaching GOOD_DAY_THRESHOLD completion. */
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

export function byCategory(occs: Occurrence[]) {
  const m = new Map<string, Occurrence[]>();
  for (const o of occs) m.set(o.item.category, [...(m.get(o.item.category) ?? []), o]);
  return [...m.entries()].map(([category, list]) => ({ category, tally: tally(list) }));
}

/** Minutes spent per category / per task (task timer), biggest first. */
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
