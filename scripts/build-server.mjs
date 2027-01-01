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
  external: ['./diagrama.js', './pdf.js'],
  logLevel: 'info',
});
// Quem desenha os diagramas e quem mexe em PDF vão cada um inteiro em um arquivo, para o pacote não levar as bibliotecas soltas.
await build({ entryPoints: { diagrama: 'servidor/diagrama.ts', pdf: 'servidor/pdf.ts' }, outdir: 'dist-servidor', bundle: true, minify: true, platform: 'node', target: 'node20.19', format: 'esm', logLevel: 'info' });
await build({
  entryPoints: ['app/principal.ts', 'app/ponte.ts', 'app/ponteMini.ts', 'app/ponteBarra.ts', 'app/ponteLegenda.ts', 'app/ponteMao.ts', 'app/ponteMaozinha.ts', 'app/ponteGravador.ts', 'app/ponteNavegador.ts', 'app/cli.ts'],
  outdir: 'dist-app',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron', '../dist-servidor/diagrama.js'],
  logLevel: 'info',
});
// O leitor da mão vai dentro da página, e a licença dele pede para ir junto.
mkdirSync('dist/licencas', { recursive: true });
for (const f of ['LICENSE', 'NOTICE']) copyFileSync(`node_modules/@mediapipe/tasks-vision/${f}`, `dist/licencas/mediapipe-${f}.txt`);
// Quem faz o MP3 e o GIF também vai dentro da página.
for (const [de, para] of [['@mediabunny/mp3-encoder/LICENSE', 'mp3-encoder-LICENSE'], ['@mediabunny/mp3-encoder/licenses/lame/COPYING', 'lame-COPYING'], ['@mediabunny/mp3-encoder/licenses/lame/LICENSE', 'lame-LICENSE'], ['gifenc/LICENSE.md', 'gifenc-LICENSE'], ['@cantoo/pdf-lib/LICENSE.md', 'pdf-lib-LICENSE']]) copyFileSync(`node_modules/${de}`, `dist/licencas/${para}.txt`);
