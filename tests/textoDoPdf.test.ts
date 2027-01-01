import { describe, expect, it } from 'vitest';
import { partes, type Parte } from '../nucleo/marcas';
import { descomprimir, fazerDasPartes } from '../servidor/documentos';
import { leitorDePecas } from '../nucleo/documentos/zip';
import { conferirTexto, emMarkdown, emTextoPuro, endireitar, montarTexto, temAlgo, temTexto, vazioNoMeio, type LetrasDoPdf, type PaginaDeTexto, type PedacoDeTexto } from '../nucleo/textoDoPdf';

type Estilo = { a?: number; n?: true; i?: true };
/** Cada letra tem metade da altura, como em uma fonte comum. */
const p = (x: number, y: number, t: string, { a = 11, ...e }: Estilo = {}): PedacoDeTexto => ({ t, x, y, a, l: t.length * a * 0.5, ...e });
const folha = (...pedacos: PedacoDeTexto[]): PaginaDeTexto => ({ largura: 595, altura: 842, pedacos });
const md = (...paginas: Array<PaginaDeTexto | Parte[]>): string => emMarkdown(montarTexto(paginas).partes).trim();
/** Linhas de texto corrido, uma embaixo da outra. */
const corrido = (x: number, y: number, linhas: string[], e: Estilo = {}): PedacoDeTexto[] => linhas.map((t, k) => p(x, y + k * (e.a ?? 11) * 1.3, t, e));

describe('o texto de um PDF na ordem de leitura', () => {
  it('título, parágrafo com palavra partida, negrito e lista', () => {
    expect(md(folha(
      p(60, 80, 'Contrato de locação', { a: 18, n: true }),
      ...corrido(60, 120, ['O locador entrega ao locatário o imóvel da rua das Flores, com as chaves e em condi-', 'ções de uso, e o aluguel vence todo dia 5 de cada mês, sem falta e sem outro aviso por', 'escrito.']),
      p(60, 180, 'Prazo:', { n: true }), p(60 + 7 * 5.5, 180, 'de doze meses.'),
      p(70, 210, '•'), p(84, 210, 'luz e água'), p(70, 226, '•'), p(84, 226, 'condomínio'),
    ))).toBe('# Contrato de locação\n\nO locador entrega ao locatário o imóvel da rua das Flores, com as chaves e em condições de uso, e o aluguel vence todo dia 5 de cada mês, sem falta e sem outro aviso por escrito.\n\n**Prazo:** de doze meses.\n\n- luz e água\n- condomínio');
  });

  it('tabela, com célula vazia e valor encostado na direita', () => {
    const valor = (y: number, t: string): PedacoDeTexto => p(500 - t.length * 5.5, y, t), linhas = [['02/12', 'Mercado', '-187,40'], ['05/12', '', '4.200,00'], ['08/12', 'Tarifa', '-12,90']] as const;
    expect(md(folha(p(60, 100, 'Data', { n: true }), p(160, 100, 'Histórico', { n: true }), p(500 - 27.5, 100, 'Valor', { n: true }), ...linhas.flatMap(([d, h, v], k) => [p(60, 118 + k * 18, d), ...(h ? [p(160, 118 + k * 18, h)] : []), valor(118 + k * 18, v)]))))
      .toBe('| Data | Histórico | Valor |\n| --- | --- | --- |\n| 02/12 | Mercado | -187,40 |\n| 05/12 |  | 4.200,00 |\n| 08/12 | Tarifa | -12,90 |');
  });

  it('duas colunas de um artigo: a da esquerda inteira, depois a da direita', () => {
    const esquerda = ['O café moído na hora guarda mais', 'aroma do que o café comprado já', 'em pó, porque o ar leva embora', 'boa parte do cheiro dos grãos em', 'poucas horas depois da moagem,', 'mesmo com o pacote bem fechado.'];
    const direita = ['A moagem fina pede menos tempo', 'de água, e a grossa pede bem mais', 'para soltar o mesmo sabor. Quem', 'erra nisso sente o café amargo ou', 'aguado, e culpa o grão, que nessa', 'história não teve culpa nenhuma.'];
    expect(md(folha(...esquerda.map((t, k) => p(60, 100 + k * 14.3, t)), ...direita.map((t, k) => p(320, 100 + k * 14.3, t))))).toBe(`${esquerda.join(' ')}\n\n${direita.join(' ')}`);
  });

  it('o que se repete em cima e embaixo sai, e o nome volta para quem quiser conferir', () => {
    const pagina = (n: number, t: string): PaginaDeTexto => folha(p(60, 40, 'Padaria do Zé, manual', { a: 9 }), ...corrido(60, 120, [`${t} começa aqui e tem uma linha inteira de texto para valer`, 'como um parágrafo de verdade, desses que enchem a folha.']), p(290, 810, String(n), { a: 9 }));
    const r = montarTexto([pagina(1, 'O forno'), pagina(2, 'A massa'), pagina(3, 'O balcão')]), t = emMarkdown(r.partes);
    expect(r.repetidos).toEqual(['Padaria do Zé, manual']);
    expect([t.includes('Padaria'), /^\d$/m.test(t), ['O forno', 'A massa', 'O balcão'].every((x) => t.includes(x))]).toEqual([false, false, true]);
  });

  it('a página que a IA leu entra no lugar dela', () => {
    const texto = (t: string) => folha(p(60, 120, t));
    expect(md(texto('Antes.'), partes('# RECIBO\n\n| Item | Valor |\n|---|---|\n| Entrada | 10 |'), texto('Depois.'))).toBe('Antes.\n\n# RECIBO\n\n| Item | Valor |\n| --- | --- |\n| Entrada | 10 |\n\nDepois.');
    expect(md(texto('Só isso.'), [])).toBe('Só isso.');
    expect(montarTexto([folha(), []]).partes).toEqual([]);
  });

  it('sinal do original continua sendo letra', () => {
    const ps = montarTexto([folha(p(60, 120, '# 2 * 3 e a|b, meu_arquivo_novo'), p(60, 300, '1) _nota_ *x* <b>'), p(60, 500, '_______________'))]).partes;
    expect(emTextoPuro(ps).trim()).toBe('# 2 * 3 e a|b, meu_arquivo_novo\n\n1) _nota_ *x* <b>\n\n____________________');
    expect(emMarkdown(ps).trim()).toBe('\\# 2 * 3 e a|b, meu_arquivo_novo\n\n1\\) \\_nota_ \\*x* \\<b>\n\n\\____________________');
  });

  it('fórmula escrita em um PDF vira só texto na planilha', () => {
    const t = (texto: string) => [{ tipo: 'texto' as const, texto }], ps: Parte[] = [{ tipo: 'titulo', nivel: 1, trechos: t('Gastos *2026*') }, { tipo: 'tabela', cabeca: [t('Item'), t('Valor')], linhas: [[t('_luz_'), t('=HYPERLINK("http://x.com","10")')], [t('=A1+1'), t('1.250,90')]] }, { tipo: 'paragrafo', trechos: t('Fim') }];
    const z = leitorDePecas(fazerDasPartes('.xlsx', 'x', ps), descomprimir), folhas = z.nomes.filter((n) => /sheet\d|workbook\.xml$/.test(n)).map((n) => z.ler(n)).join('');
    expect(folhas).not.toContain('<f>');
    for (const x of ['_luz_', '=A1+1', '=HYPERLINK(', '<v>1250.9</v>', 'Gastos']) expect(folhas).toContain(x);
    expect(folhas).not.toContain('Fim');
  });
});

describe('a folha como ela é', () => {
  /** O texto corre para `graus`, a partir de um ponto da folha. */
  const l = (t: string, graus: number, x: number, y: number, a = 10): LetrasDoPdf => { const r = (graus * Math.PI) / 180, c = Math.cos(r) * a, s = Math.sin(r) * a; return { t, m: [c, s, s, -c, x, y], l: t.length * a * 0.5 }; };
  it.each([[0, 50, 60, 50, 90, 200, 300], [90, 140, 50, 110, 50, 200, 300], [180, 150, 240, 150, 210, 200, 300], [-90, 60, 250, 90, 250, 200, 300]])('texto a %i graus volta a ficar em pé', (graus, x1, y1, x2, y2, larga, alta) => {
    const r = endireitar([l('primeira', graus, x1, y1), l('segunda', graus, x2, y2)], larga, alta), [um, dois] = r.pedacos;
    expect([r.largura, r.altura]).toEqual(graus % 180 ? [alta, larga] : [larga, alta]);
    expect([um!.x, um!.y, um!.a].map(Math.round)).toEqual([50, 60, 10]);
    expect([dois!.x, dois!.y].map(Math.round)).toEqual([50, 90]);
  });
  it('a marca d\'água atravessada e o carimbo em pé na beirada ficam de fora', () => {
    const r = endireitar([l('Texto da página, que é comprido', 0, 50, 60), l('e continua', 0, 50, 80), l('RASCUNHO', 45, 40, 200, 40), l('Assinado por Fulano em 01/12', -90, 590, 300, 7)], 600, 800);
    expect(r.pedacos.map((x) => x.t)).toEqual(['Texto da página, que é comprido', 'e continua']);
  });

  it('só o carimbo de quem digitalizou não conta como texto', () => {
    const carimbo = p(450, 830, 'Digitalizado com CamScanner', { a: 8 });
    expect([vazioNoMeio(folha(carimbo)), vazioNoMeio(folha(p(60, 300, 'Anexo I', { a: 30 }))), vazioNoMeio(folha(carimbo, p(60, 300, 'Um parágrafo de verdade')))]).toEqual([true, true, false]);
    expect([temTexto(folha(carimbo)), temTexto({ ...folha(carimbo), foto: true }), temTexto(folha()), temTexto(folha(p(60, 90, '\uE001\uE002\uE003 ok')))]).toEqual([true, false, true, false]);
    expect([temAlgo(folha(carimbo)), temAlgo(folha(p(60, 300, 'palavra '.repeat(12))))]).toEqual([false, true]);
  });

  it('confere o que a página mandou', () => {
    expect([conferirTexto('x', 3), conferirTexto([{}, {}], 1)]).toEqual([null, null]);
    expect(conferirTexto([{ largura: 'x', altura: 1e9, foto: 'sim', pedacos: [{ t: 'a\u202eb\u0000c', x: 1, y: Number.NaN, l: -5, a: 10, n: 'sim' }, { t: 5 }, { t: ' ', a: 9 }, { t: 'sem altura' }, null] }, null, { foto: true }], 3)).toEqual([
      { largura: 595, altura: 842, pedacos: [{ t: 'abc', x: 1, y: 0, l: 0, a: 10 }] }, { largura: 595, altura: 842, pedacos: [] }, { largura: 595, altura: 842, pedacos: [], foto: true }]);
  });
});
