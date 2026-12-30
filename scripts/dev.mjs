import { context } from 'esbuild';
import { fork } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

// Dados separados, para o desenvolvimento nunca mexer nos seus.
process.env.MENOLI_DADOS ||= join(homedir(), '.menoli-dev');

const vite = await createServer();
await vite.listen();
const origem = vite.resolvedUrls.local[0].replace(/\/$/, '');

let filho = null;
const ctx = await context({
  entryPoints: ['servidor/index.ts'], outfile: 'dist-servidor/index.js', bundle: true, platform: 'node', target: 'node20.19', format: 'esm', packages: 'external',
  plugins: [{
    name: 'reiniciar',
    setup(b) {
      b.onEnd((r) => {
        if (r.errors.length) return;
        filho?.disconnect();
        filho = fork('dist-servidor/index.js', { env: { ...process.env, MENOLI_ORIGEM_DEV: origem, MENOLI_PORTA: '4721' } });
      });
    },
  }],
});
await ctx.watch();
