import type { AppData, Item, Override } from '../types';
import { parseData } from './storage';

/** Частина AppData, спільна для пристроїв (налаштування — на кожному свої). */
export interface SyncDoc {
  version: 1;
  items: Item[];
  overrides: Record<string, Override>;
  deleted: Record<string, number>;
}

const ts = (x?: { updatedAt?: number }) => x?.updatedAt ?? 0;

/** Спільна частина даних для синхронізації. */
export const toDoc = (d: AppData | SyncDoc): SyncDoc => ({ version: 1, items: d.items, overrides: d.overrides, deleted: d.deleted });

/** Перевіряє файл з Drive (налаштування в ньому не зберігаються). */
export function parseDoc(raw: unknown): SyncDoc {
  if (!raw || typeof raw !== 'object') throw new Error('Невірний формат хмарного файлу');
  return toDoc(parseData({ ...(raw as object), settings: {} }));
}

/**
 * Перемагає останній запис (для кожної справи й корекції окремо); видалені — через tombstone.
 * Комутативне за різних міток часу; за рівних виграє `a` (локальне). Ідемпотентне.
 */
export function mergeDocs(a: SyncDoc, b: SyncDoc): SyncDoc {
  const deleted: Record<string, number> = {};
  for (const src of [a.deleted, b.deleted]) for (const [id, t] of Object.entries(src)) deleted[id] = Math.max(deleted[id] ?? -1, t);

  const ia = new Map(a.items.map((i) => [i.id, i]));
  const ib = new Map(b.items.map((i) => [i.id, i]));
  const items: Item[] = [];
  const ids = new Set<string>();
  for (const id of new Set([...ia.keys(), ...ib.keys()])) {
    const x = ia.get(id);
    const y = ib.get(id);
    const win = !y ? x : !x ? y : ts(x) >= ts(y) ? x : y;
    const t = deleted[id];
    if (win && (t === undefined || ts(win) > t)) {
      items.push(win);
      ids.add(id);
      delete deleted[id];
    }
  }

  const overrides: Record<string, Override> = {};
  for (const key of new Set([...Object.keys(a.overrides), ...Object.keys(b.overrides)])) {
    if (!ids.has(key.split('|')[0] ?? '')) continue;
    const x = a.overrides[key];
    const y = b.overrides[key];
    const win = !y ? x : !x ? y : ts(x) >= ts(y) ? x : y;
    if (win) overrides[key] = win;
  }
  return { version: 1, items, overrides, deleted };
}

/** Зливає віддалений документ у локальні дані; налаштування лишаються локальні. */
export const merge = (local: AppData, remote: SyncDoc): AppData => ({ ...local, ...mergeDocs(toDoc(local), remote) });

const sigMap = (m: Record<string, { updatedAt?: number }>) => Object.keys(m).sort().map((k) => `${k}:${ts(m[k])}`).join(',');
/** Дешеве порівняння: ті самі записи в тих самих версіях. */
export function sameDoc(a: SyncDoc, b: SyncDoc): boolean {
  return (
    sigMap(Object.fromEntries(a.items.map((i) => [i.id, i]))) === sigMap(Object.fromEntries(b.items.map((i) => [i.id, i]))) &&
    sigMap(a.overrides) === sigMap(b.overrides) &&
    Object.keys(a.deleted).sort().map((k) => `${k}:${a.deleted[k]}`).join(',') === Object.keys(b.deleted).sort().map((k) => `${k}:${b.deleted[k]}`).join(',')
  );
}
