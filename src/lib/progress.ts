/** Підписи й рівні «виконання за часом»: недовиконано / за планом / перевиконано (за округленим відсотком). */
export type Level = 'under' | 'full' | 'over';

/** Частка → цілий відсоток. */
export const pctOf = (ratio: number): number => Math.round(ratio * 100);

/** Рівень виконання за округленим відсотком: < 100, = 100, > 100. */
export const levelOf = (ratio: number): Level => {
  const p = pctOf(ratio);
  return p < 100 ? 'under' : p > 100 ? 'over' : 'full';
};

export const LEVEL_LABEL: Record<Level, string> = { under: 'недовиконано', full: 'за планом', over: 'перевиконано' };
/** Клас кольору тексту: бурштиновий — недовиконано, зелений — за планом, індиго — перевиконано. */
export const LEVEL_TEXT: Record<Level, string> = { under: 'text-amber-600', full: 'text-emerald-600', over: 'text-indigo-600' };
