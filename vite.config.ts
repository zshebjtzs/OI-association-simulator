import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

const base = process.env.GITHUB_ACTIONS === 'true' ? '/OI-association-simulator/' : '/';

export default defineConfig({
  base,
  plugins: [vue()],
  server: { host: '127.0.0.1', port: 1420, strictPort: true },
  clearScreen: false,
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
