import { deflateRawSync, deflateSync, inflateRawSync } from 'node:zlib';
import { PDFDocument } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { fazContas } from '../nucleo/documentos/contas';
import { ErroDeDocumento, PdfSoDeFotos } from '../nucleo/documentos/erro';
import { fazerExcel, lerCelula, lerFormula } from '../nucleo/documentos/excel';
import { inflar } from '../nucleo/documentos/inflar';
import { lerDocumento, semMarkdown } from '../nucleo/documentos/ler';
import { empurrar, mudarDocumento, type Modo } from '../nucleo/documentos/mudar';
import { fazerPagina } from '../nucleo/documentos/pagina';
import { fazerSlides } from '../nucleo/documentos/slides';
import { fazerWord } from '../nucleo/documentos/word';
import { andarNoXml, atributo } from '../nucleo/documentos/xml';
import { abrirPeca, fazerZip, leitorDePecas, pecas } from '../nucleo/documentos/zip';
import { comprimir, descomprimir, fazerDocumento } from '../servidor/documentos';

const QUANDO = new Date('2027-01-05T12:00:00Z');
const word = (t: string) => fazerWord(t, 'Teste', QUANDO, comprimir);
const excel = (t: string) => fazerExcel(t, 'Teste', QUANDO, comprimir);
const slides = (t: string) => fazerSlides(t, 'Teste', QUANDO, comprimir);
const mudar = (b: Uint8Array, tipo: string, modo: Modo, trecho: string, novo: string) => { const r = mudarDocumento(b, tipo, { modo, trecho, novo }, descomprimir, comprimir); return { ...r, texto: lerDocumento(r.dados, tipo) }; };
const peca = (b: Uint8Array, nome: string) => leitorDePecas(b).ler(nome);
/** Toda etiqueta que abre fecha, na ordem: é o que o Word e o Excel cobram antes de tudo. */
const bemFormado = (b: Uint8Array): void => {
  for (const nome of leitorDePecas(b).nomes.filter((n) => /\.(?:xml|rels)$/.test(n))) {
    const pilha: string[] = [];
    andarNoXml(peca(b, nome), { abre: (n) => { if (!n.startsWith('?')) pilha.push(n); }, fecha: (n) => { if (!n.startsWith('?')) expect(pilha.pop(), nome).toBe(n); } });
    expect(pilha, nome).toEqual([]);
  }
};

const TEXTO = '# Proposta\n\nOlá, **Marina**! Veja [o site](https://exemplo.com) & confira.\n\n## Itens\n\n1. Desenho\n2. Programação\n\n- um\n  - dentro\n- [x] pronto\n\n| Item | Valor |\n| --- | --- |\n| Tela | R$ 1.500,00 |\n| A \\| B | 3 |\n\n> Validade\n\n```\nx < 1 && y\n```';
const GASTOS = '# Gastos\n| Item | Valor | Data | Taxa |\n|--|--|--|--|\n| Luz | R$ 120,50 | 01/12/2026 | =B2*0,1 |\n| Água | R$ 80,00 | 02/12/2026 | =B3*0,1 |\n| Total | =SOMA(B2:B3) | | |\n\n# Resumo\n| Mês | Tudo |\n|--|--|\n| Dezembro | =Gastos!B4 |';

describe('zip e descompactar', () => {
  it.each([0, 1, 6, 9])('nível %i', (level) => {
    const dados = new Uint8Array(Buffer.from('Olá, mundo! '.repeat(3000) + Array.from({ length: 4000 }, (_, i) => String.fromCharCode((i * 7919) % 251)).join('')));
    expect(inflar(new Uint8Array(deflateRawSync(dados, { level })), 1e7)).toEqual({ dados, inteiro: true });
    expect(inflar(new Uint8Array(deflateSync(dados, { level })), 1e7, true).dados).toEqual(dados);
  });
  it('bomba e arquivo cortado param, com o que deu', () => {
    const bomba = new Uint8Array(deflateRawSync(Buffer.alloc(50_000_000)));
    const t0 = Date.now();
    for (const f of [inflar, descomprimir]) { const r = f(bomba, 1_000_000); expect(r.inteiro).toBe(false); expect(r.dados.length).toBeLessThanOrEqual(1_000_000); }
    expect(Date.now() - t0).toBeLessThan(1500);
    const meio = inflar(new Uint8Array(deflateRawSync(Buffer.from('abc'.repeat(9000) + 'fim'))).slice(0, 12), 1e6);
    expect(meio.inteiro).toBe(false);
  });
  it('o que não foi mudado sai igual, byte por byte', () => {
    const b = fazerZip([['a.txt', 'olá'], ['b/c.bin', new Uint8Array([0, 1, 255])]], comprimir);
    const p = pecas(b);
    expect(p.map((x) => x.nome)).toEqual(['a.txt', 'b/c.bin']);
    const outro = fazerZip([p[1]!, ['a.txt', 'novo']], comprimir);
    expect(abrirPeca(pecas(outro)[0]!)).toEqual(new Uint8Array([0, 1, 255]));
    expect(leitorDePecas(outro).ler('a.txt')).toBe('novo');
  });
});

describe('Word', () => {
  it('vai e volta', () => {
    const b = word(TEXTO);
    bemFormado(b);
    const t = lerDocumento(b, '.docx');
    for (const x of ['# Proposta', 'Olá, Marina!', '## Itens', '1. Desenho', '2. Programação', '- um', '| Tela | R$ 1.500,00 |', 'A \\| B', 'x < 1 && y']) expect(t).toContain(x);
    expect(peca(b, 'word/_rels/document.xml.rels')).toContain('https://exemplo.com');
    expect(semMarkdown(t)).not.toMatch(/[*#]|---/);
  });
  it('a coluna curta da tabela cabe em uma linha, e a soma é a folha', () => {
    const larguras = (t: string): number[] => [...peca(word(t), 'word/document.xml').matchAll(/<w:gridCol w:w="(\d+)"/g)].map((m) => Number(m[1]));
    const [item, dia, valor] = larguras(`| Item | Vencimento | Valor |\n|---|---|---|\n| ${'Condomínio com a taxa extra da reforma do telhado '.repeat(2)} | dia 5 | R$ 2.450,00 |`) as [number, number, number];
    expect([dia >= 1400, valor >= 1500, item > dia + valor]).toEqual([true, true, true]);
    const folha = item + dia + valor;
    for (const t of ['| A | B |\n|---|---|\n| 1 | 2 |', `|${' coluna comprida |'.repeat(12)}\n|${'---|'.repeat(12)}\n|${' x |'.repeat(12)}`]) expect(Math.abs(larguras(t).reduce((s, x) => s + x, 0) - folha)).toBeLessThan(15);
  });
  it('troca um trecho partido em vários estilos', () => {
    const b = word('O valor é **R$ 1.200,00** por mês.\n\nPago no dia 10.\n\nAviso no dia 10.');
    expect(mudar(b, '.docx', 'trocar', 'é R$ 1.200,00 por', 'virou R$ 900,00 por').texto).toContain('virou R$ 900,00 por mês');
    expect(mudar(b, '.docx', 'trocar', 'valor é **R$ 1.200,00**', 'valor é **R$ 5**').texto).toContain('valor é R$ 5 por mês');
    expect(() => mudar(b, '.docx', 'trocar', 'dia 10', 'x')).toThrow('aparece 2 vezes');
    const todas = mudar(b, '.docx', 'trocar_todos', 'dia 10', 'dia <5> & "já"');
    bemFormado(todas.dados);
    expect(todas.conta).toBe('Troquei em 2 lugares.');
    expect(todas.texto.match(/dia <5> & "já"/g)).toHaveLength(2);
    expect(() => mudar(b, '.docx', 'trocar', 'não tem', 'x')).toThrow('Não achei');
  });
  it('acrescenta no fim, antes dos ajustes da página, com os estilos do arquivo', () => {
    const r = mudar(word('# Um'), '.docx', 'acrescentar', '', '## Dois\n\n- a\n\n1. b\n\n[c](https://c.com)');
    bemFormado(r.dados);
    const x = peca(r.dados, 'word/document.xml');
    expect(x.lastIndexOf('</w:p>')).toBeLessThan(x.lastIndexOf('<w:sectPr'));
    expect(r.texto).toMatch(/# Um\s+## Dois/);
    expect(peca(r.dados, 'word/_rels/document.xml.rels')).toContain('https://c.com');
  });
});

describe('Excel', () => {
  it('lê cada valor do jeito brasileiro', () => {
    expect(lerCelula('R$ 1.234,56')).toEqual({ tipo: 'numero', valor: 1234.56, formato: 'reais' });
    expect(lerCelula('12,5%')).toMatchObject({ tipo: 'numero', valor: 0.125 });
    expect(lerCelula('05/01/2027')).toMatchObject({ tipo: 'numero', valor: 46392, formato: 'data' });
    for (const t of ['00123', '123.456.789-09', '(11) 99999-0000', '31/02/2027', '1-2']) expect(lerCelula(t).tipo, t).toBe('texto');
  });
  it('a conta em português vira a do arquivo, e o que fala com a internet não entra', () => {
    expect(lerFormula('=SOMA(B2;B3)')).toBe('SUM(B2,B3)');
    expect(lerFormula('=SE(A1>1,5;"sim; ok";"não")')).toBe('IF(A1>1.5,"sim; ok","não")');
    for (const [f, certo] of [['=B2*0,1', 'B2*0.1'], ['=SOMA(B2:B9)*1,5', 'SUM(B2:B9)*1.5'], ['=(1+0,1)*B2', '(1+0.1)*B2'], ['=SE(A1>10,"a","b")', 'IF(A1>10,"a","b")'], ['=ARRED(B2,1)', 'ROUND(B2,1)'], ['=ARRED(B2*0,15,2)', 'ROUND(B2*0.15,2)']] as const) expect(lerFormula(f), f).toBe(certo);
    for (const f of ['=B2,C2', '=WEBSERVICE("x")', '=HYPERLINK("http://a.com")', "=cmd|'/c calc'!A0", '=[outro.xlsx]A!A1']) expect(lerFormula(f), f).toBeNull();
  });
  it('faz as contas para a prévia mostrar', () => {
    const c: Record<string, number | string> = { A1: 2, B1: 3, C1: 'x' };
    const f: Record<string, string> = { A2: 'SUM(A1:B1)*2', B2: 'IF(A2>9,"alto","baixo")', C2: 'A9/0', D2: 'D2+1' };
    const conta = fazContas((_, k, l) => { const r = 'ABCD'[k]! + l; return r in f ? { formula: f[r]! } : { valor: c[r] ?? null }; });
    expect([conta('P', 0, 2), conta('P', 1, 2)]).toEqual([10, 'alto']);
    expect([conta('P', 2, 2), conta('P', 3, 2)]).toEqual([undefined, undefined]);
  });
  it('abas, contas e resultado gravado', () => {
    const b = excel(GASTOS);
    bemFormado(b);
    expect(lerDocumento(b, '.xlsx')).toContain('| 4 | Total | 200,5 (=SUM(B2:B3))');
    expect(peca(b, 'xl/worksheets/sheet2.xml')).toContain('<v>200.5</v>');
  });
  it('muda uma célula, e todas as contas acompanham', () => {
    const r = mudar(excel(GASTOS), '.xlsx', 'trocar', 'Gastos!B3', 'R$ 100,00');
    bemFormado(r.dados);
    expect(r.conta).toBe('B3 era 80 e agora é R$ 100,00.');
    expect(r.texto).toContain('| 2 | Dezembro | 220,5 (=Gastos!B4) |');
    expect(mudar(excel(GASTOS), '.xlsx', 'trocar', 'Luz', 'Energia').texto).toContain('| 2 | Energia |');
    expect(() => mudar(excel(GASTOS), '.xlsx', 'trocar', 'Nada!A1', '1')).toThrow('As abas são: Gastos, Resumo');
    expect(mudar(excel(GASTOS), '.xlsx', 'trocar', 'F9', '10/02/2027').texto).toContain('10/02/2027');
  });
  it('linhas novas entram antes do total, e a soma pega as novas', () => {
    const r = mudar(excel(GASTOS), '.xlsx', 'acrescentar', '', '| Item | Valor | Data |\n| Gás | R$ 99,50 | 03/12/2026 |\n| IPTU | R$ 200,00 | 04/12/2026 |');
    bemFormado(r.dados);
    expect(r.conta).toBe('Entraram 2 linhas, da 4 à 5 da aba Gastos.');
    for (const x of ['| 4 | Gás | 99,5 | 03/12/2026 | 9,95 (=B4*0.1) |', '| 6 | Total | 500 (=SUM(B2:B5))', '| 2 | Dezembro | 500 (=Gastos!B6) |']) expect(r.texto).toContain(x);
    expect(peca(r.dados, 'xl/workbook.xml')).toContain('fullCalcOnLoad="1"');
  });
  it('empurra só o que aponta para baixo, na aba certa e fora das aspas', () => {
    expect(empurrar('SUM(B2:B4)+B5+$C$9+Outra!B7+LOG10(B2)&"B9"', 5, 2, 'Gastos', 'Gastos')).toBe('SUM(B2:B6)+B7+$C$11+Outra!B7+LOG10(B2)&"B9"');
    expect(empurrar("SUM('Gastos'!B2:B4)+B9", 5, 2, 'Gastos', 'Resumo')).toBe("SUM('Gastos'!B2:B6)+B9");
  });
});

describe('PowerPoint', () => {
  const TRES = '# Aula 1\nJaneiro\n\n# O que muda\n- um\n- dois\n\nNotas: contar o caso\n\n# Preços\n| Plano | Mês |\n|--|--|\n| Básico | R$ 30 |';
  it('vai, volta, troca e acrescenta', () => {
    const b = slides(TRES);
    bemFormado(b);
    expect(leitorDePecas(b).nomes.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toHaveLength(3);
    const t = lerDocumento(b, '.pptx');
    for (const x of ['O que muda', '- dois', 'contar o caso', '| Básico | R$ 30 |']) expect(t).toContain(x);
    expect(mudar(b, '.pptx', 'trocar', 'O que muda', 'Novidades').texto).toContain('Novidades');
    const r = mudar(b, '.pptx', 'acrescentar', '', '# Fim\n- [site](https://a.com)');
    bemFormado(r.dados);
    expect(r.texto).toMatch(/Básico[\s\S]+Fim/);
    expect(peca(r.dados, '[Content_Types].xml')).toContain('/ppt/slides/slide4.xml');
  });
});

describe('formulário em PDF', () => {
  it.each([true, false])('o que foi preenchido entra na linha e na coluna dele (objetos juntos: %s)', async (useObjectStreams) => {
    const d = await PDFDocument.create(), p = d.addPage([595, 842]), f = d.getForm();
    for (const [t, x, y] of [['Férias', 60, 780], ['Nome:', 60, 740], ['Matrícula:', 330, 740], ['Setor:', 60, 710], ['Motivo:', 60, 680], ['Abono', 80, 620], ['Adiantar', 80, 600], ['Turno:', 60, 570], ['manhã', 140, 570], ['noite', 240, 570]] as const) p.drawText(t, { x, y, size: 11 });
    const campo = (nome: string, valor: string, x: number, y: number, height = 18) => { const c = f.createTextField(nome); if (height > 18) c.enableMultiline(); c.setText(valor); c.addToPage(p, { x, y: y - 5, width: 150, height }); return c; }, caixa = (nome: string, y: number) => { const c = f.createCheckBox(nome); c.addToPage(p, { x: 60, y, width: 12, height: 12 }); return c; };
    campo('a', 'Conceição (interina)', 110, 740); campo('b', '00123', 400, 740); campo('m', 'Viagem\nem família', 110, 660, 40); campo('vazio', '', 400, 700); campo('longe', 'Visto do chefe', 300, 400);
    campo('pin', '4321', 60, 340).enablePassword(); campo('oculto', 'segredo', 60, 300).acroField.getWidgets()[0]!.setFlags(2);
    const s = f.createDropdown('s'), r = f.createRadioGroup('r'); s.addOptions(['Produção', 'Vendas']); s.select('Produção'); s.addToPage(p, { x: 110, y: 705, width: 200, height: 18 });
    caixa('sim', 618).check(); caixa('nao', 598);
    for (const [o, x] of [['manha', 120], ['noite', 220]] as const) r.addOptionToPage(o, p, { x, y: 568, width: 12, height: 12 }); r.select('noite');
    f.createButton('ok').addToPage('Enviar', p, { x: 60, y: 200, width: 80, height: 20 });
    expect(lerDocumento(await d.save({ useObjectStreams }), '.pdf')).toBe('Férias\nNome:\tConceição (interina)\tMatrícula: 00123\nSetor: Produção\nMotivo: Viagem / em família\n[x] Abono\n[ ] Adiantar\nTurno:\t[ ] manhã\t[x] noite\nVisto do chefe');
  });
});

describe('formulário digitalizado', () => {
  it('a folha que é só foto continua sendo foto, mesmo preenchida por cima: o valor sem o nome do campo enganaria', async () => {
    const d = await PDFDocument.create(), p = d.addPage([595, 842]), c = d.getForm().createTextField('a');
    p.drawRectangle({ x: 20, y: 20, width: 500, height: 700 }); c.setText('Maria'); c.addToPage(p, { x: 60, y: 600, width: 150, height: 18 });
    const b = await d.save();
    expect(() => lerDocumento(b, '.pdf')).toThrow(PdfSoDeFotos);
  });
});

describe('PDF e o que não dá para ler', () => {
  it('a página do PDF não roda código nem busca nada', () => {
    const h = fazerPagina('# Oi <script>alert(1)</script>\n\n![x](https://mal.com/a.png)\n\n[a](javascript:alert(1))', 'T"><script>');
    expect(h).toContain("default-src 'none'");
    expect(h).not.toMatch(/<script|<img|href="javascript/i);
  });
  it('sem o aplicativo, diz que não dá', async () => {
    await expect(fazerDocumento('.pdf', 'a', 'x')).rejects.toThrow(ErroDeDocumento);
    await expect(fazerDocumento('.pdf', 'a', 'x', () => Promise.resolve(null))).rejects.toThrow('Não consegui montar o PDF');
    expect(await fazerDocumento('.pdf', 'a', 'oi', (h) => Promise.resolve(new Uint8Array(Buffer.from(h))))).toHaveProperty('length');
  });
  it('linhas, colunas e páginas de um PDF ficam no lugar', () => {
    const obj = (n: number, d: string, s?: string) => `${n} 0 obj<<${d}>>${s === undefined ? '' : `stream\n${s}\nendstream`}endobj\n`;
    const b = Buffer.from(`%PDF-1.4\n${obj(5, '/Type/Page/Parent 1 0 R/Contents 6 0 R')}${obj(6, '', 'BT /F 10 Tf 50 700 Td (Segunda) Tj ET')}${obj(3, '/Type/Page/Parent 1 0 R/Contents 4 0 R')}${obj(4, '', 'BT /F 10 Tf 50 700 Td (Item) Tj ET BT /F 10 Tf 300 700 Td (Valor) Tj ET BT /F 10 Tf 50 680 Td (Luz) Tj 0 -14 Td (Agua) Tj ET')}${obj(1, '/Type/Pages/Kids[3 0 R 5 0 R]/Count 2')}`, 'latin1');
    expect(lerDocumento(new Uint8Array(b), '.pdf')).toBe('Item\tValor\nLuz\nAgua\n\nSegunda');
  });
  it('conta o motivo quando não lê', () => {
    const ler = (t: string | Uint8Array, tipo: string) => () => lerDocumento(typeof t === 'string' ? new Uint8Array(Buffer.from(t, 'latin1')) : t, tipo);
    expect(ler('\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1', '.docx')).toThrow('protegido por senha');
    expect(ler('%PDF-1.4 1 0 obj <</Encrypt 2 0 R>> endobj', '.pdf')).toThrow('protegido por senha');
    expect(ler('%PDF-1.4 1 0 obj <</Type/Page>> endobj', '.pdf')).toThrow('digitalizado');
    expect(ler('PK', '.xlsx')).toThrow('vazio ou quebrado');
    expect(() => mudar(new Uint8Array([1, 2]), '.docx', 'trocar', 'a', 'b')).toThrow(ErroDeDocumento);
    expect(() => mudar(new Uint8Array(), '.pdf', 'trocar', 'a', 'b')).toThrow('PDF não dá para mudar');
  });
  it('arquivo feito para travar não trava', () => {
    const xml = `<w:document><w:body>${'<w:p '.repeat(300_000)}${'<w:tbl><w:tr><w:tc>'.repeat(50_000)}`;
    const b = fazerZip([['[Content_Types].xml', '<Types/>'], ['word/document.xml', xml], ['xl/workbook.xml', '<sheet '.repeat(300_000)]], comprimir);
    const t0 = Date.now();
    for (const t of ['.docx', '.xlsx', '.pptx']) { try { lerDocumento(b, t); } catch (e) { expect(e).toBeInstanceOf(ErroDeDocumento); } }
    try { mudar(b, '.docx', 'trocar', 'a', 'b'); } catch (e) { expect(e).toBeInstanceOf(ErroDeDocumento); }
    expect(Date.now() - t0).toBeLessThan(4000);
    expect(inflateRawSync(comprimir(new Uint8Array([1])))[0]).toBe(1);
    expect(atributo(' a="1"', 'a')).toBe('1');
  });
});
