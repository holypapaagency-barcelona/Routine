/**
 * Запуск без накладання: поки завдання виконується, повторні виклики не стартують паралельно,
 * а зливаються в один повторний запуск (без аргументу) одразу після завершення.
 * Так зміни, зроблені під час синхронізації, не губляться, а запити не дублюються.
 */
export function serial<A>(task: (arg?: A) => Promise<void>): (arg?: A) => Promise<void> {
  let running = false;
  let queued = false;
  const run = async (arg?: A): Promise<void> => {
    if (running) { queued = true; return; }
    running = true;
    try { await task(arg); } finally {
      running = false;
      if (queued) { queued = false; void run(); }
    }
  };
  return run;
}
