import type { AppData, Item, Override } from './types';
import { today } from './lib/date';

/** Базовий список рутин «на вибір»; id стабільні, тож усі пристрої створюють ті самі записи й після синхронізації дублів немає. */
const DEFAULT_PICKS: { id: string; title: string; category: string; durationMin: number }[] = [
  { id: 'pick-drawing', title: 'Малювання', category: 'personal', durationMin: 30 },
  { id: 'pick-sculpting', title: 'Ліплення', category: 'personal', durationMin: 30 },
  { id: 'pick-gymnastics', title: 'Гімнастика', category: 'health', durationMin: 15 },
  { id: 'pick-breathing', title: 'Дихання', category: 'health', durationMin: 10 },
  { id: 'pick-reading', title: 'Читання', category: 'personal', durationMin: 30 },
  { id: 'pick-walk', title: 'Прогулянка', category: 'health', durationMin: 30 },
  { id: 'pick-dev', title: 'Розробка', category: 'work', durationMin: 60 },
  { id: 'pick-planning', title: 'Планування', category: 'work', durationMin: 15 },
  { id: 'pick-movies', title: 'Фільми', category: 'personal', durationMin: 90 },
];

/**
 * Додає відсутні базові рутини. Видалені (tombstone) не повертає; `updatedAt: 0`, щоб будь-яка
 * ваша правка чи видалення на іншому пристрої перемагали під час синхронізації.
 */
export function ensureDefaultPicks(d: AppData): AppData {
  const have = new Set(d.items.map((i) => i.id));
  const add: Item[] = DEFAULT_PICKS.filter((p) => !have.has(p.id) && d.deleted[p.id] === undefined).map((p) => ({
    ...p, startDate: today(), recurrence: { type: 'pick' }, remindBefore: null, updatedAt: 0,
  }));
  return add.length ? { ...d, items: [...d.items, ...add] } : d;
}

/** Демо-справи мають id `seed-N`, а власні — UUID, тож відрізняються однозначно. */
export const isDemoId = (id: string): boolean => /^seed-\d+$/.test(id);

/** Data without the demo items, their history and overrides; removed ids become tombstones so sync deletes them on other devices too. */
export function withoutDemo(d: AppData, now: number): AppData {
  const demo = d.items.filter((i) => isDemoId(i.id)).map((i) => i.id);
  if (demo.length === 0) return d;
  const gone = new Set(demo);
  const deleted = { ...d.deleted };
  for (const id of demo) deleted[id] = now;
  const overrides: Record<string, Override> = {};
  for (const [k, o] of Object.entries(d.overrides)) if (!gone.has(k.split('|')[0] ?? '')) overrides[k] = o;
  return { ...d, items: d.items.filter((i) => !gone.has(i.id)), overrides, deleted };
}
