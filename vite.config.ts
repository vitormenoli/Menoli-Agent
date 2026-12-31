import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const servidor = 'http://127.0.0.1:4721';

export default defineConfig(({ mode }) => ({
  base: mode === 'pages' ? './' : '/',
  define: { __DEMO__: JSON.stringify(mode === 'pages') },
  plugins: [react()],
  // A janelinha e a faixa da legenda são outras páginas, sem React nem a cena 3D. A demonstração não tem aplicativo para abrir ela.
  build: { chunkSizeWarningLimit: 900, rollupOptions: { input: mode === 'pages' ? ['index.html'] : ['index.html', 'mini.html', 'legenda.html'] } },
  server: { host: '127.0.0.1', port: 5174, proxy: { '/ws': { target: servidor, ws: true }, '/api': servidor } },
  // Guardar espera o disco de verdade, e o disco das máquinas de teste às vezes trava por alguns segundos.
  test: { include: ['tests/**/*.test.ts'], globalSetup: ['tests/preparo.ts'], testTimeout: 20_000 },
}));
