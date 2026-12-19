import type { AppData, Item, Override } from './types';
import { addDays, today } from './lib/date';
import { okey } from './lib/schedule';

let n = 0;
const mk = (p: Partial<Item> & Pick<Item, 'title' | 'category'>, start: string): Item => ({
  id: `seed-${++n}`,
  startDate: start,
  recurrence: { type: 'daily' },
  durationMin: 30,
  remindBefore: 10,
  ...p,
});

/** Realistic starter data: 3 weeks of history so charts are populated right away. */
export function buildSeed(): AppData {
  const t = today();
  const start = addDays(t, -21);
  const items: Item[] = [
    mk({ title: 'Ранкова зарядка', category: 'health', time: '07:30', durationMin: 15 }, start),
    mk({ title: 'Склянка води та вітаміни', category: 'health', time: '08:00', durationMin: 5, remindBefore: 0 }, start),
    mk({ title: 'Планування дня', category: 'work', time: '09:00', durationMin: 15, recurrence: { type: 'weekdays', days: [0, 1, 2, 3, 4] } }, start),
    mk({ title: 'Глибока робота (фокус)', category: 'work', time: '10:00', durationMin: 120, recurrence: { type: 'weekdays', days: [0, 1, 2, 3, 4] } }, start),
    mk({ title: 'Англійська: 20 хв', category: 'study', time: '19:00', durationMin: 20 }, start),
    mk({ title: 'Читання книги', category: 'personal', time: '22:00', durationMin: 30, remindBefore: 15 }, start),
    mk({ title: 'Тренування', category: 'health', time: '18:00', durationMin: 60, recurrence: { type: 'weekdays', days: [0, 2, 4] } }, start),
    mk({ title: 'Прибирання', category: 'home', time: '11:00', durationMin: 60, recurrence: { type: 'weekdays', days: [5] } }, start),
    mk({ title: 'Полити рослини', category: 'home', time: '09:30', durationMin: 10, recurrence: { type: 'interval', every: 3 } }, start),
    mk({ title: 'Тижневий огляд', category: 'work', time: '17:00', durationMin: 30, recurrence: { type: 'weekdays', days: [6] } }, start),
    mk({ title: 'Записатися до лікаря', category: 'personal', time: '12:00', durationMin: 15, recurrence: { type: 'once' } }, addDays(t, 1)),
  ];

  // Deterministic pseudo-history (no Math.random: stable across reloads/tests).
  const overrides: Record<string, Override> = {};
  const recurring = items.filter((i) => i.recurrence.type !== 'once');
  for (let back = 21; back >= 1; back--) {
    const d = addDays(t, -back);
    recurring.forEach((item, idx) => {
      const h = (back * 31 + idx * 17) % 10;
      const status = h < 6 ? 'done' : h < 7 ? 'partial' : h < 9 ? 'skipped' : 'done';
      overrides[okey(item.id, d)] = { status };
    });
  }
  return { version: 1, items, overrides, deleted: {}, settings: { weekStartsOn: 1, notificationsEnabled: true } };
}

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
