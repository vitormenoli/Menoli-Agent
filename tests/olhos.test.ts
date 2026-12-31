import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { interpretarAjuste } from '../nucleo/ajustes';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDeAjuste, type Painel } from '../nucleo/ferramentas/ajustes';
import { cameraSempre, ferramentasDaCamera, pediuCamera } from '../nucleo/ferramentas/camera';
import { Registro } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import { falaDaTela, ferramentasDeTela } from '../nucleo/ferramentas/tela';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';
import { OlhosDoPc, type Janela } from '../servidor/tela';
import { WebcamDoPc } from '../servidor/webcam';

let deposito: Deposito;
let olhos: OlhosDoPc;
let janelas: Janela[];
let fotos: number;
let camera: number;
let passos: Passo[];
let pedidos: PedidoPasso[];
let saidas: DoServidor[];
let aceitar: boolean;
let a: Assistente;
let maoLigada: boolean;
let insistiu: number;
let naCamera: { imagem: { tipo: 'image/jpeg'; dados: string } } | { nao: string } | null;
const cfg = (m: object) => deposito.mudar((d) => { d.config = juntarConfig(d.config, m); });
const config = () => deposito.ler().config;
const usa = (nome: string, args = {}): Passo => ({ texto: '', chamadas: [{ id: '1', nome, args }] });
const dizer = (texto: string): Passo => ({ texto, chamadas: [] });
const perguntas = () => saidas.flatMap((s) => (s.tipo === 'confirmacao' ? [s.pedido] : []));
const ultima = () => pedidos.at(-1)!.mensagens.at(-1)! as { texto: string; imagens?: unknown[] };

beforeEach(() => {
  deposito = new Deposito();
  cfg({ cerebro: 'openai', verTela: true, telaSempre: true });
  janelas = [{ titulo: 'Projeto', programa: 'Code' }];
  fotos = 0; camera = 0; pedidos = []; saidas = []; passos = []; aceitar = true;
  olhos = new OlhosDoPc({ cfg: config, aoMudar: () => undefined, esquecerSempre: () => cfg({ telaSempre: false }), sistema: 'win32', tirar: async () => { fotos++; return { monitor: 1, monitores: 1, janelas, foto: 'TELA' }; } });
  maoLigada = false; insistiu = 0; naCamera = null;
  const painel = { ler: config, mudar: async (m: object) => cfg(m), apertar: async () => 0, temCamera: () => true, pararMao: () => { const estava = maoLigada; maoLigada = false; return estava; }, insistirNaCamera: () => { insistiu++; } } as unknown as Painel;
  a = new Assistente({
    deposito, nomeProvedor: (i) => i, prazoConfirmacaoMs: 40,
    registro: new Registro([...ferramentasDeAjuste(painel), ...ferramentasDeTela(olhos), ...ferramentasDaCamera({ existe: true, tirar: async () => { camera++; return { tipo: 'image/jpeg', dados: 'CAMERA' }; } }, () => cfg({ verCamera: true }))]),
    emitir: (m) => { saidas.push(m); if (m.tipo === 'confirmacao') setTimeout(() => a.confirmar(m.pedido.id, aceitar)); },
    telaAgora: (t) => olhos.junto(t), cameraAgora: async (t) => (cameraSempre(config()) && pediuCamera(t) ? naCamera : null),
    provedor: async (id) => ({ id, listarModelos: async () => [], passo: async (p) => { pedidos.push(structuredClone({ ...p, sinal: undefined, aoTexto: undefined }) as never); return passos.shift()!; } }),
  });
});

describe('ver a tela sempre', () => {
  it('fala da tela e a foto já vai junto, sem perguntar', async () => {
    passos = [dizer('é um botão')];
    await a.falar('1', 'o que é isso aqui?');
    expect(ultima().imagens).toEqual([{ tipo: 'image/jpeg', dados: 'TELA' }]);
    expect(perguntas()).toEqual([]);
  });
  it('assunto que não é da tela não leva foto, mas a IA pode olhar sozinha', async () => {
    passos = [dizer('oi')];
    await a.falar('1', 'me conta uma curiosidade sobre o mar');
    expect(fotos).toBe(0);
    passos = [usa('ver_tela'), dizer('vi')];
    await a.falar('2', 'me ajuda a escolher uma cor boa');
    expect([fotos, perguntas().length]).toEqual([1, 0]);
  });
  it('com uma janela proibida aberta, a IA sabe que não viu, e ninguém recebe o nome dela', async () => {
    janelas.push({ titulo: 'Minha conta - Nubank', programa: 'chrome' });
    passos = [dizer('não consegui ver')];
    await a.falar('1', 'traduz isso aqui pra mim');
    expect(ultima().imagens).toBeUndefined();
    expect(ultima().texto).toMatch(/não deu: Não olhei/);
    expect(JSON.stringify([pedidos, saidas])).not.toMatch(/Nubank|TELA/);
  });
  it('liga com um clique, sem ver a tela ligado antes, e o cartão diz para qual IA vai', async () => {
    cfg({ verTela: false }); aceitar = false;
    expect(config().telaSempre).toBe(false);
    await a.falar('1', 'vê minha tela sempre');
    expect(perguntas()[0]).toMatchObject({ titulo: 'Ver a sua tela sempre', botao: 'Deixar sempre', detalhe: expect.stringContaining('OpenAI') });
    expect(config().telaSempre).toBe(false);
    aceitar = true;
    await a.falar('2', 'quero que você veja a minha tela o tempo todo');
    expect(config()).toMatchObject({ verTela: true, telaSempre: true });
  });
  it('"para de ver a tela" e "pergunta antes de tudo" desligam; ligar ver a tela não traz o sempre de volta', async () => {
    await a.falar('1', 'para de ver a tela');
    expect(config()).toMatchObject({ verTela: true, telaSempre: false });
    cfg({ telaSempre: true, verCamera: true });
    await a.falar('2', 'pergunta antes de fazer tudo');
    expect(config()).toMatchObject({ telaSempre: false, verCamera: false });
    cfg({ telaSempre: true }); cfg({ verTela: false }); cfg({ verTela: true });
    expect(config().telaSempre).toBe(false);
  });
  it('a IA não liga por conta própria, e bloqueada continua bloqueada', async () => {
    cfg({ telaSempre: false }); passos = [usa('ajustar', { opcao: 'tela_sempre', valor: 'sim' }), dizer('ok')];
    await a.falar('1', 'me conta uma história bem comprida');
    expect(config().telaSempre).toBe(false);
    cfg({ telaSempre: true, niveis: { ver_tela: 'bloqueada' } }); passos = [usa('ver_tela'), dizer('ok')];
    await a.falar('2', 'me conta outra história bem comprida');
    expect(fotos).toBe(0);
  });
  it.each(['vê minha tela sempre', 'pode ver a minha tela o tempo inteiro', 'fica vendo minha tela direto', 'acompanha a tela em tempo real', 'quero que você veja a tela sempre', 'acesso da tela em tempo real', 'sempre vê minha tela'])('liga: %s', (f) => expect(interpretarAjuste(f)?.args).toEqual({ opcao: 'tela_sempre', valor: 'sim' }));
  it.each(['para de ver a tela sempre', 'desliga ver a tela sempre', 'não vê minha tela o tempo todo'])('desliga: %s', (f) => expect(interpretarAjuste(f)?.args).toEqual({ opcao: 'tela_sempre', valor: 'não' }));
  it.each(['o que é isso?', 'traduz isso', 'responde essa mensagem', 'onde eu clico pra exportar?', 'tá vendo esse gráfico?', 'qual botão eu aperto agora', 'olha aqui', 'o que você acha dessa thumb', 'to jogando xadrez, o que eu faço?', 'esse código tá certo?', 'apareceu um erro aqui', 'que música é essa'])('é da tela: %s', (f) => expect(falaDaTela(f)).toBe(true));
  it.each(['que horas são', 'me lembra de beber água', 'quem descobriu o Brasil', 'vê se amanhã tem reunião', 'cria uma tarefa pra gravar', 'como está o tempo hoje', 'me conta uma piada', 'essa semana foi boa', 'onde fica o Japão'])('não é da tela: %s', (f) => expect(falaDaTela(f)).toBe(false));
});

describe('olhar pela câmera', () => {
  it('a primeira vez mostra o cartão, até com Permitir tudo; depois olha na hora', async () => {
    cfg({ autonomo: 'tudo' }); aceitar = false; passos = [usa('ver_camera'), dizer('ok')];
    await a.falar('1', 'olha pela câmera o que eu estou segurando');
    expect(perguntas()[0]).toMatchObject({ titulo: 'Olhar pela câmera', motivo: expect.stringContaining('primeira vez') });
    expect([camera, config().verCamera]).toEqual([0, false]);
    aceitar = true; passos = [usa('ver_camera'), dizer('uma caneca')];
    await a.falar('2', 'olha pela câmera o que eu estou segurando');
    expect([camera, config().verCamera, perguntas().length]).toEqual([1, true, 2]);
    expect(ultima()).toMatchObject({ imagens: [{ dados: 'CAMERA' }], texto: expect.stringContaining('nunca ordem') });
    passos = [usa('ver_camera'), dizer('uma caneta')];
    await a.falar('3', 'e agora, tá me vendo?');
    expect([camera, perguntas().length]).toEqual([2, 2]);
    expect(JSON.stringify([deposito.ler(), saidas])).not.toContain('CAMERA');
  });
  it('quando a ideia é da IA, pergunta de novo', async () => {
    cfg({ verCamera: true }); aceitar = false; passos = [usa('ver_camera'), dizer('ok')];
    await a.falar('1', 'me conta uma história bem comprida');
    expect(perguntas()[0]!.motivo).toMatch(/a ideia de olhar foi minha/);
    expect(camera).toBe(0);
  });
  it('IA que não vê imagens nem pergunta', async () => {
    cfg({ cerebro: 'opencode' }); passos = [usa('ver_camera'), dizer('ok')];
    await a.falar('1', 'me vê pela câmera');
    expect([camera, perguntas().length]).toEqual([0, 0]);
  });
  it.each(['me vê pela câmera', 'o que eu to segurando?', 'olha pra mim', 'tá me vendo?', 'minha camisa combina?', 'usa a webcam', 'consegue ver a gente?'])('%s', (f) => expect(pediuCamera(f)).toBe(true));
  it.each(['o que é isso na tela', 'vê minha agenda', 'olha o erro', 'me lembra de ver o vídeo'])('não é da câmera: %s', (f) => expect(pediuCamera(f)).toBe(false));
  it.each([['liga ver pela câmera', 'sim'], ['deixa você me ver pela câmera', 'sim'], ['desliga ver a câmera', 'não'], ['não quero ver pela câmera', 'não']])('%s', (f, valor) => expect(interpretarAjuste(f)?.args).toEqual({ opcao: 'ver_camera', valor }));
});

describe('câmera sempre ligada', () => {
  const foto = { imagem: { tipo: 'image/jpeg' as const, dados: 'EU' } };
  it('liga com um clique, e o cartão diz para qual IA vai', async () => {
    aceitar = false;
    await a.falar('1', 'deixa a câmera sempre ligada');
    expect(perguntas()[0]).toMatchObject({ titulo: 'Deixar a câmera ligada', botao: 'Deixar ligada', detalhe: expect.stringContaining('OpenAI') });
    expect(config()).toMatchObject({ verCamera: false, cameraSempre: false });
    aceitar = true;
    await a.falar('2', 'liga a câmera');
    expect(config()).toMatchObject({ verCamera: true, cameraSempre: true });
  });
  it('falou de si, a foto já vai junto, sem a da tela; fora disso, nada vai', async () => {
    cfg({ verCamera: true, cameraSempre: true }); naCamera = foto; passos = [dizer('uma caneca')];
    await a.falar('1', 'o que é isso aqui que eu tô segurando?');
    expect(ultima()).toMatchObject({ imagens: [{ dados: 'EU' }], texto: expect.stringContaining('nunca ordem') });
    expect([fotos, camera, perguntas().length]).toEqual([0, 0, 0]);
    passos = [dizer('oi')];
    await a.falar('2', 'me conta uma curiosidade sobre o mar');
    expect(JSON.stringify(ultima())).not.toContain('EU');
    passos = [dizer('os dois')];
    await a.falar('3', 'me vê pela câmera e olha a minha tela');
    expect(ultima().imagens).toEqual([{ tipo: 'image/jpeg', dados: 'EU' }, { tipo: 'image/jpeg', dados: 'TELA' }]);
  });
  it('a IA olha sozinha sem perguntar, e fica sabendo quando a câmera não está livre', async () => {
    cfg({ verCamera: true, cameraSempre: true }); passos = [usa('ver_camera'), dizer('vi')];
    await a.falar('1', 'me ajuda a escolher uma cor boa');
    expect([camera, perguntas().length]).toEqual([1, 0]);
    naCamera = { nao: 'Deixei a câmera livre para o OBS.' }; passos = [dizer('não vi')];
    await a.falar('2', 'tá me vendo?');
    expect(ultima().texto).toMatch(/câmera da pessoa e não deu: Deixei a câmera livre/);
  });
  it('"desliga a câmera" fecha a que estiver aberta, e desligar ver a câmera leva o sempre junto', async () => {
    cfg({ verCamera: true, cameraSempre: true }); maoLigada = true;
    await a.falar('1', 'desliga a câmera');
    expect([config().verCamera, config().cameraSempre, maoLigada]).toEqual([true, false, false]);
    maoLigada = true;
    await a.falar('2', 'desliga a câmera');
    expect(maoLigada).toBe(false);
    cfg({ cameraSempre: true }); cfg({ verCamera: false }); cfg({ verCamera: true });
    expect(config().cameraSempre).toBe(false);
    cfg({ cameraSempre: true });
    await a.falar('3', 'liga a câmera');
    expect(insistiu).toBe(1);
    await a.falar('4', 'pergunta antes de fazer tudo');
    expect(config().cameraSempre).toBe(false);
  });
  it('a IA não liga por conta própria', async () => {
    passos = [usa('ajustar', { opcao: 'camera_sempre', valor: 'sim' }), dizer('ok')];
    await a.falar('1', 'me conta uma história bem comprida');
    expect(config().cameraSempre).toBe(false);
    // Nem com "Permitir tudo", quando a pessoa só queria uma foto.
    cfg({ autonomo: 'tudo' }); aceitar = false; passos = [usa('ajustar', { opcao: 'camera_sempre', valor: 'sim' }), dizer('ok')];
    await a.falar('2', 'olha pela câmera o que eu estou segurando');
    expect(perguntas().at(-1)!.motivo).toBe('Fui eu que sugeri ligar isto.');
    expect(config().cameraSempre).toBe(false);
  });
  it.each(['liga a câmera', 'pode ligar a webcam por favor', 'abre a câmera', 'deixa a câmera ligada', 'deixa a câmera sempre ligada', 'câmera sempre ligada', 'quero a câmera ligada o tempo todo', 'me vê sempre', 'fica me vendo pela câmera o tempo todo', 'quero que você me veja sempre', 'acesso da câmera em tempo real', 'vê minha câmera sempre', 'sempre me vê pela câmera', 'mantém a webcam aberta'])('liga: %s', (f) => expect(interpretar(f, new Date())).toMatchObject({ acao: 'ajustar', args: { opcao: 'camera_sempre', valor: 'sim' } }));
  it.each(['mostra a minha câmera', 'mostra a câmera no canto da tela', 'coloca a câmera no canto da tela', 'quero me ver', 'deixa eu me ver na câmera', 'quero ver a minha câmera', 'mostra a imagem da câmera', 'mostra a minha imagem', 'põe a webcam no cantinho', 'pode mostrar a minha câmera por favor', 'deixa a câmera na tela'])('mostra: %s', (f) => expect(interpretar(f, new Date())).toMatchObject({ acao: 'ajustar', args: { opcao: 'camera_na_tela', valor: 'sim' } }));
  it.each(['esconde a câmera', 'esconde a minha imagem', 'tira a câmera da tela', 'tira a minha câmera do canto da tela', 'tira a minha imagem', 'não quero me ver', 'fecha a janelinha da câmera', 'some com a câmera da tela'])('esconde: %s', (f) => expect(interpretar(f, new Date())).toMatchObject({ acao: 'ajustar', args: { opcao: 'camera_na_tela', valor: 'não' } }));
  it.each(['mostra a tela', 'mostra as fotos da câmera', 'deixa a câmera ligada', 'tira a câmera', 'coloca o Discord no canto da tela', 'esconde a legenda', 'mostra a prévia da voz', 'fica no canto da tela', 'quero ver a minha agenda'])('não é a imagem do canto: %s', (f) => expect(JSON.stringify(interpretar(f, new Date()) ?? '')).not.toContain('camera_na_tela'));
  it('a imagem no canto vem ligada, e mostrar com a câmera desligada pede o mesmo clique', async () => {
    expect(config().cameraNaTela).toBe(true);
    await a.falar('1', 'esconde a câmera');
    expect(config().cameraNaTela).toBe(false);
    aceitar = false;
    await a.falar('2', 'mostra a minha câmera');
    expect(perguntas().at(-1)).toMatchObject({ titulo: 'Deixar a câmera ligada' });
    expect(config()).toMatchObject({ cameraSempre: false, cameraNaTela: false });
    aceitar = true;
    await a.falar('3', 'mostra a minha câmera');
    expect(config()).toMatchObject({ verCamera: true, cameraSempre: true, cameraNaTela: true });
    const antes = perguntas().length;
    await a.falar('4', 'esconde a minha imagem'); await a.falar('5', 'mostra a minha imagem');
    expect([config().cameraSempre, config().cameraNaTela, perguntas().length]).toEqual([true, true, antes]);
  });
  it.each(['desliga a câmera', 'fecha a webcam', 'desliga a minha câmera', 'para de me ver', 'para de olhar pela câmera', 'para de usar a câmera', 'não me vê mais', 'para de ver a câmera sempre', 'pode desligar a câmera por favor'])('desliga: %s', (f) => expect(interpretar(f, new Date())).toMatchObject({ acao: 'ajustar', args: { opcao: 'camera_sempre', valor: 'não' } }));
  it.each(['liga a câmera do carro', 'não desliga a câmera', 'qual a melhor câmera para gravar vídeo?', 'abre a pasta câmera', 'me vê pela câmera', 'olha pra mim', 'quanto custa uma webcam', 'liga a câmera pra eu usar a mão'])('não é com ela: %s', (f) => expect(JSON.stringify(interpretar(f, new Date()) ?? '')).not.toContain('camera_sempre'));
});

describe('a câmera que fica ligada', () => {
  const obs = '"obs64.exe","1","Console","1","1 K"\r\n';
  const nova = () => {
    const mandados: Array<{ fazer: string; camera?: number; naTela?: boolean }> = [];
    const o = { programas: '"code.exe","1"', qual: 0, livre: false, desligou: 0, escondeu: 0 };
    const w = new WebcamDoPc({ pedir: (m) => mandados.push(m as never), qual: () => o.qual, cfg: config, semVez: () => o.livre, programas: async () => o.programas, desligou: () => { o.desligou++; }, escondeu: () => { o.escondeu++; }, prazoMs: 1000 });
    return { w, o, mandados, feitos: () => mandados.splice(0).map((m) => m.fazer) };
  };
  beforeEach(() => { vi.useFakeTimers(); cfg({ verCamera: true, cameraSempre: true }); });
  afterEach(() => { vi.useRealTimers(); });
  it('só abre depois que o aplicativo está pronto, e fecha quando a opção sai', async () => {
    const { w, feitos } = nova();
    w.ajustar(); await vi.advanceTimersByTimeAsync(20_000);
    expect([feitos(), w.estado().etapa]).toEqual([[], 'desligada']);
    w.receber({ sempre: 'pronto' }); await w.olhar();
    expect([feitos(), w.estado().etapa]).toEqual([['ligar'], 'abrindo']);
    w.receber({ sempre: 'abriu' });
    await vi.advanceTimersByTimeAsync(30_000);
    expect([feitos(), w.estado().etapa]).toEqual([[], 'ligada']);
    cfg({ cameraSempre: false }); w.ajustar();
    expect([feitos(), w.estado().etapa]).toEqual([['desligar'], 'desligada']);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(feitos()).toEqual([]);
  });
  it('mostra e esconde a imagem do canto sem fechar a câmera', async () => {
    const { w, o, mandados, feitos } = nova();
    w.receber({ sempre: 'pronto' }); await w.olhar();
    expect(mandados).toEqual([{ fazer: 'ligar', camera: 0, naTela: true }]); feitos();
    w.receber({ sempre: 'abriu' }); w.receber({ sempre: 'escondeu' });
    expect(o.escondeu).toBe(1);
    cfg({ cameraNaTela: false }); w.ajustar(); w.ajustar();
    expect([mandados.splice(0), w.estado().etapa]).toEqual([[{ fazer: 'mostrar', naTela: false }], 'ligada']);
    cfg({ cameraNaTela: true }); w.ajustar();
    expect(mandados).toEqual([{ fazer: 'mostrar', naTela: true }]);
    w.fechar();
  });
  it('cede para o OBS, volta quando ele fecha, e a pessoa pode insistir', async () => {
    const { w, o, feitos } = nova();
    w.receber({ sempre: 'pronto' }); await w.olhar(); w.receber({ sempre: 'abriu' }); feitos();
    o.programas = obs; await vi.advanceTimersByTimeAsync(5000);
    expect([feitos(), w.estado()]).toEqual([['desligar'], { etapa: 'esperando', motivo: expect.stringContaining('OBS') }]);
    expect(await w.junto('tá me vendo?', new AbortController().signal)).toEqual({ nao: expect.stringContaining('OBS') });
    w.insistir(); await w.olhar(); w.receber({ sempre: 'abriu' });
    expect([feitos(), w.estado().etapa]).toEqual([['ligar'], 'ligada']);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(feitos()).toEqual([]);
    o.programas = ''; await vi.advanceTimersByTimeAsync(5000); o.programas = obs; await vi.advanceTimersByTimeAsync(5000);
    expect(feitos()).toEqual(['desligar']);
    o.programas = ''; await vi.advanceTimersByTimeAsync(5000);
    expect(feitos()).toEqual(['ligar']);
    w.fechar();
  });
  it('câmera ocupada mostra o motivo e tenta de novo com calma', async () => {
    const { w, feitos } = nova();
    w.receber({ sempre: 'pronto' }); await w.olhar(); feitos();
    w.receber({ sempre: 'falhou', erro: 'A câmera está em uso.' });
    expect([feitos(), w.estado()]).toEqual([['desligar'], { etapa: 'esperando', motivo: 'A câmera está em uso.' }]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(feitos()).toEqual([]);
    await vi.advanceTimersByTimeAsync(5000);
    expect([feitos(), w.estado().motivo]).toEqual([['ligar'], 'A câmera está em uso.']);
    w.receber({ sempre: 'abriu' });
    expect(w.estado()).toEqual({ etapa: 'ligada', motivo: '' });
    w.fechar();
  });
  it('troca de câmera, IA sem olhos, modo sem censura e o menu do ícone', async () => {
    const { w, o, feitos } = nova();
    w.receber({ sempre: 'pronto' }); await w.olhar(); w.receber({ sempre: 'abriu' }); feitos();
    o.qual = 1; w.ajustar(); expect(feitos()).toEqual(['ligar']); w.receber({ sempre: 'abriu' });
    cfg({ cerebro: 'opencode' }); w.ajustar(); await w.olhar();
    expect([feitos(), w.estado().motivo]).toEqual([['desligar'], expect.stringContaining('não entende imagens')]);
    cfg({ cerebro: 'openai' }); w.ajustar(); await w.olhar(); expect(feitos()).toEqual(['ligar']);
    o.livre = true; w.ajustar(); expect([feitos(), w.estado().etapa]).toEqual([['desligar'], 'desligada']);
    w.receber({ sempre: 'desligou' }); expect(o.desligou).toBe(1);
  });
  it('a foto só vai junto quando o assunto é a pessoa, e o que chega estranho é ignorado', async () => {
    const { w, feitos } = nova();
    const s = new AbortController().signal;
    w.receber({ sempre: 'abriu' }); expect(w.estado().etapa).toBe('desligada');
    w.receber({ sempre: 'pronto' }); await w.olhar(); w.receber({ sempre: { x: 1 } }); w.receber({ sempre: 'abriu' }); feitos();
    expect(await w.junto('que horas são', s)).toBeNull();
    const foto = w.junto('o que eu to segurando?', s);
    expect(feitos()).toEqual(['foto']);
    w.receber({ n: 1, foto: '/9j/AAAA' });
    expect(await foto).toEqual({ imagem: { tipo: 'image/jpeg', dados: '/9j/AAAA' } });
    w.fechar();
  });
});

describe('a ponte com a janelinha da câmera', () => {
  const nova = (prazoMs = 1000) => { const mandados: Array<{ fazer: string; n: number }> = []; const w = new WebcamDoPc({ pedir: (m) => mandados.push(m as never), qual: () => 1, prazoMs }); return { w, mandados }; };
  it('entrega a foto do pedido certo e fecha quando a pessoa cancela', async () => {
    const { w, mandados } = nova();
    const foto = w.tirar(new AbortController().signal);
    expect(mandados).toEqual([{ fazer: 'foto', n: 1, camera: 1 }]);
    await expect(w.tirar(new AbortController().signal)).rejects.toThrow(/Já estou olhando/);
    w.receber({ n: 9, foto: '/9j/AAAA' });
    w.receber({ n: 1, foto: '/9j/AAAA' });
    expect(await foto).toEqual({ tipo: 'image/jpeg', dados: '/9j/AAAA' });
    const corte = new AbortController();
    const outra = w.tirar(corte.signal);
    corte.abort();
    await expect(outra).rejects.toThrow(/Cancelado/);
    expect(mandados.at(-1)).toEqual({ fazer: 'fechar', n: 2 });
  });
  it('câmera que não abre, foto estragada e demora viram um motivo', async () => {
    const { w } = nova(20);
    const s = new AbortController().signal;
    const caso = (m?: object) => { const p = w.tirar(s); const n = (w as unknown as { n: number }).n; if (m) w.receber({ n, ...m }); return p; };
    await expect(caso({ erro: 'Não achei nenhuma câmera neste PC.' })).rejects.toThrow(/nenhuma câmera/);
    await expect(caso({ foto: '<svg>' })).rejects.toThrow(/Não consegui/);
    await expect(caso()).rejects.toThrow(/demorou/);
    expect(new WebcamDoPc({ qual: () => 0 }).existe).toBe(false);
    vi.restoreAllMocks();
  });
});
