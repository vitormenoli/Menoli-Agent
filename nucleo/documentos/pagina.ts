import { partes, type Parte, type Trecho } from '../marcas';
import { COR, escapar, semMarcas } from './xml';

const corrido = (ts: Trecho[]): string => ts.map((t) => {
  if ('texto' in t) return t.tipo === 'codigo' ? `<code>${escapar(t.texto)}</code>` : escapar(t.texto).replaceAll('\n', '<br>');
  if (t.tipo === 'link') return `<a href="${escapar(t.endereco)}">${corrido(t.dentro)}</a>`;
  const marca = { forte: 'b', inclinado: 'i', riscado: 's' }[t.tipo];
  return `<${marca}>${corrido(t.dentro)}</${marca}>`;
}).join('');

function lista(itens: Extract<Parte, { tipo: 'lista' }>['itens']): string {
  let saida = '';
  const abertas: string[] = [];
  itens.forEach((i, k) => {
    const nome = i.numero === undefined ? 'ul' : 'ol';
    while (abertas.length > i.nivel + 1) saida += `</li></${abertas.pop()}>`;
    if (abertas.length === i.nivel + 1) {
      saida += '</li>';
      if (abertas.at(-1) !== nome) { saida += `</${abertas.pop()}><${nome}${nome === 'ol' ? ` start="${i.numero}"` : ''}>`; abertas.push(nome); }
    } else while (abertas.length < i.nivel + 1) { saida += `<${nome}${nome === 'ol' ? ` start="${i.numero}"` : ''}>`; abertas.push(nome); if (abertas.length < i.nivel + 1) saida += '<li>'; }
    saida += `<li${i.feito === undefined ? '' : ' class="conferir"'}>${i.feito === undefined ? '' : `<span>${i.feito ? '☑' : '☐'}</span> `}${corrido(i.trechos)}`;
    if (k === itens.length - 1) while (abertas.length) saida += `</li></${abertas.pop()}>`;
  });
  return saida;
}

const NUMERO = /^(?:R\$\s?)?-?[\d.,]+\s?%?$|^$|^-$/;
/**
 * Markdown vira a página que o aplicativo imprime em PDF. Nada aqui busca fora: sem imagem, sem fonte da internet e sem código.
 * `diagramas` traz o desenho pronto de cada bloco de Mermaid.
 */
export function fazerPagina(texto: string, nome: string, diagramas: ReadonlyMap<string, string> = new Map()): string {
  const corpo = partes(texto).map((p): string => {
    switch (p.tipo) {
      case 'titulo': return `<h${p.nivel}>${corrido(p.trechos)}</h${p.nivel}>`;
      case 'paragrafo': return `<p>${corrido(p.trechos)}</p>`;
      case 'citacao': return `<blockquote>${corrido(p.trechos)}</blockquote>`;
      case 'codigo': { const d = diagramas.get(p.diagrama ?? ''); return d ? `<figure>${d}</figure>` : `<pre>${escapar(p.texto)}</pre>`; }
      case 'linha': return '<hr>';
      case 'lista': return lista(p.itens);
      case 'tabela': {
        const direita = p.cabeca.map((_, k) => p.linhas.length > 0 && p.linhas.every((l) => NUMERO.test(semMarcas(l[k]!).trim())));
        const linha = (l: Trecho[][], c: string) => `<tr>${l.map((x, k) => `<${c}${direita[k] ? ' class="d"' : ''}>${corrido(x)}</${c}>`).join('')}</tr>`;
        return `<table><thead>${linha(p.cabeca, 'th')}</thead><tbody>${p.linhas.map((l) => linha(l, 'td')).join('')}</tbody></table>`;
      }
    }
  }).join('\n');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${escapar(nome)}</title><style>
body{margin:0;font:11pt/1.5 Calibri,Carlito,"Segoe UI","Helvetica Neue",Arial,"Segoe UI Emoji","Noto Color Emoji",sans-serif;color:#${COR.texto};overflow-wrap:anywhere}
h1,h2,h3,h4,h5,h6{color:#${COR.titulo};line-height:1.25;margin:1.3em 0 .45em;break-after:avoid}h1{font-size:20pt}h2{font-size:15pt}h3,h4,h5,h6{font-size:12pt;color:#${COR.forte}}
body>:first-child{margin-top:0}p{margin:0 0 .7em;orphans:2;widows:2}ul,ol{margin:0 0 .8em;padding-left:1.7em}li{margin:.15em 0}li ul,li ol{margin:.15em 0}
.conferir{list-style:none;margin-left:-1.4em}a{color:#${COR.link}}
table{width:100%;border-collapse:collapse;margin:.4em 0 1em;font-size:10pt}th,td{border:1px solid #${COR.borda};padding:.35em .6em;text-align:left;vertical-align:top}th{background:#${COR.fundo};color:#${COR.titulo}}tr{break-inside:avoid}.d{text-align:right;white-space:nowrap}thead{display:table-header-group}
blockquote{margin:.6em 0 1em;padding:.1em 0 .1em .9em;border-left:3px solid #${COR.forte};color:#4B5563;font-style:italic}
figure{margin:.6em 0 1.1em;text-align:center;break-inside:avoid}figure svg{max-width:100%;max-height:23cm;height:auto}
code,pre{font:9.5pt/1.45 Consolas,"Cascadia Mono",Menlo,"DejaVu Sans Mono",monospace;background:#F3F4F6}code{padding:.05em .3em;border-radius:3px}pre{padding:.7em .9em;border-radius:4px;white-space:pre-wrap;margin:.4em 0 1em}
hr{border:0;border-top:1px solid #${COR.borda};margin:1.2em 0}</style></head><body>
${corpo}
</body></html>`;
}
