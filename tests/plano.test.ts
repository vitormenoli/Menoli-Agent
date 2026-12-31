import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { ferramentaDeEtapas } from '../nucleo/ferramentas/etapas';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import { APROVEI, MODO_PLANO, pedidoDePlano, SO_PLANEJE } from '../nucleo/plano';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';

describe('quando a pessoa quer só o plano', () => {
  it('pela barra, com ou sem o pedido junto', () => {
    expect(pedidoDePlano('/planejar arrumar o site\ne o blog')).toBe('arrumar o site\ne o blog');
    expect(pedidoDePlano('/Plano a festa')).toBe('a festa');
    expect(pedidoDePlano('/planejar')).toBe('');
  });
  it('pelo jeito de falar', () => {
    for (const t of ['só planeja a mudança do site', 'Só me faz o plano da faxina nos downloads.', 'planeja a organização da pasta Vídeos, sem mexer em nada', 'faz um plano para arrumar o login, mas não muda nada ainda', 'Antes de fazer qualquer coisa, me mostra o plano da migração', 'monta um plano pra live antes de começar'])
      expect(pedidoDePlano(t), t).toBe(t);
  });
  it('planejar de verdade continua sendo um pedido comum', () => {
    for (const t of ['planeja o vídeo da semana comigo', 'faz um plano de estudos e salva na mesa', 'qual é o plano para hoje?', 'só planejei isso ontem', 'cria a tarefa planejar a viagem', '/planejamento', 'faz o plano e já executa', 'pode fazer sem mexer em nada'])
      expect(pedidoDePlano(t), t).toBeNull();
  });
  it('o sim dela não vira outra coisa', () => {
    expect(interpretar(APROVEI, new Date())).toBeNull();
    expect(pedidoDePlano(APROVEI)).toBeNull();
  });
});

describe('o pedido inteiro', () => {
  const criar = vi.fn();
  const ler = vi.fn();
  let deposito: Deposito;
  let saidas: DoServidor[];
  let pedidos: PedidoPasso[];
  let roda: (n: number) => Passo;
  let assistente: Assistente;
  const chamar = (nome: string, args = {}): Passo => ({ texto: '', chamadas: [{ id: 'c', nome, args }] });
  const resposta = () => saidas.findLast((s) => s.tipo === 'resposta') as Extract<DoServidor, { tipo: 'resposta' }>;
  beforeEach(() => {
    criar.mockClear(); ler.mockClear();
    deposito = new Deposito();
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama', autonomo: 'tudo' }); });
    saidas = []; pedidos = [];
    const base: Ferramenta = { nome: 'criar_arquivo', titulo: 'Criar arquivo', descricao: '', grupo: 'arquivos', nivel: 'livre', parametros: esquema(), executar: () => { criar(); return { texto: 'Criei.' }; } };
    const olhar: Ferramenta = { ...base, nome: 'ler_arquivo', titulo: 'Ler arquivo', soLeitura: true, executar: () => { ler(); return { texto: 'conteúdo' }; } };
    assistente = new Assistente({
      deposito, registro: new Registro([ferramentaDeEtapas(), base, olhar]), emitir: (m: DoServidor) => saidas.push(m), nomeProvedor: (id: string) => id,
      provedor: () => ({ passo: async (p: PedidoPasso) => { pedidos.push({ ...p, mensagens: [...p.mensagens] }); const r = roda(pedidos.length); if (r.texto) p.aoTexto(r.texto); return r; } }) as never,
    } as never);
  });

  it('lê, mas não mexe em nada nem com tudo permitido, e a resposta diz que é um plano', async () => {
    roda = (n) => (n === 1 ? chamar('ler_arquivo') : n === 2 ? chamar('criar_arquivo') : { texto: '1. Criar o arquivo.', chamadas: [] });
    await assistente.falar('a', '/planejar arrumar o site');
    expect(pedidos[0]!.ferramentas.map((f) => f.nome)).toEqual(['ler_arquivo']);
    expect(JSON.stringify(pedidos[0])).toContain(MODO_PLANO.slice(0, 40));
    expect(ler).toHaveBeenCalledOnce();
    expect(criar).not.toHaveBeenCalled();
    expect(resposta()).toMatchObject({ texto: '1. Criar o arquivo.', plano: true });
  });
  it('se procura a ferramenta de criar, ouve que agora é só o plano', async () => {
    roda = (n) => (n === 1 ? chamar('pegar_ferramentas', { nomes: 'criar_arquivo' }) : { texto: '1. Criar o arquivo.', chamadas: [] });
    await assistente.falar('a', '/planejar arrumar o site');
    expect(pedidos[1]!.mensagens.at(-1)).toMatchObject({ papel: 'ferramentas', resultados: [{ texto: SO_PLANEJE }] });
  });
  it('pensou até acabar o espaço: tenta de novo sem raciocinar, uma vez', async () => {
    roda = (n) => (n === 1 ? { texto: '', chamadas: [], cortado: true } : { texto: 'Aqui está.', chamadas: [] });
    await assistente.falar('a', 'me explica o site');
    expect(pedidos.map((p) => p.semPensar)).toEqual([undefined, true]);
    expect(resposta().texto).toBe('Aqui está.');
    pedidos = []; roda = () => ({ texto: '', chamadas: [], cortado: true });
    await assistente.falar('b', 'me explica o site');
    expect(pedidos).toHaveLength(2);
  });
  it('depois do sim, faz, e a resposta já não é plano', async () => {
    roda = () => ({ texto: '1. Criar o arquivo.', chamadas: [] });
    await assistente.falar('a', 'só planeja a criação do arquivo');
    roda = (n) => (n === 2 ? chamar('criar_arquivo') : { texto: 'Pronto.', chamadas: [] });
    await assistente.falar('b', APROVEI);
    expect(criar).toHaveBeenCalledOnce();
    expect(resposta().plano).toBeUndefined();
    expect(JSON.stringify(pedidos.at(-1))).toContain('1. Criar o arquivo.');
  });
  it('sem pedido junto ou sem IA, explica', async () => {
    await assistente.falar('a', '/planejar');
    expect(resposta().texto).toContain('O que você quer que eu planeje?');
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'comandos' }); });
    await assistente.falar('b', '/planejar cria a tarefa lavar o carro');
    expect(resposta().texto).toContain('preciso de uma IA');
    expect(deposito.ler().tarefas).toEqual([]);
  });
});
