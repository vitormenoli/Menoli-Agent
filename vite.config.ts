import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const servidor = 'http://127.0.0.1:4721';

export default defineConfig(({ mode }) => ({
  base: mode === 'pages' ? '/menoli-assistente/' : '/',
  define: { __DEMO__: JSON.stringify(mode === 'pages') },
  plugins: [react()],
  build: { chunkSizeWarningLimit: 900 },
  server: { host: '127.0.0.1', port: 5174, proxy: { '/ws': { target: servidor, ws: true }, '/api': servidor } },
  test: { include: ['tests/**/*.test.ts'], globalSetup: ['tests/preparo.ts'] },
}));
