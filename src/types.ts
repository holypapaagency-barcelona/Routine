/** Місцева дата 'YYYY-MM-DD'. Уся логіка розкладу працює з місцевими датами (без зсувів UTC). */
export type DateStr = string;
/** Місцевий час доби 'HH:MM'. */
export type TimeStr = string;

/** Статус повторення справи. */
export type Status = 'pending' | 'done' | 'partial' | 'skipped';

/** Правило повторення справи. */
export type Recurrence =
  | { type: 'once' }
  | { type: 'daily' }
  /** Той самий день і місяць щороку (дні народження, річниці). */
  | { type: 'yearly' }
  /** days: 0 = понеділок … 6 = неділя. */
  | { type: 'weekdays'; days: number[] }
  /** Кожні N днів, рахуючи від startDate. */
  | { type: 'interval'; every: number }
  /** «Рутина на вибір»: правило днів не генерує; справа зʼявляється в дні, коли її відмічено (Override.picked). */
  | { type: 'pick' };

/** Справа (правило): з неї розклад генерує повторення. */
export interface Item {
  id: string;
  title: string;
  category: string;
  /** Перша дата (для 'once' — єдина). */
  startDate: DateStr;
  endDate?: DateStr;
  recurrence: Recurrence;
  time?: TimeStr;
  durationMin: number;
  /** За скільки хвилин до `time` нагадати; null — без нагадування. */
  remindBefore: number | null;
  archived?: boolean;
  /** Час останньої зміни (мс); за ним зливаються дані різних пристроїв. */
  updatedAt?: number;
  /** Id події Google Календаря, з якої імпортовано цю разову справу. */
  gcalId?: string;
  /** Застаріле: календар події, якщо не основний (такі справи прибираються під час запуску). */
  gcalCal?: string;
  /** Id картки Trello, з якою пов'язана справа. */
  trelloId?: string;
  /** Посилання на картку Trello. */
  link?: string;
  /** Id дошки Trello цієї картки. */
  trelloBoard?: string;
}

/** Корекція одного повторення; ключ — справа + ПОЧАТКОВА (за правилом) дата. */
export interface Override {
  status?: Status;
  moveTo?: { date: DateStr; time?: TimeStr };
  time?: TimeStr;
  durationMin?: number;
  /** Фактично витрачені секунди (таймер справи). */
  spentSec?: number;
  /** Для рутини «на вибір»: користувач обрав її на цей день (origin = цей день). */
  picked?: boolean;
  updatedAt?: number;
}

export interface Settings {
  weekStartsOn: 1;
  notificationsEnabled: boolean;
}

/** Усі дані додатка (localStorage і синхронізація). */
export interface AppData {
  version: 1;
  items: Item[];
  /** key = `${itemId}|${originDate}` */
  overrides: Record<string, Override>;
  /** Tombstone видалених справ: id → час видалення (мс). */
  deleted: Record<string, number>;
  settings: Settings;
}

/** Повторення справи на конкретний день (результат розкладу). */
export interface Occurrence {
  key: string;
  item: Item;
  origin: DateStr;
  /** Фактична дата (після перенесення). */
  date: DateStr;
  time?: TimeStr;
  durationMin: number;
  status: Status;
  /** Фактично витрачені секунди (з таймера). */
  spentSec?: number;
  movedFrom?: DateStr;
  /** «Привид» — позначка в початковому дні для справи, перенесеної на інший день. */
  ghost?: { to: DateStr; time?: TimeStr };
}

/** Категорії, з яких обирають у формі. */
export const CATEGORIES: { id: string; label: string; color: string }[] = [
  { id: 'health', label: 'Здоров’я', color: '#10b981' },
  { id: 'work', label: 'Робота', color: '#4f46e5' },
  { id: 'study', label: 'Навчання', color: '#f59e0b' },
  { id: 'growth', label: 'Розвиток', color: '#8b5cf6' },
  { id: 'home', label: 'Дім', color: '#0ea5e9' },
  { id: 'personal', label: 'Особисте', color: '#ec4899' },
];
/** Не обирається у формі, але потрібна для днів народження, що імпортуються з Google Календаря. */
const HIDDEN_CATEGORIES = [{ id: 'birthday', label: 'Дні народження', color: '#f43f5e' }];
/** Категорія за id (невідома — сіра з id як підписом). */
export const categoryOf = (id: string) =>
  [...CATEGORIES, ...HIDDEN_CATEGORIES].find((c) => c.id === id) ?? { id, label: id, color: '#64748b' };
