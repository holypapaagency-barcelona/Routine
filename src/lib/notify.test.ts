// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ringAlarm, unlockAudio } from './alarm';
import { permission, requestPermission, systemNotify } from './notify';

const show = vi.fn(async () => undefined);
const vibrate = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 2, 12, 0)); // полудень — усередині коридору
  vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission: 'granted', requestPermission: vi.fn(async () => 'granted') }));
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => ({ showNotification: show }) } });
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
  show.mockClear(); vibrate.mockClear();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('системні сповіщення', () => {
  it('через service worker, з кнопками й «дзвінком»', async () => {
    expect(await systemNotify('Т', 'текст', 'tag1', { key: 'k', ring: true, actions: [{ action: 'finish', title: 'Завершити' }] })).toBe(true);
    expect(show).toHaveBeenCalledWith('Т', expect.objectContaining({ tag: 'tag1', data: { key: 'k' }, requireInteraction: true, actions: [{ action: 'finish', title: 'Завершити' }] }));
  });
  it('поза коридором — тиша (нічого не показано)', async () => {
    vi.setSystemTime(new Date(2026, 0, 2, 2, 0));
    expect(await systemNotify('Т', '', 't')).toBe(false);
    expect(show).not.toHaveBeenCalled();
  });
  it('без дозволу або без підтримки — false, без винятків', async () => {
    vi.stubGlobal('Notification', { permission: 'denied' });
    expect(await systemNotify('Т', '', 't')).toBe(false);
    vi.stubGlobal('Notification', undefined);
    expect(permission()).toBe('unsupported');
    expect(await requestPermission()).toBe('unsupported');
  });
});

describe('звуковий сигнал', () => {
  it('у коридорі — вібрація й три сигнали; уночі — тиша', () => {
    const osc = { type: '', frequency: { value: 0 }, connect: vi.fn(() => ({ connect: vi.fn() })), start: vi.fn(), stop: vi.fn() };
    const ctx = { currentTime: 0, destination: {}, resume: vi.fn(async () => undefined), createOscillator: vi.fn(() => osc), createGain: vi.fn(() => ({ gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() })) };
    vi.stubGlobal('AudioContext', vi.fn(function AudioContext() { return ctx; }));
    unlockAudio();
    ringAlarm();
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(ctx.createOscillator).toHaveBeenCalledTimes(3);
    vi.setSystemTime(new Date(2026, 0, 2, 23, 45));
    ringAlarm();
    expect(vibrate).toHaveBeenCalledTimes(1);
  });
});
