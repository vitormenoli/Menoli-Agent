import { copyFileSync, mkdirSync } from 'node:fs';
import { build } from 'esbuild';

await build({
  entryPoints: { index: 'servidor/index.ts', trabalhador: 'servidor/voz/trabalhador.ts', porta: 'servidor/porta.ts' },
  outdir: 'dist-servidor',
  bundle: true,
  platform: 'node',
  target: 'node20.19',
  format: 'esm',
  packages: 'external',
  logLevel: 'info',
});
await build({
  entryPoints: ['app/principal.ts', 'app/ponte.ts', 'app/ponteMini.ts', 'app/ponteBarra.ts', 'app/ponteLegenda.ts', 'app/ponteMao.ts', 'app/ponteMaozinha.ts', 'app/ponteGravador.ts', 'app/ponteNavegador.ts', 'app/cli.ts'],
  outdir: 'dist-app',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron'],
  logLevel: 'info',
});
// O leitor da mão vai dentro da página, e a licença dele pede para ir junto.
mkdirSync('dist/licencas', { recursive: true });
for (const f of ['LICENSE', 'NOTICE']) copyFileSync(`node_modules/@mediapipe/tasks-vision/${f}`, `dist/licencas/mediapipe-${f}.txt`);
