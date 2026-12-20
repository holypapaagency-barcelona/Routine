import type { DateStr, Item, Occurrence, Override, Status } from '../types';
import { diffDays, range, weekday } from './date';

/** Рутини «на вибір» в алфавітному порядку (А → Я, без урахування регістру). */
export const sortPicks = (items: Item[]): Item[] =>
  items.filter((i) => i.recurrence.type === 'pick' && !i.archived).sort((a, b) => a.title.localeCompare(b.title, 'uk', { sensitivity: 'base' }));

/** Ключ повторення: `id справи|початкова дата`. */
export const okey = (itemId: string, origin: DateStr) => `${itemId}|${origin}`;

/** Чи дає правило повторення справи повторення на `date`? */
export function ruleHits(item: Item, date: DateStr): boolean {
  if (item.archived) return false;
  if (date < item.startDate) return false;
  if (item.endDate && date > item.endDate) return false;
  const r = item.recurrence;
  switch (r.type) {
    case 'once':
      return date === item.startDate;
    case 'daily':
      return true;
    case 'yearly':
      return date.slice(5) === item.startDate.slice(5);
    case 'weekdays':
      return r.days.includes(weekday(date));
    case 'interval':
      return r.every >= 1 && diffDays(date, item.startDate) % r.every === 0;
    case 'pick':
      return false; // зʼявляється лише в обраний день, див. isPicked
  }
}

/** Рутина «на вибір» бере участь у дні лише якщо її там відмічено. */
const isPick = (item: Item) => item.recurrence.type === 'pick';
const pickedOk = (item: Item, ov: Override | undefined) => !isPick(item) || ov?.picked === true;

/** Повторення справи на початкову дату з урахуванням корекції (статус, перенесення, час, тривалість). */
export function buildOcc(item: Item, origin: DateStr, ov: Override | undefined): Occurrence {
  const moved = ov?.moveTo;
  const date = moved?.date ?? origin;
  const time = moved?.time ?? ov?.time ?? item.time;
  const occ: Occurrence = {
    key: okey(item.id, origin),
    item,
    origin,
    date,
    time,
    durationMin: ov?.durationMin ?? item.durationMin,
    status: ov?.status ?? 'pending',
  };
  if (ov?.spentSec) occ.spentSec = ov.spentSec;
  if (date !== origin) occ.movedFrom = origin;
  return occ;
}

const byTime = (a: Occurrence, b: Occurrence) =>
  (a.time ?? '99:99').localeCompare(b.time ?? '99:99') || a.item.title.localeCompare(b.item.title, 'uk');

/**
 * Повторення, чия ФАКТИЧНА дата в [from, to] (за датою й часом),
 * плюс «привиди» тих, чия ПОЧАТКОВА дата в діапазоні, але їх перенесено.
 */
export function occurrencesInRange(
  items: Item[],
  overrides: Record<string, Override>,
  from: DateStr,
  to: DateStr,
): { occurrences: Occurrence[]; ghosts: Occurrence[] } {
  const byId = new Map(items.map((i) => [i.id, i]));
  const origins = new Map<string, { item: Item; origin: DateStr }>();

  for (const item of items) {
    if (item.archived) continue;
    for (const d of range(from < item.startDate ? item.startDate : from, item.endDate && item.endDate < to ? item.endDate : to)) {
      if (ruleHits(item, d)) origins.set(okey(item.id, d), { item, origin: d });
    }
  }
  // Повторення, перенесені В діапазон ззовні.
  for (const [key, ov] of Object.entries(overrides)) {
    if (!ov.moveTo || ov.moveTo.date < from || ov.moveTo.date > to || origins.has(key)) continue;
    const [id, origin] = key.split('|') as [string, string];
    const item = byId.get(id);
    if (item && !item.archived && pickedOk(item, ov)) origins.set(key, { item, origin });
  }
  // Рутини «на вибір»: обрані дні в діапазоні (origin = обраний день).
  for (const [key, ov] of Object.entries(overrides)) {
    if (!ov.picked || origins.has(key)) continue;
    const [id, origin] = key.split('|') as [string, string];
    const item = byId.get(id);
    if (item && !item.archived && isPick(item) && origin >= from && origin <= to) origins.set(key, { item, origin });
  }

  const occurrences: Occurrence[] = [];
  const ghosts: Occurrence[] = [];
  for (const { item, origin } of origins.values()) {
    const occ = buildOcc(item, origin, overrides[okey(item.id, origin)]);
    if (occ.date >= from && occ.date <= to) occurrences.push(occ);
    if (occ.date !== origin && origin >= from && origin <= to) {
      ghosts.push({ ...occ, date: origin, ghost: { to: occ.date, time: occ.time } });
    }
  }
  occurrences.sort((a, b) => a.date.localeCompare(b.date) || byTime(a, b));
  ghosts.sort((a, b) => a.date.localeCompare(b.date) || byTime(a, b));
  return { occurrences, ghosts };
}

/** Повторення за один день. */
export const occurrencesOn = (items: Item[], overrides: Record<string, Override>, date: DateStr) =>
  occurrencesInRange(items, overrides, date, date);

/** Відновлює повторення з ключа (`itemId|originDate`), напр. після дотику по кнопці сповіщення. */
export function findOcc(items: Item[], overrides: Record<string, Override>, key: string): Occurrence | undefined {
  const [id, origin] = key.split('|') as [string, string];
  const item = items.find((i) => i.id === id);
  return item && origin ? buildOcc(item, origin, overrides[key]) : undefined;
}

export const STATUS_LABEL: Record<Status, string> = {
  pending: 'Очікує',
  done: 'Виконано',
  partial: 'Частково',
  skipped: 'Пропущено',
};
