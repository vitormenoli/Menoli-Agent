import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configPadrao, juntarConfig } from '../nucleo/config';
import type { DaEscuta, DoCliente, DoServidor } from '../nucleo/protocolo';

const aberto = { nome: 'teste', trocado: false, temSom: true, sinalEm: Date.now(), fechar: () => undefined };
let abrir: (id: string) => Promise<typeof aberto> = async () => aberto;
vi.mock('../src/voz/audio', () => ({
  nivel: { fala: 0 }, audio: () => ({ state: 'running' }), paraWav: () => new Blob(), DetectorDeFala: class {},
  abrirMicrofone: (id: string) => abrir(id),
}));

/** Navegador de mentira: a fala só termina quando o teste manda, e o reconhecedor repete o que o teste diz. */
let acabarDeFalar: () => void = () => undefined;
let ouvir: (t: string, final?: boolean) => void = () => undefined;
class Reconhecedor {
  onresult: ((e: unknown) => void) | null = null;
  onend = null;
  start(): void { ouvir = (t, isFinal = true) => this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal })] }); }
  abort(): void { /* nada */ }
}
Object.assign(globalThis, {
  window: globalThis, SpeechRecognition: Reconhecedor, requestAnimationFrame: () => 0,
  SpeechSynthesisUtterance: class { constructor(readonly text: string) {} onend: (() => void) | null = null; },
  speechSynthesis: { getVoices: () => [], cancel: () => undefined, speak: (f: { onend: () => void }) => { acabarDeFalar = () => f.onend(); } },
});

const { definirEnvio, useEstado } = await import('../src/estado');
const { entregar } = await import('../src/ligacao');
const { ControleDeVoz } = await import('../src/voz/controle');

const respiro = () => new Promise((ok) => setTimeout(ok, 5));
let pedidos: string[] = [];
let controle: InstanceType<typeof ControleDeVoz> | null = null;
async function responde(texto: string): Promise<void> {
  entregar({ tipo: 'resposta', id: crypto.randomUUID(), texto } as DoServidor);
  await respiro();
  acabarDeFalar();
  await respiro();
}
beforeEach(async () => {
  pedidos = [];
  definirEnvio((m: DoCliente) => { if (m.tipo === 'falar') pedidos.push(m.texto); });
  const config = juntarConfig(configPadrao(), { voz: { ouvir: 'navegador', falar: 'navegador', sempreOuvindo: true } });
  if (!controle) {
    controle = new ControleDeVoz('t');
    await respiro();
    useEstado.setState({ retrato: { config, vozes: { instaladas: false } } as never });
    await respiro();
  }
});

describe('conversa inteira, da resposta falada até o próximo pedido', () => {
  it('"uhum" responde uma pergunta', async () => {
    await responde('Achei o arquivo do roteiro. Quer que eu abra agora?');
    ouvir('Uhum.');
    await vi.waitFor(() => expect(pedidos).toEqual(['Uhum.']));
  });
  it('"uhum" depois de uma afirmação não vira pedido, e "sim" vira', async () => {
    await responde('Pronto, abri o arquivo do roteiro para você.');
    ouvir('uhum');
    ouvir('Obrigado por assistir!');
    expect(pedidos).toEqual([]);
    ouvir('sim');
    await vi.waitFor(() => expect(pedidos).toEqual(['sim']));
  });
  it('tosse não responde nem uma pergunta', async () => {
    await responde('Quer que eu crie a tarefa para amanhã cedo?');
    ouvir('hum');
    ouvir('[tosse]');
    expect(pedidos).toEqual([]);
  });
});

describe('uma pergunta com opções na tela', () => {
  const abre = async () => {
    entregar({ tipo: 'confirmacao', pedido: { id: 'p1', titulo: 'Qual cor', detalhe: '', escolha: { opcoes: [{ nome: 'Azul' }, { nome: 'Verde' }, { nome: 'Roxo' }] } } } as DoServidor);
    await respiro();
  };
  let cancelou = 0;
  beforeEach(() => { cancelou = 0; definirEnvio((m: DoCliente) => { if (m.tipo === 'falar') pedidos.push(m.texto); if (m.tipo === 'cancelar') cancelou++; }); });
  afterEach(async () => { entregar({ tipo: 'confirmacao_fim', id: 'p1' } as DoServidor); acabarDeFalar(); await respiro(); });
  it('depois de ele ler as opções, a resposta não precisa do nome', async () => {
    await abre();
    acabarDeFalar();
    // Ninguém responde antes de ele calar. Um som assim cedo é a voz dele na caixa.
    await new Promise((ok) => setTimeout(ok, 350));
    ouvir('verde');
    await vi.waitFor(() => expect(pedidos).toEqual(['verde']));
    expect(cancelou).toBe(0);
  });
  it('falar por cima dele responde, sem parar o pedido, e "para" ainda para', async () => {
    await abre();
    expect(useEstado.getState().falando).toBe(true);
    ouvir('Menoli, a segunda');
    await vi.waitFor(() => expect(pedidos).toEqual(['a segunda']));
    expect(cancelou).toBe(0);
    await abre();
    ouvir('Menoli, para');
    await respiro();
    expect(cancelou).toBe(1);
  });
  it('com a escuta já fechada, só o que é uma das opções conta', async () => {
    await abre();
    acabarDeFalar();
    await respiro();
    (controle as unknown as { fecharJanela(): void }).fecharJanela();
    ouvir('você viu o jogo ontem');
    await respiro();
    expect(pedidos).toEqual([]);
    ouvir('a terceira');
    await vi.waitFor(() => expect(pedidos).toEqual(['a terceira']));
  });
});

it('duas trocas seguidas de microfone: a tentativa velha não derruba a nova', async () => {
  let falharVelha: (e: Error) => void = () => undefined;
  const fechou = vi.fn();
  let soltarMeio: () => void = () => undefined;
  abrir = (id) => id === 'a' ? new Promise((_ok, falha) => { falharVelha = falha; }) : id === 'b' ? new Promise((ok) => { soltarMeio = () => ok({ ...aberto, fechar: fechou }); }) : Promise.resolve(aberto);
  const trocar = (microfone: string) => useEstado.setState((s) => ({ retrato: { ...s.retrato!, config: juntarConfig(s.retrato!.config, { voz: { microfone } }) } }));
  trocar('a'); await respiro();
  trocar('b'); await respiro();
  trocar('c'); await respiro();
  falharVelha(new Error('velha'));
  soltarMeio();
  await respiro();
  expect(useEstado.getState()).toMatchObject({ atento: true, avisoVoz: '' });
  expect(fechou).toHaveBeenCalledOnce();
});

describe('microfone mutado', () => {
  const v = (voz: Record<string, unknown>) => useEstado.setState((s) => ({ retrato: { ...s.retrato!, config: juntarConfig(s.retrato!.config, { voz }) } }));
  /** Guarda a mudança como o servidor faria. */
  const servidor = () => { const vistos: unknown[] = []; definirEnvio((m) => { if (m.tipo === 'configurar') { vistos.push(m.config); useEstado.setState((s) => ({ retrato: { ...s.retrato!, config: juntarConfig(s.retrato!.config, m.config) } })); } }); return vistos; };
  const mutado = () => useEstado.getState().retrato!.config.voz.mutado;
  afterEach(async () => { v({ mutado: false }); await respiro(); });

  it('fecha na hora, antes de o servidor responder, e não ouve mais', async () => {
    const pedidosDeAjuste: unknown[] = [];
    definirEnvio((m) => { if (m.tipo === 'configurar') pedidosDeAjuste.push(m.config); if (m.tipo === 'falar') pedidos.push(m.texto); });
    controle!.mutar(true);
    expect(useEstado.getState()).toMatchObject({ atento: false, escutando: false });
    expect(pedidosDeAjuste).toEqual([{ voz: { mutado: true } }]);
    v({ mutado: true });
    await responde('Pronto. Quer mais alguma coisa?');
    expect(useEstado.getState()).toMatchObject({ atento: false, escutando: false });
  });
  it('outro ajuste não abre o microfone sozinho, e desmutar volta a esperar o nome', async () => {
    servidor();
    controle!.mutar(true);
    v({ microfone: 'outro' });
    await respiro();
    expect(useEstado.getState().atento).toBe(false);
    controle!.mutar(false);
    await respiro();
    expect(useEstado.getState()).toMatchObject({ atento: true, escutando: false });
    expect(useEstado.getState().retrato!.config.voz.sempreOuvindo).toBe(true);
  });
  it('nem o atalho, nem o botão de falar, nem ensinar o nome abrem o microfone', async () => {
    servidor();
    controle!.mutar(true);
    controle!.falarAgora();
    controle!.alternar();
    await expect(controle!.ensinar(() => undefined)).rejects.toThrow('mutado');
    await respiro();
    expect(mutado()).toBe(true);
    expect(useEstado.getState()).toMatchObject({ atento: false, escutando: false });
    expect(useEstado.getState().avisoVoz).toMatch(/mutado/);
    controle!.mutar(false);
    expect(useEstado.getState().avisoVoz).toBe('');
  });
  it('a bandeja muta e desmuta sem mexer no "sempre ouvindo"', async () => {
    servidor();
    controle!.alternarEscuta();
    expect(mutado()).toBe(true);
    controle!.alternarEscuta();
    await respiro();
    expect(useEstado.getState().atento).toBe(true);
    expect(useEstado.getState().retrato!.config.voz).toMatchObject({ mutado: false, sempreOuvindo: true });
  });
});

describe('pedido inteiro, com pausas no meio', () => {
  type Interno = { daEscuta(m: DaEscuta): void; abrirJanela(): void; fecharJanela(): void };
  const eu = () => controle as unknown as Interno;
  const fala = (texto: string, extra = {}) => { eu().daEscuta({ tipo: 'comecou' }); eu().daEscuta({ tipo: 'fala', texto, volume: 0.1, ms: 1, ...extra }); };
  const voz = (v: Record<string, unknown>) => useEstado.setState((s) => ({ servidor: 'dormindo', ouviu: '', retrato: { ...s.retrato!, config: juntarConfig(s.retrato!.config, { voz: v }) } }));
  beforeEach(() => { vi.useFakeTimers(); eu().fecharJanela(); voz({ semNome: false, paciencia: 'normal' }); });
  afterEach(() => { eu().fecharJanela(); vi.useRealTimers(); });

  it('junta a frase quando a pessoa para para pensar', () => {
    fala('Menoli, cria uma tarefa para.');
    vi.advanceTimersByTime(1200);
    expect(pedidos).toEqual([]);
    expect(useEstado.getState()).toMatchObject({ escutando: true, parcial: 'cria uma tarefa para.' });
    fala('Editar o vídeo de terça.');
    vi.advanceTimersByTime(3000);
    expect(pedidos).toEqual(['cria uma tarefa para Editar o vídeo de terça.']);
  });
  it('enquanto a pessoa está falando, nem a janela fecha nem o pedido sai pela metade', () => {
    fala('Menoli');
    vi.advanceTimersByTime(7000);
    eu().daEscuta({ tipo: 'comecou' });
    vi.advanceTimersByTime(15_000);
    eu().daEscuta({ tipo: 'fala', texto: 'Me explica como funciona', volume: 0.1, ms: 1, continua: true });
    vi.advanceTimersByTime(8000);
    expect(pedidos).toEqual([]);
    eu().daEscuta({ tipo: 'fala', texto: 'a memória do computador?', volume: 0.1, ms: 1 });
    vi.advanceTimersByTime(1000);
    expect(pedidos).toEqual(['Me explica como funciona a memória do computador?']);
  });
  it('comando curto responde rápido, e "cancela" no meio joga o pedido fora', () => {
    fala('Menoli, que horas são?');
    vi.advanceTimersByTime(300);
    expect(pedidos).toEqual(['que horas são?']);
    fala('Menoli, escreve um texto sobre');
    fala('cancela');
    vi.advanceTimersByTime(5000);
    expect(pedidos).toHaveLength(1);
  });
  it('sem o nome só atende com a opção ligada, e avisa que ninguém chamou', () => {
    const enviados: DoCliente[] = [];
    definirEnvio((m) => { if (m.tipo === 'falar') enviados.push(m); });
    fala('qual é a capital da França?');
    vi.advanceTimersByTime(3000);
    expect(enviados).toEqual([]);
    voz({ semNome: true });
    fala('hum');
    fala('qual é a capital da França?');
    vi.advanceTimersByTime(3000);
    expect(enviados).toMatchObject([{ texto: 'qual é a capital da França?', solto: true }]);
    // Um comentário solto não derruba o que ele já está fazendo.
    useEstado.setState({ servidor: 'pensando' });
    fala('nossa, que calor hoje');
    vi.advanceTimersByTime(5000);
    expect(enviados).toHaveLength(1);
    useEstado.setState({ servidor: 'dormindo' });
    vi.advanceTimersByTime(500);
    expect(enviados).toHaveLength(2);
    fala('Menoli, para tudo e me ouve');
    vi.advanceTimersByTime(3000);
    expect(enviados[2]).not.toHaveProperty('solto');
  });
  it('gravando, sem o nome só "marca aí" é com ele, nem com a opção de atender sem o nome', () => {
    voz({ semNome: true });
    const gravacao = { inicio: new Date().toISOString(), marcas: [], avisos: [] };
    fala('Menoli');
    useEstado.setState((s) => ({ retrato: { ...s.retrato!, gravacao } }));
    const antes = pedidos.length;
    fala('então pessoal, hoje eu vou abrir o bloco de notas');
    vi.advanceTimersByTime(5000);
    expect(pedidos).toHaveLength(antes);
    fala('marca aí, corta esse erro');
    vi.advanceTimersByTime(5000);
    expect(pedidos.slice(antes)).toEqual(['marca aí, corta esse erro']);
    fala('Menoli, terminei de gravar');
    vi.advanceTimersByTime(5000);
    expect(pedidos.at(-1)).toBe('terminei de gravar');
    useEstado.setState((s) => ({ retrato: { ...s.retrato!, gravacao: null } }));
  });
  it('com o teleprompter aberto, o roteiro falado não vira pedido, as ordens valem e o nome continua chamando', () => {
    voz({ semNome: true });
    const tele = () => useEstado.getState().teleprompter;
    entregar({ tipo: 'teleprompter', titulo: 'r.md', texto: 'Oi pessoal, hoje eu vou mostrar uma coisa.\n\nPausa.\n\nE agora abre o bloco de notas comigo.' } as DoServidor);
    const antes = pedidos.length;
    fala('oi pessoal, hoje eu vou mostrar uma coisa');
    vi.advanceTimersByTime(5000);
    fala('continua');
    expect(tele()).toMatchObject({ rolando: true });
    fala('pausa');
    expect(tele()).toMatchObject({ rolando: true });
    fala('Menoli, pausa');
    expect(tele()).toMatchObject({ rolando: false });
    expect(pedidos).toHaveLength(antes);
    fala('Menoli, que horas são?');
    vi.advanceTimersByTime(5000);
    expect(pedidos.slice(antes)).toEqual(['que horas são?']);
    fala('fecha o teleprompter');
    expect(tele()).toBeNull();
  });
  it('barulho não segura a janela aberta para sempre', () => {
    fala('Menoli');
    for (let i = 0; i < 8; i++) { vi.advanceTimersByTime(1400); eu().daEscuta({ tipo: 'comecou' }); eu().daEscuta({ tipo: 'descartada' }); }
    vi.advanceTimersByTime(1600);
    expect(useEstado.getState().escutando).toBe(false);
  });
});

describe('modo gravação', () => {
  const gravar = (sim: boolean) => useEstado.setState((s) => ({ retrato: { ...s.retrato!, gravacao: { inicio: new Date().toISOString(), marcas: [], avisos: [], ...(sim ? {} : { fim: new Date().toISOString() }) } } }));
  afterEach(async () => { gravar(false); await respiro(); });

  it('não fala nada, e volta a falar quando termina', async () => {
    const falar = vi.spyOn(speechSynthesis, 'speak');
    gravar(true);
    await responde('Marquei 00:10.');
    expect(falar).not.toHaveBeenCalled();
    gravar(false);
    await responde('Gravação encerrada.');
    expect(falar).toHaveBeenCalled();
    falar.mockRestore();
  });
  it('pausa a leitura em voz alta e só continua depois de terminar', async () => {
    controle!.lerTexto('a', 'Uma parte.\n\nOutra parte.');
    await respiro();
    gravar(true);
    expect(useEstado.getState().leitura).toMatchObject({ feito: 0, lendo: false });
    controle!.continuarLeitura(true);
    expect(useEstado.getState().leitura).toMatchObject({ feito: 0, lendo: false });
    gravar(false);
    controle!.continuarLeitura();
    expect(useEstado.getState().leitura).toMatchObject({ lendo: true });
    controle!.pararLeitura();
  });
});

describe('leitura em voz alta', () => {
  const TEXTO = Array.from({ length: 6 }, (_, i) => `Parte ${i + 1} do documento.`).join('\n\n');
  const leitura = () => useEstado.getState().leitura;
  const frase = async () => { acabarDeFalar(); await respiro(); };
  beforeEach(async () => { controle!.pararLeitura(); controle!.falante.calar(); await respiro(); });

  it('começa depois da resposta, pausa, continua do mesmo ponto e para', async () => {
    entregar({ tipo: 'leitura', titulo: 'a.txt', texto: TEXTO } as DoServidor);
    expect(leitura()).toBeNull();
    entregar({ tipo: 'resposta', id: 'r', texto: 'Lendo a.txt' } as DoServidor);
    await respiro();
    expect(leitura()).toMatchObject({ titulo: 'a.txt', feito: 0, total: 6, lendo: true });
    await frase(); await frase();
    expect(leitura()).toMatchObject({ feito: 2, lendo: true });
    ouvir('pausa');
    expect(leitura()).toMatchObject({ feito: 2, lendo: false });
    ouvir('continua');
    await vi.waitFor(() => expect(leitura()).toMatchObject({ feito: 2, lendo: true }), 4000);
    ouvir('para');
    expect(leitura()).toBeNull();
    expect(pedidos).toEqual([]);
  });
  it('outro pedido pausa a leitura sem perder o lugar, e ela some no fim', async () => {
    controle!.lerTexto('b', TEXTO);
    await respiro(); await frase();
    entregar({ tipo: 'resposta', id: 'x', texto: 'São dez horas.' } as DoServidor);
    await respiro();
    expect(leitura()).toMatchObject({ feito: 1, lendo: false });
    controle!.pedir('continua');
    await respiro();
    for (let i = 0; i < 6; i++) await frase();
    expect(leitura()).toBeNull();
    expect(controle!.falante.falando).toBe(false);
  });
  it('"lê o que eu colei" não vai para a IA', async () => {
    expect(controle!.pedir('lê o que eu colei')).toBe(false);
    pedidos = [];
    useEstado.setState({ colado: { texto: TEXTO, aqui: false } });
    expect(controle!.pedir('lê o que eu colei')).toBe(true);
    expect(leitura()).toMatchObject({ titulo: 'Texto colado', lendo: true });
    expect(pedidos).toEqual([]);
    useEstado.setState({ colado: null });
  });
  it('com a voz do Google só começa com um clique', async () => {
    const v = (voz: Record<string, unknown>) => useEstado.setState((s) => ({ retrato: { ...s.retrato!, config: juntarConfig(s.retrato!.config, { voz }) } }));
    controle!.lerTexto('c', TEXTO);
    await respiro();
    v({ falar: 'google' });
    expect(leitura()).toMatchObject({ lendo: false, fora: true });
    controle!.pedir('continua');
    expect(leitura()).toMatchObject({ lendo: false, fora: true });
    v({ falar: 'navegador' });
    expect(leitura()).toMatchObject({ fora: false });
  });
});

describe('ditado', () => {
  const ditar = (ligado: boolean) => useEstado.setState((s) => ({ retrato: { ...s.retrato!, ditado: { pode: true, ligado, programa: '', aviso: '' } } }));
  const sempre = (sempreOuvindo: boolean) => useEstado.setState((s) => ({ retrato: { ...s.retrato!, gravacao: null, config: juntarConfig(s.retrato!.config, { voz: { sempreOuvindo, mutado: false } }) } }));
  it('abre o microfone, fica mudo enquanto dita e fecha no fim, se ele só abre pelo botão', async () => {
    sempre(false); await respiro();
    controle!.parar();
    ditar(true); await respiro();
    expect(useEstado.getState().atento).toBe(true);
    entregar({ tipo: 'resposta', id: 'mudo', texto: 'Isto não pode ser falado.' } as DoServidor);
    await respiro();
    expect(useEstado.getState().falando).toBe(false);
    ditar(false); await respiro();
    expect(useEstado.getState().atento).toBe(false);
    sempre(true); await respiro();
  });
});

describe('a própria voz dele, que volta pela caixa de som', () => {
  type Interno = { daEscuta(m: DaEscuta): void; fecharJanela(): void };
  const eu = () => controle as unknown as Interno;
  const passa = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
  const comecou = () => eu().daEscuta({ tipo: 'comecou' });
  const fala = (texto: string, volume = 0.1) => eu().daEscuta({ tipo: 'fala', texto, volume, ms: 1 });
  const voz = (v: Record<string, unknown>) => useEstado.setState((s) => ({ servidor: 'dormindo', retrato: { ...s.retrato!, config: juntarConfig(s.retrato!.config, { voz: v }) } }));
  const falando = async (texto: string) => { entregar({ tipo: 'resposta', id: crypto.randomUUID(), texto } as DoServidor); await respiro(); expect(useEstado.getState().falando).toBe(true); };
  beforeEach(() => { eu().fecharJanela(); voz({ semNome: true }); });
  afterEach(() => { eu().fecharJanela(); voz({ semNome: false }); });

  it('a última frase que chega depois de ele calar não vira um pedido', async () => {
    await falando('Achei três arquivos que usam o endereço antigo. Quer que eu troque os três agora?');
    comecou();
    acabarDeFalar(); await respiro();
    fala('Quer que eu troque os três agora?');
    await passa(900);
    expect(pedidos).toEqual([]);
    comecou(); fala('pode trocar');
    await vi.waitFor(() => expect(pedidos).toEqual(['pode trocar']));
  });
  it('quem responde com as mesmas palavras depois que ele calou é ouvido', async () => {
    await falando('Quer que eu abra o arquivo do roteiro?');
    acabarDeFalar(); await passa(350);
    comecou(); fala('abre o arquivo do roteiro');
    await vi.waitFor(() => expect(pedidos).toEqual(['abre o arquivo do roteiro']));
  });
  it('quem começou a falar por cima do fim e disse outra coisa também é ouvido', async () => {
    await falando('Posso apagar a pasta de testes?');
    comecou();
    acabarDeFalar(); await respiro();
    fala('deixa ela aí e cria outra com data');
    await vi.waitFor(() => expect(pedidos).toEqual(['deixa ela aí e cria outra com data']));
  });
  it('dizer o próprio nome no fim não faz ele se chamar', async () => {
    await falando('Pode me chamar quando quiser. Eu sou o Menoli.');
    comecou();
    acabarDeFalar(); await respiro();
    fala('Eu sou o Menoli.');
    await passa(900);
    expect(pedidos).toEqual([]);
  });
  it('no reconhecimento do navegador, o resultado que começou com ele falando também não conta', async () => {
    await falando('Troquei os arquivos e rodei os testes de novo.');
    ouvir('rodei os', false);
    acabarDeFalar(); await respiro();
    ouvir('rodei os testes de novo');
    await passa(900);
    expect(pedidos).toEqual([]);
  });
});

describe('barulho enquanto ele fala', () => {
  const montar = () => {
    vi.useFakeTimers();
    (controle as unknown as { eco: number }).eco = 0;
    const c = controle as unknown as { daEscuta(m: DaEscuta): void; ajustarDetector(f: boolean): void; falante: { readonly podePausar: boolean; readonly falando: boolean; pausar(): void; abaixar(): void; retomar(): void; calar(): void; dito: string } };
    c.ajustarDetector(true);
    vi.spyOn(c.falante, 'podePausar', 'get').mockReturnValue(true);
    vi.spyOn(c.falante, 'falando', 'get').mockReturnValue(true);
    c.falante.dito = 'Achei três arquivos que usam o endereço antigo do servidor.';
    const feito: string[] = [];
    for (const n of ['pausar', 'abaixar', 'retomar', 'calar'] as const) vi.spyOn(c.falante, n).mockImplementation(() => { feito.push(n); });
    return { c, feito };
  };
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  it('um estalo só baixa a voz', () => {
    const { c, feito } = montar();
    c.daEscuta({ tipo: 'comecou' });
    vi.advanceTimersByTime(300);
    c.daEscuta({ tipo: 'descartada' });
    vi.advanceTimersByTime(40_000);
    expect(feito).toEqual(['abaixar', 'retomar']);
  });
  it('quem continua falando faz ele parar, e a própria voz voltando pelo microfone só faz isso uma vez', () => {
    const { c, feito } = montar();
    const eco = () => { c.daEscuta({ tipo: 'comecou' }); vi.advanceTimersByTime(2000); c.daEscuta({ tipo: 'fala', texto: 'três arquivos que usam o endereço antigo', volume: 0.1, ms: 1 } as DaEscuta); };
    eco();
    expect(feito).toEqual(['abaixar', 'pausar', 'retomar']);
    eco(); eco(); eco();
    expect(feito.filter((x) => x === 'pausar')).toHaveLength(1);
    expect(feito.filter((x) => x === 'abaixar')).toHaveLength(2);
  });
  it('quem já ouviu a si mesmo não para mais nas respostas seguintes, até o eco sumir', () => {
    const { c, feito } = montar();
    const resposta = (comEco: boolean) => {
      c.ajustarDetector(true);
      vi.advanceTimersByTime(1000);
      c.daEscuta({ tipo: 'comecou' });
      vi.advanceTimersByTime(4000);
      c.daEscuta(comEco ? { tipo: 'fala', texto: 'três arquivos que usam o endereço antigo', volume: 0.1, ms: 1 } as DaEscuta : { tipo: 'descartada' });
      c.ajustarDetector(false);
      return feito.splice(0).filter((x) => x === 'pausar').length;
    };
    expect([resposta(true), resposta(true), resposta(true)]).toEqual([1, 0, 0]);
    // Com o eco conhecido, uma frase de verdade continua parando a fala.
    c.ajustarDetector(true);
    c.daEscuta({ tipo: 'comecou' });
    c.daEscuta({ tipo: 'fala', texto: 'espera, não é essa pasta que eu falei', volume: 0.1, ms: 1 } as DaEscuta);
    expect(feito.splice(0)).toContain('calar');
    c.ajustarDetector(false);
    // Pôs o fone: três respostas limpas e o som sozinho volta a valer.
    expect([resposta(false), resposta(false), resposta(false), resposta(false)]).toEqual([0, 0, 0, 1]);
  });
  it('depois dos alarmes, a fala de verdade ainda interrompe', () => {
    const { c, feito } = montar();
    for (let i = 0; i < 3; i++) { c.daEscuta({ tipo: 'comecou' }); c.daEscuta({ tipo: 'descartada' }); }
    c.daEscuta({ tipo: 'comecou' });
    c.daEscuta({ tipo: 'fala', texto: 'espera, não é essa pasta que eu falei', volume: 0.1, ms: 1 } as DaEscuta);
    expect(feito.at(-1)).toBe('calar');
  });
});
