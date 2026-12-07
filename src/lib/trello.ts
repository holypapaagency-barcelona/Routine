import type { DateStr, Item, Occurrence, Override, TimeStr } from '../types';
import { nowTime, toDateStr } from './date';
import { DriveError } from './drive';
import { buildOcc, okey } from './schedule';

const API = 'https://api.trello.com/1';

export interface TrelloAuth { key: string; token: string }
export interface TrelloCard {
  id: string;
  name: string;
  desc?: string;
  due: string | null;
  dueComplete: boolean;
  closed: boolean;
  dateLastActivity: string;
  idList?: string;
  idBoard?: string;
  shortUrl?: string;
  /** Set by the caller when GET /cards/{id} returned 404. */
  gone?: boolean;
}
export interface TrelloBoard { id: string; name: string }
export interface TrelloList { id: string; name: string; boardId: string }

export const authorizeUrl = (key: string) =>
  `https://trello.com/1/authorize?expiration=never&name=Routine%20VdM&scope=read,write&response_type=token&key=${encodeURIComponent(key)}`;

async function call<T>(a: TrelloAuth, method: string, path: string, params: Record<string, string> = {}): Promise<T> {
  const q = new URLSearchParams({ ...params, key: a.key, token: a.token });
  let res: Response;
  try { res = await fetch(`${API}${path}?${q}`, { method }); }
  catch { throw new DriveError('Немає зʼєднання з Trello (або домен не додано в Allowed origins ключа)', 'offline'); }
  if (res.status === 401) throw new DriveError('Trello: ключ або токен недійсні', 'auth', 401);
  if (res.status === 404) throw new DriveError('Trello: не знайдено', 'notfound', 404);
  if (res.status === 429) throw new DriveError('Забагато запитів до Trello', 'rate', 429);
  if (!res.ok) throw new DriveError(`Trello: помилка ${res.status}`, 'api', res.status);
  return (await res.json()) as T;
}

const CARD_FIELDS = 'name,desc,due,dueComplete,closed,dateLastActivity,idList,idBoard,shortUrl';
export const whoAmI = (a: TrelloAuth) => call<{ username: string }>(a, 'GET', '/members/me', { fields: 'username' });
export const listBoards = (a: TrelloAuth) => call<TrelloBoard[]>(a, 'GET', '/members/me/boards', { fields: 'name', filter: 'open' });
export const listLists = async (a: TrelloAuth, boardId: string): Promise<TrelloList[]> =>
  (await call<{ id: string; name: string }[]>(a, 'GET', `/boards/${boardId}/lists`, { fields: 'name', filter: 'open' })).map((l) => ({ ...l, boardId }));
export const listCards = (a: TrelloAuth, boardId: string) => call<TrelloCard[]>(a, 'GET', `/boards/${boardId}/cards/open`, { fields: CARD_FIELDS });
export const getCard = (a: TrelloAuth, id: string) => call<TrelloCard>(a, 'GET', `/cards/${id}`, { fields: CARD_FIELDS });
export const putCard = (a: TrelloAuth, id: string, body: Record<string, string>) => call<TrelloCard>(a, 'PUT', `/cards/${id}`, body);
export const createCard = (a: TrelloAuth, body: Record<string, string>) => call<TrelloCard>(a, 'POST', '/cards', body);

// ---------------------------------------------------------------- planning (pure)

export type TrelloAction =
  | { t: 'importItem'; item: Item; done?: boolean }
  | { t: 'link'; item: Item }
  | { t: 'move'; occ: Occurrence; date: DateStr; time?: TimeStr }
  | { t: 'status'; occ: Occurrence; status: 'done' | 'pending' }
  | { t: 'deleteItem'; id: string };

export interface TrelloPlan {
  actions: TrelloAction[];
  patches: { id: string; body: Record<string, string> }[];
  creates: { item: Item; body: Record<string, string> }[];
}

const ts = (x?: { updatedAt?: number }) => x?.updatedAt ?? 0;
export const MARKER = (itemId: string) => `[routine:${itemId}]`;
const MARKER_RE = /\[routine:([^\]]+)\]/;
const DEFAULT_TIME = '09:00';
const dueIso = (date: DateStr, time?: TimeStr) => new Date(`${date}T${time ?? DEFAULT_TIME}:00`).toISOString();

/**
 * Two-way reconciliation of Trello cards (with a due date) and one-off tasks.
 * Conflicts: the later edit wins (card `dateLastActivity` vs app `updatedAt`).
 * Nothing is ever deleted or archived in Trello by the app.
 */
export function planTrello(
  items: Item[], overrides: Record<string, Override>, deleted: Record<string, number>,
  cards: TrelloCard[], today: DateStr, targetList?: string,
): TrelloPlan {
  const plan: TrelloPlan = { actions: [], patches: [], creates: [] };
  const linked = new Map(items.filter((i) => i.trelloId).map((i) => [i.trelloId!, i]));

  for (const card of cards) {
    const existing = linked.get(card.id);
    const remoteTs = Date.parse(card.dateLastActivity) || 0;
    if (card.gone || card.closed) {
      if (existing) plan.actions.push({ t: 'deleteItem', id: existing.id });
      continue;
    }
    if (!card.due) continue;
    const d = new Date(card.due);
    const f = { date: toDateStr(d), time: nowTime(d) };
    const itemId = `trello-${card.id}`;

    if (!existing) {
      if (MARKER_RE.test(card.desc ?? '')) continue; // an app-made task's card; handled below via its marker
      const tomb = deleted[itemId];
      if (f.date < today || (tomb !== undefined && remoteTs <= tomb)) continue;
      const item: Item = {
        id: itemId, trelloId: card.id, title: card.name.trim() || '(без назви)', category: 'work', startDate: f.date, time: f.time,
        recurrence: { type: 'once' }, durationMin: 30, remindBefore: 10,
        ...(card.shortUrl ? { link: card.shortUrl } : {}), ...(card.idBoard ? { trelloBoard: card.idBoard } : {}),
      };
      plan.actions.push({ t: 'importItem', item, done: card.dueComplete });
      continue;
    }

    const occ = buildOcc(existing, existing.startDate, overrides[okey(existing.id, existing.startDate)]);
    const appTs = Math.max(ts(existing), ts(overrides[occ.key]));
    const appDone = occ.status === 'done';
    const moveDiff = f.date !== occ.date || f.time !== (occ.time ?? f.time);
    const doneDiff = card.dueComplete !== appDone;
    const titleDiff = card.name.trim() !== existing.title;
    // Card metadata (URL, board) is always taken from Trello, independent of who edited last.
    const meta = { ...(card.shortUrl ? { link: card.shortUrl } : {}), ...(card.idBoard ? { trelloBoard: card.idBoard } : {}) };
    const metaDiff = (!!card.shortUrl && existing.link !== card.shortUrl) || (!!card.idBoard && existing.trelloBoard !== card.idBoard);
    if (metaDiff && !moveDiff && !doneDiff && !titleDiff) { plan.actions.push({ t: 'importItem', item: { ...existing, ...meta } }); continue; }
    if (!moveDiff && !doneDiff && !titleDiff) continue;

    if (remoteTs > appTs) {
      if (moveDiff) plan.actions.push({ t: 'move', occ, date: f.date, time: f.time });
      if (doneDiff) plan.actions.push({ t: 'status', occ, status: card.dueComplete ? 'done' : 'pending' });
      if (titleDiff) plan.actions.push({ t: 'importItem', item: { ...existing, ...meta, title: card.name.trim() || existing.title } });
    } else {
      plan.patches.push({ id: card.id, body: { name: existing.title, due: dueIso(occ.date, occ.time), dueComplete: String(appDone) } });
    }
  }

  // App-made one-off tasks → cards in the chosen list (idempotent via a marker in the description).
  if (targetList) {
    const byMarker = new Map<string, TrelloCard>();
    for (const c of cards) { const m = MARKER_RE.exec(c.desc ?? ''); if (m) byMarker.set(m[1]!, c); }
    for (const item of items) {
      if (item.gcalId || item.trelloId || item.archived || item.category === 'birthday' || item.recurrence.type !== 'once' || item.startDate < today) continue;
      const found = byMarker.get(item.id);
      if (found) { if (!found.closed) plan.actions.push({ t: 'link', item: { ...item, trelloId: found.id } }); continue; }
      const occ = buildOcc(item, item.startDate, overrides[okey(item.id, item.startDate)]);
      if (occ.status === 'skipped') continue;
      plan.creates.push({ item, body: { idList: targetList, name: item.title, due: dueIso(occ.date, occ.time), dueComplete: String(occ.status === 'done'), desc: MARKER(item.id) } });
    }
  }
  return plan;
}
