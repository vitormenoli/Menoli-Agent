import { build } from 'esbuild';

await build({
  entryPoints: ['servidor/index.ts'],
  outfile: 'dist-servidor/index.js',
  bundle: true,
  platform: 'node',
  target: 'node20.19',
  format: 'esm',
  packages: 'external',
  logLevel: 'info',
});
