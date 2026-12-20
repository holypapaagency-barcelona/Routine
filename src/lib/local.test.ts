import { afterEach, describe, expect, it, vi } from 'vitest';
import { readJson, readText, writeJson, writeText } from './local';

const mem = new Map<string, string>();
const ok = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('quota'); }, removeItem: () => { throw new Error('denied'); } };

afterEach(() => { mem.clear(); vi.unstubAllGlobals(); });

describe('local: безпечний localStorage', () => {
  it('JSON туди й назад; відсутнє чи пошкоджене → fallback', () => {
    vi.stubGlobal('localStorage', ok);
    expect(writeJson('a', { x: 1 })).toBe(true);
    expect(readJson('a', null)).toEqual({ x: 1 });
    expect(readJson('missing', 7)).toBe(7);
    mem.set('bad', '{oops');
    expect(readJson('bad', 'fb')).toBe('fb');
    mem.set('null', 'null');
    expect(readJson('null', 'fb')).toBe('fb');
  });
  it('writeText(null) видаляє ключ', () => {
    vi.stubGlobal('localStorage', ok);
    writeText('k', 'v');
    expect(readText('k')).toBe('v');
    writeText('k', null);
    expect(readText('k')).toBeNull();
  });
  it('сховище недоступне (приватний режим): не кидає, читання → fallback, запис → false', () => {
    vi.stubGlobal('localStorage', broken);
    expect(readText('k')).toBeNull();
    expect(readJson('k', 'fb')).toBe('fb');
    expect(writeJson('k', 1)).toBe(false);
    expect(writeText('k', null)).toBe(false);
  });
});
