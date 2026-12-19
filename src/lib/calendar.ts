import type { DateStr, Item, Occurrence, Override, TimeStr } from '../types';
import { categoryOf } from '../types';
import { addDays, minToTime, nowTime, parseDate, timeToMin, toDateStr } from './date';
import { DriveError, gapi } from './drive';
import { sha256Hex } from './gate';
import { pushConfigured } from './push';
import { REMIND_LEAD_MIN } from './reminders';
import { occurrencesInRange } from './schedule';

const API = 'https://www.googleapis.com/calendar/v3';
const evUrl = (cal: string, id?: string) => `${API}/calendars/${encodeURIComponent(cal)}/events${id ? `/${id}` : ''}`;
export const BIRTHDAYS_ID = 'addressbook#contacts@group.v.calendar.google.com';
/** Calendar colorId per category (Google's fixed palette). */
const COLOR: Record<string, string> = { health: '10', work: '9', study: '5', home: '7', personal: '4' };


/** Deep link: opens Routine VdM straight on the «Почати / Завершити» dialog of this occurrence. */
const openLink = (key: string) => (typeof location === 'undefined' ? '' : `${location.origin}${import.meta.env.BASE_URL}?act=open&key=${encodeURIComponent(key)}`);

export interface EventBody {
  id: string;
  status: 'confirmed';
  summary: string;
  description: string;
  start: { date: string } | { dateTime: string; timeZone: string };
  end: { date: string } | { dateTime: string; timeZone: string };
  colorId?: string;
  source?: { title: string; url: string };
  reminders: { useDefault: false; overrides: { method: 'popup'; minutes: number }[] };
  extendedProperties: { private: { routine: '1'; sig: string; keep?: '1' } };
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
  const { occurrences } = occurrencesInRange(items.filter((i) => !i.gcalId && i.recurrence.type !== 'pick'), overrides, from, to);
  const out = new Map<string, { ev: EventBody; occ: Occurrence }>();
  for (const o of occurrences) {
    if (o.status === 'skipped') continue;
    const id = await sha256Hex(o.key);
    const timed = !!o.time;
    const link = openLink(o.key);
    const base = {
      id,
      status: 'confirmed' as const,
      summary: `${PREFIX[o.status]}${o.item.title}`,
      description: `Routine VdM · ${categoryOf(o.item.category).label}${link ? `\n▶ Почати / Завершити: ${link}` : ''}`,
      ...(link ? { source: { title: 'Routine VdM', url: link } } : {}),
      start: timed ? dt(o.date, timeToMin(o.time!), tz) : { date: o.date },
      end: timed ? dt(o.date, timeToMin(o.time!) + Math.max(o.durationMin, 15), tz) : { date: addDays(o.date, 1) },
      colorId: COLOR[o.item.category],
      // With push configured every alert comes from Routine VdM itself, so the calendar stays silent.
      reminders: { useDefault: false as const, overrides: !pushConfigured && timed && o.item.remindBefore !== null ? [{ method: 'popup' as const, minutes: REMIND_LEAD_MIN }] : [] },
    };
    const sig = (await sha256Hex(JSON.stringify(base))).slice(0, 16);
    // Birthdays are never removed from the calendar by this app (keep marker).
    const priv = { routine: '1' as const, sig, ...(o.item.category === 'birthday' ? { keep: '1' as const } : {}) };
    out.set(id, { ev: { ...base, extendedProperties: { private: priv } }, occ: o });
  }
  return out;
}

export async function buildEvents(items: Item[], overrides: Record<string, Override>, from: DateStr, to: DateStr, tz: string): Promise<Map<string, EventBody>> {
  return new Map([...(await buildDesired(items, overrides, from, to, tz))].map(([id, v]) => [id, v.ev]));
}

/** Event as returned by the Calendar API (only the fields we request). `cal` defaults to 'primary'. */
export interface RemoteEvent {
  id: string;
  cal?: string;
  status?: string;
  summary?: string;
  updated?: string;
  eventType?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
  extendedProperties?: { private?: { sig?: string; routine?: string; keep?: string } };
  reminders?: { useDefault?: boolean; overrides?: { method: string; minutes: number }[] };
  attendees?: { self?: boolean; responseStatus?: string }[];
}
export interface CalendarRef { id: string; writable: boolean }
export interface CalInfo { id: string; summary: string; role: string }

export type PullAction =
  | { t: 'move'; occ: Occurrence; date: DateStr; time?: TimeStr; durationMin?: number }
  | { t: 'skip'; occ: Occurrence }
  | { t: 'importItem'; item: Item; isNew: boolean }
  | { t: 'deleteItem'; id: string };

export interface Plan {
  /** Our own events in the primary calendar. */
  upsert: { ev: EventBody; isNew: boolean }[];
  remove: string[];
  /** App edits to imported events on writable calendars. */
  patch: { cal: string; id: string; body: Record<string, unknown> }[];
  /** Imported events whose item the user deleted in the app. */
  removeForeign: { cal: string; id: string }[];
  /** Calendar-side changes to apply to the app. */
  actions: PullAction[];
}

const upd = (r: RemoteEvent) => (r.updated ? Date.parse(r.updated) : 0);
const calOf = (r: { cal?: string }) => r.cal ?? 'primary';
const slug = (cal: string) => cal.replace(/[^a-z0-9]/gi, '').slice(0, 16);
export const itemIdFor = (cal: string, eventId: string) => (cal === 'primary' ? `gcal-${eventId}` : `gcal-${slug(cal)}-${eventId}`);
const gkey = (cal: string, id: string) => `${cal}|${id}`;
const IMPORTABLE = new Set([undefined, 'default', 'birthday']);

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

const patchBody = (title: string, date: DateStr, time: TimeStr | undefined, dur: number, tz: string) => ({
  summary: title,
  start: time ? dt(date, timeToMin(time), tz) : { date },
  end: time ? dt(date, timeToMin(time) + Math.max(dur, 15), tz) : { date: addDays(date, 1) },
});

/**
 * Pure two-way reconciliation across the primary calendar (our own events + imported ones) and any extra calendars.
 * Conflicts: for our events, if the app's content hash (sig) is unchanged since the last push the calendar edit wins;
 * otherwise (and for imported events) the later edit wins (Google `updated` vs app `updatedAt`).
 */
export async function planSync(
  items: Item[], overrides: Record<string, Override>, deleted: Record<string, number>,
  remote: RemoteEvent[], from: DateStr, to: DateStr, tz: string,
  calendars: CalendarRef[] = [{ id: 'primary', writable: true }],
): Promise<Plan> {
  const desired = await buildDesired(items, overrides, from, to, tz);
  const writable = new Map(calendars.map((c) => [c.id, c.writable]));
  const ours = new Map(remote.filter((r) => calOf(r) === 'primary').map((r) => [r.id, r]));
  const plan: Plan = { upsert: [], remove: [], patch: [], removeForeign: [], actions: [] };

  for (const [id, { ev, occ }] of desired) {
    const r = ours.get(id);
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

  const gItems = items.filter((i) => i.gcalId);
  const gcal = new Map(gItems.map((i) => [gkey(i.gcalCal ?? 'primary', i.gcalId!), i]));
  const gOcc = new Map(occurrencesInRange(gItems, overrides, from, to).occurrences.map((o) => [o.item.id, o]));

  for (const r of remote) {
    const cal = calOf(r);
    if (cal === 'primary' && HEX64.test(r.id)) {
      if (r.status !== 'cancelled' && !desired.has(r.id) && r.extendedProperties?.private?.keep !== '1') plan.remove.push(r.id);
      continue;
    }
    if (!IMPORTABLE.has(r.eventType)) continue;
    // Birthdays are read-only for us regardless of calendar permissions: never edited or deleted in the calendar.
    const canWrite = (writable.get(cal) ?? false) && r.eventType !== 'birthday' && cal !== BIRTHDAYS_ID;
    const existing = gcal.get(gkey(cal, r.id));
    const itemId = itemIdFor(cal, r.id);
    const declined = r.attendees?.some((a) => a.self && a.responseStatus === 'declined');
    if (r.status === 'cancelled' || declined) {
      if (existing && upd(r) > ts(existing)) plan.actions.push({ t: 'deleteItem', id: existing.id });
      continue;
    }
    const f = foreign(r);
    if (!f) continue;
    const isBirthday = r.eventType === 'birthday';
    const rawTitle = r.summary?.trim() || '(без назви)';
    const remind = !f.time ? null : r.reminders?.useDefault ? 10 : (r.reminders?.overrides?.find((o) => o.method === 'popup')?.minutes ?? null);
    const next: Item = {
      id: itemId, gcalId: r.id, ...(cal === 'primary' ? {} : { gcalCal: cal }),
      title: isBirthday && !rawTitle.startsWith('🎂') ? `🎂 ${rawTitle}` : rawTitle,
      category: isBirthday ? 'birthday' : existing?.category ?? 'personal',
      startDate: f.date, recurrence: { type: 'once' }, durationMin: f.durationMin, remindBefore: existing ? existing.remindBefore : remind,
      ...(f.time ? { time: f.time } : {}),
    };

    if (!existing) {
      const tomb = deleted[itemId];
      if (tomb !== undefined && upd(r) <= tomb) {
        if (canWrite) plan.removeForeign.push({ cal, id: r.id }); // deleted in the app → delete in the calendar too
        continue;
      }
      plan.actions.push({ t: 'importItem', item: next, isNew: true });
      continue;
    }

    const occ = gOcc.get(existing.id);
    const app = occ ? { date: occ.date, time: occ.time, dur: occ.durationMin } : { date: existing.startDate, time: existing.time, dur: existing.durationMin };
    const appTs = Math.max(ts(existing), occ ? ts(overrides[occ.key]) : 0);
    const dateDiff = f.date !== app.date;
    const timeDiff = !!f.time && f.time !== app.time;
    const durDiff = !!f.time && !!app.time && f.durationMin !== app.dur;
    const titleDiff = next.title !== existing.title;
    if (!dateDiff && !timeDiff && !durDiff && !titleDiff) continue;

    if (upd(r) > appTs) {
      if (dateDiff || timeDiff || durDiff) {
        if (occ) plan.actions.push({ t: 'move', occ, date: f.date, time: f.time, ...(durDiff ? { durationMin: f.durationMin } : {}) });
        else plan.actions.push({ t: 'importItem', item: { ...existing, ...next, title: existing.title }, isNew: false });
      }
      if (titleDiff) plan.actions.push({ t: 'importItem', item: { ...existing, title: next.title }, isNew: false });
    } else if (canWrite) {
      plan.patch.push({ cal, id: r.id, body: patchBody(existing.title, app.date, app.time, app.dur, tz) });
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
  await gapi(cid, evUrl('primary', ev.id), { method: 'PUT', headers: J, body: JSON.stringify(ev) });
}
async function upsert(cid: string, ev: EventBody) {
  try { await put(cid, ev); }
  catch (e) {
    if (!(e instanceof DriveError && e.kind === 'notfound')) throw e;
    try { await gapi(cid, evUrl('primary'), { method: 'POST', headers: J, body: JSON.stringify(ev) }); }
    catch (e2) { if (e2 instanceof DriveError && e2.status === 409) await put(cid, ev); else throw e2; }
  }
}
async function remove(cid: string, id: string, cal = 'primary') {
  try { await gapi(cid, evUrl(cal, id), { method: 'DELETE' }); }
  catch (e) { if (!(e instanceof DriveError && (e.kind === 'notfound' || e.status === 410))) throw e; }
}

/** Only events carrying our marker, except birthdays (used for purge). */
async function listOurs(cid: string): Promise<string[]> {
  const out: string[] = [];
  let pageToken = '';
  do {
    const q = new URLSearchParams({ privateExtendedProperty: 'routine=1', singleEvents: 'true', maxResults: '2500', fields: 'nextPageToken,items(id,extendedProperties/private/keep)' });
    if (pageToken) q.set('pageToken', pageToken);
    const j = (await (await gapi(cid, `${evUrl('primary')}?${q}`)).json()) as { nextPageToken?: string; items?: { id: string; extendedProperties?: { private?: { keep?: string } } }[] };
    for (const it of j.items ?? []) if (it.extendedProperties?.private?.keep !== '1') out.push(it.id);
    pageToken = j.nextPageToken ?? '';
  } while (pageToken);
  return out;
}

/** Everything in the window, including cancelled events (needed to notice deletions made in the calendar). */
/** Усі події календаря за діапазон (для сторінки «Календар»); скасовані повертає теж — фільтрує викликач. */
export async function listWindow(cid: string, cal: string, from: string, to: string): Promise<RemoteEvent[]> {
  const out: RemoteEvent[] = [];
  let pageToken = '';
  do {
    const q = new URLSearchParams({
      singleEvents: 'true', showDeleted: 'true', maxResults: '2500',
      timeMin: new Date(`${from}T00:00:00`).toISOString(), timeMax: new Date(`${addDays(to, 1)}T00:00:00`).toISOString(),
      fields: 'nextPageToken,items(id,status,summary,updated,eventType,start,end,extendedProperties/private,reminders,attendees(self,responseStatus))',
    });
    if (pageToken) q.set('pageToken', pageToken);
    const j = (await (await gapi(cid, `${evUrl(cal)}?${q}`)).json()) as { nextPageToken?: string; items?: RemoteEvent[] };
    out.push(...(j.items ?? []).map((e) => ({ ...e, cal })));
    pageToken = j.nextPageToken ?? '';
  } while (pageToken);
  return out;
}

/** All calendars the user can read, including hidden ones (primary excluded: it is always synced). */
export async function listCalendars(cid: string): Promise<CalInfo[]> {
  const out: CalInfo[] = [];
  let pageToken = '';
  do {
    const q = new URLSearchParams({ minAccessRole: 'reader', showHidden: 'true', maxResults: '250', fields: 'nextPageToken,items(id,summary,summaryOverride,accessRole,primary)' });
    if (pageToken) q.set('pageToken', pageToken);
    const j = (await (await gapi(cid, `${API}/users/me/calendarList?${q}`)).json()) as { nextPageToken?: string; items?: { id: string; summary?: string; summaryOverride?: string; accessRole: string; primary?: boolean }[] };
    for (const c of j.items ?? []) if (!c.primary) out.push({ id: c.id, summary: c.summaryOverride ?? c.summary ?? c.id, role: c.accessRole });
    pageToken = j.nextPageToken ?? '';
  } while (pageToken);
  return out.sort((x, y) => x.summary.localeCompare(y.summary, 'uk'));
}
export const isWritable = (role?: string) => role === 'owner' || role === 'writer';

async function pool<T>(jobs: (() => Promise<T>)[], size = 4) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, jobs.length) }, async () => { while (i < jobs.length) await jobs[i++]!(); }));
}

export interface CalResult { created: number; updated: number; deleted: number; moved: number; skipped: number; imported: number; pushedBack: number; warn?: string }

/**
 * Two-way sync of the window [from, to]. Pushes app changes to the calendar and returns the calendar-side changes
 * (moves, deletions, new events) for the caller to apply to the app.
 */
export async function syncCalendar(
  cid: string, items: Item[], overrides: Record<string, Override>, deleted: Record<string, number>, from: DateStr, to: DateStr,
  extra: CalendarRef[] = [],
): Promise<{ result: CalResult; actions: PullAction[] }> {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const calendars: CalendarRef[] = [{ id: 'primary', writable: true }, ...extra];
  const remote = await withRetry(() => listWindow(cid, 'primary', from, to));
  const skippedCals: string[] = [];
  for (const c of extra) {
    try { remote.push(...(await withRetry(() => listWindow(cid, c.id, from, to)))); }
    catch (e) { if (e instanceof DriveError && (e.kind === 'notfound' || e.kind === 'config')) skippedCals.push(c.id); else throw e; }
  }
  const plan = await planSync(items, overrides, deleted, remote, from, to, tz, calendars.filter((c) => !skippedCals.includes(c.id)));
  const r: CalResult = { created: 0, updated: 0, deleted: 0, moved: 0, skipped: 0, imported: 0, pushedBack: 0 };
  if (skippedCals.length) r.warn = `Не вдалося прочитати календар: ${skippedCals.join(', ')}`;
  const jobs: (() => Promise<void>)[] = [];
  for (const { ev, isNew } of plan.upsert) jobs.push(async () => { await withRetry(() => upsert(cid, ev)); isNew ? r.created++ : r.updated++; });
  for (const id of plan.remove) jobs.push(async () => { await withRetry(() => remove(cid, id)); r.deleted++; });
  for (const p of plan.patch) jobs.push(async () => { await withRetry(() => gapi(cid, evUrl(p.cal, p.id), { method: 'PATCH', headers: J, body: JSON.stringify(p.body) })); r.pushedBack++; });
  for (const p of plan.removeForeign) jobs.push(async () => { await withRetry(() => remove(cid, p.id, p.cal)); r.deleted++; });
  await pool(jobs);
  for (const a of plan.actions) {
    if (a.t === 'move') r.moved++; else if (a.t === 'skip') r.skipped++; else if (a.t === 'importItem') r.imported++;
  }
  return { result: r, actions: plan.actions };
}

/** Removes the events this app created (imported events and birthdays are never touched). */
export async function purgeCalendar(cid: string): Promise<number> {
  const ids = await withRetry(() => listOurs(cid));
  await pool(ids.map((id) => () => withRetry(() => remove(cid, id))));
  return ids.length;
}
