import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';

const site = join(import.meta.dirname, 'site');

/** Apresentação e documentação. A demonstração sai do vite.config.ts, na pasta demo. */
export default defineConfig({
  root: site,
  base: './',
  publicDir: join(import.meta.dirname, 'public'),
  build: {
    outDir: join(import.meta.dirname, 'dist-pages'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
    rollupOptions: { input: [join(site, 'index.html'), ...readdirSync(join(site, 'docs')).map((f) => join(site, 'docs', f))] },
  },
});
