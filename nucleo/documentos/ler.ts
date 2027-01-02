import { letraDaColuna } from './excel';
import { inflar, type Inflar } from './inflar';
import { comContas, lerPlanilha, mostrar } from './planilha';
import { abrirEntidades, andarNoXml, atributo, semMarcas, todosOs } from './xml';
import { partes } from '../marcas';
import { ErroDeDocumento, PdfSoDeFotos } from './erro';
import { paginasDePdf } from './pdf';
import { leitorDePecas } from './zip';

export const DOCUMENTOS = ['.docx', '.xlsx', '.pptx', '.pdf'] as const;
const celula = (t: string): string => t.replaceAll('|', '\\|').replace(/\s*\n\s*/g, ' ').trim();
const tabela = (linhas: string[][]): string => {
  const cols = Math.max(0, ...linhas.map((l) => l.length));
  const linha = (l: string[]) => `| ${Array.from({ length: cols }, (_, k) => celula(l[k] ?? '')).join(' | ')} |`;
  return cols ? [linha(linhas[0]!), `|${' --- |'.repeat(cols)}`, ...linhas.slice(1).map(linha)].join('\n') : '';
};

interface Paragrafo { texto: string; estilo: string; num: string; nivel: number; ponto: boolean; semPonto: boolean }
const novoParagrafo = (): Paragrafo => ({ texto: '', estilo: '', num: '', nivel: 0, ponto: false, semPonto: false });
const ITEM = /^\s*(?:-|\d+\.) /;

/** O que o Word diz dos estilos e das listas: quais são títulos e quais contam 1, 2, 3. */
function estilosDoWord(styles: string, numbering: string): { niveis: Map<string, number>; numeradas: Set<string> } {
  const niveis = new Map<string, number>();
  let id = '';
  andarNoXml(styles, { abre: (n, a) => {
    if (n === 'w:style') id = atributo(a, 'w:styleId') ?? '';
    else if (n === 'w:name' && id) { const m = /^(?:heading (\d)|(title))$/i.exec(atributo(a, 'w:val') ?? ''); if (m) niveis.set(id, m[2] ? 1 : Number(m[1])); }
  } });
  const decimais = new Set<string>();
  const numeradas = new Set<string>();
  let abstrata = ''; let numero = ''; let primeiro = false;
  andarNoXml(numbering, { abre: (n, a) => {
    const v = atributo(a, 'w:val') ?? '';
    if (n === 'w:abstractNum') { abstrata = atributo(a, 'w:abstractNumId') ?? ''; primeiro = true; } else if (n === 'w:num') numero = atributo(a, 'w:numId') ?? '';
    else if (n === 'w:numFmt' && primeiro) { primeiro = false; if (v !== 'bullet' && v !== 'none') decimais.add(abstrata); } else if (n === 'w:abstractNumId' && decimais.has(v)) numeradas.add(numero);
  } });
  return { niveis, numeradas };
}

/** O texto de um Word, com títulos, listas e tabelas em Markdown: é assim que a IA lê e escreve. */
export function lerWord(b: Uint8Array, abrir: Inflar = inflar): string {
  const z = leitorDePecas(b, abrir);
  const { niveis, numeradas } = estilosDoWord(z.ler('word/styles.xml'), z.ler('word/numbering.xml'));
  const partes: string[] = [];
  const tabelas: string[][][][] = [];
  const pilha: Paragrafo[] = [];
  const contagem = new Map<string, number>();
  let fora = 0; let lendo = false; let ajustes = false;
  const FORA = new Set(['w:del', 'w:moveFrom', 'mc:Fallback']);
  const marcar = (p: Paragrafo): string => {
    const texto = p.texto.trim();
    if (!texto || tabelas.length) return texto;
    const titulo = niveis.get(p.estilo);
    if (titulo) return `${'#'.repeat(Math.min(6, titulo))} ${texto.replace(/\n/g, ' ')}`;
    if (!p.num || p.num === '0') return texto;
    const chave = `${p.num}/${p.nivel}`;
    contagem.set(chave, (contagem.get(chave) ?? 0) + 1);
    return `${'   '.repeat(p.nivel)}${numeradas.has(p.num) && !p.nivel ? `${contagem.get(chave)}.` : '-'} ${texto}`;
  };
  /** O texto vai para a célula aberta ou para o documento. */
  const guardar = (t: string): void => { const celulas = tabelas.at(-1)?.at(-1)?.at(-1); if (celulas) celulas.push(t); else if (!tabelas.length) partes.push(t); };
  andarNoXml(z.ler('word/document.xml'), {
    abre: (n, a, vazia) => {
      if (FORA.has(n)) { if (!vazia) fora++; return; }
      if (fora) return;
      const p = pilha.at(-1);
      switch (n) {
        case 'w:p': if (!vazia) pilha.push(novoParagrafo()); break;
        case 'w:pPr': ajustes = !vazia; break;
        case 'w:pStyle': if (p) p.estilo = atributo(a, 'w:val') ?? ''; break;
        case 'w:numId': if (p) p.num = atributo(a, 'w:val') ?? ''; break;
        case 'w:ilvl': if (p) p.nivel = Math.min(8, Number(atributo(a, 'w:val')) || 0); break;
        case 'w:t': lendo = !vazia; break;
        case 'w:tab': if (p && !ajustes) p.texto += '\t'; break;
        case 'w:br': case 'w:cr': if (p) p.texto += '\n'; break;
        case 'w:noBreakHyphen': if (p) p.texto += '-'; break;
        case 'w:tbl': tabelas.push([]); break;
        case 'w:tr': tabelas.at(-1)?.push([]); break;
        case 'w:tc': tabelas.at(-1)?.at(-1)?.push([]); break;
      }
    },
    texto: (t) => { const p = pilha.at(-1); if (lendo && p && !fora) p.texto += abrirEntidades(t); },
    fecha: (n) => {
      if (FORA.has(n)) { fora = Math.max(0, fora - 1); return; }
      if (fora) return;
      if (n === 'w:t') lendo = false;
      else if (n === 'w:pPr') ajustes = false;
      else if (n === 'w:p') { const p = pilha.pop(); if (p) guardar(marcar(p)); }
      else if (n === 'w:tbl') {
        const linhas = tabelas.pop()?.map((l) => l.map((c) => c.join('\n').trim()));
        // Uma tabela dentro de outra vira texto na célula de fora.
        if (linhas) guardar(tabelas.length ? linhas.map((l) => l.join(', ')).join('\n') : tabela(linhas));
      }
    },
  });
  let saida = '';
  partes.forEach((p, i) => { if (p) saida += `${saida ? (ITEM.test(p) && ITEM.test(partes[i - 1] ?? '') ? '\n' : '\n\n') : ''}${p}`; });
  return saida;
}

const ligacoesDe = (xml: string): Map<string, { alvo: string; tipo: string }> => new Map(todosOs(xml, 'Relationship').map((a) => [atributo(a, 'Id') ?? '', { alvo: atributo(a, 'Target') ?? '', tipo: atributo(a, 'Type') ?? '' }]));
interface Forma { lugar: string | null; ps: Paragrafo[]; linhas?: string[][][] }
function formasDe(xml: string): Forma[] {
  const formas: Forma[] = [];
  let forma: Forma | null = null;
  let p: Paragrafo | null = null;
  let lendo = false; let fora = 0;
  andarNoXml(xml, {
    abre: (n, a, vazia) => {
      if (n === 'mc:Fallback' && !vazia) fora++;
      if (fora) return;
      if (n === 'p:sp' || n === 'a:tbl') { forma = { lugar: null, ps: [], ...(n === 'a:tbl' ? { linhas: [] } : {}) }; formas.push(forma); }
      else if (n === 'p:ph' && forma) forma.lugar = atributo(a, 'type') ?? 'corpo';
      else if (n === 'a:tr') forma?.linhas?.push([]);
      else if (n === 'a:tc') forma?.linhas?.at(-1)?.push([]);
      else if (n === 'a:p' && !vazia) p = novoParagrafo();
      else if (n === 'a:pPr' && p) p.nivel = Math.min(8, Number(atributo(a, 'lvl')) || 0);
      else if ((n === 'a:buChar' || n === 'a:buAutoNum') && p) p.ponto = true;
      else if (n === 'a:buNone' && p) p.semPonto = true;
      else if (n === 'a:t') lendo = !vazia;
      else if (n === 'a:br' && p) p.texto += '\n';
    },
    texto: (t) => { if (lendo && p && !fora) p.texto += abrirEntidades(t); },
    fecha: (n) => {
      if (n === 'mc:Fallback') fora = Math.max(0, fora - 1);
      if (n === 'a:t') lendo = false;
      if (n !== 'a:p' || !p) return;
      p.texto = p.texto.trim();
      const celula = forma?.linhas?.at(-1)?.at(-1);
      if (celula) celula.push(p.texto); else if (p.texto) forma?.ps.push(p);
      p = null;
    },
  });
  return formas;
}

/** Cada slide vira um título com o texto dele. As notas de quem apresenta vêm no fim do slide. */
export function lerSlides(b: Uint8Array, abrir: Inflar = inflar): string {
  const z = leitorDePecas(b, abrir);
  const daApresentacao = ligacoesDe(z.ler('ppt/_rels/presentation.xml.rels'));
  const caminhos = todosOs(z.ler('ppt/presentation.xml'), 'p:sldId').map((a) => daApresentacao.get(atributo(a, 'r:id') ?? '')?.alvo.replace(/^\/?(?:ppt\/)?/, 'ppt/')).filter((c) => c !== undefined);
  return caminhos.map((caminho, i) => {
    let titulo = '';
    const partes: string[] = [];
    for (const f of formasDe(z.ler(caminho))) {
      if (f.linhas) { partes.push(tabela(f.linhas.map((l) => l.map((c) => c.join('\n').trim())))); continue; }
      if (!f.ps.length || ['sldNum', 'dt', 'ftr'].includes(f.lugar ?? '')) continue;
      if (!titulo && (f.lugar === 'title' || f.lugar === 'ctrTitle')) { titulo = f.ps.map((p) => p.texto).join(' ').replace(/\n/g, ' '); continue; }
      const lista = f.lugar !== null && f.lugar !== 'subTitle' && f.ps.length > 1;
      partes.push(f.ps.map((p) => (p.ponto || (lista && !p.semPonto) ? `${'  '.repeat(p.nivel)}- ${p.texto}` : p.texto)).join('\n'));
    }
    const notas = [...ligacoesDe(z.ler(caminho.replace(/([^/]+)$/, '_rels/$1.rels'))).values()].find((l) => l.tipo.endsWith('/notesSlide'))?.alvo;
    const fala = notas ? formasDe(z.ler(notas.replace(/^\.\.\//, 'ppt/').replace(/^\//, ''))).filter((f) => f.lugar === 'body').flatMap((f) => f.ps.map((p) => p.texto)).join('\n') : '';
    return [`## ${titulo || `Slide ${i + 1}`}`, ...partes.filter(Boolean), ...(fala ? [`Notas: ${fala}`] : [])].join('\n\n');
  }).join('\n\n---\n\n');
}

const MAX_LINHAS = 2000;
const MAX_COLUNAS = 60;
/** Cada aba vira uma tabela com a letra da coluna e o número da linha: dá para dizer qual célula mudar. */
export function lerExcel(b: Uint8Array, abrir: Inflar = inflar): string {
  const l = lerPlanilha(b, abrir);
  const conta = comContas(l);
  return l.abas.map((a) => {
    if (!a.ultimaLinha) return `## ${a.nome}\n\n(aba vazia)`;
    const cols = Math.min(MAX_COLUNAS, a.ultimaColuna + 1);
    const linhas: string[][] = [['', ...Array.from({ length: cols }, (_, k) => letraDaColuna(k))]];
    let cortou = false;
    for (let r = 1; r <= a.ultimaLinha; r++) {
      const linha = Array.from({ length: cols }, (_, k) => {
        const c = a.celulas.get(`${letraDaColuna(k)}${r}`);
        if (!c) return '';
        const v = c.formula ? conta(a.nome, c.coluna, c.linha) ?? c.valor : c.valor;
        return c.formula ? [mostrar(v, l.formatos[c.estilo] ?? ''), `(=${c.formula})`].filter(Boolean).join(' ') : mostrar(v, l.formatos[c.estilo] ?? '');
      });
      if (!linha.some(Boolean)) continue;
      if (linhas.length > MAX_LINHAS) { cortou = true; break; }
      linhas.push([String(r), ...linha]);
    }
    return `## ${a.nome}\n\n${tabela(linhas)}${cortou || a.ultimaColuna >= MAX_COLUNAS ? `\n\n(a aba tem ${a.ultimaLinha} linhas e ${a.ultimaColuna + 1} colunas, e aqui está só o começo)` : ''}`;
  }).join('\n\n');
}

/** As células como aparecem na tela, de todas as abas, sem linhas vazias. */
export function linhasDoExcel(b: Uint8Array, abrir: Inflar = inflar): string[][] {
  const l = lerPlanilha(b, abrir), conta = comContas(l);
  return l.abas.flatMap((a) => Array.from({ length: a.ultimaLinha }, (_, r) => Array.from({ length: Math.min(MAX_COLUNAS, a.ultimaColuna + 1) }, (_x, k) => {
    const c = a.celulas.get(`${letraDaColuna(k)}${r + 1}`);
    return c ? mostrar(c.formula ? conta(a.nome, c.coluna, c.linha) ?? c.valor : c.valor, l.formatos[c.estilo] ?? '') : '';
  }))).filter((x) => x.some(Boolean));
}

/** Para falar em voz alta, para o teleprompter e para procurar: o texto, sem as marcas. */
export function semMarkdown(md: string): string {
  return partes(md).map((p) => {
    if (p.tipo === 'linha') return '';
    if (p.tipo === 'codigo') return p.texto;
    if (p.tipo === 'lista') return p.itens.map((i) => `${i.numero === undefined ? '' : `${i.numero}. `}${semMarcas(i.trechos)}`).join('\n');
    if (p.tipo === 'tabela') return [p.cabeca, ...p.linhas].map((l) => l.map(semMarcas).filter(Boolean).join(', ')).filter(Boolean).join('\n');
    return semMarcas(p.trechos);
  }).filter(Boolean).join('\n\n');
}

const SENHA = 'Esse arquivo está protegido por senha, então eu não consigo ler.';
/** O texto de cada página de um PDF. A que é só imagem vem vazia. */
export function lerPaginasDoPdf(b: Uint8Array, abrir: Inflar = inflar, prazo = 3000): string[] {
  const paginas = paginasDePdf(b, prazo, abrir, 400);
  if (paginas.join('').replace(/[^\p{L}\p{N}]/gu, '').length > 3) return paginas;
  let fim = '';
  for (let i = 0; i < b.length; i += 32_768) { fim = fim.slice(-20) + String.fromCharCode.apply(null, b.subarray(i, i + 32_768) as unknown as number[]); if (/\/Encrypt\s/.test(fim)) throw new ErroDeDocumento(SENHA); }
  throw new PdfSoDeFotos('Esse PDF não tem texto por dentro: deve ser digitalizado, só com a foto das páginas. Mande um print da página, que imagem eu consigo ver.');
}
/** Lê um Word, um Excel, um PowerPoint ou um PDF para a IA. Diz o motivo quando não dá. */
export function lerDocumento(b: Uint8Array, tipo: string, abrir: Inflar = inflar, prazoDoPdf = 3000): string {
  // O Office guarda o arquivo com senha dentro de um formato antigo, que também é o do .doc e do .xls.
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11) throw new ErroDeDocumento(SENHA);
  if (tipo === '.pdf') return lerPaginasDoPdf(b, abrir, prazoDoPdf).filter(Boolean).join('\n\n');
  const texto = (tipo === '.docx' ? lerWord : tipo === '.xlsx' ? lerExcel : lerSlides)(b, abrir);
  if (!texto.trim()) throw new ErroDeDocumento('Não achei texto nesse arquivo. Ele pode estar vazio ou quebrado.');
  return texto;
}
