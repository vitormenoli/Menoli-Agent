import { partes, type ItemDaLista, type Parte, type Trecho } from '../marcas';
import { CABECA, COR, corridos, escapar, FICHA, LIGACOES, RAIZ, semMarcas, TIPOS } from './xml';
import { fazerZip } from './zip';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
/** Uma folha A4 com margens de 2,5 cm, em vigésimos de ponto. */
const LARGURA = 9070;

const estilo = (id: string, nome: string, p: string, r: string, extra = ''): string => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${nome}"/><w:basedOn w:val="Normal"/>${extra}<w:qFormat/><w:pPr>${p}</w:pPr><w:rPr>${r}</w:rPr></w:style>`;
const titulo = (n: number, tamanho: number, antes: number): string => estilo(`Heading${n}`, `heading ${n}`, `<w:keepNext/><w:keepLines/><w:spacing w:before="${antes}" w:after="${n === 1 ? 160 : 80}"/><w:outlineLvl w:val="${n - 1}"/>`, `<w:b/><w:color w:val="${n < 3 ? COR.titulo : COR.forte}"/><w:sz w:val="${tamanho}"/><w:szCs w:val="${tamanho}"/>`, '<w:next w:val="Normal"/>');
const ESTILOS = `${CABECA}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="pt-BR" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
  + titulo(1, 36, 240) + titulo(2, 28, 280) + titulo(3, 24, 220) + titulo(4, 22, 180) + titulo(5, 22, 160) + titulo(6, 20, 160)
  + estilo('ListParagraph', 'List Paragraph', '<w:spacing w:after="60"/><w:contextualSpacing/>', '')
  + estilo('Quote', 'Quote', `<w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="${COR.forte}"/></w:pBdr><w:ind w:left="360"/>`, '<w:i/><w:color w:val="4B5563"/>')
  + estilo('Codigo', 'Código', '<w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:noProof/><w:sz w:val="19"/>')
  + `<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="${COR.link}"/><w:u w:val="single"/></w:rPr></w:style>`
  + '</w:styles>';

const NIVEIS = 6;
function numeracao(numeradas: number[]): string {
  const nivel = (i: number, formato: string, texto: string, r = '') => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${formato}"/><w:lvlText w:val="${texto}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${500 * (i + 1)}" w:hanging="360"/></w:pPr>${r}</w:lvl>`;
  const todos = (f: (i: number) => string) => Array.from({ length: NIVEIS }, (_, i) => f(i)).join('');
  return `${CABECA}<w:numbering ${W}>`
    + `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${todos((i) => nivel(i, 'bullet', ['•', '◦', '▪'][i % 3]!, '<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:hint="default"/></w:rPr>'))}</w:abstractNum>`
    + `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${todos((i) => nivel(i, ['decimal', 'lowerLetter', 'lowerRoman'][i % 3]!, `%${i + 1}.`))}</w:abstractNum>`
    + '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>'
    // Cada lista numerada conta do próprio número, em vez de continuar a anterior.
    + numeradas.map((de, k) => `<w:num w:numId="${k + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="${de}"/></w:lvlOverride></w:num>`).join('')
    + '</w:numbering>';
}

export interface NoWord {
  ligar(endereco: string): string;
  /** Começa uma lista numerada nova. Sem isto, os números e os pontos vão escritos, porque o arquivo é de outra pessoa. */
  numerar?(de: number): number;
  /** O nome do estilo no arquivo. Nulo quando ele não tem. */
  estilo(id: string): string | null;
}
const SEM_ESTILO: Record<string, { p: string; r: string }> = {
  Quote: { p: '<w:ind w:left="360"/>', r: '<w:i/>' }, Codigo: { p: '<w:spacing w:after="0"/>', r: '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' }, ListParagraph: { p: '', r: '' },
  ...Object.fromEntries([36, 28, 24, 22, 22, 22].map((sz, i) => [`Heading${i + 1}`, { p: '<w:keepNext/>', r: `<w:b/><w:sz w:val="${sz}"/>` }])),
};
/** Markdown vira o corpo de um Word. Serve também para acrescentar em um que já existe. */
export function corpoDoWord(ps: Parte[], no: NoWord): string {
  const corrido = (ts: Trecho[], forte = false, base = ''): string => corridos(ts).map((c) => {
    const link = c.endereco ? no.estilo('Hyperlink') : null;
    const r = base || [link ? `<w:rStyle w:val="${link}"/>` : '', c.codigo ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : '', c.forte || forte ? '<w:b/>' : '', c.inclinado ? '<w:i/>' : '', c.riscado ? '<w:strike/>' : '', c.endereco && !link ? '<w:u w:val="single"/>' : '', c.codigo ? '<w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/>' : ''].join('');
    const texto = c.texto.split('\n').map((l) => l.split('\t').map((x) => (x ? `<w:t xml:space="preserve">${escapar(x)}</w:t>` : '')).join('<w:tab/>')).join('<w:br/>');
    const run = `<w:r>${r ? `<w:rPr>${r}</w:rPr>` : ''}${texto}</w:r>`;
    return c.endereco ? `<w:hyperlink r:id="${no.ligar(c.endereco)}">${run}</w:hyperlink>` : run;
  }).join('');
  const com = (id: string, ts: Trecho[], mais = ''): string => {
    const e = no.estilo(id);
    return e ? p(corrido(ts), `<w:pStyle w:val="${e}"/>${mais}`) : p(corrido(ts, false, SEM_ESTILO[id]!.r), mais || SEM_ESTILO[id]!.p);
  };
  const p = (dentro: string, prop = ''): string => `<w:p>${prop ? `<w:pPr>${prop}</w:pPr>` : ''}${dentro}</w:p>`;
  const lista = (itens: ItemDaLista[]): string => {
    const num = itens.some((i) => i.numero !== undefined) ? no.numerar?.(itens.find((i) => i.nivel === 0)?.numero ?? 1) : 0;
    return itens.map((i) => {
      const n = Math.min(i.nivel, NIVEIS - 1);
      const escrito = i.feito !== undefined ? (i.feito ? '☑ ' : '☐ ') : no.numerar ? '' : i.numero === undefined ? '• ' : `${i.numero}. `;
      if (escrito) return com('ListParagraph', [{ tipo: 'texto', texto: escrito }, ...i.trechos], `<w:ind w:left="${500 * (n + 1)}" w:hanging="360"/>`);
      return com('ListParagraph', i.trechos, `<w:numPr><w:ilvl w:val="${n}"/><w:numId w:val="${i.numero === undefined ? 1 : num}"/></w:numPr>`);
    }).join('');
  };
  const tabela = (t: Extract<Parte, { tipo: 'tabela' }>): string => {
    const cols = t.cabeca.length;
    // A largura acompanha o texto de cada coluna, sem deixar nenhuma estreita demais.
    const pesos = t.cabeca.map((c, k) => Math.min(60, Math.max(8, ...[c, ...t.linhas.map((l) => l[k]!)].map((x) => semMarcas(x).length))));
    const soma = pesos.reduce((s, x) => s + x, 0);
    // Um valor, uma data ou o nome de uma coluna curta cabem em uma linha só: "R$ 2.450,00" partido ao meio atrapalha.
    const minimos = t.cabeca.map((c, k) => 200 + 120 * Math.max(4, ...[c, ...t.linhas.map((l) => l[k]!)].map((x) => { const m = semMarcas(x); return m.length <= 18 ? m.length : Math.min(24, Math.max(...m.split(/\s+/).map((w) => w.length))); })));
    const sobra = LARGURA - minimos.reduce((s, x) => s + x, 0), faltas = pesos.map((x, k) => Math.max(0, 200 + 120 * x - minimos[k]!)), falta = faltas.reduce((s, x) => s + x, 0);
    const larguras = sobra < 0 ? pesos.map((x) => Math.round((x / soma) * LARGURA)) : minimos.map((x, k) => Math.round(x + sobra * (falta ? faltas[k]! / falta : pesos[k]! / soma)));
    const numero = t.cabeca.map((_, k) => t.linhas.length > 0 && t.linhas.every((l) => /^(?:R\$\s?)?-?[\d.,]+\s?%?$|^$|^-$/.test(semMarcas(l[k]!).trim())));
    const celula = (ts: Trecho[], k: number, cabeca: boolean): string => `<w:tc><w:tcPr><w:tcW w:w="${larguras[k]}" w:type="dxa"/>${cabeca ? `<w:shd w:val="clear" w:color="auto" w:fill="${COR.fundo}"/>` : ''}</w:tcPr>${p(corrido(ts, cabeca), `<w:spacing w:before="40" w:after="40" w:line="240" w:lineRule="auto"/>${numero[k] ? '<w:jc w:val="right"/>' : ''}`)}</w:tc>`;
    const linha = (l: Trecho[][], cabeca = false): string => `<w:tr><w:trPr><w:cantSplit/>${cabeca ? '<w:tblHeader/>' : ''}</w:trPr>${l.map((c, k) => celula(c, k, cabeca)).join('')}</w:tr>`;
    const borda = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="${COR.borda}"/>`).join('');
    return `<w:tbl><w:tblPr><w:tblW w:w="${LARGURA}" w:type="dxa"/><w:tblBorders>${borda}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${larguras.slice(0, cols).map((l) => `<w:gridCol w:w="${l}"/>`).join('')}</w:tblGrid>${linha(t.cabeca, !t.semNomes)}${t.linhas.map((l) => linha(l)).join('')}</w:tbl>${p('', '<w:spacing w:after="60"/>')}`;
  };
  return ps.map((x): string => {
    switch (x.tipo) {
      case 'titulo': return com(`Heading${x.nivel}`, x.trechos);
      case 'paragrafo': return p(corrido(x.trechos));
      case 'citacao': return com('Quote', x.trechos);
      case 'codigo': return x.texto.split('\n').map((l) => com('Codigo', [{ tipo: 'texto', texto: l }])).join('') + p('', '<w:spacing w:after="60"/>');
      case 'linha': return p('', `<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="${COR.borda}"/></w:pBdr>`);
      case 'lista': return lista(x.itens);
      case 'tabela': return tabela(x);
    }
  }).join('');
}

export function fazerWord(texto: string | Parte[], nome: string, quando = new Date(), comprimir?: (b: Uint8Array) => Uint8Array): Uint8Array {
  const fora: string[] = [];
  const numeradas: number[] = [];
  const ligar = (e: string): string => { let k = fora.indexOf(e); if (k < 0) k = fora.push(e) - 1; return `rId${k + 4}`; };
  const corpo = corpoDoWord(typeof texto === 'string' ? partes(texto) : texto, { ligar, numerar: (de) => numeradas.push(de) + 1, estilo: (id) => id });
  const base = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  return fazerZip([
    ['[Content_Types].xml', TIPOS([['word/document.xml', 'officedocument.wordprocessingml.document.main'], ['word/styles.xml', 'officedocument.wordprocessingml.styles'], ['word/numbering.xml', 'officedocument.wordprocessingml.numbering'], ['word/footer1.xml', 'officedocument.wordprocessingml.footer'], ['docProps/core.xml', 'package.core-properties']])],
    ['_rels/.rels', RAIZ('word/document.xml')],
    ['docProps/core.xml', FICHA(nome, quando)],
    ['word/_rels/document.xml.rels', LIGACOES([{ tipo: 'styles', alvo: 'styles.xml' }, { tipo: 'numbering', alvo: 'numbering.xml' }, { tipo: 'footer', alvo: 'footer1.xml' }, ...fora.map((alvo) => ({ tipo: `${base}/hyperlink`, alvo, fora: true }))])],
    ['word/styles.xml', ESTILOS],
    ['word/numbering.xml', numeracao(numeradas)],
    ['word/footer1.xml', `${CABECA}<w:ftr ${W}><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:color w:val="6B7280"/><w:sz w:val="18"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:color w:val="6B7280"/><w:sz w:val="18"/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:rPr><w:color w:val="6B7280"/><w:sz w:val="18"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`],
    ['word/document.xml', `${CABECA}<w:document ${W}><w:body>${corpo}<w:sectPr><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`],
  ], comprimir);
}
