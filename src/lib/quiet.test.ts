import { describe, expect, it } from 'vitest';
import { isQuiet, validWindow } from './quiet';
import { isQuiet as workerQuiet, validWindow as workerValid } from '../../push-worker/src/core';

// Зима: Мадрид = UTC+1, Київ = UTC+2.
const at = (iso: string) => Date.parse(iso);
describe('тихий режим 23:30–08:00', () => {
  for (const q of [isQuiet, workerQuiet]) {
    it('межі за часовим поясом', () => {
      const t = 'Europe/Madrid';
      expect(q(at('2026-12-20T07:59:00+01:00'), t)).toBe(true);
      expect(q(at('2026-12-20T08:00:00+01:00'), t)).toBe(false);
      expect(q(at('2026-12-20T12:00:00+01:00'), t)).toBe(false);
      expect(q(at('2026-12-20T23:29:00+01:00'), t)).toBe(false);
      expect(q(at('2026-12-20T23:30:00+01:00'), t)).toBe(true);
      expect(q(at('2026-12-20T00:00:00+01:00'), t)).toBe(true);
    });
    it('той самий момент у різних поясах', () => {
      const ms = at('2026-12-20T07:00:00Z'); // 08:00 Мадрид, 09:00 Київ, 02:00 Нью-Йорк
      expect(q(ms, 'Europe/Madrid')).toBe(false);
      expect(q(ms, 'Europe/Kyiv')).toBe(false);
      expect(q(ms, 'America/New_York')).toBe(true);
    });
    it('неправильний пояс не ламає', () => {
      expect(typeof q(at('2026-12-20T12:00:00Z'), 'Nope/Zone')).toBe('boolean');
    });
  }
});

describe('власний коридор', () => {
  const win = { start: '09:30', end: '21:00' };
  for (const [q, v] of [[isQuiet, validWindow], [workerQuiet, workerValid]] as const) {
    it('межі задаються налаштуванням', () => {
      const t = 'Europe/Madrid';
      expect(q(at('2026-12-20T09:29:00+01:00'), t, win)).toBe(true);
      expect(q(at('2026-12-20T09:30:00+01:00'), t, win)).toBe(false);
      expect(q(at('2026-12-20T20:59:00+01:00'), t, win)).toBe(false);
      expect(q(at('2026-12-20T21:00:00+01:00'), t, win)).toBe(true);
    });
    it('перевірка коридору', () => {
      expect(!!v({ start: '08:00', end: '23:30' })).toBe(true);
      expect(!!v({ start: '23:30', end: '08:00' })).toBe(false);
      expect(!!v({ start: '08:00', end: '08:00' })).toBe(false);
      expect(!!v({ start: '8:00', end: '23:30' })).toBe(false);
      expect(!!v(null)).toBe(false);
    });
  }
});
