/** Виконує асинхронні завдання з обмеженням паралельності (щоб не впертися в ліміти Google/Trello API). */
export async function pool<T>(jobs: (() => Promise<T>)[], size = 4): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, jobs.length) }, async () => { while (i < jobs.length) await jobs[i++]!(); }));
}
