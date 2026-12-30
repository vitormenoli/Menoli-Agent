import { beforeEach, describe, expect, it } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDoDia } from '../nucleo/ferramentas/dia';
import { ferramentasDeJogo } from '../nucleo/ferramentas/jogo';
import { Registro } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import { interpretarJogo, JOGO_ESQUECIDO_MS, ModoJogo, SAIU_DO_JOGO_MS } from '../nucleo/jogo';
import type { DoServidor } from '../nucleo/protocolo';

let mudancas: Array<[string, string[]]>;
let jogo: ModoJogo;
beforeEach(() => { mudancas = []; jogo = new ModoJogo((oque, avisos) => mudancas.push([oque, avisos])); });

describe('estado', () => {
  it('entra com jogo em tela cheia e espera o Alt+Tab antes de sair', () => {
    jogo.olhar(true, 0);
    expect(jogo.estado()).toEqual({ ligado: true, porque: 'tela_cheia', avisos: 0 });
    jogo.olhar(false, SAIU_DO_JOGO_MS - 1);
    jogo.olhar(true, SAIU_DO_JOGO_MS);
    jogo.olhar(false, SAIU_DO_JOGO_MS * 2);
    expect(jogo.ligado).toBe(true);
    jogo.guardar('Download: terminou');
    jogo.olhar(false, SAIU_DO_JOGO_MS * 2 + 1);
    expect(jogo.ligado).toBe(false);
    expect(mudancas).toEqual([['entrou', []], ['guardou', []], ['saiu', ['Download: terminou']]]);
  });
  it('se a pessoa sai com o jogo aberto, ele só volta no próximo jogo', () => {
    jogo.olhar(true, 0);
    jogo.guardar('a');
    expect(jogo.mudar(false, 1000)).toEqual(['a']);
    jogo.olhar(true, 4000);
    expect(jogo.ligado).toBe(false);
    jogo.olhar(false, 4000 + SAIU_DO_JOGO_MS + 1);
    jogo.olhar(true, 60_000);
    expect(jogo.ligado).toBe(true);
    expect(mudancas.at(-2)).toEqual(['saiu', []]);
  });
  it('pedido pela pessoa não acaba quando o jogo sai da frente, só quando é esquecido', () => {
    jogo.mudar(true, 0);
    jogo.olhar(true, 1000);
    jogo.olhar(false, 1_000_000);
    expect(jogo.estado().porque).toBe('pedido');
    jogo.olhar(null, JOGO_ESQUECIDO_MS + 1);
    expect(jogo.ligado).toBe(false);
  });
  it('desligar o automático tira na hora', () => { jogo.olhar(true, 0); jogo.olhar(null, 1); expect(jogo.ligado).toBe(false); });
});

it.each([
  ['modo jogo', true], ['liga o modo jogo', true], ['Entra no modo gamer, por favor', true], ['vou jogar', true], ['to jogando', true],
  ['sai do modo jogo', false], ['parei de jogar', false], ['desliga o modo jogo', false], ['pronto, terminei de jogar', false],
])('"%s"', (t, ligar) => expect(interpretar(t, new Date())).toMatchObject({ acao: 'modo_jogo', args: { ligar } }));
it.each([
  ['não entra sozinho no modo jogo', 'não'], ['para de entrar no modo jogo sozinho', 'não'], ['entra sozinho no modo jogo quando eu estiver jogando', 'sim'], ['desliga o modo jogo automático', 'não'], ['entra no modo jogo quando eu abrir um jogo', 'sim'], ['liga o modo jogo automático', 'sim'],
])('"%s"', (t, valor) => expect(interpretar(t, new Date())).toMatchObject({ acao: 'ajustar', args: { opcao: 'jogo_sozinho', valor } }));
it.each(['vou jogar bola amanhã', 'abre o jogo', 'qual jogo eu devo jogar', 'me lembra de jogar o lixo fora'])('"%s" não é modo jogo', (t) => expect(interpretarJogo(t)).toBeNull());

it('vem ligado e a configuração aceita só sim ou não', () => {
  expect(configPadrao().jogoSozinho).toBe(true);
  expect(juntarConfig(configPadrao(), { jogoSozinho: 'x' }).jogoSozinho).toBe(true);
  expect(juntarConfig(configPadrao(), { jogoSozinho: false }).jogoSozinho).toBe(false);
});

it('jogando, a rotina espera e o lembrete sai marcado como urgente', async () => {
  let hora = new Date(2026, 11, 30, 10, 0);
  const deposito = new Deposito();
  const saidas: DoServidor[] = [];
  const assistente = new Assistente({
    deposito, registro: new Registro([...ferramentasDoDia(), ...ferramentasDeJogo(jogo)]), agora: () => hora, nomeProvedor: (id) => id, jogando: () => jogo.ligado,
    emitir: (m) => saidas.push(m), provedor: async () => { throw new Error('sem IA'); },
  });
  deposito.mudar((d) => {
    d.lembretes.push({ id: 'l', texto: 'tirar o bolo', quando: new Date(2026, 11, 30, 10, 5).toISOString(), avisado: false });
    d.rotinas.push({ id: 'r', nome: 'pausa', passos: ['que horas são'], hora: '10:05', dias: [0, 1, 2, 3, 4, 5, 6], ligada: true, criadaEm: hora.toISOString() });
  });
  await assistente.falar('1', 'vou jogar');
  hora = new Date(2026, 11, 30, 10, 5, 1);
  assistente.tique();
  expect(saidas.filter((s) => s.tipo === 'aviso')).toEqual([expect.objectContaining({ titulo: 'Lembrete', urgente: true })]);
  expect(saidas.some((s) => s.tipo === 'rotina')).toBe(false);
  await assistente.falar('2', 'parei de jogar');
  assistente.tique();
  expect(saidas.some((s) => s.tipo === 'rotina')).toBe(true);
});
