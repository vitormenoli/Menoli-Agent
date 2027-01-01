import { textoDePdf } from './documentos/pdf';
import { ErroFerramenta } from './ferramentas/registro';
import type { Pagina } from './internet';

export interface Baixado { endereco: string; tipo: string; dados: Uint8Array; cortado: boolean }

/** Cabe no limite do que a IA lê de uma vez. */
const MAX_TEXTO = 11_000;
/** A leitura segura o servidor enquanto roda, então uma página feita para travar não passa disto. */
const PRAZO_MS = 800;
const MAX_TAG = 4000;
const MEGA = 1024 * 1024;

/** O que pedir a um site, na ordem do que eu leio melhor. */
export const ACEITA = 'text/html,application/xhtml+xml,text/plain;q=0.9,application/pdf;q=0.8';
/** Alguns sites entregam o PDF como um arquivo qualquer. */
const ehPdf = (tipo: string, endereco: string): boolean => /^application\/(?:x-)?pdf\b/.test(tipo) || (/^(?:application|binary)\/octet-stream\b/.test(tipo) && /\.pdf$/i.test(new URL(endereco).pathname));
/** Até quanto baixar. Zero: não é algo que eu leia. */
export const quantoBaixar = (tipo: string, endereco: string): number => (ehPdf(tipo, endereco) ? 8 * MEGA : !tipo || /^(?:text\/(?:html|plain)|application\/xhtml\+xml)\b/.test(tipo) ? 2 * MEGA : 0);

const CRUS = new Set(['script', 'style', 'title', 'textarea', 'noscript', 'template', 'svg', 'iframe', 'xmp', 'noembed', 'noframes']);
const MOBILIA = new Set(['nav', 'footer', 'aside', 'form', 'button', 'select', 'dialog', 'menu', 'canvas', 'video', 'audio', 'object']);
const VAZIAS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const QUEBRA = /^(?:p|div|br|hr|li|ul|ol|tr|table|h[1-6]|section|article|main|header|blockquote|pre|dt|dd|figure|figcaption|summary)$/;
const ESCONDIDA = /\shidden(?=[\s=>/]|$)|\saria-hidden\s*=\s*["']?true|\sstyle\s*=\s*(?:"[^"]*|'[^']*)(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d]))/i;
const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: ', ', hellip: '...', lsquo: "'", rsquo: "'", ldquo: '"', rdquo: '"', laquo: '"', raquo: '"', middot: '·', bull: '•', deg: '°', ordm: 'º', ordf: 'ª', copy: '©', reg: '®', euro: '€', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', acirc: 'â', ecirc: 'ê', ocirc: 'ô', atilde: 'ã', otilde: 'õ', agrave: 'à', ccedil: 'ç', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Acirc: 'Â', Ecirc: 'Ê', Ocirc: 'Ô', Atilde: 'Ã', Otilde: 'Õ', Agrave: 'À', Ccedil: 'Ç' };

const semEntidades = (t: string): string => t.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (tudo, dez?: string, hex?: string, nome?: string) => {
  if (nome) return ENTIDADES[nome] ?? tudo;
  const n = dez ? Number(dez) : parseInt(hex!, 16);
  return n > 31 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : ' ';
});
/** Letras invisíveis servem para esconder recado para a IA. */
const arrumar = (t: string): string => semEntidades(t).replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]|[\u{e0000}-\u{e007f}]/gu, '')
  .replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

/** Marcam onde um link começa e acaba, só enquanto o texto é montado. */
const [ABRE, FECHA] = ['\u0001', '\u0002'];
const SO_LINK = /^- ?\u0001[^\u0002]{0,80}\u0002$/;
/** Muitos itens seguidos que são só um link formam um menu, como a lista de idiomas da Wikipédia. */
function semMenus(t: string): string {
  const fica: string[] = [];
  let fila: string[] = [];
  const soltar = () => { if (fila.filter((l) => l).length < 12) fica.push(...fila); fila = []; };
  for (const l of t.split('\n')) {
    if (SO_LINK.test(l) || (!l && fila.length)) fila.push(l);
    else { soltar(); fica.push(l); }
  }
  soltar();
  return fica.join('\n').replace(/[\u0001\u0002]/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

function fimDaTag(h: string, i: number): number {
  let aspas = '';
  for (let k = i + 1; k < h.length && k < i + MAX_TAG; k++) {
    const c = h[k]!;
    if (aspas) { if (c === aspas) aspas = ''; } else if (c === '"' || c === "'") aspas = c; else if (c === '>') return k;
  }
  return h.indexOf('>', i);
}

/** Tira o texto do HTML em uma passada, sem montar a página nem rodar nada dela. */
export function textoDoHtml(h: string, tudo = false, prazoMs = PRAZO_MS): { titulo: string; texto: string } {
  const ate = performance.now() + prazoMs;
  const geral: string[] = [];
  const miolo: string[] = [];
  let titulo = '';
  let dentro = 0;
  let pulando = '';
  let fundo = 0;
  let i = 0;
  let voltas = 0;
  const por = (t: string) => { if (pulando || !t) return; geral.push(t); if (dentro) miolo.push(t); };
  h = h.replace(/[\u0001\u0002]/g, '');
  while (i < h.length) {
    if (++voltas % 256 === 0 && performance.now() > ate) break;
    const abre = h.indexOf('<', i);
    if (abre < 0) { por(h.slice(i)); break; }
    por(h.slice(i, abre));
    if (h.startsWith('<!--', abre)) { const f = h.indexOf('-->', abre + 4); if (f < 0) break; i = f + 3; continue; }
    const m = /^<(\/?)([a-z][a-z0-9:-]{0,40})/i.exec(h.slice(abre, abre + 44));
    if (!m && !/^<[!?/]/.test(h.slice(abre, abre + 2))) { por('<'); i = abre + 1; continue; }
    const fecha = fimDaTag(h, abre);
    if (fecha < 0) break;
    i = fecha + 1;
    if (!m) continue;
    const nome = m[2]!.toLowerCase();
    const fim = m[1] === '/';
    const atributos = h.slice(abre + m[0].length, fecha);
    const sozinha = VAZIAS.has(nome) || atributos.endsWith('/');
    if (!fim && !sozinha && CRUS.has(nome)) {
      const busca = new RegExp(`</${nome}(?=[\\s/>])`, 'gi');
      busca.lastIndex = i;
      const f = busca.exec(h);
      if (!f) break;
      if (nome === 'title' && !titulo && !pulando) titulo = arrumar(h.slice(i, f.index)).replace(/\s+/g, ' ');
      i = f.index;
      continue;
    }
    if (pulando) {
      if (nome === pulando && !sozinha) fundo += fim ? -1 : 1;
      if (!fundo) pulando = '';
      continue;
    }
    if (!fim && !sozinha && (ESCONDIDA.test(` ${atributos}`) || (!tudo && (MOBILIA.has(nome) || (nome === 'header' && !dentro))))) { pulando = nome; fundo = 1; continue; }
    if (nome === 'article' || nome === 'main') dentro = Math.max(0, dentro + (fim ? -1 : 1));
    if (nome === 'a') por(fim ? FECHA : ABRE);
    else if (QUEBRA.test(nome)) por(nome === 'li' && !fim ? '\n- ' : /^(?:p|h[1-6]|blockquote|article|section)$/.test(nome) ? '\n\n' : '\n');
    else if (nome === 'td' || nome === 'th') por(' ');
  }
  const principal = semMenus(arrumar(miolo.join('')));
  const texto = principal.length >= 500 ? principal : semMenus(arrumar(geral.join('')));
  return { titulo, texto };
}

/** O valor de um atributo, com ou sem aspas. */
export function atributo(tag: string, nome: string): string {
  const m = new RegExp(`(?:^|[\\s"'])${nome}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag);
  return semEntidades(m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim();
}

function decodificar(b: Uint8Array, tipo: string): string {
  const nome = /charset\s*=\s*["']?([\w-]+)/i.exec(tipo)?.[1] ?? /<meta[^>]{0,200}charset\s*=\s*["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(b.subarray(0, 4096)))?.[1] ?? 'utf-8';
  try { return new TextDecoder(nome).decode(b); } catch { return new TextDecoder().decode(b); }
}

function lerPdf(b: Baixado, max: number): Pagina {
  let texto = '';
  try { texto = arrumar(textoDePdf(b.dados)); } catch { /* um PDF estranho é o mesmo que um sem texto */ }
  if (!texto) throw new ErroFerramenta('Esse PDF não tem um texto que eu consiga ler. Ele pode ser só imagem ou ter senha.');
  let nome = new URL(b.endereco).pathname.split('/').at(-1) ?? '';
  try { nome = decodeURIComponent(nome); } catch { /* fica como veio */ }
  return { titulo: nome.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ').trim(), endereco: b.endereco, texto: texto.slice(0, max), cortado: b.cortado || texto.length > max };
}

/** O HTML como veio, para ler o que o site declara. Vazio em PDF. */
export const htmlDe = (b: Baixado): string => (ehPdf(b.tipo, b.endereco) ? '' : decodificar(b.dados, b.tipo));

/** O site manda quase nada e monta o texto depois, com JavaScript: só um navegador de verdade mostra. */
export const montadaDepois = (b: Baixado, p: Pagina): boolean => !b.cortado && p.texto.length < 400 && /<script\b/i.test(htmlDe(b));

export function lerPagina(b: Baixado, max = MAX_TEXTO): Pagina {
  if (ehPdf(b.tipo, b.endereco)) return lerPdf(b, max);
  const cru = decodificar(b.dados, b.tipo);
  let r = b.tipo.startsWith('text/plain') ? { titulo: '', texto: arrumar(cru) } : textoDoHtml(cru);
  // Uma tag que não fecha pode esconder a página inteira.
  if (r.texto.length < 200 && !b.tipo.startsWith('text/plain')) { const outra = textoDoHtml(cru, true); if (outra.texto.length > r.texto.length) r = outra; }
  return { titulo: r.titulo, endereco: b.endereco, texto: r.texto.slice(0, max), cortado: b.cortado || r.texto.length > max };
}
