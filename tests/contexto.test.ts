import { describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { apertar, caber, comecoResumido, emLinhasCurtas, orcamento, tamanho } from '../nucleo/contexto';
import { Conversas, PrateleiraNaMemoria } from '../nucleo/conversas';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { pedaco } from '../nucleo/ferramentas/conversas';
import { Registro } from '../nucleo/ferramentas/registro';
import { arredondar, pedidoDeUso } from '../nucleo/usoDaConversa';
import type { DoServidor } from '../nucleo/protocolo';
import { erroPorStatus, type Mensagem, type Passo, type PedidoPasso, type Provedor } from '../nucleo/provedores/tipos';

const eu = (texto: string): Mensagem => ({ papel: 'usuario', texto });
const ele = (texto: string): Mensagem => ({ papel: 'assistente', texto, chamadas: [] });
const leu = (texto: string): Mensagem => ({ papel: 'ferramentas', resultados: [{ id: 'c', nome: 'ler_arquivo', texto, erro: false }] });
const soma = (l: Mensagem[]): number => l.reduce((n, m) => n + tamanho(m), 0);

describe('fazer a conversa caber', () => {
  it('não mexe em nada quando cabe', () => {
    const l = [eu('oi'), ele('olá'), eu('tudo bem?')];
    const antes = [...l];
    expect(caber(l, l[2]!, 1000)).toBe(false);
    expect(l).toEqual(antes);
  });
  it('tira primeiro o que as ferramentas leram antes, e deixa a última leitura inteira', () => {
    const atual = eu('resume os três arquivos');
    const primeira = leu('a'.repeat(9000));
    const l = [eu('oi'), ele('olá'), atual, ele(''), primeira, ele(''), leu('b'.repeat(9000)), ele(''), leu('c'.repeat(9000))];
    expect(caber(l, atual, 20_000)).toBe(true);
    expect(soma(l)).toBeLessThan(20_000);
    expect(l).toHaveLength(9);
    expect(JSON.stringify(l[4])).toContain('peça de novo com a ferramenta');
    expect(JSON.stringify(l[8])).toContain('c'.repeat(9000));
    // A original continua inteira: outra parte do programa pode estar usando.
    expect(JSON.stringify(primeira)).toContain('a'.repeat(9000));
  });
  it('sem ter como encurtar, saem os pedidos mais antigos, em pares', () => {
    const atual = eu('e agora?');
    const l = [...Array.from({ length: 20 }, (_, i) => [eu(`p${i} ${'x'.repeat(400)}`), ele(`r${i} ${'y'.repeat(400)}`)]).flat(), atual];
    caber(l, atual, 5000);
    expect(soma(l)).toBeLessThanOrEqual(5000);
    expect(l[0]).toMatchObject({ papel: 'usuario' });
    expect(l.at(-1)).toBe(atual);
    expect(JSON.stringify(l)).toContain('p19');
  });
  it('um texto maior do que a IA perde o meio, e ela fica sabendo', () => {
    const atual = eu(`INICIO ${'z'.repeat(50_000)} FIM`);
    const l = [atual];
    caber(l, atual, 10_000);
    expect(soma(l)).toBeLessThan(10_000);
    const texto = (l[0] as { texto: string }).texto;
    expect(texto).toMatch(/^INICIO/); expect(texto).toMatch(/FIM$/); expect(texto).toContain('do meio não couberam');
  });
  it('a IA do PC tem bem menos espaço, e as instruções ocupam parte dele', () => {
    expect(orcamento(true, 15_000)).toBeLessThan(30_000);
    expect(orcamento(true, 500_000)).toBe(6000);
    expect(orcamento(false, 15_000)).toBeGreaterThan(300_000);
  });
});

describe('o começo que saiu', () => {
  it('vira uma linha para cada pedido', () => {
    expect(emLinhasCurtas([eu('cria o site\nda padaria'), { papel: 'assistente', texto: 'Criei.', chamadas: [], feito: ['Criar arquivo: index.html'] }]))
      .toEqual(['- Pessoa: cria o site da padaria | Você: Criei. | Feito: Criar arquivo: index.html']);
    expect(emLinhasCurtas([eu('palavra '.repeat(200)), ele('ok')])[0]!.length).toBeLessThan(260);
  });
  it('guarda o primeiro pedido e os mais novos', () => {
    const l = Array.from({ length: 30 }, (_, i) => `- linha ${i} ${'x'.repeat(90)}`);
    const a = apertar(apertar(l, 1000), 600);
    expect(a[0]).toContain('linha 0 '); expect(a.at(-1)).toContain('linha 29');
    expect(a.filter((x) => x === '- (…)')).toHaveLength(1);
    expect(a.join('').length).toBeLessThan(800);
  });
  it('sem nada, não entra nada', () => { expect(comecoResumido([], true)).toEqual([]); });
  it('acha o pedaço de uma conversa comprida pelas palavras', () => {
    const falas = Array.from({ length: 60 }, (_, i) => `Pessoa: ${i === 30 ? 'a senha do wifi fica no mural' : `assunto ${i}`} ${'k'.repeat(600)}`);
    const p = pedaco(falas, 'wifi mural')!;
    expect(p).toContain('fica no mural'); expect(p.length).toBeLessThanOrEqual(14_100); expect(p).toMatch(/^\[…\]/);
    expect(pedaco(falas.slice(0, 3), 'wifi')).toBeNull();
    expect(pedaco(falas, 'abacaxi')).toBeNull();
  });
});

describe('na conversa de verdade', () => {
  const montar = (passo: (p: PedidoPasso, n: number) => Passo, cerebro = 'openai') => {
    const deposito = new Deposito();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro }); });
    const pedidos: PedidoPasso[] = [];
    const saidas: DoServidor[] = [];
    const conversas = new Conversas(new PrateleiraNaMemoria(), () => true);
    const a = new Assistente({
      deposito, conversas, agora: () => new Date(2026, 11, 31, 18, 0), nomeProvedor: (id) => id, emitir: (m) => saidas.push(m),
      registro: new Registro([{ nome: 'ler_arquivo', titulo: 'Ler', grupo: 'arquivos', nivel: 'livre', soLeitura: true, descricao: '', parametros: esquema({ n: { type: 'number', description: '' } }), executar: ({ n }) => ({ texto: `${n} ${'d'.repeat(11_000)}` }) }]),
      provedor: async (id): Promise<Provedor> => ({ id, listarModelos: async () => [], passo: async (p) => { pedidos.push({ ...p, mensagens: [...p.mensagens] }); return passo(p, pedidos.length); } }),
    });
    const resposta = () => (saidas.filter((s) => s.tipo === 'resposta').at(-1) as Extract<DoServidor, { tipo: 'resposta' }>);
    return { a, pedidos, resposta, conversas };
  };
  const dizer = (texto: string): Passo => ({ texto, chamadas: [] });
  const ler = (n: number): Passo => ({ texto: '', chamadas: [{ id: `c${n}`, nome: 'ler_arquivo', args: { n } }] });

  it('depois de muitos pedidos, ele ainda sabe do primeiro', async () => {
    const { a, pedidos } = montar((_p, n) => dizer(`resposta ${n}`));
    await a.falar('p0', 'o nome do meu gato é Farofa, guarda isso só nesta conversa');
    for (let i = 1; i < 30; i++) await a.falar(`p${i}`, `me conta a curiosidade número ${i}`);
    const { mensagens } = pedidos.at(-1)!;
    expect(mensagens.length).toBeLessThan(30);
    expect(JSON.stringify(mensagens[0])).toContain('Farofa');
    expect(JSON.stringify(mensagens[0])).toContain('Nota do app');
    expect(JSON.stringify(mensagens)).toContain('curiosidade número 5');
    // Entre um corte e outro o começo não muda, e o provedor aproveita o que já leu.
    expect(pedidos.at(-1)!.mensagens[0]).toEqual(pedidos.at(-2)!.mensagens[0]);
    a.novaConversa();
    await a.falar('novo', 'oi de novo, vamos falar de outra coisa');
    expect(JSON.stringify(pedidos.at(-1)!.mensagens)).not.toContain('Farofa');
  });
  it('voltar para uma conversa comprida também traz o começo', async () => {
    const { a, pedidos, conversas } = montar((_p, n) => dizer(`resposta ${n}`));
    await a.falar('p0', 'o nome do meu gato é Farofa, guarda isso só nesta conversa');
    for (let i = 1; i < 20; i++) await a.falar(`p${i}`, `me conta a curiosidade número ${i}`);
    await conversas.assentar();
    const { id } = conversas.aberta!;
    a.novaConversa();
    await a.retomar(id);
    await a.falar('volta', 'como é o nome dele mesmo?');
    expect(JSON.stringify(pedidos.at(-1)!.mensagens[0])).toContain('Farofa');
  });
  it('/uso conta o que a conversa ocupou e gastou, sem chamar a IA, e continua certo depois de reabrir', async () => {
    const { a, pedidos, resposta, conversas } = montar((_p, n) => ({ ...dizer(`resposta ${n}`), uso: { entrada: 2000, saida: 100, custoUsd: 0.01 } }), 'ollama');
    await a.falar('u', '/uso');
    expect(resposta().texto).toContain('ainda não começou');
    for (let i = 0; i < 20; i++) await a.falar(`p${i}`, `me conta a curiosidade número ${i}`);
    const gastas = pedidos.length;
    await a.falar('u', 'quanto dessa conversa já foi usado?');
    expect(resposta().texto).toMatch(/O último pedido ocupou \d+% do que cabe em ollama\./);
    expect(resposta().texto).toMatch(/A IA recebe os \d+ últimos pedidos inteiros, e os \d+ mais antigos resumidos\./);
    expect(resposta().texto).toContain('40 mil tokens lidos e 2 mil escritos. A IA cobrou US$ 0,20.');
    expect(pedidos).toHaveLength(gastas);
    expect(conversas.aberta!.falas).toHaveLength(40);
    await conversas.assentar();
    const { id } = conversas.aberta!;
    a.novaConversa();
    await a.retomar(id);
    await a.falar('u2', '/uso');
    expect(resposta().texto).toMatch(/^A IA recebe os 8 últimos pedidos inteiros, e os 12 mais antigos resumidos\.\nGasto até aqui: 40 mil/);
  });
  it('/compactar resume o começo agora, e nada sai do histórico', async () => {
    const { a, pedidos, resposta, conversas } = montar((_p, n) => dizer(`resposta ${n}`));
    await a.falar('p0', 'o nome do meu gato é Farofa, guarda isso só nesta conversa');
    await a.falar('c', '/compactar');
    expect(resposta().texto).toContain('já está curta');
    for (let i = 1; i < 6; i++) await a.falar(`p${i}`, `me conta a curiosidade número ${i}`);
    await a.falar('c2', 'compacta a conversa');
    expect(resposta().texto).toContain('Os 4 pedidos mais antigos agora vão resumidos');
    await a.falar('p6', 'me conta a curiosidade número 6');
    const { mensagens } = pedidos.at(-1)!;
    expect(mensagens.filter((m) => m.papel === 'usuario')).toHaveLength(4);
    expect(JSON.stringify(mensagens[0])).toContain('Farofa');
    expect(conversas.aberta!.falas).toHaveLength(14);
  });
  it('entende quando a pergunta é sobre esta conversa', () => {
    for (const t of ['/uso', 'quanto eu já gastei nessa conversa?', 'quanto essa conversa já custou', 'qual o uso da conversa', 'quantos tokens eu já gastei', 'Menoli, quanto já foi usado dessa conversa até agora?']) expect(pedidoDeUso(t), t).toBe('uso');
    for (const t of ['quanto gastei na conversa com o Uber', 'quanto tempo já gastei nessa conversa', 'quanto custou o jantar', 'qual o uso de memória do pc', 'quantos tokens cabem no Claude', 'resume a conversa de ontem']) expect(pedidoDeUso(t), t).toBeNull();
    for (const t of ['/compactar', 'compacta essa conversa']) expect(pedidoDeUso(t), t).toBe('compactar');
    expect([950, 45_300, 1_000_000, 2_340_000].map(arredondar)).toEqual(['950', '45 mil', '1,0 milhão', '2,3 milhões']);
  });
  it('um trabalho comprido na IA do PC não estoura o espaço dela', async () => {
    const { a, pedidos, resposta } = montar((_p, n) => (n <= 12 ? ler(n) : dizer('Li os doze.')), 'ollama');
    await a.falar('p1', 'lê os doze arquivos e me diz o que tem');
    expect(resposta().texto).toBe('Li os doze.');
    for (const p of pedidos) expect(soma(p.mensagens)).toBeLessThan(42_000);
    expect(JSON.stringify(pedidos.at(-1)!.mensagens)).toContain('lê os doze arquivos');
  });
  it('quando o provedor diz que não coube, encolhe e tenta de novo', async () => {
    let recusas = 0;
    const { a, resposta } = montar((p, n) => {
      if (n <= 4) return ler(n);
      if (soma(p.mensagens) > 25_000) { recusas++; throw erroPorStatus(413, 'Request too large for model, tokens per minute (TPM): Limit 8000, Requested 14000'); }
      return dizer('Agora foi.');
    });
    await a.falar('p1', 'lê os quatro arquivos e me diz o que tem');
    expect(resposta().texto).toBe('Agora foi.');
    expect(recusas).toBeGreaterThan(0); expect(recusas).toBeLessThan(4);
  });
  it('um trabalho grande vai até o fim, e quem repete a mesma ação para', async () => {
    const grande = montar((_p, n) => (n <= 17 ? ler(n) : dizer('Terminei.')));
    await grande.a.falar('p1', 'lê todos os arquivos e me diz o que tem');
    expect(grande.resposta().texto).toBe('Terminei.');
    const perdido = montar(() => ler(1));
    await perdido.a.falar('p1', 'lê o arquivo e me diz o que tem');
    expect(perdido.pedidos).toHaveLength(6);
    expect(perdido.resposta().texto).toContain('dando voltas');
  });
});

describe('o que o provedor diz quando não cabe', () => {
  it.each([
    [400, "This model's maximum context length is 128000 tokens. However, your messages resulted in 150000 tokens"],
    [400, 'prompt is too long: 210000 tokens > 200000 maximum'],
    [400, 'The input token count (1200000) exceeds the maximum number of tokens allowed'],
    [413, 'Request too large for model'],
    [429, 'Request too large for gpt-4o on tokens per min (TPM): Limit 30000, Requested 40000'],
  ])('%s %s', (s, t) => { expect(erroPorStatus(s, t).codigo).toBe('grande'); });
  it.each([[429, 'Rate limit reached, try again in 20s', 'limite'], [400, 'Invalid value for temperature', 'config'], [401, 'bad key', 'chave']])('%s %s', (s, t, c) => { expect(erroPorStatus(s, t).codigo).toBe(c); });
});
