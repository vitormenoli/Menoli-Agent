import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Deposito } from '../nucleo/deposito';
import { contarEdicao, interpretarEdicao, lerMudancas, pediuEdicao, temLugar, tipoDaImagem } from '../nucleo/edicao';
import { interpretar } from '../nucleo/intencoes';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { Assistente } from '../nucleo/assistente';
import { Registro } from '../nucleo/ferramentas/registro';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { ferramentasDeMidia } from '../nucleo/ferramentas/midia';
import { ferramentasDeImagens, ImagensDaConversa } from '../servidor/ferramentas/imagens';
import { Lugares } from '../servidor/lugares';
import { MidiaDoPc } from '../servidor/midia';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const JPEG64 = '/9j/4AAQSkZJRg==';

describe('mudanças escritas em linhas', () => {
  it('entende cada uma, com posição de 0 a 1000', () => {
    expect(lerMudancas('cortar 100 200 900 800')).toEqual([{ o: 'cortar', caixa: [0.1, 0.2, 0.9, 0.8] }]);
    expect(lerMudancas('- borrar 900 800 100 200')).toEqual([{ o: 'borrar', caixa: [0.1, 0.2, 0.9, 0.8] }]);
    expect(lerMudancas('1. Tapar(0, 0, 500, 100) branco')).toEqual([{ o: 'tapar', caixa: [0, 0, 0.5, 0.1], cor: '#ffffff' }]);
    expect(lerMudancas('seta 900 900 500 500')).toEqual([{ o: 'seta', caixa: [0.9, 0.9, 0.5, 0.5], cor: '#ff3b30' }]);
    expect(lerMudancas('retangulo 0 0 100 100 amarela\ncírculo 0 0 100 100 #00ff00')).toMatchObject([{ o: 'retangulo', cor: '#ffd60a' }, { o: 'circulo', cor: '#00ff00' }]);
    expect(lerMudancas('texto 50 60 grande amarelo: Olá, "Mundo": é aqui; ok')).toEqual([{ o: 'texto', x: 0.05, y: 0.06, texto: 'Olá, "Mundo": é aqui; ok', cor: '#ffd60a', tamanho: 'grande' }]);
    expect(lerMudancas('girar esquerda; espelhar; escala 50%; brilho -30; preto e branco')).toEqual([{ o: 'girar', graus: 270 }, { o: 'espelhar' }, { o: 'escala', vezes: 0.5 }, { o: 'filtro', qual: 'brilho', quanto: 0.7 }, { o: 'filtro', qual: 'preto_e_branco', quanto: 1 }]);
    expect(lerMudancas('cortar quadrado\ncortar 16:9\nlargura 1280px\naltura 99999')).toEqual([{ o: 'proporcao', l: 1, a: 1 }, { o: 'proporcao', l: 16, a: 9 }, { o: 'largura', px: 1280 }, { o: 'altura', px: 12_000 }]);
    expect(lerMudancas('desfocar tudo\nblur 0 0 10 10\ngirar 180\ngirar -90')).toMatchObject([{ o: 'borrar', caixa: [0, 0, 1, 1] }, { o: 'borrar' }, { graus: 180 }, { graus: 270 }]);
  });
  it('recusa o que não dá para fazer, em vez de adivinhar', () => {
    for (const ruim of ['borrar a senha', 'borrar 100 200 300', 'cortar 1920 0 3000 900', 'tapar 100 100 100 500', 'girar 45', 'texto 10 10 sem dois pontos', 'explodir', 'preto', 'seta 10 10 10 10', 'largura', 'escala 0%']) expect(() => lerMudancas(ruim), ruim).toThrow('Não entendi');
    expect(() => lerMudancas(Array(80).fill('espelhar').join('\n'))).toThrow('demais');
    expect(lerMudancas('  \n')).toEqual([]);
  });
  it('conta o que vai fazer e sabe quando precisa olhar', () => {
    expect(contarEdicao(lerMudancas('borrar 0 0 10 10\ntexto 1 1: Oi\nbrilho -20\ngirar 90'), 'jpg')).toBe('borrar uma parte, escrever "Oi", brilho -20%, girar para a direita, salvar em JPG');
    expect(temLugar(lerMudancas('girar 90\npreto e branco'))).toBe(false);
    expect(temLugar(lerMudancas('texto 1 1: Oi'))).toBe(true);
  });
  it('reconhece o tipo pelo começo do arquivo', () => {
    expect([PNG, JPG, Buffer.from('RIFF1234WEBPVP8 '), Buffer.from('<svg>'), Buffer.from('')].map(tipoDaImagem)).toEqual(['png', 'jpg', 'webp', null, null]);
  });
});

describe('pedidos sem IA', () => {
  it.each([
    ['deixa a imagem em preto e branco', { mudancas: 'preto e branco' }], ['coloca esse print em preto e branco pfv', { mudancas: 'preto e branco' }], ['gira a foto', { mudancas: 'girar direita' }],
    ['gira a imagem pra esquerda', { mudancas: 'girar esquerda' }], ['vira a imagem de cabeça pra baixo', { mudancas: 'girar 180' }], ['espelha a última imagem', { mudancas: 'espelhar' }],
    ['corta o print em quadrado', { mudancas: 'cortar quadrado' }], ['corta a imagem em 16:9', { mudancas: 'cortar 16:9' }], ['converte o print pra jpg', { formato: 'jpg' }], ['salva a imagem em webp', { formato: 'webp' }],
    ['diminui a imagem pela metade', { mudancas: 'escala metade' }], ['diminui a imagem em 30%', { mudancas: 'escala 30%' }], ['diminui a foto 30%', { mudancas: 'escala 70%' }], ['redimensiona a imagem para 1280 pixels', { mudancas: 'largura 1280' }],
    ['clareia a imagem', { mudancas: 'brilho +20' }], ['deixa a foto mais escura', { mudancas: 'escurecer 20' }],
  ])('%s', (frase, args) => expect(interpretar(frase, new Date())).toEqual({ acao: 'editar_imagem', args }));
  // Estes precisam de alguém olhando ou falam de outra imagem.
  it.each(['corta a imagem da minha camisa', 'borra a senha nesse print', 'gira a foto do gato para a direita', 'deixa a imagem bonita', 'salva a imagem na área de trabalho', 'coloca a foto no trabalho da escola', 'aumenta o volume', 'espelha a imagem e escreve oi', 'muda a imagem de lugar', 'faz uma imagem de um gato'])('"%s" fica com a IA', (frase) => {
    expect(interpretarEdicao(frase)).toBeNull();
  });
  it('sabe quando o pedido é de edição', () => {
    for (const s of ['borra meu e-mail nesse print', 'recorta essa foto', 'edita a imagem', 'põe uma seta ali', 'escreve TOP na thumb']) expect(pediuEdicao(s), s).toBe(true);
    for (const s of ['o que tem nessa foto?', 'abre a imagem', 'resume isso']) expect(pediuEdicao(s), s).toBe(false);
  });
});

describe('editar_imagem', () => {
  let pasta = '';
  let midia: MidiaDoPc;
  let pronta: Buffer | null;
  let pediu: Extract<DoServidor, { tipo: 'abrir_midia' }> | null;
  let criadas: string[];
  const lixeira = vi.fn(async (l: string[]) => { for (const c of l) rmSync(c); });
  let coladas: { imagens: Array<{ tipo: 'image/jpeg'; dados: string }>; agora: boolean };
  let conversa = 1;
  const deposito = new Deposito();
  const ctx = (origem: Contexto['origem'] = 'ia', sinal = new AbortController().signal) => ({ deposito, agora: () => new Date(), sinal, origem, pedido: '', conversa, coladas: () => coladas }) as Contexto;
  const fotos = (...p: string[]) => join(pasta, 'fotos', ...p);
  let ferramentas: ReturnType<typeof ferramentasDeImagens>;
  const usar = (args: Record<string, string>, c = ctx()) => ferramentas.find((f) => f.nome === 'editar_imagem')!.executar(args, c);
  const ver = (args: Record<string, string>, c = ctx()) => ferramentas.find((f) => f.nome === 'ver_imagem')!.executar(args, c);
  beforeEach(() => {
    pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-edicao-')));
    mkdirSync(fotos(), { recursive: true });
    mkdirSync(join(pasta, 'Pictures'));
    writeFileSync(fotos('a.png'), PNG);
    writeFileSync(fotos('b.jpeg'), JPG);
    writeFileSync(fotos('nota.txt'), 'x');
    [pronta, pediu, criadas, coladas] = [PNG, null, [], { imagens: [], agora: false }];
    conversa++;
    lixeira.mockClear();
    deposito.mudar((d) => { d.config = { ...d.config, cerebro: 'claude-code', acessoArquivos: 'pastas', pastasBusca: [fotos(), join(pasta, 'Pictures')] }; });
    const lugares = new Lugares(pasta, [join(pasta, 'sistema')], false);
    midia = new MidiaDoPc({
      lugares, chaveDoGoogle: () => undefined, modeloDoGoogle: () => '', pastaDasVozes: () => pasta, transcrever: () => { throw new Error('não'); },
      temTela: () => true,
      pedirATela: (m) => {
        if (m.tipo !== 'abrir_midia') return true;
        pediu = m;
        queueMicrotask(() => {
          if (pronta && m.editar) midia.receberPronta(m.id, pronta);
          midia.receber(m.id, { duracao: 0, largura: 800, altura: 600, de: 0, ate: 0, imagens: [JPEG64, JPEG64], falas: [], semSom: '' });
        });
        return true;
      },
    }, 4000);
    const imagens = new ImagensDaConversa(() => criadas, lugares);
    ferramentas = [...ferramentasDeMidia(midia, imagens), ...ferramentasDeImagens({ midia, lugares, lixeira, imagens })];
  });
  afterEach(() => { midia.fechar(); rmSync(pasta, { recursive: true, force: true }); });

  it('salva outro arquivo do lado, nunca por cima, e desfaz', async () => {
    const r = await usar({ imagem: fotos('a.png'), mudancas: 'girar direita' });
    expect(pediu).toMatchObject({ especie: 'imagem', editar: { formato: 'png', mudancas: [{ o: 'girar', graus: 90 }] } });
    expect(r.texto).toContain('a (editada).png');
    expect(r.rastro).toEqual([{ fez: 'criou', caminho: fotos('a (editada).png') }]);
    expect(r.fotos).toEqual([{ nome: 'a (editada).png', mini: JPEG64 }]);
    await usar({ imagem: fotos('a.png'), mudancas: 'espelhar' });
    // Editar a editada não vira "a (editada) (editada)".
    await usar({ imagem: fotos('a (editada).png'), mudancas: 'espelhar' });
    expect(readdirSync(fotos()).filter((x) => x.startsWith('a'))).toEqual(['a (editada) (2).png', 'a (editada) (3).png', 'a (editada).png', 'a.png']);
    expect(readFileSync(fotos('a.png'))).toEqual(PNG);
    expect(await r.desfazer!()).toContain('Lixeira');
    expect(readdirSync(fotos())).not.toContain('a (editada).png');
    expect(await r.desfazer!()).toContain('já não está');
  });
  it('pedido de edição leva a régua, e só ver não leva', async () => {
    const editando = { ...ctx(), pedido: 'borra o e-mail nessa imagem' };
    const r = await ver({ caminho: fotos('a.png') }, editando);
    expect(pediu).toMatchObject({ regua: true });
    expect(r.legenda).toContain('régua');
    const e = await usar({ imagem: fotos('a.png'), mudancas: 'borrar 100 200 300 250' }, editando);
    expect(pediu).toMatchObject({ regua: true });
    expect(e.legenda).toContain('régua');
    expect(e.texto).toContain('Sobrou alguma letra');
    // Depois de cortar, a posição na pronta já não é a da original.
    await usar({ imagem: fotos('a.png'), mudancas: 'cortar 100 200 300 250' }, editando);
    expect(pediu!.regua).toBeUndefined();
    await ver({ caminho: fotos('a.png') }, { ...ctx(), pedido: 'o que tem nessa foto?' });
    expect(pediu!.regua).toBeUndefined();
  });
  it('esconder ganha folga quando foi a IA que mediu', async () => {
    await usar({ imagem: fotos('a.png'), mudancas: 'tapar 0 200 300 250\nretangulo 100 200 300 250' });
    const [tapar, risco] = pediu!.editar!.mudancas as Array<{ caixa: number[] }>;
    expect(tapar!.caixa.map((v) => Math.round(v * 1000))).toEqual([0, 188, 320, 262]);
    expect(risco!.caixa).toEqual([0.1, 0.2, 0.3, 0.25]);
    await usar({ imagem: fotos('a.png'), mudancas: 'tapar 100 200 300 250' }, ctx('pessoa' as Contexto['origem']));
    expect((pediu!.editar!.mudancas[0] as { caixa: number[] }).caixa).toEqual([0.1, 0.2, 0.3, 0.25]);
  });
  it('sem dizer qual, usa a colada agora ou a última que ele salvou', async () => {
    await expect(usar({ mudancas: 'espelhar' })).rejects.toThrow('Não sei qual imagem');
    criadas = [fotos('sumiu.png'), fotos('nota.txt'), fotos('b.jpeg'), fotos('a.png')];
    pronta = JPG;
    expect((await usar({ mudancas: 'espelhar' })).texto).toContain('b (editada).jpg');
    coladas = { imagens: [{ tipo: 'image/jpeg', dados: JPG.toString('base64') }], agora: true };
    expect((await usar({ mudancas: 'espelhar' })).texto).toContain(join('Pictures', 'Menoli', 'Imagem colada.jpg'));
    expect(pediu!.bytes).toBe(JPG.length);
    coladas.agora = false;
    expect((await usar({ mudancas: 'espelhar' })).texto).toContain('b (editada)');
    expect((await usar({ imagem: 'colada', mudancas: 'espelhar' })).texto).toContain('Imagem colada (2).jpg');
    await expect(usar({ imagem: 'colada 2', mudancas: 'espelhar' })).rejects.toThrow('uma imagem colada');
  });
  it('a IA só recebe a imagem de volta se a pessoa já deixou ela ver', async () => {
    const borra = { imagem: fotos('a.png'), mudancas: 'borrar 0 0 500 500' };
    expect((await usar(borra)).imagens).toBeUndefined();
    await ver({ caminho: fotos('a.png') });
    const r = await usar(borra);
    expect(r).toMatchObject({ externo: true, imagens: [{ dados: JPEG64 }] });
    expect((await usar({ imagem: r.rastro![0]!.caminho, mudancas: 'tapar 0 0 9 9' })).imagens).toHaveLength(1);
    // Só girar não precisa conferir, e outra IA ou outra conversa precisa de um sim novo.
    expect((await usar({ imagem: fotos('a.png'), mudancas: 'girar 90' })).imagens).toBeUndefined();
    deposito.mudar((d) => { d.config = { ...d.config, cerebro: 'gemini' }; });
    expect((await usar(borra)).imagens).toBeUndefined();
    deposito.mudar((d) => { d.config = { ...d.config, cerebro: 'claude-code' }; });
    conversa++;
    expect((await usar(borra)).imagens).toBeUndefined();
  });
  it('ver_imagem sem caminho abre a última que ele salvou', async () => {
    await expect(ver({})).rejects.toThrow('Não sei qual imagem');
    criadas = [fotos('a.png')];
    expect((await ver({})).texto).toContain('a.png');
  });
  it('recusa fora das pastas, tipo errado, pedido vazio e imagem quebrada', async () => {
    await expect(usar({ imagem: join(pasta, 'x.png'), mudancas: 'espelhar' })).rejects.toThrow('fora das pastas');
    await expect(usar({ imagem: fotos('nota.txt'), mudancas: 'espelhar' })).rejects.toThrow('imagem');
    await expect(usar({ imagem: fotos('a.png') })).rejects.toThrow('Faltou dizer');
    await expect(usar({ imagem: fotos('a.png'), mudancas: 'borrar a senha' })).rejects.toThrow('0 a 1000');
    pronta = Buffer.from('<script>');
    await expect(usar({ imagem: fotos('a.png'), mudancas: 'espelhar' })).rejects.toThrow('inteira');
    pronta = null;
    await expect(usar({ imagem: fotos('a.png'), mudancas: 'espelhar' })).rejects.toThrow('inteira');
    expect(readdirSync(fotos())).toEqual(['a.png', 'b.jpeg', 'nota.txt']);
    expect(midia.receberPronta('x'.repeat(32), PNG)).toBe(false);
  });
  it('pasta liberada por um atalho: salva do lado e aceita de volta o caminho que ele mesmo deu', async () => {
    symlinkSync(fotos(), join(pasta, 'atalho'), 'junction');
    deposito.mudar((d) => { d.config = { ...d.config, pastasBusca: [join(pasta, 'atalho')] }; });
    const r = await usar({ imagem: join(pasta, 'atalho', 'a.png'), mudancas: 'espelhar' });
    expect(r.rastro).toEqual([{ fez: 'criou', caminho: fotos('a (editada).png') }]);
    expect((await usar({ imagem: r.rastro![0]!.caminho, mudancas: 'espelhar' })).texto).toContain('a (editada) (2).png');
    await expect(usar({ imagem: join(pasta, 'atalho', '..', 'x.png'), mudancas: 'espelhar' })).rejects.toThrow('fora das pastas');
    await expect(usar({ imagem: join(pasta, 'Pictures', 'x.png'), mudancas: 'espelhar' })).rejects.toThrow('fora das pastas');
  });
  it('trocar só o formato é uma cópia no outro tipo', async () => {
    pronta = JPG;
    expect((await usar({ imagem: fotos('a.png'), formato: 'jpg' })).texto).toContain('a (editada).jpg');
  });
  it('o pedido inteiro: olha, edita sem cartão, confere e guarda para a próxima', async () => {
    const saidas: DoServidor[] = [];
    const pedidos: PedidoPasso[] = [];
    const respostas: Passo[] = [];
    const passo = (nome: string, args: unknown): Passo => ({ texto: '', chamadas: [{ id: '1', nome, args }] });
    const assistente = new Assistente({
      deposito, registro: new Registro(ferramentas), nomeProvedor: (id) => id, prazoConfirmacaoMs: 2000,
      emitir: (m) => { saidas.push(m); if (m.tipo === 'confirmacao') queueMicrotask(() => assistente.confirmar(m.pedido.id, true)); },
      provedor: async (id) => ({ id, listarModelos: async () => [], passo: async (p) => { pedidos.push(structuredClone({ ...p, sinal: undefined, aoTexto: undefined }) as unknown as PedidoPasso); return respostas.shift() ?? { texto: 'Pronto.', chamadas: [] }; } }),
    });
    const cartoes = () => saidas.flatMap((m) => (m.tipo === 'confirmacao' ? [m.pedido.titulo] : []));
    respostas.push(passo('ver_imagem', { caminho: fotos('a.png') }), passo('editar_imagem', { imagem: fotos('a.png'), mudancas: 'tapar 0 0 500 100' }));
    await assistente.falar('a', 'cobre a senha na foto a.png');
    expect(cartoes()).toEqual(['Ver uma imagem']);
    expect(saidas.find((m) => m.tipo === 'fotos')).toEqual({ tipo: 'fotos', id: 'a', fotos: [{ nome: 'a (editada).png', mini: JPEG64 }] });
    expect(pedidos.at(-1)!.mensagens.at(-1)).toMatchObject({ imagens: [{ dados: JPEG64 }], texto: expect.stringContaining('Como ficou a (editada).png') });
    // O que a pessoa colou vale na hora. Se ela não pediu para editar, pergunta.
    respostas.push(passo('editar_imagem', { mudancas: 'espelhar' }));
    pronta = JPG;
    await assistente.falar('b', 'espelha essa', false, [], [{ tipo: 'image/jpeg', dados: JPG.toString('base64') }]);
    expect(readdirSync(join(pasta, 'Pictures', 'Menoli'))).toEqual(['Imagem colada.jpg']);
    expect(cartoes()).toHaveLength(1);
    respostas.push(passo('editar_imagem', { mudancas: 'espelhar' }));
    await assistente.falar('c', 'o que você acha?');
    expect(cartoes()).toEqual(['Ver uma imagem', 'Editar uma imagem']);
  });
  it('o cartão conta o que vai mudar', async () => {
    const f = ferramentas.find((x) => x.nome === 'editar_imagem')!;
    expect(await f.detalhe!({ imagem: fotos('a.png'), mudancas: 'borrar 0 0 9 9', formato: 'jpg' }, deposito.ler().config)).toMatch(/a\.png\nO que vou fazer: borrar uma parte, salvar em JPG\n.*A original fica como está/s);
  });
});
