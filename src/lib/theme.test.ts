import { describe, expect, it } from 'vitest';
import { applyTheme, parseTheme, THEME_COLOR } from './theme';

const fakeDoc = () => {
  const classes = new Set<string>();
  const meta: Record<string, string> = {};
  const doc = {
    documentElement: { classList: { toggle: (c: string, on: boolean) => { if (on) classes.add(c); else classes.delete(c); } } },
    querySelector: () => ({ setAttribute: (k: string, v: string) => { meta[k] = v; } }),
  } as unknown as Document;
  return { doc, classes, meta };
};

describe('theme', () => {
  it('за замовчуванням світла, зокрема для невідомого значення', () => {
    expect(parseTheme(null)).toBe('light');
    expect(parseTheme('blue')).toBe('light');
    expect(parseTheme('dark')).toBe('dark');
  });
  it('перемикає клас і колір панелі в обидва боки', () => {
    const { doc, classes, meta } = fakeDoc();
    applyTheme('dark', doc);
    expect(classes.has('dark')).toBe(true);
    expect(meta.content).toBe(THEME_COLOR.dark);
    applyTheme('light', doc);
    expect(classes.has('dark')).toBe(false);
    expect(meta.content).toBe(THEME_COLOR.light);
  });
});
