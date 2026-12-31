import { partes, trechos } from '../marcas';
import { ErroDeDocumento } from './erro';
import { abasDe, celulaDeConta, lerCelula, letraDaColuna, numeroDaColuna, type Celula, type Formato } from './excel';
import { inflar, type Inflar } from './inflar';
import { comContas, ehData, lerPlanilha, mostrar, type AbaLida, type Lida } from './planilha';
import { slidesDe, slideXml } from './slides';
import { corpoDoWord } from './word';
import { abrirEntidades, andarNoXml, aplicarTrocas, atributo, escapar, semMarcas, todosOs, type Troca } from './xml';
import { abrirPeca, fazerZip, pecas, type Peca } from './zip';

export type Modo = 'trocar' | 'trocar_todos' | 'acrescentar';
export interface Mudanca { modo: Modo; trecho: string; novo: string }
export interface Mudado { dados: Uint8Array; /** O que mudou, para contar à pessoa. */ conta: string }
type Comprimir = (b: Uint8Array) => Uint8Array;

const MAX_PECA = 60_000_000;
const NAO_E = 'Não consegui abrir esse arquivo. Ele pode estar protegido por senha ou quebrado.';

/** O arquivo aberto: só o que muda é escrito de novo. */
class Pacote {
  private readonly todas: Peca[];
  private readonly mudadas = new Map<string, string>();
  private readonly novas: Array<[string, string]> = [];
  private readonly tiradas = new Set<string>();
  constructor(dados: Uint8Array, private readonly abrir: Inflar) {
    this.todas = pecas(dados);
    if (!this.todas.some((p) => p.nome === '[Content_Types].xml')) throw new ErroDeDocumento(NAO_E);
  }
  get nomes(): string[] { return [...this.todas.map((p) => p.nome), ...this.novas.map(([n]) => n)].filter((n) => !this.tiradas.has(n)); }
  ler(nome: string): string {
    const ja = this.mudadas.get(nome) ?? this.novas.find(([n]) => n === nome)?.[1];
    if (ja !== undefined) return ja;
    const p = this.todas.find((x) => x.nome === nome);
    if (!p) return '';
    const b = abrirPeca(p, this.abrir, MAX_PECA);
    // Um pedaço só, gravado de volta, estragaria o arquivo.
    if (b.length !== p.tamanho) throw new ErroDeDocumento('Esse arquivo é grande demais para eu mudar.');
    return new TextDecoder().decode(b);
  }
  por(nome: string, xml: string): void { if (this.nomes.includes(nome)) { const n = this.novas.find(([x]) => x === nome); if (n) n[1] = xml; else this.mudadas.set(nome, xml); } else this.novas.push([nome, xml]); }
  tirar(nome: string): void { this.tiradas.add(nome); }
  fechar(comprimir?: Comprimir): Uint8Array {
    return fazerZip([...this.todas.filter((p) => !this.tiradas.has(p.nome)).map((p): Peca | [string, string] => { const x = this.mudadas.get(p.nome); return x === undefined ? p : [p.nome, x]; }), ...this.novas], comprimir);
  }
  /** Uma ligação nova, sem repetir o nome de nenhuma. */
  ligar(rels: string, tipo: string, alvo: string, fora = false): string {
    const xml = this.ler(rels) || '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
    const usadas = new Set(todosOs(xml, 'Relationship').map((a) => atributo(a, 'Id')));
    let n = 1;
    while (usadas.has(`rIdM${n}`)) n++;
    this.por(rels, xml.replace(/<\/Relationships>\s*$/, () => `<Relationship Id="rIdM${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${tipo}" Target="${escapar(alvo)}"${fora ? ' TargetMode="External"' : ''}/></Relationships>`));
    return `rIdM${n}`;
  }
}

// ---------------------------------------------------------------- texto do Word e do PowerPoint

/** O Word troca as aspas e os espaços por outros parecidos. Cada um continua valendo uma letra. */
const parecido = (t: string): string => t.replace(/[\u00a0\u202f]/g, ' ').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[‐‑–]/g, '-');

/** Acha o trecho mesmo repartido em vários pedaços com estilos diferentes. O texto novo fica com o estilo da primeira letra. */
function trocarNoXml(xml: string, t: 'w' | 'a', trecho: string, novo: string): { xml: string; vezes: number } {
  interface No { de: number; ate: number; texto: string; tag: [number, number]; atributos: string }
  const procura = parecido(trecho);
  const trocas: Troca[] = [];
  let vezes = 0;
  const pilha: Array<Array<No | string>> = [];
  let no: No | null = null;
  const resolver = (nos: Array<No | string>): void => {
    const inteiro = parecido(nos.map((n) => (typeof n === 'string' ? n : n.texto)).join(''));
    const achados: number[] = [];
    for (let i = inteiro.indexOf(procura); i >= 0; i = inteiro.indexOf(procura, i + procura.length)) achados.push(i);
    if (!achados.length) return;
    vezes += achados.length;
    let a = 0;
    for (const n of nos) {
      const tamanho = typeof n === 'string' ? n.length : n.texto.length;
      const [de, ate] = [a, a + tamanho];
      a = ate;
      if (typeof n === 'string') continue;
      const daqui = achados.filter((x) => x < ate && x + procura.length > de);
      if (!daqui.length) continue;
      let texto = ''; let p = de;
      for (const x of daqui) { texto += n.texto.slice(p - de, Math.max(x, de) - de); if (x >= de) texto += novo; p = Math.min(x + procura.length, ate); }
      texto += n.texto.slice(p - de);
      const linhas = texto.split('\n').map(escapar);
      trocas.push({ de: n.de, ate: n.ate, por: t === 'w' ? linhas.join('</w:t><w:br/><w:t xml:space="preserve">') : linhas.join(' ') });
      if (t === 'w' && !n.atributos.includes('xml:space')) trocas.push({ de: n.tag[0], ate: n.tag[1], por: '<w:t xml:space="preserve">' });
    }
  };
  andarNoXml(xml, {
    abre: (n, atributos, vazia, de, ate) => {
      if (n === `${t}:p` && !vazia) pilha.push([]);
      else if (n === `${t}:t` && !vazia) no = { de: ate, ate, texto: '', tag: [de, ate], atributos };
      else if ((n === `${t}:br` || n === `${t}:tab` || n === `${t}:cr`) && pilha.length) pilha.at(-1)!.push('\n');
    },
    texto: (x, de) => { if (no) { no.texto = abrirEntidades(x); no.ate = de + x.length; } },
    fecha: (n) => {
      if (n === `${t}:t` && no) { pilha.at(-1)?.push(no); no = null; } else if (n === `${t}:p`) { const nos = pilha.pop(); if (nos) resolver(nos); }
    },
  });
  return { xml: trocas.length ? aplicarTrocas(xml, trocas) : xml, vezes };
}

/** A IA leu o documento em Markdown, e às vezes manda as marcas junto. */
const semSinais = (t: string): string => semMarcas(trechos(t.replace(/^\s*(?:#{1,6}|[-*+]|\d{1,3}[.)]|>)\s+/, '')));

function trocarTexto(p: Pacote, quais: RegExp, t: 'w' | 'a', m: Mudanca): string {
  const nomes = p.nomes.filter((n) => quais.test(n));
  const tentar = (trecho: string, novo: string) => ({ novo, feitas: nomes.map((n) => ({ n, ...trocarNoXml(p.ler(n), t, trecho, novo) })) });
  const cru = m.trecho.replace(/\r\n?/g, '\n').trim();
  if (!cru) throw new ErroDeDocumento('Faltou dizer qual texto sai.');
  const soma = (r: ReturnType<typeof tentar>) => r.feitas.reduce((s, f) => s + f.vezes, 0);
  const novo = m.novo.replace(/\r\n?/g, '\n');
  let r = tentar(cru, novo);
  if (!soma(r) && semSinais(cru) && semSinais(cru) !== cru) r = tentar(semSinais(cru), semSinais(novo));
  const vezes = soma(r);
  if (!vezes) throw new ErroDeDocumento(cru.includes('\n') ? 'Não achei esse trecho. Troque um parágrafo de cada vez.' : 'Não achei esse trecho no arquivo.');
  if (vezes > 1 && m.modo === 'trocar') throw new ErroDeDocumento(`Esse trecho aparece ${vezes} vezes. Preciso de um pedaço maior para saber qual é. Para mudar todas, use "trocar_todos".`);
  for (const f of r.feitas) if (f.vezes) p.por(f.n, f.xml);
  return vezes > 1 ? `Troquei em ${vezes} lugares.` : '';
}

function mudarWord(p: Pacote, m: Mudanca): string {
  if (m.modo !== 'acrescentar') return trocarTexto(p, /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes)\.xml$/, 'w', m);
  const nomes = new Map<string, string>();
  let id = '';
  andarNoXml(p.ler('word/styles.xml'), { abre: (n, a) => { if (n === 'w:style') id = atributo(a, 'w:styleId') ?? ''; else if (n === 'w:name' && id) nomes.set((atributo(a, 'w:val') ?? '').toLowerCase(), id); } });
  const deles: Record<string, string> = { ListParagraph: 'list paragraph', Quote: 'quote', Codigo: 'código', Hyperlink: 'hyperlink' };
  const xml = p.ler('word/document.xml');
  const corpo = corpoDoWord(partes(m.novo), {
    ligar: (e) => p.ligar('word/_rels/document.xml.rels', 'hyperlink', e, true),
    estilo: (x) => nomes.get(x.startsWith('Heading') ? `heading ${x.slice(7)}` : deles[x] ?? '') ?? null,
  });
  const fim = xml.lastIndexOf('</w:body>');
  if (fim < 0) throw new ErroDeDocumento(NAO_E);
  // Os ajustes da página ficam sempre por último. Um "sectPr" dentro de um parágrafo é o fim de uma seção do meio.
  const pagina = xml.lastIndexOf('<w:sectPr', fim);
  const onde = pagina > xml.lastIndexOf('</w:p>', fim) && pagina > xml.lastIndexOf('</w:tbl>', fim) ? pagina : fim;
  if (!/xmlns:r=/.test(xml) && corpo.includes('r:id=')) throw new ErroDeDocumento('Nesse arquivo eu não consigo pôr um link.');
  p.por('word/document.xml', xml.slice(0, onde) + corpo + xml.slice(onde));
  return '';
}

function mudarSlides(p: Pacote, m: Mudanca): string {
  if (m.modo !== 'acrescentar') return trocarTexto(p, /^ppt\/(?:slides|notesSlides)\/[^/]+\.xml$/, 'a', m);
  if (!/<a:theme[^>]*\sname="Menoli"/.test(p.ler('ppt/theme/theme1.xml'))) throw new ErroDeDocumento('Só acrescento slides em uma apresentação feita por mim. Nesta eu consigo trocar os textos.');
  const novos = slidesDe(m.novo).map((s) => ({ ...s, capa: false }));
  if (!novos.length) throw new ErroDeDocumento('Faltou dizer o que entra.');
  let n = Math.max(0, ...p.nomes.map((x) => Number(/^ppt\/slides\/slide(\d+)\.xml$/.exec(x)?.[1] ?? 0)));
  const rels = 'ppt/_rels/presentation.xml.rels';
  let livro = p.ler('ppt/presentation.xml');
  let id = Math.max(255, ...todosOs(livro, 'p:sldId').map((a) => Number(atributo(a, 'id'))));
  const tipos: string[] = [];
  for (const s of novos) {
    const nome = `ppt/slides/slide${++n}.xml`;
    const ligadas = `ppt/slides/_rels/slide${n}.xml.rels`;
    p.ligar(ligadas, 'slideLayout', '../slideLayouts/slideLayout2.xml');
    p.por(nome, slideXml(s, (e) => p.ligar(ligadas, 'hyperlink', e, true)));
    tipos.push(`<Override PartName="/${nome}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`);
    livro = livro.replace('</p:sldIdLst>', () => `<p:sldId id="${++id}" r:id="${p.ligar(rels, 'slide', `slides/slide${n}.xml`)}"/></p:sldIdLst>`);
  }
  p.por('ppt/presentation.xml', livro);
  p.por('[Content_Types].xml', p.ler('[Content_Types].xml').replace('</Types>', () => `${tipos.join('')}</Types>`));
  return novos.length > 1 ? `Entraram ${novos.length} slides no fim.` : 'Entrou um slide no fim.';
}

// ---------------------------------------------------------------- planilha

const REF = /(?<![\p{L}\d_.$!'])((?:'(?:[^']|'')+'|[\p{L}_][\p{L}\d_.]*)!)?(\$?[A-Z]{1,3}\$?)(\d{1,7})(?::(\$?[A-Z]{1,3}\$?)(\d{1,7}))?(?![\p{L}\d_(!.])/gu;
/** Entraram linhas no meio: quem apontava para baixo delas aponta mais para baixo, e a soma que acabava ali passa a pegar as novas. */
export function empurrar(formula: string, linha: number, quantas: number, aba: string, daAba: string): string {
  return formula.split(/("(?:[^"]|"")*")/).map((parte, i) => (i % 2 ? parte : parte.replace(REF, (tudo, onde: string | undefined, c1: string, l1: string, c2: string | undefined, l2: string | undefined) => {
    const qual = onde ? onde.slice(0, -1).replace(/^'|'$/g, '').replaceAll("''", "'") : daAba;
    if (qual.toLowerCase() !== aba.toLowerCase()) return tudo;
    const novo = (l: string, fim: boolean) => (Number(l) >= linha || (fim && Number(l) === linha - 1) ? Number(l) + quantas : Number(l));
    return `${onde ?? ''}${c1}${novo(l1, false)}${c2 && l2 ? `:${c2}${novo(l2, true)}` : ''}`;
  }))).join('');
}

class Planilha {
  lida: Lida;
  private styles: string;
  private estilos: number;
  constructor(private readonly p: Pacote, dados: Uint8Array, abrir: Inflar) {
    this.lida = lerPlanilha(dados, abrir);
    if (!this.lida.abas.length) throw new ErroDeDocumento(NAO_E);
    for (const a of this.lida.abas) if (a.xml.length !== p.ler(a.caminho).length) throw new ErroDeDocumento('Essa planilha é grande demais para eu mudar.');
    this.styles = p.ler('xl/styles.xml');
    this.estilos = this.lida.formatos.length;
  }
  aba(nome: string): AbaLida {
    const achada = nome ? this.lida.abas.find((a) => a.nome.trim().toLowerCase() === nome.trim().toLowerCase()) : this.lida.abas[0];
    if (!achada) throw new ErroDeDocumento(`Não achei a aba "${nome}". ${this.lida.abas.length === 1 ? `Só tem a "${this.lida.abas[0]!.nome}"` : `As abas são: ${this.lida.abas.map((a) => a.nome).join(', ')}`}.`);
    return achada;
  }

  /** O estilo da célula continua. Só muda quando ele esconderia o valor: uma data sem formato de data aparece como 46.000. */
  private estiloPara(formato: Formato, s: number | null): number | null {
    const tem = this.lida.formatos[s ?? 0] ?? '';
    const serve = formato === 'geral' || (formato === 'data' || formato === 'hora' || formato === 'dataHora' ? ehData(tem) : formato.startsWith('porcento') ? tem.includes('%') : Boolean(tem) && !ehData(tem));
    if (serve) return s;
    const codigo = { milhar: '#,##0', decimal: '#,##0.00', reais: '"R$" #,##0.00', dolar: '"US$" #,##0.00', porcento: '0%', porcentoExato: '0.00%', data: 'dd/mm/yyyy', hora: 'hh:mm', dataHora: 'dd/mm/yyyy hh:mm' }[formato as Exclude<Formato, 'geral'>];
    const ja = this.novos.get(`${s}|${codigo}`);
    if (ja !== undefined) return ja;
    const xfs = /<cellXfs[^>]*>/.exec(this.styles);
    const fim = this.styles.indexOf('</cellXfs>');
    if (!xfs || fim < 0) return s;
    let id = todosOs(this.styles, 'numFmt').find((a) => atributo(a, 'formatCode') === codigo);
    let n = id ? Number(atributo(id, 'numFmtId')) : 0;
    let de = 0; let ate = 0; let k = -1; let dentro = false;
    andarNoXml(this.styles, {
      abre: (nome, _, vazia, a, b) => { if (nome === 'cellXfs') dentro = true; else if (nome === 'xf' && dentro && ++k === (s ?? 0)) { de = a; if (vazia) ate = b; } },
      fecha: (nome, _, b) => { if (nome === 'cellXfs') dentro = false; else if (nome === 'xf' && dentro && k === (s ?? 0) && !ate) ate = b; },
    });
    if (!ate) return s;
    if (!id) {
      n = Math.max(163, ...todosOs(this.styles, 'numFmt').map((a) => Number(atributo(a, 'numFmtId')))) + 1;
      id = `<numFmt numFmtId="${n}" formatCode="${escapar(codigo)}"/>`;
    } else id = '';
    const xf = this.styles.slice(de, ate).replace(/\snumFmtId="\d+"/, '').replace(/\sapplyNumberFormat="\d"/, '').replace(/^<xf/, `<xf numFmtId="${n}" applyNumberFormat="1"`);
    this.styles = this.styles.slice(0, fim) + xf + this.styles.slice(fim);
    this.styles = this.styles.replace(/<cellXfs[^>]*>/, `<cellXfs count="${this.estilos + 1}">`);
    if (id) {
      const novo = id;
      this.styles = /<numFmts[\s>]/.test(this.styles)
        ? this.styles.replace(/<numFmts([^>]*)>/, () => `<numFmts count="${todosOs(this.styles, 'numFmt').length + 1}">`).replace('</numFmts>', () => `${novo}</numFmts>`)
        : this.styles.replace(/<styleSheet[^>]*>/, (x) => `${x}<numFmts count="1">${novo}</numFmts>`);
    }
    this.lida.formatos.push(codigo);
    this.novos.set(`${s}|${codigo}`, this.estilos);
    return this.estilos++;
  }
  private readonly novos = new Map<string, number>();

  /** Número e data que não cabem aparecem como ####. Só alargo a coluna que ninguém ajustou. */
  private alargar(xml: string, novas: Array<[coluna: number, letras: number]>): string {
    const tem = todosOs(xml, 'col').map((a) => [Number(atributo(a, 'min')) - 1, Number(atributo(a, 'max')) - 1] as const);
    const cols = novas.filter(([k, n]) => n > 8 && !tem.some(([a, b]) => k >= a && k <= b)).sort((a, b) => a[0] - b[0]).map(([k, n]) => [k, `<col min="${k + 1}" max="${k + 1}" width="${Math.min(60, n + 2)}" customWidth="1"/>`] as const);
    if (!cols.length) return xml;
    if (!tem.length) return xml.replace(/<cols\s*\/>/, '').replace(/<sheetData[\s/>]/, (x) => `<cols>${cols.map((c) => c[1]).join('')}</cols>${x}`);
    const trocas: Troca[] = [];
    let i = 0;
    andarNoXml(xml, {
      abre: (n, a, _, de) => { if (n === 'col') for (; i < cols.length && cols[i]![0] < Number(atributo(a, 'min')) - 1; i++) trocas.push({ de, ate: de, por: cols[i]![1] }); },
      fecha: (n, de) => { if (n === 'cols') for (; i < cols.length; i++) trocas.push({ de, ate: de, por: cols[i]![1] }); },
    });
    return aplicarTrocas(xml, trocas);
  }
  private letras(c: Celula, s: number | null): number {
    if (c.tipo !== 'numero') return 0;
    const f = this.lida.formatos[this.estiloPara(c.formato, s) ?? 0] ?? '';
    return ehData(f) ? mostrar(c.valor, f).length : c.valor.toLocaleString('pt-BR', { minimumFractionDigits: f.includes('0.00') ? 2 : 0, maximumFractionDigits: f.includes('0.00') ? 2 : 10, useGrouping: f.includes(',') }).length + (f.includes('$') ? 3 : 0);
  }

  celula(ref: string, c: Celula, s: number | null): string {
    const estilo = c.tipo === 'numero' ? this.estiloPara(c.formato, s) : s;
    const com = estilo === null ? '' : ` s="${estilo}"`;
    if (c.tipo === 'vazia') return `<c r="${ref}"${com}/>`;
    if (c.tipo === 'texto') return `<c r="${ref}"${com} t="inlineStr"><is><t>${escapar(c.texto)}</t></is></c>`;
    return c.tipo === 'numero' ? `<c r="${ref}"${com}><v>${c.valor}</v></c>` : celulaDeConta(ref, estilo, c.formula, undefined);
  }

  /** Onde cada linha e cada célula estão no arquivo. */
  mapa(xml: string): { linhas: Map<number, { de: number; dentro: number; fim: number; ate: number; atributos: string; vazia: boolean }>; celulas: Map<string, { de: number; ate: number }>; dados: { de: number; ate: number; vazia: boolean } | null } {
    const linhas = new Map<number, { de: number; dentro: number; fim: number; ate: number; atributos: string; vazia: boolean }>();
    const celulas = new Map<string, { de: number; ate: number }>();
    let dados: { de: number; ate: number; vazia: boolean } | null = null;
    let linha = 0; let ref = '';
    andarNoXml(xml, {
      abre: (n, a, vazia, de, ate) => {
        if (n === 'sheetData') dados = { de, ate, vazia };
        else if (n === 'row') { linha = Number(atributo(a, 'r')); if (!linha) throw new ErroDeDocumento('Essa planilha foi gravada de um jeito que eu não sei mudar. Abra no Excel, salve e tente de novo.'); linhas.set(linha, { de, dentro: ate, fim: ate, ate, atributos: a, vazia }); }
        else if (n === 'c') { ref = atributo(a, 'r') ?? ''; celulas.set(ref, { de, ate }); }
      },
      fecha: (n, de, ate) => {
        if (n === 'c') { const c = celulas.get(ref); if (c) c.ate = ate; } else if (n === 'row') { const l = linhas.get(linha); if (l) { l.fim = de; l.ate = ate; } } else if (n === 'sheetData' && dados && !dados.vazia) dados = { ...dados, ate: de };
      },
    });
    return { linhas, celulas, dados };
  }

  por(aba: AbaLida, ref: string, c: Celula): void {
    const xml = this.p.ler(aba.caminho);
    const m = this.mapa(xml);
    const [, letra, r] = /^([A-Z]+)(\d+)$/.exec(ref)!;
    const [coluna, linha] = [numeroDaColuna(letra!), Number(r)];
    const antiga = aba.celulas.get(ref);
    if (antiga?.repartida) throw new ErroDeDocumento(`A célula ${ref} faz parte de uma conta repetida em várias células. Essa eu não mudo.`);
    const acima = aba.celulas.get(`${letra}${linha - 1}`);
    const estilo = antiga ? antiga.estilo : acima && linha > 2 ? acima.estilo : null;
    const nova = this.celula(ref, c, estilo);
    const guardar = (x: string): void => this.p.por(aba.caminho, this.alargar(x, [[coluna, this.letras(c, estilo)]]));
    const onde = m.celulas.get(ref);
    if (onde) return guardar(aplicarTrocas(xml, [{ ...onde, por: nova }]));
    const l = m.linhas.get(linha);
    if (l) {
      const depois = [...m.celulas].filter(([k]) => Number(/\d+$/.exec(k)![0]) === linha && numeroDaColuna(/^[A-Z]+/.exec(k)![0]) > coluna).map(([, x]) => x.de);
      const de = depois.length ? Math.min(...depois) : l.fim;
      return guardar(l.vazia ? aplicarTrocas(xml, [{ de: l.de, ate: l.ate, por: `<row${l.atributos}>${nova}</row>` }]) : aplicarTrocas(xml, [{ de, ate: de, por: nova }]));
    }
    guardar(this.porLinhas(xml, m, linha, `<row r="${linha}">${nova}</row>`));
  }
  private porLinhas(xml: string, m: ReturnType<Planilha['mapa']>, antesDe: number, linhas: string): string {
    if (!m.dados) throw new ErroDeDocumento(NAO_E);
    if (m.dados.vazia) return aplicarTrocas(xml, [{ de: m.dados.de, ate: m.dados.ate, por: `<sheetData>${linhas}</sheetData>` }]);
    const seguinte = [...m.linhas].filter(([n]) => n >= antesDe).sort((a, b) => a[0] - b[0])[0];
    const de = seguinte ? seguinte[1].de : m.dados.ate;
    return aplicarTrocas(xml, [{ de, ate: de, por: linhas }]);
  }

  acrescentar(aba: AbaLida, novas: Celula[][]): { de: number; ate: number } {
    let ultima = aba.ultimaLinha;
    const texto = (l: number, k: number): string => { const v = aba.celulas.get(`${letraDaColuna(k)}${l}`)?.valor; return typeof v === 'string' ? v.trim().toLowerCase() : ''; };
    const temTotal = ultima > 2 && /^(?:total|soma)\b/.test(texto(ultima, 0) || texto(ultima, 1));
    // Com células juntas, tabela do Excel ou conta repartida, empurrar linhas pediria mudar mais coisas do que eu conheço.
    const simples = !/<(?:mergeCell|conditionalFormatting|dataValidation|tablePart|hyperlink)\s/.test(aba.xml) && !this.lida.abas.some((a) => [...a.celulas.values()].some((c) => c.repartida));
    const n = novas.length;
    if (temTotal && simples) {
      for (const a of this.lida.abas) {
        const trocas: Troca[] = [];
        const daqui = a === aba;
        let f = false;
        const xml = this.p.ler(a.caminho);
        andarNoXml(xml, {
          abre: (nome, at, vazia, de, ate) => {
            f = nome === 'f' && !vazia;
            if (!daqui || (nome !== 'row' && nome !== 'c')) return;
            const r = atributo(at, 'r') ?? '';
            const l = Number(/\d+$/.exec(r)?.[0]);
            if (l >= ultima) trocas.push({ de, ate, por: xml.slice(de, ate).replace(/(\sr=["'][A-Z]*)\d+/, `$1${l + n}`) });
          },
          texto: (t, de) => { if (!f) return; const antes = abrirEntidades(t); const depois = empurrar(antes, ultima, n, aba.nome, a.nome); if (depois !== antes) trocas.push({ de, ate: de + t.length, por: escapar(depois) }); },
          fecha: () => { f = false; },
        });
        if (trocas.length) this.p.por(a.caminho, aplicarTrocas(xml, trocas));
      }
      ultima--;
    }
    const xml = this.p.ler(aba.caminho);
    const m = this.mapa(xml);
    const modelo = (k: number): number | null => { const c = ultima > 1 ? aba.celulas.get(`${letraDaColuna(k)}${ultima}`) : undefined; return c ? c.estilo : null; };
    const colunas = Math.max(aba.ultimaColuna + 1, ...novas.map((l) => l.length));
    const linhas = novas.map((l, i) => `<row r="${ultima + 1 + i}">${Array.from({ length: colunas }, (_, k) => {
      const c = l[k] ?? { tipo: 'vazia' as const };
      const ref = `${letraDaColuna(k)}${ultima + 1 + i}`;
      // A conta da linha de cima continua nas novas quando a pessoa não disse o valor.
      const acima = aba.celulas.get(`${letraDaColuna(k)}${ultima}`);
      if (c.tipo === 'vazia' && acima?.formula && !acima.repartida) return this.celula(ref, { tipo: 'formula', formula: acima.formula.split(/("(?:[^"]|"")*")/).map((x, j) => (j % 2 ? x : x.replace(/(?<![\p{L}\d_.$!'])(\$?[A-Z]{1,3})(\d{1,7})(?![\p{L}\d_(!.])/gu, (_t, a: string, b: string) => `${a}${Number(b) + i + 1}`))).join('') }, modelo(k));
      return c.tipo === 'vazia' && modelo(k) === null ? '' : this.celula(ref, c, modelo(k));
    }).join('')}</row>`).join('');
    // As linhas vazias que só têm estilo sairiam repetidas.
    const sobras = [...m.linhas].filter(([r]) => r > ultima && r <= ultima + n && !(temTotal && simples)).map(([, x]): Troca => ({ de: x.de, ate: x.ate, por: '' }));
    const limpo = sobras.length ? aplicarTrocas(xml, sobras) : xml;
    let pronto = this.porLinhas(limpo, sobras.length ? this.mapa(limpo) : m, ultima + 1, linhas);
    const ate = ultima + n;
    const crescer = (x: string): string => x.replace(/(<(?:autoFilter|table)\b[^>]*?\sref="[A-Z]+\d+:[A-Z]+)(\d+)"/g, (tudo, a: string, l: string) => (Number(l) === ultima ? `${a}${ate}"` : tudo));
    pronto = crescer(pronto);
    this.p.por(aba.caminho, this.alargar(pronto, Array.from({ length: colunas }, (_, k) => [k, Math.max(...novas.map((l) => this.letras(l[k] ?? { tipo: 'vazia' }, modelo(k))))])));
    for (const rel of todosOs(this.p.ler(aba.caminho.replace(/([^/]+)$/, '_rels/$1.rels')), 'Relationship')) {
      const alvo = (atributo(rel, 'Target') ?? '').replace(/^\.\.\//, 'xl/').replace(/^\//, '');
      if (!/\/tables\//.test(alvo)) continue;
      const x = this.p.ler(alvo);
      if (x && !/totalsRowCount="[1-9]/.test(x)) this.p.por(alvo, crescer(x));
    }
    return { de: ultima + 1, ate };
  }

  /** Refaz os resultados gravados e manda o Excel conferir quando abrir. */
  fechar(abrir: Inflar, comprimir?: Comprimir): Uint8Array {
    if (this.styles !== this.p.ler('xl/styles.xml')) this.p.por('xl/styles.xml', this.styles);
    let livro = this.p.ler('xl/workbook.xml');
    const calc = /<calcPr\b[^>]*?\/>/.exec(livro);
    if (calc) livro = livro.replace(calc[0], calc[0].replace(/\sfullCalcOnLoad="[^"]*"/, '').replace(/\s*\/>$/, ' fullCalcOnLoad="1"/>'));
    else for (const fim of ['</definedNames>', '</externalReferences>', '</functionGroups>', '</sheets>']) if (livro.includes(fim)) { livro = livro.replace(fim, `${fim}<calcPr fullCalcOnLoad="1"/>`); break; }
    this.p.por('xl/workbook.xml', livro);
    // A ordem das contas é refeita pelo Excel. A antiga apontaria para célula que não tem mais conta.
    if (this.p.nomes.includes('xl/calcChain.xml')) {
      this.p.tirar('xl/calcChain.xml');
      this.p.por('[Content_Types].xml', this.p.ler('[Content_Types].xml').replace(/<Override[^>]*PartName="\/xl\/calcChain\.xml"[^>]*\/>/, ''));
      this.p.por('xl/_rels/workbook.xml.rels', this.p.ler('xl/_rels/workbook.xml.rels').replace(/<Relationship\s[^>]*calcChain[^>]*\/>/, ''));
    }
    const lida = lerPlanilha(this.p.fechar(), abrir);
    const conta = comContas(lida);
    for (const a of lida.abas) {
      if (![...a.celulas.values()].some((c) => c.formula !== undefined)) continue;
      const m = this.mapa(a.xml);
      const trocas = [...a.celulas].flatMap(([ref, c]): Troca[] => (c.formula && !c.repartida ? [{ ...m.celulas.get(ref)!, por: celulaDeConta(ref, c.estilo || null, c.formula, conta(a.nome, c.coluna, c.linha)) }] : []));
      this.p.por(a.caminho, aplicarTrocas(a.xml, trocas));
    }
    return this.p.fechar(comprimir);
  }
}

const UMA_CELULA = /^(?:'?([^'!]+?)'?!)?\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6})$/;

function mudarPlanilha(p: Pacote, dados: Uint8Array, m: Mudanca, abrir: Inflar, comprimir?: Comprimir): Mudado {
  const x = new Planilha(p, dados, abrir);
  let conta = '';
  if (m.modo === 'acrescentar') {
    const blocos = abasDe(m.novo);
    const unica = blocos.length === 1 && !x.lida.abas.some((a) => a.nome.toLowerCase() === blocos[0]!.nome.toLowerCase());
    if (unica && /^\s*#/.test(m.novo)) x.aba(blocos[0]!.nome);
    for (const b of blocos) {
      const aba = x.aba(unica ? '' : b.nome);
      const igual = (l: Celula[]) => l.length > 0 && l.filter((c, k) => c.tipo === 'texto' && c.texto.toLowerCase() === String(aba.celulas.get(`${letraDaColuna(k)}1`)?.valor ?? '').trim().toLowerCase()).length * 2 >= l.filter((c) => c.tipo !== 'vazia').length;
      // O cabeçalho repetido não entra. O que parecia cabeçalho e não é vira linha, com os números lidos como números.
      const linhas = b.linhas.filter((l) => l.celulas.length).flatMap((l, i): Celula[][] => (i === 0 && igual(l.celulas) ? [] : [l.como === 'cabeca' ? l.celulas.map((c) => (c.tipo === 'texto' ? lerCelula(c.texto) : c)) : l.celulas]));
      if (!linhas.length) throw new ErroDeDocumento('Faltou dizer o que entra na planilha.');
      const onde = x.acrescentar(aba, linhas);
      conta = `${linhas.length === 1 ? `Entrou na linha ${onde.de}` : `Entraram ${linhas.length} linhas, da ${onde.de} à ${onde.ate}`}${x.lida.abas.length > 1 ? ` da aba ${aba.nome}` : ''}.`;
    }
  } else {
    const alvo = UMA_CELULA.exec(m.trecho.trim());
    const nova = lerCelula(m.novo);
    if (alvo) {
      const aba = x.aba(alvo[1] ?? '');
      const ref = `${alvo[2]!.toUpperCase()}${alvo[3]}`;
      const antes = aba.celulas.get(ref);
      x.por(aba, ref, nova);
      const mostrado = antes ? antes.formula ? `=${antes.formula}` : mostrar(antes.valor, x.lida.formatos[antes.estilo] ?? '') : '';
      conta = `${ref}${mostrado ? ` era ${mostrado} e` : ''} agora é ${m.novo.trim() || 'vazia'}.`;
    } else {
      const procura = m.trecho.trim();
      if (!procura) throw new ErroDeDocumento('Faltou dizer qual célula ou qual texto muda.');
      const valor = lerCelula(procura);
      const todas = x.lida.abas.flatMap((aba) => [...aba.celulas].map(([ref, c]) => ({ aba, ref, c })));
      const iguais = todas.filter(({ c }) => !c.formula && (typeof c.valor === 'string' ? c.valor.trim().toLowerCase() === procura.toLowerCase() : valor.tipo === 'numero' && c.valor === valor.valor));
      const achadas = iguais.length ? iguais : todas.filter(({ c }) => !c.formula && typeof c.valor === 'string' && c.valor.includes(procura));
      const nome = (a: (typeof achadas)[number]) => (x.lida.abas.length > 1 ? `${a.aba.nome}!${a.ref}` : a.ref);
      if (!achadas.length) throw new ErroDeDocumento('Não achei isso em nenhuma célula. Leia a planilha e diga a célula, como B5.');
      if (achadas.length > 1 && m.modo === 'trocar') throw new ErroDeDocumento(`Isso está em ${achadas.length} células: ${achadas.slice(0, 12).map(nome).join(', ')}. Diga a célula, ou use "trocar_todos".`);
      for (const a of achadas) x.por(a.aba, a.ref, iguais.length ? nova : { tipo: 'texto', texto: String(a.c.valor).split(procura).join(m.novo) });
      conta = achadas.length === 1 ? `Mudei a célula ${nome(achadas[0]!)}.` : `Mudei ${achadas.length} células.`;
    }
  }
  return { dados: x.fechar(abrir, comprimir), conta };
}

/** Muda um Word, um Excel ou um PowerPoint que já existe, sem mexer no que não foi pedido. */
export function mudarDocumento(dados: Uint8Array, tipo: string, m: Mudanca, abrir: Inflar = inflar, comprimir?: Comprimir): Mudado {
  if (tipo === '.pdf') throw new ErroDeDocumento('PDF não dá para mudar por dentro. Eu crio outro com o texto novo.');
  const p = new Pacote(dados, abrir);
  if (tipo === '.xlsx') return mudarPlanilha(p, dados, m, abrir, comprimir);
  const conta = tipo === '.docx' ? mudarWord(p, m) : mudarSlides(p, m);
  return { dados: p.fechar(comprimir), conta };
}
