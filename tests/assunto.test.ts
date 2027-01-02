import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync, deflateSync } from 'node:zlib';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { lerAssunto, numeroDito } from '../nucleo/assunto';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { Assistente } from '../nucleo/assistente';
import { Registro } from '../nucleo/ferramentas/registro';
import { interpretar, interpretarVarios } from '../nucleo/intencoes';
import type { DoServidor } from '../nucleo/protocolo';
import { ferramentasDeArquivos } from '../servidor/ferramentas/arquivos';
import { acharPorAssunto, ferramentasDeAssunto, ListaVista } from '../servidor/ferramentas/assunto';
import { Lugares } from '../servidor/lugares';
import { textoDePdf } from '../nucleo/documentos/pdf';
import { textoDe } from '../servidor/textoDeArquivo';

const AGORA = new Date(2026, 11, 30, 17);
const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-assunto-')));
afterAll(() => rmSync(base, { recursive: true, force: true }));
let n = 0;
let pasta: string;
let fora: string;
let deposito: Deposito;
let lugares: Lugares;
beforeEach(() => {
  const casa = join(base, String(++n));
  pasta = join(casa, 'papeis'); fora = join(casa, 'fora');
  for (const p of [pasta, fora, join(casa, 'fechada')]) mkdirSync(p, { recursive: true });
  lugares = new Lugares(casa, [join(casa, 'fechada')], false);
  deposito = new Deposito();
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { acessoArquivos: 'pastas', pastasBusca: [pasta] }); });
});
const por = (nome: string, dados: string | Buffer = 'x', quando = AGORA) => { const c = join(pasta, nome); mkdirSync(join(c, '..'), { recursive: true }); writeFileSync(c, dados); utimesSync(c, quando, quando); return c; };
const achar = async (pedido: string, prazo?: number) => acharPorAssunto(lerAssunto(pedido, AGORA), lugares, deposito.ler().config, new AbortController().signal, prazo);
const nomes = async (pedido: string) => (await achar(pedido)).achados.map((a) => a.caminho.slice(pasta.length + 1).replaceAll('\\', '/'));

function docx(texto: string): Buffer {
  const nome = Buffer.from('word/document.xml');
  const xml = Buffer.from(`<w:document><w:body>${texto.split('\n').map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`);
  const z = deflateRawSync(xml);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt32LE(z.length, 18); local.writeUInt32LE(xml.length, 22); local.writeUInt16LE(nome.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50); central.writeUInt16LE(8, 10); central.writeUInt32LE(z.length, 20); central.writeUInt32LE(xml.length, 24); central.writeUInt16LE(nome.length, 28);
  const fim = Buffer.alloc(22); fim.writeUInt32LE(0x06054b50); fim.writeUInt16LE(1, 8); fim.writeUInt16LE(1, 10); fim.writeUInt32LE(46 + nome.length, 12); fim.writeUInt32LE(30 + nome.length + z.length, 16);
  return Buffer.concat([local, nome, z, central, nome, fim]);
}
/** Com `mapa`, as letras são gravadas trocadas, como o Word e o navegador fazem. Os objetos vão dentro de um só, como nos PDFs novos. */
function pdf(texto: string, mapa = false): Buffer {
  const partes: Buffer[] = [Buffer.from('%PDF-1.7\n')];
  const fluxo = (num: number, extra: string, dados: string) => { const z = deflateSync(Buffer.from(dados, 'latin1')); partes.push(Buffer.from(`${num} 0 obj\n<<${extra}/Filter/FlateDecode/Length ${z.length}>>\nstream\n`), z, Buffer.from('\nendstream\nendobj\n')); };
  const cod = (c: string) => (c.charCodeAt(0) + 5).toString(16).padStart(4, '0');
  const letras = [...new Set(texto)];
  const objetos = ['<</Type/Page/Parent 9 0 R/Resources<</Font<</F1 2 0 R>>>>/Contents 4 0 R>>', `<</Type/Font/Subtype/Type0${mapa ? '/ToUnicode 5 0 R' : ''}>>`];
  fluxo(4, '', `BT /F1 12 Tf 72 700 Td ${mapa ? `[<${[...texto].map(cod).join('')}>] TJ` : `(${texto.replace(/[()\\]/g, '\\$&')}) Tj`} ET`);
  fluxo(5, '', `1 begincodespacerange <0000> <ffff> endcodespacerange ${letras.length} beginbfchar ${letras.map((c) => `<${cod(c)}> <${c.charCodeAt(0).toString(16).padStart(4, '0')}>`).join('\n')} endbfchar`);
  const cabeca = `1 0 2 ${objetos[0]!.length + 1} `;
  fluxo(6, `/Type/ObjStm/N 2/First ${cabeca.length}`, `${cabeca}${objetos.join(' ')}`);
  return Buffer.concat(partes);
}

describe('entender o pedido', () => {
  it.each([
    ['aquele contrato do aluguel', ['contrato', 'aluguel'], 0], ['a planilha de gastos de novembro', ['gastos'], 5], ['o arquivo sobre o contrato do Marco', ['contrato', 'marco'], 0],
  ])('%s', (pedido, palavras, tipos) => { const a = lerAssunto(pedido, AGORA); expect([a.palavras, a.tipos.length]).toEqual([palavras, tipos]); });
  it.each([
    ['gastos de novembro', 2026, 10], ['gastos de março de 2024', 2024, 2], ['gastos do mês passado', 2026, 10], ['gastos de janeiro do ano passado', 2025, 0],
  ])('%s', (pedido, ano, mes) => { const a = lerAssunto(pedido, AGORA); expect(new Date(a.epoca!.de)).toEqual(new Date(ano, mes, 1)); expect(a.palavras).toEqual(['gastos']); });
  it('um mês que ainda não chegou é o do ano passado', () => {
    expect(new Date(lerAssunto('gastos de novembro', new Date(2026, 2, 1)).epoca!.de).getFullYear()).toBe(2025);
  });
  it.each([
    ['acha aquele contrato do aluguel', 'aquele contrato do aluguel'], ['procura a planilha de gastos de novembro pra mim', 'a planilha de gastos de novembro'], ['cadê a nota fiscal do monitor?', 'a nota fiscal do monitor'],
    ['acha um arquivo sobre a reforma', 'um arquivo sobre a reforma'],
  ])('%s', (fala, assunto) => expect(interpretar(fala, AGORA)).toEqual({ acao: 'achar_por_assunto', args: { assunto } }));
  it('nome certo continua na busca por nome, e internet não entra', () => {
    expect(interpretar('acha o arquivo contrato', AGORA)?.acao).toBe('buscar_arquivos');
    expect(interpretar('procura um contrato de aluguel no google', AGORA)?.acao).not.toBe('achar_por_assunto');
    for (const t of ['acha o contrato de aluguel e me diz o valor', 'procura a planilha de gastos e soma novembro', 'acha o arquivo notas.txt e resume', 'encontra o relatório de vendas, depois compara com o do mês passado', 'acha o boleto do condomínio e abre']) expect(interpretarVarios(t, AGORA), t).toBeNull();
    expect(interpretar('acha o contrato de compra e venda', AGORA)).toEqual({ acao: 'achar_por_assunto', args: { assunto: 'o contrato de compra e venda' } });
  });
  it.each([['abre o segundo', 2], ['abre o 3', 3], ['abre a primeira', 1], ['abre o número 5', 5]])('%s', (fala, numero) => expect(interpretar(fala, AGORA)).toEqual({ acao: 'abrir_achado', args: { numero } }));
  it('outros nomes não viram número', () => { for (const t of ['11', '7zip', 'obs', 'segunda tela', '1password']) expect(numeroDito(t)).toBeNull(); });
});

describe('ler por dentro', () => {
  it.each([['docx', docx('Contrato de locação\nAluguel &amp; caução')], ['pdf', pdf('Contrato (novo) do Aluguel')], ['pdf', pdf('Contrato do Aluguel ção', true)]])('%s', async (tipo, dados) => {
    const t = await textoDe(por(`a.${tipo}`, dados));
    expect(t).toMatch(/Contrato/); expect(t).toMatch(/Aluguel/);
    if (tipo === 'docx') expect(t).toMatch(/locação\s+Aluguel & caução/);
  });
  it('txt antigo, sem UTF-8', async () => { expect(await textoDe(por('a.txt', Buffer.from('locação', 'latin1')))).toBe('locação'); });
  it('quebrado, com senha ou que cresce demais não derruba nem trava', async () => {
    const bomba = deflateSync(Buffer.alloc(60_000_000));
    const casos = [Buffer.from('PK'), Buffer.alloc(0), docx('x').subarray(0, 40), Buffer.from('%PDF-1.4 1 0 obj <</Encrypt 2 0 R>> endobj'), Buffer.from('((((((<<<<'.repeat(50_000)),
      Buffer.concat([Buffer.from('1 0 obj<</Type/Page/Contents 2 0 R>>endobj 2 0 obj<</Filter/FlateDecode>>stream\n'), bomba, Buffer.from('endstream endobj')])];
    const t0 = Date.now();
    for (const c of casos) { expect(textoDePdf(c).trim()).toBe(''); expect(await textoDe(por('q.docx', c))).toBe(''); }
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

describe('PDF feito para travar', () => {
  const fluxo = (num: number, extra: string, dados: string) => Buffer.concat([Buffer.from(`${num} 0 obj<<${extra}/Filter/FlateDecode>>stream\n`), deflateSync(Buffer.from(dados, 'latin1')), Buffer.from('\nendstream endobj\n')]);
  const casos: Array<[string, () => Buffer]> = [
    ['objetos que se repetem fora de ordem', () => { const p = Array.from({ length: 40_000 }, (_, i) => `${i + 10} ${i % 2 ? 6_000_000 : 0}`).join(' ') + ' '; return fluxo(1, `/Type/ObjStm/N 40000/First ${p.length}`, p + '/Type '.repeat(1_100_000)); }],
    ['objetos sem fim', () => Buffer.from('1 0 obj '.repeat(900_000))],
    ['mapa de letras sem fim', () => Buffer.concat([Buffer.from('1 0 obj<</Type/Page/Resources<</Font<</F1 2 0 R>>>>/Contents 4 0 R>>endobj 2 0 obj<</Type/Font/ToUnicode 3 0 R>>endobj '), fluxo(3, '', 'beginbfchar '.repeat(200_000) + 'beginbfrange ' + '<0000> <ffff> <0041> '.repeat(150_000) + 'endbfrange'), fluxo(4, '', '/F1 1 Tf <0001> Tj')])],
    ['espaços sem fim', () => Buffer.from(`1 0 obj<</Type/Page/Contents 2 0 R>>endobj 2 0 obj<</Filter${' '.repeat(190_000)}>>stream x endstream endobj`)],
    ['formulário com campos demais', () => Buffer.concat([Buffer.from(`1 0 obj<</Type/Page/Contents 2 0 R/Annots[${'3 0 R '.repeat(5000)}]>>endobj 3 0 obj<</FT/Tx/Rect[1 1 9 9]/V(x)>>endobj `), fluxo(2, '', 'BT /F 10 Tf ' + '0 -2 Td (a) Tj '.repeat(200_000))])],
    ['campo enorme, citado muitas vezes', () => Buffer.from(`1 0 obj<</Type/Page/Annots[${'3 0 R '.repeat(5000)}]>>endobj 3 0 obj<</FT/Tx/Rect${' '.repeat(190_000)}[1 1 9 9]/V(x)>>endobj`)],
    ['texto sem fim', () => Buffer.concat([Buffer.from('1 0 obj<</Type/Page/Contents 2 0 R>>endobj '), fluxo(2, '', '1 Td '.repeat(1_500_000))])],
  ];
  it.each(casos)('%s', (_, criar) => { const b = criar(); const t0 = Date.now(); textoDePdf(b); expect(Date.now() - t0).toBeLessThan(2000); });
});

describe('achar', () => {
  it('pelo nome, pela pasta e pelo que está escrito, nesta ordem', async () => {
    por('contrato aluguel.pdf'); por('aluguel/contrato assinado.docx'); por('scan_0042.docx', docx('Contrato de aluguel do apartamento')); por('receita.txt', 'bolo de milho');
    expect(await nomes('aquele contrato do aluguel')).toEqual(['contrato aluguel.pdf', 'aluguel/contrato assinado.docx', 'scan_0042.docx']);
  });
  it('tipo e mês escolhem a certa', async () => {
    por('gastos outubro.xlsx', 'x', new Date(2026, 10, 3)); por('gastos novembro.xlsx', 'x', new Date(2026, 11, 5)); por('gastos.pdf', 'x', new Date(2026, 10, 9)); por('gastos 2026-11.csv', 'a;b');
    const r = await nomes('a planilha de gastos de novembro');
    expect(r.slice(0, 2).sort()).toEqual(['gastos 2026-11.csv', 'gastos novembro.xlsx']);
  });
  it('sem assunto, valem o tipo e a época', async () => {
    por('a.xlsx', 'x', new Date(2026, 10, 9)); por('b.xlsx', 'x', new Date(2026, 5, 9)); por('c.txt', 'x', new Date(2026, 10, 9));
    expect(await nomes('aquela planilha de novembro')).toEqual(['a.xlsx']);
  });
  it('quando não acha tudo, diz que é só parecido', async () => {
    por('contrato luz.txt', 'energia');
    const { achados } = await achar('contrato do aluguel');
    expect(achados.map((a) => a.certo)).toEqual([false]);
  });
  it('segredo, atalho para fora, pasta fechada e pasta pulada não aparecem', async () => {
    por('senhas aluguel.txt', 'aluguel'); por('.env', 'aluguel'); por('node_modules/aluguel.txt'); por('.oculta/aluguel.txt');
    writeFileSync(join(fora, 'aluguel.txt'), 'aluguel');
    symlinkSync(fora, join(pasta, 'atalho'), 'junction');
    writeFileSync(join(pasta, '..', 'fechada', 'aluguel.txt'), 'aluguel');
    expect(await nomes('documento do aluguel')).toEqual([]);
    deposito.mudar((d) => { d.config.acessoArquivos = 'pc'; });
    const { achados } = await acharPorAssunto(lerAssunto('documento do aluguel', AGORA), Object.assign(Object.create(lugares), { raizes: () => [join(pasta, '..')] }) as Lugares, deposito.ler().config, new AbortController().signal);
    expect(achados.map((a) => a.caminho)).toEqual([join(fora, 'aluguel.txt')]);
  });
  it('para no prazo e avisa', async () => {
    por('a.txt', 'aluguel');
    expect((await achar('aluguel', -1)).completo).toBe(false);
  });
});

describe('ferramentas', () => {
  const ctx = () => ({ deposito, sinal: new AbortController().signal }) as never;
  it('mostra até 5, não entrega o conteúdo e abre pelo número', async () => {
    for (let i = 0; i < 7; i++) por(`p${i}.txt`, `contrato do aluguel, valor SEGREDINHO ${i}`);
    const abertos: string[] = [];
    let agora = AGORA;
    const [achar1, abrir1] = ferramentasDeAssunto(lugares, async (c) => { abertos.push(c); return c; }, new ListaVista(() => agora));
    await expect((async () => abrir1!.executar({ numero: 1 }, ctx()))()).rejects.toThrow(/lista recente/);
    const r = await achar1!.executar({ assunto: 'aquele contrato do aluguel' }, ctx());
    expect(r.texto).toMatch(/Achei 5 arquivos[^]*5\. [^]*Qual eu abro/);
    expect(r.texto).not.toContain('SEGREDINHO');
    expect(r.externo).toBe(true);
    await abrir1!.executar({ numero: 2 }, ctx());
    expect(abertos).toHaveLength(1);
    expect(r.texto).toContain(`${abertos[0]}\n\n3. `);
    await expect((async () => abrir1!.executar({ numero: 6 }, ctx()))()).rejects.toThrow(/1 a 5/);
    agora = new Date(AGORA.getTime() + 11 * 60_000);
    await expect((async () => abrir1!.executar({ numero: 1 }, ctx()))()).rejects.toThrow(/lista recente/);
  });
  it('as duas buscas usam a mesma lista; sem lista, quem responde é a IA', async () => {
    por('foto praia.jpg');
    const abertos: string[] = [];
    const saidas: DoServidor[] = [];
    const daIa: string[] = [];
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama', niveis: { abrir_achado: 'livre' } }); });
    const a = new Assistente({ deposito, registro: new Registro(ferramentasDeArquivos(async (c) => { abertos.push(c); }, lugares)), nomeProvedor: (i) => i, emitir: (m) => saidas.push(m),
      provedor: async (id) => ({ id, listarModelos: async () => [], passo: async (p) => { daIa.push(JSON.stringify(p.mensagens.at(-1))); return { texto: 'Qual segundo?', chamadas: [] }; } }) });
    await a.falar('1', 'abre o segundo');
    expect(daIa).toHaveLength(1);
    await a.falar('2', 'acha a foto praia');
    await a.falar('3', 'abre o 1');
    expect(daIa).toHaveLength(1);
    expect(abertos).toEqual([join(pasta, 'foto praia.jpg')]);
  });
});
