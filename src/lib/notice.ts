/** Tiny event bus: any module can raise an in-app notice (toast + system notification when allowed). */
export const NOTICE_EVENT = 'routine:notice';
export interface Notice { title: string; body: string }
export const pushNotice = (n: Notice) => window.dispatchEvent(new CustomEvent<Notice>(NOTICE_EVENT, { detail: n }));
