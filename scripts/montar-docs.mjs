// Transforma os .md do repositório nas páginas de documentação do site. O texto mora só nos .md.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';

const raiz = join(fileURLToPath(import.meta.url), '..', '..');
const REPO = 'https://github.com/vitormenoli/Menoli-Agent';
const PAGINAS = [
  ['comecar', 'docs/COMECAR.md', 'Começar'],
  ['usar', 'docs/USAR.md', 'Usar'],
  ['voz', 'docs/VOZ.md', 'Voz'],
  ['celular', 'docs/CELULAR.md', 'Celular'],
  ['nuvem', 'docs/NUVEM.md', 'Nuvem'],
  ['plugins', 'docs/PLUGINS.md', 'Criar um plugin'],
  ['seguranca', 'SECURITY.md', 'Segurança'],
  ['arquitetura', 'docs/ARQUITETURA.md', 'Arquitetura'],
  ['novidades', 'docs/NOVIDADES.md', 'Novidades'],
];
const escapar = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Mesmo jeito do GitHub, para os links com # valerem nos dois lugares. */
const ancora = (t) => t.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');

/** Link entre documentos vira link entre páginas. O resto do repositório abre no GitHub. */
function endereco(href, arquivo) {
  if (/^(?:https?:|#|mailto:)/.test(href)) return href;
  const [caminho, parte] = href.split('#');
  const alvo = posix.normalize(posix.join(posix.dirname(arquivo), caminho));
  const pagina = PAGINAS.find((p) => p[1] === alvo);
  return pagina ? `./${pagina[0]}.html${parte ? `#${parte}` : ''}` : `${REPO}/blob/main/${alvo}`;
}

const saida = join(raiz, 'site', 'docs');
rmSync(saida, { recursive: true, force: true });
mkdirSync(saida, { recursive: true });
for (const [id, arquivo, titulo] of PAGINAS) {
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth }) { const t = this.parser.parseInline(tokens); return `<h${depth} id="${ancora(t)}">${t}</h${depth}>\n`; },
      link({ href, tokens }) { return `<a href="${escapar(endereco(href, arquivo))}">${this.parser.parseInline(tokens)}</a>`; },
      image: () => '',
      code({ text, lang }) { return lang === 'mermaid' ? `<p><a href="${REPO}/blob/main/${arquivo}">Ver o desenho das partes no GitHub</a></p>\n` : `<pre><code>${escapar(text)}</code></pre>\n`; },
      table(token) {
        const linha = (celulas, tag) => `<tr>${celulas.map((c) => `<${tag}>${this.parser.parseInline(c.tokens)}</${tag}>`).join('')}</tr>`;
        return `<div class="rolar"><table><thead>${linha(token.header, 'th')}</thead><tbody>${token.rows.map((r) => linha(r, 'td')).join('')}</tbody></table></div>\n`;
      },
    },
  });
  const corpo = marked.parse(readFileSync(join(raiz, arquivo), 'utf8'));
  writeFileSync(join(saida, `${id}.html`), `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#050806" />
    <title>${titulo} | Menoli</title>
    <link rel="icon" href="/icone.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="../site.css" />
  </head>
  <body>
    <a class="pular" href="#conteudo">Pular para o conteúdo</a>
    <header class="topo">
      <a class="nome" href="../">Menoli</a>
      <nav aria-label="Principal">
        <a href="../#baixar">Baixar</a>
        <a href="../demo/">Testar no navegador</a>
        <a href="${REPO}">GitHub</a>
      </nav>
    </header>
    <div class="doc">
      <aside><nav aria-label="Documentação">${PAGINAS.map((p) => `<a href="./${p[0]}.html"${p[0] === id ? ' aria-current="page"' : ''}>${p[2]}</a>`).join('')}</nav></aside>
      <main class="texto" id="conteudo">
${corpo}
      </main>
    </div>
    <footer><p>Achou um erro no texto? <a href="${REPO}/blob/main/${arquivo}">Edite esta página no GitHub</a>.</p></footer>
  </body>
</html>
`);
}
console.log(`${PAGINAS.length} páginas de documentação`);
