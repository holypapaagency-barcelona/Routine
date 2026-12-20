import { describe, expect, it } from 'vitest';
import { serial } from './serial';

const deferred = () => { let resolve!: () => void; const p = new Promise<void>((r) => { resolve = r; }); return { p, resolve }; };

describe('serial: запуск без накладання', () => {
  it('виклики під час роботи зливаються в один повторний запуск', async () => {
    const calls: (string | undefined)[] = [];
    const gates = [deferred(), deferred()];
    const run = serial<string>(async (arg) => { calls.push(arg); await gates[calls.length - 1]!.p; });
    const first = run('a');
    void run('b'); void run('c'); // поки йде перший — лише позначка «повторити»
    expect(calls).toEqual(['a']);
    gates[0]!.resolve(); await first;
    await Promise.resolve();
    expect(calls).toEqual(['a', undefined]); // повтор без аргументу (не інтерактивний)
    gates[1]!.resolve();
  });
  it('помилка завдання не блокує наступні запуски', async () => {
    let n = 0;
    const run = serial(async () => { n++; if (n === 1) throw new Error('boom'); });
    await expect(run()).rejects.toThrow('boom');
    await run();
    expect(n).toBe(2);
  });
});
