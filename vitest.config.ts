import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Окремо від vite.config.ts: тести не бачать .env.local (справжні ключі) — envDir без .env-файлів,
// тож Gate вимкнено, push і Google не налаштовані, і жоден тест не ходить у мережу.
export default defineConfig({
  plugins: [react()],
  envDir: 'src/test',
  test: {
    setupFiles: ['src/test/setup.ts'],
    coverage: {
      include: ['src/**', 'push-worker/src/**'],
      exclude: ['**/*.test.*', 'src/test/**', 'src/testData.ts', 'src/main.tsx'],
    },
  },
});
