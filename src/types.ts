/** Local calendar date, 'YYYY-MM-DD'. All schedule logic uses local dates (no UTC shifts). */
export type DateStr = string;
/** Local time of day, 'HH:MM'. */
export type TimeStr = string;

export type Status = 'pending' | 'done' | 'partial' | 'skipped';

export type Recurrence =
  | { type: 'once' }
  | { type: 'daily' }
  /** same month and day every year (birthdays, anniversaries) */
  | { type: 'yearly' }
  /** days: 0 = Monday … 6 = Sunday */
  | { type: 'weekdays'; days: number[] }
  /** every N days counted from startDate */
  | { type: 'interval'; every: number }
  /** «Рутина на вибір»: правило днів не генерує; справа зʼявляється в дні, коли її відмічено (Override.picked). */
  | { type: 'pick' };

export interface Item {
  id: string;
  title: string;
  category: string;
  /** First date (or the only date for 'once'). */
  startDate: DateStr;
  endDate?: DateStr;
  recurrence: Recurrence;
  time?: TimeStr;
  durationMin: number;
  /** Minutes before `time` to remind; null = no reminder. */
  remindBefore: number | null;
  archived?: boolean;
  /** ms epoch of last local edit; used for cross-device merge. */
  updatedAt?: number;
  /** Google Calendar event id this one-off task was imported from (read-mirror, never pushed back). */
  gcalId?: string;
  /** Calendar the event lives in; absent = primary. */
  gcalCal?: string;
  /** Trello card id this task is linked to. */
  trelloId?: string;
  /** Link to the external card/event (Trello). */
  link?: string;
  /** Trello board id the card belongs to. */
  trelloBoard?: string;
}

/** Per-occurrence correction, keyed by item + ORIGINAL (rule-generated) date. */
export interface Override {
  status?: Status;
  moveTo?: { date: DateStr; time?: TimeStr };
  time?: TimeStr;
  durationMin?: number;
  /** Seconds actually spent on this occurrence (task timer). */
  spentSec?: number;
  /** Для рутини «на вибір»: користувач обрав її на цей день (origin = цей день). */
  picked?: boolean;
  updatedAt?: number;
}

export interface Settings {
  weekStartsOn: 1;
  notificationsEnabled: boolean;
}

export interface AppData {
  version: 1;
  items: Item[];
  /** key = `${itemId}|${originDate}` */
  overrides: Record<string, Override>;
  /** Tombstones of deleted items: id -> ms epoch. */
  deleted: Record<string, number>;
  settings: Settings;
}

export interface Occurrence {
  key: string;
  item: Item;
  origin: DateStr;
  /** Effective date (after move). */
  date: DateStr;
  time?: TimeStr;
  durationMin: number;
  status: Status;
  /** Seconds actually spent (from the timer). */
  spentSec?: number;
  movedFrom?: DateStr;
  /** Ghost = placeholder on the origin day for an occurrence moved elsewhere. */
  ghost?: { to: DateStr; time?: TimeStr };
}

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
export const categoryOf = (id: string) =>
  [...CATEGORIES, ...HIDDEN_CATEGORIES].find((c) => c.id === id) ?? { id, label: id, color: '#64748b' };
