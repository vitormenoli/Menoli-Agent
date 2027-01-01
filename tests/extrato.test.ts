import { realpathSync } from 'node:fs';
import { mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cadernosDoDisco, falarCaderno, grupoDe, interpretarCaderno, trechoDito, type Caderno } from '../nucleo/cadernos';
import { Deposito } from '../nucleo/deposito';
import { fazerExcel } from '../nucleo/documentos/excel';
import { contarExtrato, DA_FATURA, DA_JANELA, diaDoExtrato, emTexto, ExtratoNaMao, juntarExtrato, lerExtrato, limparDescricao, numeroDoExtrato, tirarExtrato, ultimoExtrato, type Extrato } from '../nucleo/extrato';
import { ferramentasDePaineis } from '../nucleo/ferramentas/paineis';
import type { Contexto, Resultado } from '../nucleo/ferramentas/registro';
import { contarPainel, montarCaderno } from '../nucleo/paineis';
import { LeitorDeExtrato } from '../servidor/extrato';
import { Lugares } from '../servidor/lugares';

const AGORA = new Date(2027, 0, 1, 10, 0);
const bytes = (t: string): Uint8Array => new TextEncoder().encode(t);
const latim = (t: string): Uint8Array => Uint8Array.from(t, (c) => c.charCodeAt(0));
const ler = (nome: string, t: string): Extrato => lerExtrato(nome, bytes(t), AGORA);

const OFX = (linhas: string[], cartao = false): string => `OFXHEADER:100\nDATA:OFXSGML\nCHARSET:1252\n\n<OFX><SIGNONMSGSRSV1><SONRS><FI><ORG>NU PAGAMENTOS S.A.<FID>260</FI></SONRS></SIGNONMSGSRSV1>\n${cartao ? '<CREDITCARDMSGSRSV1><CCSTMTRS>' : '<BANKMSGSRSV1><STMTRS><BANKACCTFROM><BANKID>0260<ACCTID>123</BANKACCTFROM>'}<BANKTRANLIST>\n${linhas.join('\n')}\n</BANKTRANLIST>`;
const MOV = (dia: string, valor: string, memo: string, tipo = Number(valor) < 0 ? 'DEBIT' : 'CREDIT'): string => `<STMTTRN>\n<TRNTYPE>${tipo}\n<DTPOSTED>${dia}000000[-3:BRT]\n<TRNAMT>${valor}\n<FITID>${dia}${valor}\n<MEMO>${memo}\n</STMTTRN>`;
const CONTA = OFX([
  MOV('20261205', '5000.00', 'Transferência recebida pelo Pix - EMPRESA BOA LTDA - 12.345.678/0001-90 - BANCO X Agência: 1 Conta: 22-3'),
  MOV('20261206', '-120.50', 'Compra no débito - SUPERMERCADO CENTRAL'),
  MOV('20261206', '-30.00', 'Compra no débito - IFD*PIZZARIA DO ZE'),
  MOV('20261207', '-30.00', 'Compra no débito - IFD*PIZZARIA DO ZE'),
  MOV('20261208', '-200.00', 'Transferência enviada pelo Pix - ANA LIMA SOUZA - •••.123.456-•• - ITAÚ UNIBANCO S.A. (0341) Agência: 8 Conta: 99-1'),
  MOV('20261210', '-1000.00', 'Aplicação RDB'), MOV('20261212', '500.00', 'Resgate RDB'),
  MOV('20261215', '-150.00', 'Pagamento de fatura'), MOV('20261216', '-45.00', 'Compra no débito - XPTO 77 LTDA'), MOV('20261218', '45.00', 'Estorno - Compra no débito - XPTO 77 LTDA'),
]);
const FATURA = 'date,title,amount\n2026-11-20,Uber *Trip,50.00\n2026-11-25,"Amazon Marketplace - Parcela 2/3",100.00\n2026-11-26,Pagamento recebido,-90.00\n';

describe('o número e o dia do jeito que o banco escreve', () => {
  it('entende vírgula, ponto, sinal e letra de débito', () => {
    for (const [t, v] of [['1.234,56', 1234.56], ['-1,234.56', -1234.56], ['R$ 12,00', 12], ['-R$ 45,90', -45.9], ['(12,00)', -12], ['12,00 D', -12], ['12,00 C', 12], ['12,00-', -12], ['−7,5', -7.5], ['1.234', 1234], ['+10,00', 10], ['1.234.567,89', 1234567.89]] as const) expect(numeroDoExtrato(t), t).toBe(v);
    for (const t of ['', '-', 'Pix', '12/12/2026', 'R$']) expect(numeroDoExtrato(t), t).toBeNull();
  });
  it('entende o dia, e "31/12" sem ano é o último que passou', () => {
    for (const [t, d] of [['31/12/2026', '2026-12-31'], ['2026-12-31', '2026-12-31'], ['31/12/26', '2026-12-31'], ['20261231120000[-3:BRT]', '2026-12-31'], ['31/12', '2026-12-31'], ['01/01', '2027-01-01'], ['01/12/2026 14:32', '2026-12-01']] as const) expect(diaDoExtrato(t, '2027-01-01'), t).toBe(d);
    for (const t of ['00/00/0000', '31/02/2026', 'Saldo', '']) expect(diaDoExtrato(t, '2027-01-01'), t).toBeNull();
  });
  it('lê o arquivo antigo do banco sem estragar os acentos', () => {
    expect(emTexto(latim('Débito em São Paulo'))).toBe('Débito em São Paulo');
    expect(emTexto(bytes('Débito'))).toBe('Débito');
  });
});

describe('ler o arquivo de cada banco', () => {
  it('OFX da conta', () => {
    const e = ler('NU_123.ofx', CONTA);
    expect(e).toMatchObject({ banco: 'Nubank', cartao: false });
    expect(e.lancamentos).toHaveLength(10);
    expect(e.lancamentos[1]).toEqual({ dia: '2026-12-06', valor: -120.5, texto: 'Compra no débito - SUPERMERCADO CENTRAL' });
  });
  it('OFX sem sinal, com vírgula e com o nome separado', () => {
    const e = ler('extrato.ofx', '<OFX><BANKID>341<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261201<TRNAMT>12,50<NAME>PADARIA &amp; CIA<MEMO>COMPRA CARTAO</STMTTRN>');
    expect(e).toMatchObject({ banco: 'Itaú', lancamentos: [{ valor: -12.5, texto: 'COMPRA CARTAO - PADARIA & CIA' }] });
  });
  it('CSV da conta do Nubank', () => {
    expect(ler('NU_1.csv', 'Data,Valor,Identificador,Descrição\n05/12/2026,-12.34,abc,Compra no débito - PADARIA\n06/12/2026,100.00,abd,"Transferência Recebida - JOSE"\n')).toMatchObject({ banco: 'Nubank', cartao: false, lancamentos: [{ dia: '2026-12-05', valor: -12.34 }, { valor: 100 }] });
  });
  it('fatura do Nubank: a compra vem positiva e aqui vira saída', () => {
    expect(ler('Nubank_2026-12-05.csv', FATURA)).toMatchObject({ banco: 'Nubank', cartao: true, lancamentos: [{ valor: -50 }, { valor: -100 }, { valor: 90 }] });
  });
  it('CSV do Inter, com o começo que não é tabela', () => {
    const e = ler('extrato.csv', ' Extrato Conta Corrente \nConta ;123\nPeríodo ;01/12/2026 a 31/12/2026\nSaldo ;1.234,56\n\nData Lançamento;Histórico;Descrição;Valor;Saldo\n03/12/2026;Pix enviado ;Maria Alves;-1.050,00;200,00\n04/12/2026;Compra no débito;Posto Azul;-80,00;120,00\n');
    expect(e.lancamentos).toEqual([{ dia: '2026-12-03', valor: -1050, texto: 'Pix enviado - Maria Alves' }, { dia: '2026-12-04', valor: -80, texto: 'Compra no débito - Posto Azul' }]);
  });
  it('colunas separadas de entrada e saída, como C6 e Bradesco', () => {
    expect(ler('a.csv', 'Data Lançamento,Data Contábil,Título,Descrição,Entrada(R$),Saída(R$),Saldo do Dia(R$)\n03/12/2026,03/12/2026,Pix recebido,De JOSE,100.00,0.00,1\n04/12/2026,04/12/2026,Compra,LOJA,0.00,20.00,1\n').lancamentos.map((l) => l.valor)).toEqual([100, -20]);
    expect(ler('b.csv', 'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)\n01/12/26;SALDO ANTERIOR;;;;1.000,00\n03/12/26;TARIFA BANCARIA;123;;-29,90;970,10\n').lancamentos).toEqual([{ dia: '2026-12-03', valor: -29.9, texto: 'TARIFA BANCARIA' }]);
  });
  it('sem cabeçalho, com a letra do débito e em Excel', () => {
    expect(ler('itau.txt', '01/12/2026;PIX TRANSF JOAO 01/12;-50,00\n02/12/2026;SALARIO;3.000,00\n')).toMatchObject({ banco: 'Itaú', lancamentos: [{ valor: -50 }, { valor: 3000 }] });
    expect(ler('c.csv', '"Data";"Lançamento";"Detalhes";"Valor";"Tipo Lançamento"\n"00/00/0000";"Saldo do dia";"";"10,00";""\n"03/12/2026";"Compra";"LOJA";"20,00";"Saída"\n').lancamentos.map((l) => l.valor)).toEqual([-20]);
    const x = fazerExcel('| Data | Lançamento | Valor (R$) |\n|---|---|---|\n| 03/12/2026 | PADARIA SOL | -12,50 |\n| 04/12/2026 | SALARIO | 3.000,00 |', 'extrato', AGORA, (d: Uint8Array) => ({ dados: d, metodo: 0 }) as never);
    expect(lerExtrato('extrato.xlsx', x, AGORA).lancamentos.map((l) => [l.dia, l.valor])).toEqual([['2026-12-03', -12.5], ['2026-12-04', 3000]]);
  });
  it('não aceita o que não é extrato, e deixa o futuro de fora', () => {
    expect(() => ler('a.pdf', 'x')).toThrow(/OFX ou CSV/);
    expect(() => ler('a.csv', 'nome,idade\nAna,3\n')).toThrow(/Não achei lançamentos em a\.csv/);
    expect(ler('a.csv', 'Data;Descrição;Valor\n01/12/2026;A;-1,00\n05/02/2027;B;-2,00\n').lancamentos).toHaveLength(1);
  });
});

describe('o nome de cada lugar', () => {
  it('fica como gente escreve, sem documento nem conta', () => {
    for (const [de, para] of [
      ['Transferência enviada pelo Pix - ANA LIMA SOUZA - •••.123.456-•• - ITAÚ UNIBANCO S.A. (0341) Agência: 8 Conta: 99-1', 'Pix para Ana Lima Souza'],
      ['Transferência recebida pelo Pix - EMPRESA BOA LTDA - 12.345.678/0001-90 - BANCO X', 'Pix de Empresa Boa Ltda'], ['Pix enviado - Maria Alves', 'Pix para Maria Alves'], ['PIX TRANSF JOAO 01/12', 'Pix para Joao'], ['Pix enviado: "Cp :60701190-JOSE DA SILVA"', 'Pix para Jose da Silva'],
      ['Compra no débito - SUPERMERCADO CENTRAL', 'Supermercado Central'], ['IFD*PIZZARIA DO ZE', 'iFood Pizzaria do Ze'], ['PAG*LojaDoJoao', 'LojaDoJoao'], ['MERCADOPAGO *BRECHO', 'Brecho'], ['Uber *Trip', 'Uber Trip'], ['Amazon Marketplace - Parcela 2/3', 'Amazon Marketplace (2/3)'], ['Estorno - Compra no débito - XPTO 77 LTDA', 'Xpto 77 Ltda (estorno)'],
      ['COMPRA CARTAO VISA PADARIA SOL 12/12', 'Padaria Sol'], ['Compra no débito - IFOOD *IFOOD', 'Ifood'], ['', 'Sem descrição'],
    ] as const) expect(limparDescricao(de), de).toBe(para);
  });
  it('reconhece a categoria pelo nome da loja', () => {
    for (const [o, g] of [['iFood Pizzaria', 'Comida'], ['Mercadolivre', 'Compras'], ['Supermercado Central', 'Mercado'], ['Uber Trip', 'Transporte'], ['Posto Azul', 'Transporte'], ['Droga Raia', 'Saúde'], ['Netflix', 'Lazer'], ['Tarifa bancária', 'Taxas e impostos'], ['Xpto 77', '']] as const) expect(grupoDe({ anotacoes: [], unidade: 'R$' }, o), o).toBe(g);
  });
});

const juntar = (lista: readonly Caderno[], e: Extrato) => juntarExtrato(lista, e, AGORA);
const achar = (l: readonly Caderno[], nome: string): Caderno => l.find((c) => c.nome === nome)!;
const manual = (id: string, dia: string, valor: number, oQue: string, grupo?: string) => ({ id, dia, valor, oQue, ...(grupo ? { grupo } : {}) });
const GASTOS = (anotacoes: Caderno['anotacoes']): Caderno => ({ id: 'gastos1', nome: 'Gastos', unidade: 'R$', conta: 'soma', anotacoes });

describe('juntar sem contar duas vezes', () => {
  it('separa gasto de ganho, e o que só muda de lugar fica de fora', () => {
    const { cadernos, juntou } = juntar([], ler('NU.ofx', CONTA));
    expect(juntou).toMatchObject({ gastos: { quantos: 7, total: 530.5 }, ganhos: { quantos: 1, total: 5000 }, guardados: 2, repetidos: 0, semAsCompras: true, semGrupo: 1 });
    expect(achar(cadernos, 'Gastos').anotacoes.map((a) => [a.oQue, a.valor, a.grupo])).toEqual([
      ['Supermercado Central', 120.5, 'Mercado'], ['iFood Pizzaria do Ze', 30, 'Comida'], ['iFood Pizzaria do Ze', 30, 'Comida'], ['Pix para Ana Lima Souza', 200, 'Transferências'], ['Pagamento de fatura', 150, DA_FATURA], ['Xpto 77 Ltda', 45, undefined], ['Xpto 77 Ltda (estorno)', -45, undefined],
    ]);
    expect(achar(cadernos, 'Ganhos').anotacoes).toMatchObject([{ oQue: 'Pix de Empresa Boa Ltda', valor: 5000 }]);
  });
  it('o mesmo arquivo de novo não muda nada, e um período maior só traz o que falta', () => {
    const um = juntar([], ler('NU.ofx', CONTA)), dois = juntar(um.cadernos, ler('NU.ofx', CONTA));
    expect(dois.juntou).toMatchObject({ gastos: { quantos: 0 }, ganhos: { quantos: 0 }, repetidos: 8 });
    expect(dois.cadernos).toEqual(um.cadernos);
    const maior = juntar(um.cadernos, ler('NU.ofx', OFX([MOV('20261206', '-120.50', 'Compra no débito - SUPERMERCADO CENTRAL'), MOV('20261206', '-120.50', 'Compra no débito - SUPERMERCADO CENTRAL'), MOV('20261220', '-9.00', 'Compra no débito - PADARIA')])));
    expect(maior.juntou).toMatchObject({ gastos: { quantos: 2, total: 129.5 }, repetidos: 1 });
  });
  it('o que a pessoa já tinha anotado na mão conta uma vez só', () => {
    const r = juntar([GASTOS([manual('man1', '2026-12-05', 120.5, 'Mercado', 'Mercado'), manual('man2', '2026-12-06', 30, 'Uber', 'Transporte')])], ler('NU.ofx', CONTA));
    expect(r.juntou).toMatchObject({ naMao: 1, gastos: { quantos: 6 } });
  });
  it('a fatura aberta em compras troca o pagamento dela, nas duas ordens', () => {
    const conta = ler('NU.ofx', CONTA), fatura = ler('Nubank_2026-12.csv', FATURA);
    const a = juntar(juntar([], conta).cadernos, fatura);
    expect(a.juntou).toMatchObject({ gastos: { quantos: 2, total: 150 }, fatura: 2 });
    expect(a.tirou).toMatchObject([{ valor: 150, grupo: DA_FATURA }]);
    expect(achar(a.cadernos, 'Gastos').anotacoes.some((x) => x.grupo === DA_FATURA)).toBe(false);
    const b = juntar(juntar([], fatura).cadernos, conta);
    expect(b.juntou).toMatchObject({ fatura: 1, semAsCompras: false });
    const soma = (l: readonly Caderno[]): number => Math.round(achar(l, 'Gastos').anotacoes.reduce((s, x) => s + x.valor, 0) * 100) / 100;
    expect(soma(a.cadernos)).toBe(530.5);
    expect(soma(b.cadernos)).toBe(530.5);
  });
  it('avisa quando o valor da fatura não bate', () => {
    const r = juntar(juntar([], ler('NU.ofx', CONTA)).cadernos, ler('fatura.csv', 'date,title,amount\n2026-11-20,Loja,77.00\n'));
    expect(r.juntou.outraFatura).toEqual({ valor: 150, dia: '2026-12-15' });
    expect(contarExtrato(r.juntou).texto).toContain('tire ele para não contar duas vezes');
  });
  it('tira o extrato inteiro e devolve o que ele tinha trocado', () => {
    const antes = juntar([GASTOS([manual('man1', '2026-12-01', 5, 'Pão')])], ler('NU.ofx', CONTA)).cadernos, r = juntarExtrato(antes, ler('Nubank_2026-12.csv', FATURA), new Date(+AGORA + 1000));
    expect(ultimoExtrato(r.cadernos)).toBe(r.de);
    expect(tirarExtrato(r.cadernos, r.de, r.tirou).map((c) => c.anotacoes.map((a) => a.id).sort())).toEqual(antes.map((c) => c.anotacoes.map((a) => a.id).sort()));
  });
  it('sobrevive ao disco, com o lugar ensinado', () => {
    const { cadernos } = juntar([], ler('NU.ofx', CONTA)), com = cadernos.map((c) => (c.nome === 'Gastos' ? { ...c, lugares: [{ nome: 'xpto 77', grupo: 'Casa' }] } : c));
    expect(cadernosDoDisco(JSON.parse(JSON.stringify(com)))).toEqual(com);
    expect(grupoDe(achar(com, 'Gastos'), 'Xpto 77 Filial')).toBe('Casa');
  });
});

describe('a ferramenta', () => {
  let deposito: Deposito, mostrou: string[], avisou: string[];
  const naMao = new ExtratoNaMao();
  const usar = async (args: Record<string, unknown>, origem: Contexto['origem'] = 'comando', mais: Partial<Contexto> = {}): Promise<Resultado> => {
    const f = ferramentasDePaineis({ deposito, mostrar: (id, q) => mostrou.push(`${id.split(':')[0]}|${q ?? ''}`), avisar: (t, x) => avisou.push(`${t}: ${x}`), extrato: async (_d, agora) => naMao.ler(agora) }).find((x) => x.nome === 'caderno')!;
    return f.executar(args as never, { deposito, agora: () => AGORA, sinal: new AbortController().signal, origem, pedido: '', conversa: 1, ...mais });
  };
  const trazer = (t = CONTA, nome = 'NU.ofx', origem: Contexto['origem'] = 'comando'): Promise<Resultado> => { naMao.receber(nome, Buffer.from(t).toString('base64')); return usar({ caderno: 'Gastos', fazer: 'importar', texto: DA_JANELA }, origem); };
  const gastos = (): Caderno => achar(deposito.ler().cadernos, 'Gastos');
  beforeEach(() => { deposito = new Deposito(); mostrou = []; avisou = []; });

  it('conta o que fez, abre no mês certo e desfaz inteiro', async () => {
    const r = await trazer();
    expect(r.texto).toBe('Li o extrato do Nubank (NU.ofx), de 05/12 a 18/12. Anotei 7 gastos, R$ 530,50, e um ganho, R$ 5.000,00. Mais em Transferências (R$ 200,00), Fatura do cartão (R$ 150,00) e Mercado (R$ 120,50). Deixei de fora 2 aplicações e resgates, que só mudam o dinheiro de lugar. O pagamento da fatura do cartão entrou como um gasto só. Se você trouxer a fatura também, e o valor bater, eu troco por cada compra. Um lugar ficou sem categoria: escolha uma vez e eu lembro nas próximas.');
    expect(mostrou).toEqual(['caderno|mês passado']);
    r.desfazer!();
    expect(deposito.ler().cadernos).toEqual([]);
  });
  it('a IA recebe as contas e nenhum nome do extrato', async () => {
    const r = await trazer(CONTA, 'NU.ofx', 'ia'), ver = await usar({ caderno: 'Gastos', fazer: 'ver', quando: 'mês passado' }, 'ia');
    const painel = contarPainel(montarCaderno(gastos(), 'mês passado', AGORA));
    for (const t of [r.texto, r.paraIa!, ver.texto, ver.paraIa!, painel]) expect(t).not.toMatch(/ana lima|xpto|pizzaria|central/i);
    expect(ver.paraIa).toContain('2026-12-06: R$ 120,50, do extrato (Mercado)');
  });
  it('o clique avisa o que aconteceu, e o arquivo vale uma vez', async () => {
    await trazer(CONTA, 'NU.ofx', 'painel');
    expect(avisou[0]).toMatch(/^Extrato do banco: Li o extrato/);
    await expect(usar({ caderno: 'Gastos', fazer: 'importar', texto: DA_JANELA })).rejects.toThrow(/Escolha o arquivo/);
  });
  it('ensinar a categoria arruma o que já veio e vale para o próximo', async () => {
    await trazer();
    const r = await usar({ caderno: 'Gastos', fazer: 'categoria', texto: 'xpto 77 = casa' });
    expect(r.texto).toBe('Xpto 77 agora conta em Casa, nas 2 anotações. Vou lembrar nas próximas.');
    await trazer(OFX([MOV('20261222', '-60.00', 'Compra no débito - XPTO 77 LTDA')]));
    expect(gastos().anotacoes.filter((a) => /xpto/i.test(a.oQue)).map((a) => a.grupo)).toEqual(['Casa', 'Casa', 'Casa']);
    r.desfazer!();
    expect(gastos().lugares).toBeUndefined();
  });
  it('tira o último extrato pela voz e traz de volta', async () => {
    await trazer();
    const n = gastos().anotacoes.length, r = await usar({ caderno: 'Gastos', fazer: 'tirar', texto: 'extrato' });
    expect(r.texto).toBe('Tirei as 8 anotações que vieram do último extrato.');
    expect(gastos().anotacoes).toHaveLength(0);
    r.desfazer!();
    expect(gastos().anotacoes).toHaveLength(n);
  });
  it('mostra os lugares sem categoria e deixa escolher', async () => {
    await trazer();
    const p = montarCaderno(gastos(), 'mês passado', AGORA);
    expect(p.blocos.find((b) => b.id === 'lugares')?.visto).toMatchObject({ forma: 'lugares', itens: [{ nome: 'Xpto 77 Ltda', detalhe: '2 vezes', valor: 'R$ 0,00' }] });
    expect(p.caderno?.categorias).toEqual(expect.arrayContaining(['Comida', 'Mercado', 'Transferências']));
  });
});

describe('o que se fala', () => {
  const lista = [{ ...GASTOS([{ ...manual('a111', '2026-12-06', 30, 'iFood Pizzaria', 'Lazer'), de: 'conta-1-a' }]) }];
  it('entende sem IA', () => {
    const args = (t: string): unknown => interpretarCaderno(t, lista)?.args ?? null;
    expect(args('importa o extrato do banco')).toEqual({ caderno: 'Gastos', fazer: 'importar' });
    expect(args('Traz minha última fatura do Nubank')).toEqual({ caderno: 'Gastos', fazer: 'importar', texto: 'nubank' });
    expect(args('para onde foi meu dinheiro mês passado?')).toEqual({ caderno: 'Gastos', fazer: 'ver', quando: 'mes passado' });
    expect(args('onde eu gastei mais em dezembro?')).toEqual({ caderno: 'Gastos', fazer: 'ver', quando: 'dezembro' });
    expect(args('meus gastos por categoria')).toEqual({ caderno: 'Gastos', fazer: 'ver' });
    expect(args('gastos por categoria em dezembro')).toEqual({ caderno: 'Gastos', fazer: 'ver', quando: 'dezembro' });
    expect(args('coloca ifood na categoria comida')).toEqual({ caderno: 'Gastos', fazer: 'categoria', texto: 'ifood = Comida' });
    expect(args('tira o extrato que eu trouxe')).toEqual({ caderno: 'Gastos', fazer: 'tirar', texto: 'extrato' });
    for (const t of ['me explica o que é um extrato', 'importa esse csv para o banco de dados', 'coloca o arquivo na categoria fotos', 'onde foi parar meu celular']) expect(args(t), t).toBeNull();
  });
  it('a resposta com um assunto só continua valendo', () => {
    expect(falarCaderno(lista[0]!, trechoDito('mês passado', AGORA)!, 'ifood').texto).toBe('Gastos com ifood em dezembro: R$ 30,00, em uma anotação.');
  });
});

describe('achar o arquivo que foi baixado', () => {
  let casa: string;
  beforeEach(async () => { casa = realpathSync.native(await mkdtemp(join(tmpdir(), 'extrato-'))); for (const p of ['Downloads', 'Documents', 'Desktop']) await mkdir(join(casa, p)); });
  afterEach(() => rm(casa, { recursive: true, force: true }));
  const por = async (nome: string, t: string, minutos: number): Promise<void> => { await writeFile(join(casa, nome), t); const em = new Date(Date.now() - minutos * 60_000); await utimes(join(casa, nome), em, em); };
  const leitor = (pastas?: string[]): LeitorDeExtrato => new LeitorDeExtrato(new Lugares(casa, [], false), () => (pastas ? { acessoArquivos: 'pastas', pastasBusca: pastas } : { acessoArquivos: 'tudo', pastasBusca: [] }) as never);

  it('sem dizer qual, pega o mais novo que é extrato', async () => {
    await por('Downloads/clientes.csv', 'nome,idade\nAna,3\n', 0);
    await por('Downloads/extrato-velho.csv', 'Data;Descrição;Valor\n01/11/2026;A;-1,00\n', 50);
    await por('Downloads/NU_1.ofx', CONTA, 10);
    expect(await leitor().ler('', AGORA)).toMatchObject({ nome: 'NU_1.ofx', extrato: { banco: 'Nubank' } });
  });
  it('com o banco, com o nome e com o caminho', async () => {
    await por('Downloads/NU_1.ofx', CONTA, 10);
    await por('Documents/extrato-itau.csv', 'Data;Descrição;Valor\n01/11/2026;A;-1,00\n', 50);
    expect((await leitor().ler('itaú', AGORA)).nome).toBe('extrato-itau.csv');
    expect((await leitor().ler('NU_1.ofx', AGORA)).nome).toBe('NU_1.ofx');
    expect((await leitor().ler(join(casa, 'Documents', 'extrato-itau.csv'), AGORA)).nome).toBe('extrato-itau.csv');
    await expect(leitor().ler('santander', AGORA)).rejects.toThrow(/Não achei um extrato de santander/);
    await expect(leitor().ler(join(casa, 'foto.png'), AGORA)).rejects.toThrow(/Não achei o arquivo foto\.png/);
  });
  it('só olha onde a pessoa liberou', async () => {
    await por('Downloads/NU_1.ofx', CONTA, 10);
    await expect(leitor([join(casa, 'Documents')]).ler('', AGORA)).rejects.toThrow(/ainda não posso olhar a sua pasta Downloads/);
    await rm(join(casa, 'Downloads'), { recursive: true }); await expect(leitor().ler('', AGORA)).rejects.toThrow(/Não achei nenhum extrato/);
    await expect(leitor([join(casa, 'Documents')]).ler(join(casa, 'Downloads', 'NU_1.ofx'), AGORA)).rejects.toThrow(/fora das pastas liberadas/);
  });
});
