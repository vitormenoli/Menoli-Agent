import { build } from 'esbuild';

await build({
  entryPoints: { index: 'servidor/index.ts', trabalhador: 'servidor/voz/trabalhador.ts' },
  outdir: 'dist-servidor',
  bundle: true,
  platform: 'node',
  target: 'node20.19',
  format: 'esm',
  packages: 'external',
  logLevel: 'info',
});
await build({
  entryPoints: ['app/principal.ts', 'app/ponte.ts', 'app/ponteMini.ts', 'app/ponteLegenda.ts'],
  outdir: 'dist-app',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron'],
  logLevel: 'info',
});
