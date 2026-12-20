/** Маленька шина подій: будь-який модуль може показати повідомлення в додатку (плашка + системне сповіщення, якщо дозволено). */
export const NOTICE_EVENT = 'routine:notice';
export interface Notice { title: string; body: string }
/** Показати повідомлення в додатку (його приймає useReminders). */
export const pushNotice = (n: Notice) => window.dispatchEvent(new CustomEvent<Notice>(NOTICE_EVENT, { detail: n }));
