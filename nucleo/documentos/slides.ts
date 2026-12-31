import { partes, type Parte, type Trecho } from '../marcas';
import { CABECA, COR, corridos, escapar, FICHA, LIGACOES, RAIZ, semMarcas, TIPOS } from './xml';
import { fazerZip } from './zip';

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
/** Um slide 16:9, na medida do PowerPoint: 12.700 por ponto. */
const L = 12_192_000;
const A = 6_858_000;
const MARGEM = 838_200;
const TOPO = 1_650_000;
const ALTURA = 4_550_000;

interface Bloco { nivel: number; marca: 'ponto' | 'nada' | number; trechos: Trecho[]; como: 'comum' | 'subtitulo' | 'citacao' | 'codigo' }
export interface Slide { capa: boolean; titulo: Trecho[]; blocos: Bloco[]; tabela?: Extract<Parte, { tipo: 'tabela' }>; notas: string; letra: number }

const TAMANHOS = [28, 24, 20, 18, 16];
/** Quantas linhas o texto ocupa em cada tamanho de letra: a largura média de uma letra é metade da altura dela. */
function linhasEm(b: Bloco, letra: number): number {
  const porLinha = Math.max(10, ((L - 2 * MARGEM) / 12_700 - b.nivel * 28 - 24) / (letra * (b.como === 'codigo' ? 0.6 : 0.5)));
  return semMarcas(b.trechos).split('\n').reduce((s, l) => s + Math.max(1, Math.ceil(l.length / porLinha)), 0) + 0.35;
}
const cabem = (altura: number, letra: number): number => altura / 12_700 / (letra * 1.2);

function blocosDe(p: Parte): Bloco[] {
  switch (p.tipo) {
    case 'lista': return p.itens.map((i): Bloco => ({ nivel: Math.min(i.nivel, 4), marca: i.numero ?? 'ponto', como: 'comum', trechos: i.feito === undefined ? i.trechos : [{ tipo: 'texto', texto: i.feito ? '☑ ' : '☐ ' }, ...i.trechos] }));
    case 'paragrafo': return [{ nivel: 0, marca: 'nada', como: 'comum', trechos: p.trechos }];
    case 'citacao': return [{ nivel: 0, marca: 'nada', como: 'citacao', trechos: p.trechos }];
    case 'titulo': return [{ nivel: 0, marca: 'nada', como: 'subtitulo', trechos: p.trechos }];
    case 'codigo': return [{ nivel: 0, marca: 'nada', como: 'codigo', trechos: [{ tipo: 'texto', texto: p.texto }] }];
    default: return [];
  }
}

const NOTA = /^\s*(?:notas?(?: do apresentador| de quem apresenta)?|fala|speaker notes?)\s*:\s*/i;

/** Cada título (ou "---") começa um slide. O que não cabe continua no seguinte, em vez de sair da tela. */
export function slidesDe(texto: string): Slide[] {
  const ps = partes(texto);
  const menor = Math.min(...ps.flatMap((p) => (p.tipo === 'titulo' ? [p.nivel] : [])), 6);
  const temLinha = ps.some((p) => p.tipo === 'linha');
  const quantos = (n: number) => ps.filter((p) => p.tipo === 'titulo' && p.nivel === n).length;
  // Um "#" só, com vários "##" embaixo, é o nome da apresentação: quem divide é o "##".
  const divide = quantos(menor) === 1 && quantos(menor + 1) > 0 ? menor + 1 : menor;
  const crus: Slide[] = [];
  let atual: Slide | null = null;
  const novo = (titulo: Trecho[], capa = false): Slide => { atual = { capa, titulo, blocos: [], notas: '', letra: 24 }; crus.push(atual); return atual; };
  for (const p of ps) {
    if (p.tipo === 'linha') { atual = null; continue; }
    if (p.tipo === 'titulo' && (p.nivel <= divide || !atual) && !(temLinha && atual && p.nivel > menor)) { novo(p.trechos); continue; }
    const s: Slide = atual ?? novo([]);
    if (p.tipo === 'paragrafo' && NOTA.test(semMarcas(p.trechos))) { s.notas = `${s.notas}\n${semMarcas(p.trechos).replace(NOTA, '')}`.trim(); continue; }
    if (p.tipo === 'tabela') {
      if (s.tabela) { const outro = novo(s.titulo); outro.tabela = p; } else s.tabela = p;
      continue;
    }
    // Texto depois da tabela não tem onde ficar no mesmo slide.
    (s.tabela && p.tipo !== 'titulo' && semMarcas(blocosDe(p).flatMap((b) => b.trechos)).length > 160 ? novo(s.titulo) : s).blocos.push(...blocosDe(p));
  }
  const saida: Slide[] = [];
  crus.forEach((s, i) => {
    const curto = !s.tabela && s.blocos.length <= 2 && s.blocos.every((b) => b.marca === 'nada' && b.como !== 'codigo' && semMarcas(b.trechos).length <= 160);
    if (i === 0 && s.titulo.length && curto && crus.length > 1) { saida.push({ ...s, capa: true }); return; }
    saida.push(...repartir(s));
  });
  return saida;
}

const MAX_LINHAS = 10;
const continua = (t: Trecho[]): Trecho[] => (t.length ? [...t, { tipo: 'texto', texto: ' (continuação)' }] : t);
function repartir(s: Slide): Slide[] {
  if (s.tabela) {
    const linhas = s.tabela.linhas;
    if (linhas.length <= MAX_LINHAS && s.blocos.length <= 2) return [{ ...s, letra: 18 }];
    const saida: Slide[] = s.blocos.length > 2 ? repartir({ ...s, tabela: undefined }) : [];
    for (let i = 0; i < Math.max(1, linhas.length); i += MAX_LINHAS) saida.push({ ...s, titulo: i || saida.length ? continua(s.titulo) : s.titulo, blocos: i === 0 && !saida.length ? s.blocos : [], notas: i || saida.length ? '' : s.notas, letra: 18, tabela: { ...s.tabela, linhas: linhas.slice(i, i + MAX_LINHAS) } });
    return saida;
  }
  const altura = ALTURA;
  const letra = TAMANHOS.find((t) => s.blocos.reduce((soma, b) => soma + linhasEm(b, t), 0) <= cabem(altura, t));
  if (letra) return [{ ...s, letra }];
  const menor = 18;
  const saida: Slide[] = [];
  let usadas = Infinity;
  for (const b of s.blocos) {
    const n = linhasEm(b, menor);
    if (usadas + n > cabem(altura, menor)) { saida.push({ ...s, titulo: saida.length ? continua(s.titulo) : s.titulo, blocos: [], notas: saida.length ? '' : s.notas, letra: menor }); usadas = 0; }
    saida.at(-1)!.blocos.push(b);
    usadas += n;
  }
  return saida;
}

const cor = (c: string): string => `<a:solidFill><a:srgbClr val="${c}"/></a:solidFill>`;
function corrido(ts: Trecho[], ligar: (e: string) => string, extra: { letra: number; cor: string; forte?: boolean; inclinado?: boolean; mono?: boolean }): string {
  return corridos(ts).map((c) => {
    const mono = c.codigo || extra.mono;
    const prop = `<a:rPr lang="pt-BR" sz="${Math.round(extra.letra * 100)}"${c.forte || extra.forte ? ' b="1"' : ''}${c.inclinado || extra.inclinado ? ' i="1"' : ''}${c.riscado ? ' strike="sngStrike"' : ''} dirty="0">${cor(extra.cor)}${mono ? '<a:latin typeface="Consolas"/><a:cs typeface="Consolas"/>' : '<a:latin typeface="+mn-lt"/>'}${c.endereco ? `<a:hlinkClick r:id="${ligar(c.endereco)}"/>` : ''}</a:rPr>`;
    return c.texto.split('\n').map((l) => (l ? `<a:r>${prop}<a:t>${escapar(l.replaceAll('\t', '    '))}</a:t></a:r>` : '')).join('<a:br/>');
  }).join('');
}

function corpoDe(blocos: Bloco[], letra: number, ligar: (e: string) => string): string {
  return blocos.map((b, i) => {
    const t = b.nivel ? Math.max(14, letra - 2 * b.nivel) : letra;
    const marca = b.marca === 'nada' ? '<a:buNone/>' : `<a:buClr><a:srgbClr val="${COR.forte}"/></a:buClr>${typeof b.marca === 'number' ? `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod" startAt="${Math.max(1, Math.min(b.marca, 32_767))}"/>` : `<a:buFont typeface="Arial"/><a:buChar char="${b.nivel % 2 ? '–' : '•'}"/>`}`;
    const recuo = b.marca === 'nada' ? 0 : 342_900;
    return `<a:p><a:pPr marL="${b.nivel * 400_000 + recuo}" indent="${-recuo}" lvl="${b.nivel}"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:spcBef><a:spcPts val="${Math.round(t * (i ? 35 : 0))}"/></a:spcBef>${marca}</a:pPr>${corrido(b.trechos, ligar, { letra: b.como === 'codigo' ? Math.min(t, 16) : t, cor: b.como === 'subtitulo' ? COR.forte : b.como === 'citacao' ? '4B5563' : COR.texto, forte: b.como === 'subtitulo', inclinado: b.como === 'citacao', mono: b.como === 'codigo' })}</a:p>`;
  }).join('') || '<a:p/>';
}

const caixa = (x: number, y: number, w: number, h: number): string => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
const RETO = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
const GRUPO = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const forma = (id: number, nome: string, onde: string, c: string): string => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${nome}"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr>${onde}${RETO}${cor(c)}<a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="pt-BR"/></a:p></p:txBody></p:sp>`;
const lugar = (id: number, nome: string, ph: string, onde: string, corpo: string, bodyPr = '<a:bodyPr/>', estilo = '<a:lstStyle/>'): string => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${nome}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr>${onde}</p:spPr><p:txBody>${bodyPr}${estilo}${corpo}</p:txBody></p:sp>`;

function tabelaDe(t: NonNullable<Slide['tabela']>, y: number, ligar: (e: string) => string): string {
  const cols = Math.max(1, t.cabeca.length);
  const pesos = t.cabeca.map((c, k) => Math.min(50, Math.max(7, ...[c, ...t.linhas.map((l) => l[k]!)].map((x) => semMarcas(x).length))));
  const soma = pesos.reduce((s, x) => s + x, 0) || 1;
  const larguras = pesos.map((p) => Math.round((p / soma) * (L - 2 * MARGEM)));
  const letra = cols > 6 ? 12 : cols > 4 || t.linhas.length > 7 ? 14 : 16;
  const numero = t.cabeca.map((_, k) => t.linhas.length > 0 && t.linhas.every((l) => /^(?:R\$\s?)?-?[\d.,]+\s?%?$|^$|^-$/.test(semMarcas(l[k]!).trim())));
  const borda = (n: string) => `<a:${n} w="9525">${cor(COR.borda)}</a:${n}>`;
  const celula = (ts: Trecho[], k: number, cabeca: boolean, par: boolean): string => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="${numero[k] ? 'r' : 'l'}"/>${corrido(ts, ligar, { letra, cor: cabeca ? 'FFFFFF' : COR.texto, forte: cabeca })}</a:p></a:txBody><a:tcPr anchor="ctr">${['lnL', 'lnR', 'lnT', 'lnB'].map(borda).join('')}${cor(cabeca ? COR.titulo : par ? 'F5FAF7' : 'FFFFFF')}</a:tcPr></a:tc>`;
  const altura = 400_000;
  const linha = (l: Trecho[][], cabeca: boolean, par: boolean): string => `<a:tr h="${altura}">${l.map((c, k) => celula(c, k, cabeca, par)).join('')}</a:tr>`;
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9" name="Tabela"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${MARGEM}" y="${y}"/><a:ext cx="${larguras.reduce((s, x) => s + x, 0)}" cy="${altura * (t.linhas.length + 1)}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>${larguras.map((w) => `<a:gridCol w="${w}"/>`).join('')}</a:tblGrid>${linha(t.cabeca, true, false)}${t.linhas.map((l, i) => linha(l, false, i % 2 === 1)).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}

export function slideXml(s: Slide, ligar: (e: string) => string): string {
  const abre = `${CABECA}<p:sld ${NS}><p:cSld>`;
  const fecha = '</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';
  if (s.capa) {
    const t = semMarcas(s.titulo).length;
    return `${abre}<p:spTree>${GRUPO}${lugar(2, 'Título', 'type="ctrTitle"', '', `<a:p>${corrido(s.titulo, ligar, { letra: t > 70 ? 36 : t > 35 ? 44 : 54, cor: 'FFFFFF', forte: true })}</a:p>`)}${s.blocos.length ? lugar(3, 'Subtítulo', 'type="subTitle" idx="1"', '', s.blocos.map((b) => `<a:p>${corrido(b.trechos, ligar, { letra: 22, cor: 'D1FAE5' })}</a:p>`).join('')) : ''}</p:spTree>${fecha}`;
  }
  const t = semMarcas(s.titulo).length;
  const titulo = s.titulo.length ? lugar(2, 'Título', 'type="title"', '', `<a:p>${corrido(s.titulo, ligar, { letra: t > 90 ? 24 : t > 48 ? 28 : 34, cor: COR.titulo, forte: true })}</a:p>`) : '';
  const semTitulo = s.titulo.length ? 0 : 900_000;
  const linhas = s.tabela ? s.blocos.reduce((n, b) => n + linhasEm(b, s.letra), 0) : 0;
  const altura = s.tabela ? Math.round(linhas * s.letra * 1.25 * 12_700) + (s.blocos.length ? 120_000 : 0) : ALTURA + semTitulo;
  const corpo = s.blocos.length ? lugar(3, 'Texto', 'idx="1"', caixa(MARGEM, TOPO - semTitulo, L - 2 * MARGEM, altura), corpoDe(s.blocos, s.letra, ligar), '<a:bodyPr><a:normAutofit/></a:bodyPr>') : '';
  const pagina = `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Número"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldNum" sz="quarter" idx="12"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="pt-BR"/><a:t>‹nº›</a:t></a:fld><a:endParaRPr lang="pt-BR"/></a:p></p:txBody></p:sp>`;
  return `${abre}<p:spTree>${GRUPO}${titulo}${corpo}${s.tabela ? tabelaDe(s.tabela, TOPO - semTitulo + altura, ligar) : ''}${pagina}</p:spTree>${fecha}`;
}

const NUMERO = (estilo = true): string => lugar(5, 'Número', 'type="sldNum" sz="quarter" idx="12"', caixa(L - MARGEM - 900_000, 6_380_000, 900_000, 300_000), '<a:p><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="pt-BR"/><a:t>‹nº›</a:t></a:fld><a:endParaRPr lang="pt-BR"/></a:p>', '<a:bodyPr anchor="ctr"/>', estilo ? '<a:lstStyle><a:lvl1pPr algn="r"><a:defRPr sz="1200"><a:solidFill><a:srgbClr val="6B7280"/></a:solidFill></a:defRPr></a:lvl1pPr></a:lstStyle>' : '<a:lstStyle/>');
const EXEMPLO = '<a:p><a:r><a:rPr lang="pt-BR"/><a:t>Clique para editar</a:t></a:r></a:p>';
const T_TITULO = caixa(MARGEM, 420_000, L - 2 * MARGEM, 1_000_000);
const T_CORPO = caixa(MARGEM, TOPO, L - 2 * MARGEM, ALTURA);

const nivelDoMestre = (i: number): string => `<a:lvl${i + 1}pPr marL="${342_900 + i * 400_000}" indent="-342900" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:spcBef><a:spcPts val="700"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/><a:defRPr sz="${2400 - i * 200}" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${i + 1}pPr>`;
const MESTRE = `${CABECA}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr>${cor('FFFFFF')}<a:effectLst/></p:bgPr></p:bg><p:spTree>${GRUPO}${forma(6, 'Faixa', caixa(0, 0, 182_880, A), COR.forte)}${lugar(2, 'Título', 'type="title"', T_TITULO + RETO, EXEMPLO, '<a:bodyPr lIns="0" rIns="0" anchor="b"><a:normAutofit/></a:bodyPr>')}${lugar(3, 'Texto', 'type="body" idx="1"', T_CORPO + RETO, EXEMPLO, '<a:bodyPr lIns="0" rIns="0"><a:normAutofit/></a:bodyPr>')}${NUMERO()}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/><p:sldLayoutId id="2147483650" r:id="rId2"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:lnSpc><a:spcPct val="95000"/></a:lnSpc><a:buNone/><a:defRPr sz="3400" b="1" kern="1200"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/><a:cs typeface="+mj-cs"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${[0, 1, 2, 3, 4].map(nivelDoMestre).join('')}</p:bodyStyle><p:otherStyle><a:defPPr><a:defRPr lang="pt-BR"/></a:defPPr></p:otherStyle></p:txStyles></p:sldMaster>`;
const LAYOUT_CAPA = `${CABECA}<p:sldLayout ${NS} type="title" preserve="1" showMasterSp="0"><p:cSld name="Capa"><p:bg><p:bgPr>${cor(COR.titulo)}<a:effectLst/></p:bgPr></p:bg><p:spTree>${GRUPO}${forma(6, 'Traço', caixa(MARGEM, 3_950_000, 1_400_000, 57_150), '4ADE80')}${lugar(2, 'Título', 'type="ctrTitle"', caixa(MARGEM, 1_500_000, L - 2 * MARGEM, 2_250_000), EXEMPLO, '<a:bodyPr anchor="b"><a:normAutofit/></a:bodyPr>', '<a:lstStyle><a:lvl1pPr algn="l"><a:defRPr sz="5400" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:defRPr></a:lvl1pPr></a:lstStyle>')}${lugar(3, 'Subtítulo', 'type="subTitle" idx="1"', caixa(MARGEM, 4_200_000, L - 2 * MARGEM, 1_400_000), EXEMPLO, '<a:bodyPr><a:normAutofit/></a:bodyPr>', '<a:lstStyle><a:lvl1pPr marL="0" indent="0" algn="l"><a:buNone/><a:defRPr sz="2200"><a:solidFill><a:srgbClr val="D1FAE5"/></a:solidFill></a:defRPr></a:lvl1pPr></a:lstStyle>')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
const LAYOUT_TEXTO = `${CABECA}<p:sldLayout ${NS} type="obj" preserve="1"><p:cSld name="Título e texto"><p:spTree>${GRUPO}${lugar(2, 'Título', 'type="title"', '', EXEMPLO)}${lugar(3, 'Texto', 'idx="1"', '', EXEMPLO)}${NUMERO(false)}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;

const c6 = (n: string, v: string): string => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`;
const tema = (nome: string): string => {
  const cheio = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const traco = `<a:ln w="6350" cap="flat" cmpd="sng" algn="ctr">${cheio}<a:prstDash val="solid"/></a:ln>`;
  const fonte = (n: string) => `<a:${n}><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:${n}>`;
  return `${CABECA}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${nome}"><a:themeElements><a:clrScheme name="${nome}">${c6('dk1', COR.texto)}${c6('lt1', 'FFFFFF')}${c6('dk2', COR.titulo)}${c6('lt2', COR.fundo)}${c6('accent1', COR.forte)}${c6('accent2', '0B6E99')}${c6('accent3', 'D97706')}${c6('accent4', '7C3AED')}${c6('accent5', 'DC2626')}${c6('accent6', '6B7280')}${c6('hlink', COR.link)}${c6('folHlink', '6B7280')}</a:clrScheme><a:fontScheme name="${nome}">${fonte('majorFont')}${fonte('minorFont')}</a:fontScheme><a:fmtScheme name="${nome}"><a:fillStyleLst>${cheio.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${traco.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${cheio.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
};

const MESTRE_DAS_NOTAS = `${CABECA}<p:notesMaster ${NS}><p:cSld><p:bg><p:bgPr>${cor('FFFFFF')}<a:effectLst/></p:bgPr></p:bg><p:spTree>${GRUPO}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr>${caixa(685_800, 1_143_000, 5_486_400, 3_086_100)}${RETO}</p:spPr></p:sp>${lugar(3, 'Notas', 'type="body" sz="quarter" idx="3"', caixa(685_800, 4_400_550, 5_486_400, 3_600_450) + RETO, EXEMPLO)}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:notesMaster>`;
export const notasXml = (t: string): string => `${CABECA}<p:notes ${NS}><p:cSld><p:spTree>${GRUPO}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>${lugar(3, 'Notas', 'type="body" idx="1"', '', t.split('\n').map((l) => `<a:p><a:r><a:rPr lang="pt-BR"/><a:t>${escapar(l)}</a:t></a:r></a:p>`).join(''))}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;

export function fazerSlides(texto: string, nome: string, quando = new Date(), comprimir?: (b: Uint8Array) => Uint8Array): Uint8Array {
  const slides = slidesDe(texto);
  if (!slides.length) slides.push({ capa: true, titulo: [{ tipo: 'texto', texto: nome }], blocos: [], notas: '', letra: 24 });
  const comNotas = slides.some((s) => s.notas);
  const pecas = slides.flatMap((s, i): Array<[string, string]> => {
    const fora: string[] = [];
    const xml = slideXml(s, (e) => { let k = fora.indexOf(e); if (k < 0) k = fora.push(e) - 1; return `rId${k + (s.notas ? 3 : 2)}`; });
    return [
      [`ppt/slides/slide${i + 1}.xml`, xml],
      [`ppt/slides/_rels/slide${i + 1}.xml.rels`, LIGACOES([{ tipo: 'slideLayout', alvo: `../slideLayouts/slideLayout${s.capa ? 1 : 2}.xml` }, ...(s.notas ? [{ tipo: 'notesSlide', alvo: `../notesSlides/notesSlide${i + 1}.xml` }] : []), ...fora.map((alvo) => ({ tipo: 'hyperlink', alvo, fora: true }))])],
      ...(s.notas ? [[`ppt/notesSlides/notesSlide${i + 1}.xml`, notasXml(s.notas)], [`ppt/notesSlides/_rels/notesSlide${i + 1}.xml.rels`, LIGACOES([{ tipo: 'notesMaster', alvo: '../notesMasters/notesMaster1.xml' }, { tipo: 'slide', alvo: `../slides/slide${i + 1}.xml` }])]] as Array<[string, string]> : []),
    ];
  });
  const p = 'officedocument.presentationml.';
  const n = slides.length;
  return fazerZip([
    ['[Content_Types].xml', TIPOS([['ppt/presentation.xml', `${p}presentation.main`], ['ppt/slideMasters/slideMaster1.xml', `${p}slideMaster`], ['ppt/slideLayouts/slideLayout1.xml', `${p}slideLayout`], ['ppt/slideLayouts/slideLayout2.xml', `${p}slideLayout`], ['ppt/theme/theme1.xml', 'officedocument.theme'],
      ...slides.map((_, i): [string, string] => [`ppt/slides/slide${i + 1}.xml`, `${p}slide`]), ...slides.flatMap((s, i): Array<[string, string]> => (s.notas ? [[`ppt/notesSlides/notesSlide${i + 1}.xml`, `${p}notesSlide`]] : [])),
      ...(comNotas ? [['ppt/notesMasters/notesMaster1.xml', `${p}notesMaster`], ['ppt/theme/theme2.xml', 'officedocument.theme']] as Array<[string, string]> : []), ['docProps/core.xml', 'package.core-properties']])],
    ['_rels/.rels', RAIZ('ppt/presentation.xml')],
    ['docProps/core.xml', FICHA(nome, quando)],
    ['ppt/presentation.xml', `${CABECA}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>${comNotas ? `<p:notesMasterIdLst><p:notesMasterId r:id="rId${n + 3}"/></p:notesMasterIdLst>` : ''}<p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${L}" cy="${A}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`],
    ['ppt/_rels/presentation.xml.rels', LIGACOES([{ tipo: 'slideMaster', alvo: 'slideMasters/slideMaster1.xml' }, { tipo: 'theme', alvo: 'theme/theme1.xml' }, ...slides.map((_, i) => ({ tipo: 'slide', alvo: `slides/slide${i + 1}.xml` })), ...(comNotas ? [{ tipo: 'notesMaster', alvo: 'notesMasters/notesMaster1.xml' }] : [])])],
    ['ppt/theme/theme1.xml', tema('Menoli')],
    ['ppt/slideMasters/slideMaster1.xml', MESTRE],
    ['ppt/slideMasters/_rels/slideMaster1.xml.rels', LIGACOES([{ tipo: 'slideLayout', alvo: '../slideLayouts/slideLayout1.xml' }, { tipo: 'slideLayout', alvo: '../slideLayouts/slideLayout2.xml' }, { tipo: 'theme', alvo: '../theme/theme1.xml' }])],
    ['ppt/slideLayouts/slideLayout1.xml', LAYOUT_CAPA],
    ['ppt/slideLayouts/_rels/slideLayout1.xml.rels', LIGACOES([{ tipo: 'slideMaster', alvo: '../slideMasters/slideMaster1.xml' }])],
    ['ppt/slideLayouts/slideLayout2.xml', LAYOUT_TEXTO],
    ['ppt/slideLayouts/_rels/slideLayout2.xml.rels', LIGACOES([{ tipo: 'slideMaster', alvo: '../slideMasters/slideMaster1.xml' }])],
    ...(comNotas ? [['ppt/notesMasters/notesMaster1.xml', MESTRE_DAS_NOTAS], ['ppt/notesMasters/_rels/notesMaster1.xml.rels', LIGACOES([{ tipo: 'theme', alvo: '../theme/theme2.xml' }])], ['ppt/theme/theme2.xml', tema('Notas')]] as Array<[string, string]> : []),
    ...pecas,
  ], comprimir);
}
