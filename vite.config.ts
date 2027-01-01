import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const servidor = 'http://127.0.0.1:4721';

export default defineConfig(({ mode }) => ({
  base: mode === 'pages' ? './' : '/',
  define: { __DEMO__: JSON.stringify(mode === 'pages') },
  plugins: [react()],
  // A janelinha, a faixa da legenda, a câmera da mão e a gravação são outras páginas, sem React nem a cena 3D. A barra rápida usa o React para mostrar a resposta formatada. A demonstração não tem aplicativo para abrir elas, e no celular só existe a mãozinha.
  build: { ...(mode === 'celular' ? { outDir: 'dist-celular' } : {}), chunkSizeWarningLimit: 900, rollupOptions: { input: mode === 'pages' ? ['index.html'] : mode === 'celular' ? ['celular.html', 'maozinha.html'] : ['index.html', 'mini.html', 'barra.html', 'legenda.html', 'mao.html', 'maozinha.html', 'gravador.html', 'navegador.html'] } },
  server: { host: '127.0.0.1', port: 5174, proxy: { '/ws': { target: servidor, ws: true }, '/api': servidor, '/mao/modelo': servidor, '/previa': servidor } },
  // Guardar espera o disco de verdade, e o disco das máquinas de teste às vezes trava por alguns segundos.
  test: { include: ['tests/**/*.test.ts'], globalSetup: ['tests/preparo.ts'], setupFiles: ['tests/esperas.ts'], testTimeout: 20_000 },
}));
