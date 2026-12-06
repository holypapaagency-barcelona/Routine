import type { DateStr, Item, Occurrence, Override, TimeStr } from '../types';
import { CATEGORIES } from '../types';
import { addDays, minToTime, nowTime, parseDate, timeToMin, toDateStr } from './date';
import { DriveError, gapi } from './drive';
import { sha256Hex } from './gate';
import { occurrencesInRange } from './schedule';

const CAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
/** Calendar colorId per category (Google's fixed palette). */
const COLOR: Record<string, string> = { health: '10', work: '9', study: '5', home: '7', personal: '4' };

export interface EventBody {
  id: string;
  status: 'confirmed';
  summary: string;
  description: string;
  start: { date: string } | { dateTime: string; timeZone: string };
  end: { date: string } | { dateTime: string; timeZone: string };
  colorId?: string;
  reminders: { useDefault: false; overrides: { method: 'popup'; minutes: number }[] };
  extendedProperties: { private: { routine: '1'; sig: string } };
}

const PREFIX = { pending: '', done: '✓ ', partial: '◐ ' } as const;
const dt = (date: DateStr, min: number, tz: string) => {
  const d = min >= 1440 ? addDays(date, Math.floor(min / 1440)) : date;
  return { dateTime: `${d}T${minToTime(min)}:00`, timeZone: tz };
};

const HEX64 = /^[0-9a-f]{64}$/;
const ts = (x?: { updatedAt?: number }) => x?.updatedAt ?? 0;

/**
 * Desired calendar state for [from, to]: one event per occurrence (skipped ones are omitted).
 * Event ids are deterministic (sha256 of the occurrence key), so every device converges on the same events.
 * Items imported from the calendar (gcalId) are never pushed back.
 */
async function buildDesired(items: Item[], overrides: Record<string, Override>, from: DateStr, to: DateStr, tz: string) {
  const { occurrences } = occurrencesInRange(items.filter((i) => !i.gcalId), overrides, from, to);
  const out = new Map<string, { ev: EventBody; occ: Occurrence }>();
  for (const o of occurrences) {
    if (o.status === 'skipped') continue;
    const id = await sha256Hex(o.key);
    const timed = !!o.time;
    const base = {
      id,
      status: 'confirmed' as const,
      summary: `${PREFIX[o.status]}${o.item.title}`,
      description: `Routine · ${CATEGORIES.find((c) => c.id === o.item.category)?.label ?? o.item.category}`,
      start: timed ? dt(o.date, timeToMin(o.time!), tz) : { date: o.date },
      end: timed ? dt(o.date, timeToMin(o.time!) + Math.max(o.durationMin, 15), tz) : { date: addDays(o.date, 1) },
      colorId: COLOR[o.item.category],
      reminders: { useDefault: false as const, overrides: timed && o.item.remindBefore !== null ? [{ method: 'popup' as const, minutes: o.item.remindBefore }] : [] },
    };
    const sig = (await sha256Hex(JSON.stringify(base))).slice(0, 16);
    out.set(id, { ev: { ...base, extendedProperties: { private: { routine: '1', sig } } }, occ: o });
  }
  return out;
}

export async function buildEvents(items: Item[], overrides: Record<string, Override>, from: DateStr, to: DateStr, tz: string): Promise<Map<string, EventBody>> {
  return new Map([...(await buildDesired(items, overrides, from, to, tz))].map(([id, v]) => [id, v.ev]));
}

/** Event as returned by the Calendar API (only the fields we request). */
export interface RemoteEvent {
  id: string;
  status?: string;
  summary?: string;
  updated?: string;
  eventType?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
  extendedProperties?: { private?: { sig?: string; routine?: string } };
  reminders?: { useDefault?: boolean; overrides?: { method: string; minutes: number }[] };
  attendees?: { self?: boolean; responseStatus?: string }[];
}

export type PullAction =
  | { t: 'move'; occ: Occurrence; date: DateStr; time?: TimeStr; durationMin?: number }
  | { t: 'skip'; occ: Occurrence }
  | { t: 'importItem'; item: Item; isNew: boolean }
  | { t: 'deleteItem'; id: string };

export interface Plan { upsert: { ev: EventBody; isNew: boolean }[]; remove: string[]; actions: PullAction[] }

const upd = (r: RemoteEvent) => (r.updated ? Date.parse(r.updated) : 0);
/** Wall-clock parts exactly as written in the event (our events carry the timezone they were pushed with). */
const wall = (p?: { date?: string; dateTime?: string }) => (p?.dateTime ? { date: p.dateTime.slice(0, 10), time: p.dateTime.slice(11, 16) } : p?.date ? { date: p.date } : null);
const minutesBetween = (a: { date: string; time?: string }, b: { date: string; time?: string }) =>
  (parseDate(b.date).getTime() - parseDate(a.date).getTime()) / 86_400_000 * 1440 + timeToMin(b.time ?? '00:00') - timeToMin(a.time ?? '00:00');

/** What the calendar says about one of our events, if it differs from the app's idea of the occurrence. */
function calendarEdit(r: RemoteEvent, occ: Occurrence): { date: DateStr; time?: TimeStr; durationMin?: number } | null {
  const s = wall(r.start);
  if (!s) return null;
  const timed = !!s.time && !!occ.time;
  const e = wall(r.end);
  const dur = timed && e?.time ? Math.round(minutesBetween({ date: s.date, time: s.time }, { date: e.date, time: e.time })) : undefined;
  const dateChanged = s.date !== occ.date;
  const timeChanged = timed && s.time !== occ.time;
  const durChanged = dur !== undefined && dur > 0 && dur !== Math.max(occ.durationMin, 15);
  if (!dateChanged && !timeChanged && !durChanged) return null;
  return { date: s.date, time: s.time, ...(durChanged ? { durationMin: dur } : {}) };
}

/** Foreign (not ours) event → local date/time on this device. */
function foreign(r: RemoteEvent): { date: DateStr; time?: TimeStr; durationMin: number } | null {
  if (r.start?.dateTime) {
    const d = new Date(r.start.dateTime);
    const e = r.end?.dateTime ? new Date(r.end.dateTime) : null;
    return { date: toDateStr(d), time: nowTime(d), durationMin: e ? Math.max(0, Math.round((e.getTime() - d.getTime()) / 60_000)) : 30 };
  }
  return r.start?.date ? { date: r.start.date, durationMin: 0 } : null;
}

/**
 * Pure two-way reconciliation. Conflicts: if the app's content hash (sig) is unchanged since the last push, the
 * calendar edit wins; otherwise the later edit (Google `updated` vs app `updatedAt`) wins.
 */
export async function planSync(
  items: Item[], overrides: Record<string, Override>, deleted: Record<string, number>,
  remote: RemoteEvent[], from: DateStr, to: DateStr, tz: string,
): Promise<Plan> {
  const desired = await buildDesired(items, overrides, from, to, tz);
  const byId = new Map(remote.map((r) => [r.id, r]));
  const plan: Plan = { upsert: [], remove: [], actions: [] };

  for (const [id, { ev, occ }] of desired) {
    const r = byId.get(id);
    const appTs = Math.max(ts(occ.item), ts(overrides[occ.key]));
    if (!r) { plan.upsert.push({ ev, isNew: true }); continue; }
    if (r.status === 'cancelled') {
      if (upd(r) > appTs) plan.actions.push({ t: 'skip', occ });   // deleted in the calendar after the last app change
      else plan.upsert.push({ ev, isNew: true });                  // app changed later → bring it back
      continue;
    }
    const sig = r.extendedProperties?.private?.sig;
    const edit = calendarEdit(r, occ);
    if (edit && (sig === ev.extendedProperties.private.sig || upd(r) > appTs)) plan.actions.push({ t: 'move', occ, ...edit });
    else if (sig !== ev.extendedProperties.private.sig) plan.upsert.push({ ev, isNew: false });
  }

  const gcal = new Map(items.filter((i) => i.gcalId).map((i) => [i.gcalId!, i]));
  for (const r of remote) {
    if (HEX64.test(r.id)) {
      if (r.status !== 'cancelled' && !desired.has(r.id)) plan.remove.push(r.id);
      continue;
    }
    if (r.eventType && r.eventType !== 'default') continue;
    const existing = gcal.get(r.id);
    const itemId = `gcal-${r.id}`;
    const declined = r.attendees?.some((a) => a.self && a.responseStatus === 'declined');
    if (r.status === 'cancelled' || declined) {
      if (existing && upd(r) > ts(existing)) plan.actions.push({ t: 'deleteItem', id: existing.id });
      continue;
    }
    const f = foreign(r);
    if (!f) continue;
    const remind = !f.time ? null : r.reminders?.useDefault ? 10 : (r.reminders?.overrides?.find((o) => o.method === 'popup')?.minutes ?? null);
    const next: Item = {
      id: itemId, gcalId: r.id, title: r.summary?.trim() || '(без назви)', category: existing?.category ?? 'personal',
      startDate: f.date, recurrence: { type: 'once' }, durationMin: f.durationMin, remindBefore: existing ? existing.remindBefore : remind,
      ...(f.time ? { time: f.time } : {}),
    };
    if (!existing) {
      if (deleted[itemId] !== undefined && upd(r) <= deleted[itemId]) continue; // user removed it in the app; don't resurrect
      plan.actions.push({ t: 'importItem', item: next, isNew: true });
    } else if (upd(r) > ts(existing) && (existing.title !== next.title || existing.startDate !== next.startDate || existing.time !== next.time || existing.durationMin !== next.durationMin)) {
      plan.actions.push({ t: 'importItem', item: { ...existing, ...next }, isNew: false });
    }
  }
  return plan;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) {
      if (e instanceof DriveError && e.kind === 'rate' && i < 4) { await sleep(1500 * (i + 1)); continue; }
      throw e;
    }
  }
}

const J = { 'Content-Type': 'application/json' };
async function put(cid: string, ev: EventBody) {
  await gapi(cid, `${CAL}/${ev.id}`, { method: 'PUT', headers: J, body: JSON.stringify(ev) });
}
async function upsert(cid: string, ev: EventBody) {
  try { await put(cid, ev); }
  catch (e) {
    if (!(e instanceof DriveError && e.kind === 'notfound')) throw e;
    try { await gapi(cid, CAL, { method: 'POST', headers: J, body: JSON.stringify(ev) }); }
    catch (e2) { if (e2 instanceof DriveError && e2.status === 409) await put(cid, ev); else throw e2; }
  }
}
async function remove(cid: string, id: string) {
  try { await gapi(cid, `${CAL}/${id}`, { method: 'DELETE' }); }
  catch (e) { if (!(e instanceof DriveError && (e.kind === 'notfound' || e.status === 410))) throw e; }
}

/** Only events carrying our marker (used for purge). */
async function listOurs(cid: string): Promise<string[]> {
  const out: string[] = [];
  let pageToken = '';
  do {
    const q = new URLSearchParams({ privateExtendedProperty: 'routine=1', singleEvents: 'true', maxResults: '2500', fields: 'nextPageToken,items(id)' });
    if (pageToken) q.set('pageToken', pageToken);
    const j = (await (await gapi(cid, `${CAL}?${q}`)).json()) as { nextPageToken?: string; items?: { id: string }[] };
    for (const it of j.items ?? []) out.push(it.id);
    pageToken = j.nextPageToken ?? '';
  } while (pageToken);
  return out;
}

/** Everything in the window, including cancelled events (needed to notice deletions made in the calendar). */
async function listWindow(cid: string, from: string, to: string): Promise<RemoteEvent[]> {
  const out: RemoteEvent[] = [];
  let pageToken = '';
  do {
    const q = new URLSearchParams({
      singleEvents: 'true', showDeleted: 'true', maxResults: '2500',
      timeMin: new Date(`${from}T00:00:00`).toISOString(), timeMax: new Date(`${addDays(to, 1)}T00:00:00`).toISOString(),
      fields: 'nextPageToken,items(id,status,summary,updated,eventType,start,end,extendedProperties/private,reminders,attendees(self,responseStatus))',
    });
    if (pageToken) q.set('pageToken', pageToken);
    const j = (await (await gapi(cid, `${CAL}?${q}`)).json()) as { nextPageToken?: string; items?: RemoteEvent[] };
    out.push(...(j.items ?? []));
    pageToken = j.nextPageToken ?? '';
  } while (pageToken);
  return out;
}

async function pool<T>(jobs: (() => Promise<T>)[], size = 4) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, jobs.length) }, async () => { while (i < jobs.length) await jobs[i++]!(); }));
}

export interface CalResult { created: number; updated: number; deleted: number; moved: number; skipped: number; imported: number }

/**
 * Two-way sync of the window [from, to]. Pushes app changes to the calendar and returns the calendar-side changes
 * (moves, deletions, new events) for the caller to apply to the app.
 */
export async function syncCalendar(
  cid: string, items: Item[], overrides: Record<string, Override>, deleted: Record<string, number>, from: DateStr, to: DateStr,
): Promise<{ result: CalResult; actions: PullAction[] }> {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const remote = await withRetry(() => listWindow(cid, from, to));
  const plan = await planSync(items, overrides, deleted, remote, from, to, tz);
  const r: CalResult = { created: 0, updated: 0, deleted: 0, moved: 0, skipped: 0, imported: 0 };
  const jobs: (() => Promise<void>)[] = [];
  for (const { ev, isNew } of plan.upsert) jobs.push(async () => { await withRetry(() => upsert(cid, ev)); isNew ? r.created++ : r.updated++; });
  for (const id of plan.remove) jobs.push(async () => { await withRetry(() => remove(cid, id)); r.deleted++; });
  await pool(jobs);
  for (const a of plan.actions) {
    if (a.t === 'move') r.moved++; else if (a.t === 'skip') r.skipped++; else if (a.t === 'importItem') r.imported++;
  }
  return { result: r, actions: plan.actions };
}

/** Removes every event this app ever created (imported events are never touched). */
export async function purgeCalendar(cid: string): Promise<number> {
  const ids = await withRetry(() => listOurs(cid));
  await pool(ids.map((id) => () => withRetry(() => remove(cid, id))));
  return ids.length;
}
