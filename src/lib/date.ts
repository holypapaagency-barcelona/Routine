import type { DateStr, TimeStr } from '../types';

const pad = (n: number) => String(n).padStart(2, '0');

export const toDateStr = (d: Date): DateStr => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Parse at local noon so DST transitions never shift the calendar day. */
export const parseDate = (s: DateStr): Date => {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12, 0, 0, 0);
};

export const today = (): DateStr => toDateStr(new Date());

export const addDays = (s: DateStr, n: number): DateStr => {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
};

export const diffDays = (a: DateStr, b: DateStr): number =>
  Math.round((parseDate(a).getTime() - parseDate(b).getTime()) / 86_400_000);

/** 0 = Monday … 6 = Sunday */
export const weekday = (s: DateStr): number => (parseDate(s).getDay() + 6) % 7;

export const startOfWeek = (s: DateStr): DateStr => addDays(s, -weekday(s));
export const endOfWeek = (s: DateStr): DateStr => addDays(startOfWeek(s), 6);
export const startOfMonth = (s: DateStr): DateStr => s.slice(0, 8) + '01';
export const endOfMonth = (s: DateStr): DateStr => {
  const d = parseDate(startOfMonth(s));
  d.setMonth(d.getMonth() + 1, 0);
  return toDateStr(d);
};
export const addMonths = (s: DateStr, n: number): DateStr => {
  const d = parseDate(startOfMonth(s));
  d.setMonth(d.getMonth() + n, 1);
  return toDateStr(d);
};

export const range = (from: DateStr, to: DateStr): DateStr[] => {
  const out: DateStr[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};

export const WEEKDAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const MONTHS = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const MONTHS_NOM = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
const WEEKDAYS_LONG = ['понеділок', 'вівторок', 'середа', 'четвер', 'пʼятниця', 'субота', 'неділя'];

export const fmtDay = (s: DateStr) => {
  const d = parseDate(s);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};
export const fmtWeekday = (s: DateStr) => WEEKDAYS_LONG[weekday(s)] as string;
export const fmtMonth = (s: DateStr) => {
  const d = parseDate(s);
  return `${MONTHS_NOM[d.getMonth()]} ${d.getFullYear()}`;
};
export const fmtRange = (a: DateStr, b: DateStr) => `${fmtDay(a)} – ${fmtDay(b)}`;

export const nowTime = (d = new Date()): TimeStr => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const timeToMin = (t: TimeStr): number => {
  const [h, m] = t.split(':').map(Number) as [number, number];
  return h * 60 + m;
};
export const minToTime = (m: number): TimeStr => {
  const x = ((m % 1440) + 1440) % 1440;
  return `${pad(Math.floor(x / 60))}:${pad(x % 60)}`;
};
export const isDateStr = (s: unknown): s is DateStr => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
export const isTimeStr = (s: unknown): s is TimeStr => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
