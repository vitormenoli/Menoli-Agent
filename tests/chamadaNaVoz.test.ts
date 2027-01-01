import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configPadrao, juntarConfig } from '../nucleo/config';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';

let abertos = 0, falhar = false;
vi.mock('../src/voz/audio', () => ({
  nivel: { fala: 0 }, audio: () => ({ state: 'running' }), paraWav: () => new Blob(), DetectorDeFala: class {},
  abrirMicrofone: async () => { if (falhar) throw new DOMException('não', 'NotAllowedError'); abertos++; return { nome: 'teste', trocado: false, temSom: true, sinalEm: Date.now(), fechar: () => { abertos--; } }; },
}));
let acabarDeFalar: () => void = () => undefined;
let ouvir: (t: string) => void = () => undefined;
class Reconhecedor {
  onresult: ((e: unknown) => void) | null = null;
  onend = null;
  start(): void { ouvir = (t) => this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal: true })] }); }
  abort(): void { ouvir = () => undefined; }
}
Object.assign(globalThis, {
  window: globalThis, SpeechRecognition: Reconhecedor, requestAnimationFrame: () => 0,
  SpeechSynthesisUtterance: class { constructor(readonly text: string) {} onend: (() => void) | null = null; },
  speechSynthesis: { getVoices: () => [], cancel: () => undefined, speak: (f: { onend: () => void }) => { acabarDeFalar = () => f.onend(); } },
});
const { definirEnvio, useEstado } = await import('../src/estado');
const { entregar } = await import('../src/ligacao');
const { ControleDeVoz } = await import('../src/voz/controle');
const { comecarChamada, encerrarChamada } = await import('../src/chamada');

const respiro = (ms = 5) => new Promise((ok) => setTimeout(ok, ms));
let enviados: DoCliente[] = [];
const pedidos = () => enviados.flatMap((m) => (m.tipo === 'falar' ? [m.texto] : []));
const voz = (v: Record<string, unknown>) => useEstado.setState((s) => ({ retrato: { ...s.retrato!, config: juntarConfig(s.retrato!.config, { voz: v }) } }));
const config = () => JSON.stringify(useEstado.getState().retrato!.config);
const chamada = () => useEstado.getState().chamada;
const controle = new ControleDeVoz('t');
await respiro();
const base = { semCensura: { estado: 'desligado' }, vozes: { instaladas: false }, tarefas: [], lembretes: [] };

beforeEach(async () => {
  encerrarChamada('outro');
  falhar = false;
  controle.parar();
  useEstado.setState({ retrato: { ...base, config: juntarConfig(configPadrao(), { voz: { ouvir: 'navegador', falar: 'navegador', sempreOuvindo: false, mutado: false, semNome: false } }) } as never, avisoVoz: '', confirmacao: null, servidor: 'dormindo', resumoDaChamada: null, falas: [], parcial: '' });
  await respiro();
  enviados = [];
  definirEnvio((m: DoCliente) => { enviados.push(m); });
});

describe('a chamada e a configuração', () => {
  it('abre o microfone, atende sem o nome e, no fim, fecha sem ter mudado nada', async () => {
    const antes = config();
    expect(abertos).toBe(0);
    expect(controle.pedir('vamos conversar')).toBe(true);
    await respiro();
    expect(abertos).toBe(1);
    ouvir('que horas são');
    await vi.waitFor(() => expect(pedidos()).toEqual(['que horas são']), 4000);
    expect(enviados.find((m) => m.tipo === 'falar')).not.toMatchObject({ solto: true });
    ouvir('pode desligar');
    await respiro();
    expect(chamada()).toBeNull();
    expect(abertos).toBe(0);
    expect(config()).toBe(antes);
    expect(enviados.some((m) => m.tipo === 'configurar')).toBe(false);
  });
  it('quem já deixava a escuta ligada continua com ela, e o nome volta a valer', async () => {
    voz({ sempreOuvindo: true });
    await respiro();
    expect(abertos).toBe(1);
    comecarChamada(); await respiro();
    encerrarChamada('pessoa'); await respiro();
    expect(abertos).toBe(1);
    controle.parar(); // a janela de escuta que ficou de antes
    voz({ sempreOuvindo: false }); voz({ sempreOuvindo: true }); await respiro();
    ouvir('que horas são'); await respiro(900);
    expect(pedidos()).toEqual([]);
  });
  it('o mudo da chamada fecha o microfone e não chega à configuração', async () => {
    comecarChamada(); await respiro();
    controle.mutar(true); await respiro();
    expect(abertos).toBe(0);
    expect(chamada()?.mudo).toBe(true);
    controle.mutar(false); await respiro();
    expect(abertos).toBe(1);
    expect(enviados.filter((m) => m.tipo === 'configurar')).toEqual([]);
  });
  it('com o mudo geral, começa sem abrir o microfone, e o botão liga', async () => {
    voz({ mutado: true }); await respiro();
    expect(comecarChamada()).toBe(true); await respiro();
    expect(abertos).toBe(0);
    controle.mutar(false);
    expect(enviados).toContainEqual({ tipo: 'configurar', config: { voz: { mutado: false } } });
    voz({ mutado: false }); await respiro();
    expect(abertos).toBe(1);
  });
  it('sem permissão do microfone, não fica em chamada e diz o motivo', async () => {
    falhar = true;
    comecarChamada(); await respiro();
    expect(chamada()).toBeNull();
    expect(useEstado.getState().avisoVoz).toContain('bloqueou o microfone');
  });
  it.each([
    ['na nuvem', { nuvem: true }, 'nuvem'], ['no celular', { aparelho: {} }, 'computador'], ['na demonstração', { demonstracao: true }, 'demonstração'],
    ['em reunião', { reuniao: { etapa: 'anotando' } }, 'reunião'], ['ditando', { ditado: { ligado: true } }, 'ditado'],
  ])('%s não começa', (_n, r, motivo) => {
    useEstado.setState((s) => ({ retrato: { ...s.retrato!, ...r } as never }));
    expect(comecarChamada()).toBe(false);
    expect(chamada()).toBeNull();
    expect(useEstado.getState().avisoVoz).toContain(motivo);
  });
});

describe('encerrar', () => {
  it('com ele falando, sem o nome: cala e não cancela o trabalho', async () => {
    comecarChamada(); await respiro();
    entregar({ tipo: 'resposta', id: 'r1', texto: 'O vídeo de ontem foi bem, com bastante gente comentando.' } as DoServidor);
    await respiro();
    expect(useEstado.getState().falando).toBe(true);
    ouvir('encerra a chamada'); await respiro();
    expect(chamada()).toBeNull();
    expect(useEstado.getState().falando).toBe(false);
    expect(enviados.some((m) => m.tipo === 'cancelar')).toBe(false);
  });
  it('a voz dele dizendo "até mais" não encerra', async () => {
    comecarChamada(); await respiro();
    entregar({ tipo: 'resposta', id: 'r2', texto: 'Combinado, então até mais!' } as DoServidor);
    await respiro();
    ouvir('até mais'); await respiro();
    expect(chamada()).not.toBeNull();
    acabarDeFalar(); await respiro();
  });
  it('"pode desligar" depois de ele perguntar se desliga algo é a resposta', async () => {
    comecarChamada(); await respiro();
    entregar({ tipo: 'resposta', id: 'r3', texto: 'Quer que eu desligue o monitor?' } as DoServidor);
    await respiro(); acabarDeFalar(); await respiro(350);
    ouvir('pode desligar');
    await vi.waitFor(() => expect(pedidos()).toEqual(['pode desligar']), 4000);
    expect(chamada()).not.toBeNull();
  });
  it('com um cartão aberto, só a frase que diz chamada', async () => {
    comecarChamada(); await respiro();
    useEstado.setState({ confirmacao: { id: 'c', titulo: 'Desligar o PC', detalhe: '' } as never });
    controle.pedir('pode desligar');
    expect(chamada()).not.toBeNull();
    controle.pedir('encerra a chamada');
    expect(chamada()).toBeNull();
  });
  it.each([['uma reunião', { reuniao: { etapa: 'anotando' } }], ['um intérprete', { interprete: { etapa: 'ligado' } }]])('%s que começa toma o lugar dela', async (_n, r) => {
    comecarChamada(); await respiro();
    useEstado.setState((s) => ({ retrato: { ...s.retrato!, ...r } as never }));
    await vi.waitFor(() => expect(chamada()).toBeNull(), 2500);
  });
  it('três minutos parada', async () => {
    comecarChamada();
    useEstado.setState((s) => ({ chamada: { ...s.chamada!, ultima: Date.now() - 180_000 } }));
    await vi.waitFor(() => expect(chamada()).toBeNull(), 2500);
  });
  it('quem não chamou não abre a chamada', () => { controle.pedir('vamos conversar', true); expect(chamada()).toBeNull(); });
});

describe('o pedido de resumo', () => {
  it('leva só o que foi dito na chamada, e a resposta de outro pedido não entra no lugar', async () => {
    controle.pedir('antes da chamada eu falei do contrato');
    enviados = [];
    comecarChamada();
    for (const t of ['preciso decidir o título do vídeo de quinta', 'gostei, fica esse título então', 'amanhã eu tenho que gravar a abertura']) controle.pedir(t);
    entregar({ tipo: 'resposta', id: 'x', texto: 'Certo.' } as DoServidor);
    controle.pedir('tchau');
    const m = enviados.find((x) => x.tipo === 'resumir_chamada');
    expect(m).toMatchObject({ falas: [{ de: 'voce', texto: expect.stringContaining('título') }, {}, {}, { de: 'assistente', texto: 'Certo.' }] });
    expect(m).not.toHaveProperty('separado');
    entregar({ tipo: 'resumo_da_chamada', id: 'outro', resposta: { sem: 'ia', texto: '' } });
    expect(useEstado.getState().resumoDaChamada?.resposta).toBeNull();
  });
  it('trocou de IA no meio: a nova só recebe o que foi dito depois', () => {
    const trocar = (cerebro: string) => useEstado.setState((s) => ({ retrato: { ...s.retrato!, config: { ...s.retrato!.config, cerebro } } }) as never);
    trocar('ollama');
    comecarChamada();
    controle.pedir('o meu salário é de sete mil reais por mês mais ou menos');
    entregar({ tipo: 'resposta', id: 'r1', texto: 'Anotei o salário.' } as DoServidor);
    trocar('claude-code');
    for (const t of ['agora me ajuda com o roteiro do vídeo', 'ele precisa de um começo mais forte', 'e de um final que surpreenda quem assiste']) controle.pedir(t);
    encerrarChamada('pessoa');
    const pedido = enviados.find((m) => m.tipo === 'resumir_chamada');
    expect(pedido).toMatchObject({ falas: [{ de: 'voce' }, { de: 'voce' }, { de: 'voce' }] });
    expect(JSON.stringify(pedido)).not.toContain('salário');
  });
  it('conta quando teve parte sem censura', () => {
    useEstado.setState((s) => ({ retrato: { ...s.retrato!, semCensura: { estado: 'ligado' } } as never }));
    comecarChamada();
    for (let i = 0; i < 4; i++) controle.pedir('uma frase com mais de quatro palavras aqui');
    encerrarChamada('pessoa');
    expect(enviados.find((x) => x.tipo === 'resumir_chamada')).toMatchObject({ separado: true });
  });
  it('conversa curta não pede nada à IA', () => { comecarChamada(); controle.pedir('que horas são'); encerrarChamada('pessoa'); expect(enviados.some((m) => m.tipo === 'resumir_chamada')).toBe(false); expect(useEstado.getState().resumoDaChamada).toBeNull(); });
});
