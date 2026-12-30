import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configPadrao, juntarConfig } from '../nucleo/config';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';

const aberto = { nome: 'teste', trocado: false, temSom: true, sinalEm: Date.now(), fechar: () => undefined };
let abrir: (id: string) => Promise<typeof aberto> = async () => aberto;
vi.mock('../src/voz/audio', () => ({
  nivel: { fala: 0 }, audio: () => ({ state: 'running' }), paraWav: () => new Blob(), DetectorDeFala: class {},
  abrirMicrofone: (id: string) => abrir(id),
}));

/** Navegador de mentira: a fala só termina quando o teste manda, e o reconhecedor repete o que o teste diz. */
let acabarDeFalar: () => void = () => undefined;
let ouvir: (t: string) => void = () => undefined;
class Reconhecedor {
  onresult: ((e: unknown) => void) | null = null;
  onend = null;
  start(): void { ouvir = (t) => this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal: true })] }); }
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
    expect(pedidos).toEqual(['Uhum.']);
  });
  it('"uhum" depois de uma afirmação não vira pedido, e "sim" vira', async () => {
    await responde('Pronto, abri o arquivo do roteiro para você.');
    ouvir('uhum');
    ouvir('Obrigado por assistir!');
    expect(pedidos).toEqual([]);
    ouvir('sim');
    expect(pedidos).toEqual(['sim']);
  });
  it('tosse não responde nem uma pergunta', async () => {
    await responde('Quer que eu crie a tarefa para amanhã cedo?');
    ouvir('hum');
    ouvir('[tosse]');
    expect(pedidos).toEqual([]);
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
