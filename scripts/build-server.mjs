import { copyFileSync, cpSync, mkdirSync } from 'node:fs';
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
// Quem desenha as páginas de um PDF busca estas peças só quando o arquivo pede: letras que faltam nele, alfabetos da Ásia e imagem de fax ou de scanner.
for (const d of ['cmaps', 'iccs']) cpSync(`node_modules/pdfjs-dist/${d}`, `dist/pdf/${d}`, { recursive: true });
for (const d of ['wasm', 'standard_fonts']) mkdirSync(`dist/pdf/${d}`, { recursive: true });
// As outras letras vêm do sistema. A Liberation do pacote é GPL, e não vai junto.
for (const f of ['FoxitSymbol.pfb', 'FoxitDingbats.pfb', 'LICENSE_FOXIT']) copyFileSync(`node_modules/pdfjs-dist/standard_fonts/${f}`, `dist/pdf/standard_fonts/${f}`);
for (const f of ['jbig2.wasm', 'openjpeg.wasm', 'qcms_bg.wasm', 'LICENSE_JBIG2', 'LICENSE_OPENJPEG', 'LICENSE_QCMS', 'LICENSE_PDFJS_JBIG2', 'LICENSE_PDFJS_OPENJPEG', 'LICENSE_PDFJS_QCMS']) copyFileSync(`node_modules/pdfjs-dist/wasm/${f}`, `dist/pdf/wasm/${f}`);
copyFileSync('node_modules/pdfjs-dist/LICENSE', 'dist/licencas/pdfjs-LICENSE.txt');
