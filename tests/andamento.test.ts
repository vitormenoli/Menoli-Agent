import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Andamento, interpretarAcompanhar, mexerNoQuadro, quadro, quemEOQue, resumoDoQuadro, type DeOnde, type Tarefa } from '../nucleo/andamento';
import { AJUDANTE_DOS_PAINEIS } from '../nucleo/paineis';
import { AJUDANTE_DA_RONDA } from '../nucleo/ronda';
import { ferramentaDeAcompanhar } from '../nucleo/ferramentas/acompanhar';
import type { DoServidor, Retrato } from '../nucleo/protocolo';

let agora: Date;
let a: Andamento;
const mudou = vi.fn();
const parar = vi.fn();
const andar = (s: number): void => { agora = new Date(agora.getTime() + s * 1000); };
let pedido: DeOnde['pedido'];
const conta = (m: DoServidor, mais: Partial<DeOnde> = {}): void => a.ouvir(m, { cena: 'janela', pedido, parou: false, passageira: false, parar, ...mais });
const comecar = (id: string, voce: string, mais: Partial<DeOnde> = {}): void => { pedido = { id, voce }; conta({ tipo: 'estado', estado: 'pensando' }, mais); };
const passo = (ferramenta: string, titulo: string, mais: Partial<DeOnde> = {}): void => conta({ tipo: 'passo', id: pedido!.id, ferramenta, titulo }, mais);
const acabar = (texto: string, mais: Partial<DeOnde> = {}, erro = false): void => { conta({ tipo: 'resposta', id: pedido!.id, texto, ...(erro ? { erro } : {}) }, mais); pedido = null; conta({ tipo: 'estado', estado: 'dormindo' }, mais); };
const pedidos = () => a.estado().pedidos;

beforeEach(() => { agora = new Date('2027-01-01T07:00:00Z'); pedido = null; mudou.mockReset(); parar.mockReset(); a = new Andamento({ mudou, agora: () => agora }); });

describe('em que pé está cada pedido', () => {
  it('acompanha do começo ao fim, com o que ele faz agora', () => {
    comecar('1', 'cria um site  de receitas\ncom busca');
    expect(pedidos()).toMatchObject([{ id: '1', titulo: 'cria um site de receitas com busca', estado: 'andamento', agora: 'Pensando' }]);
    passo('criar_arquivo', 'Criando index.html');
    conta({ tipo: 'etapas', id: '1', etapas: [{ texto: 'Página', estado: 'feita' }, { texto: 'Busca', estado: 'agora' }] });
    expect(pedidos()[0]).toMatchObject({ agora: 'Criando index.html', etapas: [{ estado: 'feita' }, { estado: 'agora' }] });
    passo('rodar_comando', 'Conferindo com npm test');
    expect(pedidos()[0]!.estado).toBe('analise');
    passo('editar_arquivo', 'Mudando busca.js');
    expect(pedidos()[0]!.estado).toBe('andamento');
    acabar('Pronto.', { conversa: 'c1' });
    expect(pedidos()).toMatchObject([{ estado: 'concluida', agora: '', conversa: 'c1' }]);
    expect(pedidos()[0]!.fim).toBeDefined();
  });

  it('com um cartão aberto, espera a pessoa, e volta a andar depois dela', () => {
    comecar('1', 'apaga a pasta');
    conta({ tipo: 'confirmacao', pedido: { id: 'k', titulo: 'Apagar', detalhe: '' } });
    expect(pedidos()[0]!.estado).toBe('esperando');
    conta({ tipo: 'confirmacao_fim', id: 'k' });
    expect(pedidos()[0]!.estado).toBe('andamento');
  });

  it('uma conversa rápida não fica no quadro; a que demorou, fica', () => {
    comecar('1', 'oi'); acabar('Oi!');
    expect(pedidos()).toEqual([]);
    comecar('2', 'explica buraco negro'); andar(25); acabar('É assim...');
    expect(pedidos()).toMatchObject([{ id: '2', estado: 'concluida' }]);
  });

  it('separa o que deu erro do que foi parado', () => {
    comecar('1', 'lê o site'); acabar('Sem internet.', {}, true);
    comecar('2', 'clica em comprar'); passo('usar_navegador', 'Abrindo a loja'); acabar('Parei.', { parou: true });
    comecar('3', 'faz o relatório'); passo('ler_arquivo', 'Lendo'); pedido = null; conta({ tipo: 'estado', estado: 'dormindo' });
    expect(pedidos().map((p) => [p.id, p.estado])).toEqual([['3', 'cancelada'], ['2', 'cancelada'], ['1', 'erro']]);
  });

  it('um pedido novo por cima do outro para o primeiro', () => {
    comecar('1', 'faz o relatório'); passo('ler_arquivo', 'Lendo');
    comecar('2', 'esquece, abre o YouTube');
    expect(pedidos().map((p) => [p.id, p.estado])).toEqual([['2', 'andamento'], ['1', 'cancelada']]);
  });

  it('diz quando está no navegador, e só enquanto está', () => {
    comecar('1', 'compara preços'); passo('usar_navegador', 'Abrindo a loja');
    expect(pedidos()[0]!.navegador).toBe(true);
    passo('criar_arquivo', 'Criando a tabela');
    expect(pedidos()[0]!.navegador).toBeUndefined();
  });

  it('a conversa temporária aparece trabalhando e não deixa nada depois', () => {
    comecar('1', 'um segredo', { passageira: true }); passo('ler_pagina', 'Lendo', { passageira: true });
    expect(pedidos()).toHaveLength(1);
    acabar('Pronto.', { passageira: true });
    expect(pedidos()).toEqual([]);
  });

  it('várias conversas ao mesmo tempo, e parar só uma', () => {
    const outro = vi.fn();
    comecar('1', 'um'); const p1 = pedido;
    comecar('2', 'dois', { cena: 'celular-1', por: 'celular', parar: outro });
    expect(pedidos().map((p) => [p.id, p.por])).toEqual([['1', undefined], ['2', 'celular']]);
    expect(a.parar('2')).toBe(true);
    expect(outro).toHaveBeenCalledOnce();
    expect(parar).not.toHaveBeenCalled();
    expect(a.parar('nao-existe')).toBe(false);
    pedido = p1;
    a.mudouDeLugar('janela', 'janela');
    expect(pedidos()[0]!.fundo).toBe('janela');
    a.mudouDeLugar('janela', undefined);
    expect(pedidos()[0]!.fundo).toBeUndefined();
  });

  it('apagar a conversa tira o que ela pediu, e limpar tira só o que acabou', () => {
    comecar('1', 'um'); passo('x', 'X'); acabar('ok', { conversa: 'c1' });
    comecar('2', 'dois'); passo('x', 'X'); acabar('ok', { conversa: 'c2' });
    a.esquecer('c1');
    expect(pedidos().map((p) => p.id)).toEqual(['2']);
    comecar('3', 'três');
    a.limpar(['agente-velho']);
    expect(pedidos().map((p) => p.id)).toEqual(['3']);
    expect(a.estado().marcas).toEqual({ 'agente-velho': 'fora' });
  });

  it('não cresce para sempre', () => {
    for (let i = 0; i < 90; i++) { comecar(`p${i}`, `pedido ${i}`); passo('x', 'X'); acabar('ok'); }
    expect(pedidos()).toHaveLength(40);
    expect(pedidos()[0]!.id).toBe('p89');
  });
});

describe('o quadro junta tudo', () => {
  const r = (mais: object): Parameters<typeof quadro>[0] => ({ equipe: { agentes: [], trabalhos: [] }, servicos: [], comandos: [], corte: null, ...mais } as unknown as Retrato);
  const trabalho = (id: string, estado: string, mais: object = {}) => ({ id, agente: `a-${id}`, nome: 'Revisor', pedido: `olha ${id}`, pasta: '', estado, andamento: 'Lendo', passos: 3, inicio: '2027-01-01T07:00:00Z', ...mais });

  it('põe na frente quem espera a pessoa, e o que acabou por último antes', () => {
    const t = quadro(r({
      andamento: { pedidos: [{ id: '1', titulo: 'um', estado: 'andamento', agora: 'Pensando', inicio: '2027-01-01T07:00:00Z' }], marcas: {} },
      equipe: { agentes: [], trabalhos: [trabalho('x', 'esperando'), trabalho('y', 'pronto', { fim: '2027-01-01T07:05:00Z' }), trabalho('z', 'pronto', { fim: '2027-01-01T07:09:00Z' })] },
      servicos: [{ id: 's', agente: 'claude-code', pasta: '', pedido: 'arruma', estado: 'erro', andamento: '', inicio: '2027-01-01T07:00:00Z' }],
      comandos: [{ numero: 4, comando: 'npm run dev', pasta: 'D:\\site', inicio: Date.parse('2027-01-01T07:01:00Z') }], corte: { nome: 'aula.mp4', feito: 0.42 },
    }));
    expect(t.map((x) => x.id)).toEqual(['x', 'comando-4', '1', 'corte', 'z', 'y', 's']);
    expect(t.find((x) => x.id === 's')).toMatchObject({ quem: 'Claude Code', estado: 'erro' });
    expect(t.find((x) => x.id === 'corte')!.agora).toBe('42%');
    expect(resumoDoQuadro(t)).toBe('3 em andamento e 1 esperando você');
  });

  it('dos ajudantes dele aparece o assunto, e nunca o pedido escrito para a IA', () => {
    const t = (agente: string, pedido: string) => quemEOQue({ agente, nome: 'Vender o carro', pedido });
    expect(t('obj-1', 'A pessoa tem este objetivo: "Vender o carro".')).toEqual({ quem: 'Objetivo', titulo: 'Vender o carro' });
    expect(t(AJUDANTE_DA_RONDA, 'Agora é sexta.')).toEqual({ quem: 'Ronda', titulo: 'Olhando o que mudou' });
    expect(t(AJUDANTE_DOS_PAINEIS, '')).toEqual({ quem: 'Painel', titulo: 'Buscando uma informação' });
    expect(t('a1', 'revisa o site')).toEqual({ quem: 'Vender o carro', titulo: 'revisa o site' });
  });

  it('o que ficou em uma cópia do projeto fica em análise até a pessoa olhar, e depois sai com a limpeza', () => {
    const equipe = { agentes: [], trabalhos: [trabalho('x', 'pronto', { onde: 'Ficou na branch menoli/revisor.', fim: '2027-01-01T07:05:00Z' })] };
    const com = (marcas: object) => quadro(r({ equipe, andamento: { pedidos: [], marcas } }));
    expect(com({})).toMatchObject([{ estado: 'analise', agora: 'Ficou na branch menoli/revisor.' }]);
    expect(com({ x: 'olhada' })).toMatchObject([{ estado: 'concluida' }]);
    expect(com({ x: 'fora' })).toEqual([]);
    expect(resumoDoQuadro(com({}))).toBe('1 em análise');
    expect(resumoDoQuadro([] as Tarefa[])).toBe('');
  });
});

describe('pedir para ver', () => {
  it.each(['o que você está fazendo?', 'O que voce ta fazendo agora', 'mostra as suas tarefas', 'quero ver o que você está fazendo', 'como andam as suas tarefas?', 'abre o quadro de tarefas'])('"%s" abre as tarefas', (t) => { expect(interpretarAcompanhar(t)).toEqual({ acao: 'acompanhar', args: { ver: 'tarefas' } }); });
  it.each(['quero ver o seu navegador', 'mostra o seu navegador ao vivo', 'deixa eu ver o navegador do menoli'])('"%s" abre o navegador', (t) => { expect(interpretarAcompanhar(t)).toEqual({ acao: 'acompanhar', args: { ver: 'navegador' } }); });
  it.each(['mostra as minhas tarefas', 'quais são as tarefas de hoje?', 'abre o navegador', 'o que você está fazendo com a minha planilha de gastos?', 'o que os agentes estão fazendo?', 'cria uma tarefa para amanhã'])('"%s" é outra coisa', (t) => { expect(interpretarAcompanhar(t)).toBeNull(); });
  it('usa o nome que a pessoa deu', () => { expect(interpretarAcompanhar('quero ver o navegador da Lia', 'Lia')).toMatchObject({ args: { ver: 'navegador' } }); });
});

describe('a ferramenta', () => {
  const t = (mais: Partial<Tarefa>): Tarefa => ({ id: '1', tipo: 'pedido', titulo: 'cria o site', estado: 'andamento', agora: 'Criando index.html', inicio: '2027-01-01T07:00:00Z', ...mais });
  const usar = async (ver: string, tarefas: Tarefa[], navegador = true) => { const mostrar = vi.fn(); const r = await ferramentaDeAcompanhar({ tarefas: () => tarefas, mostrar, navegador: () => navegador }).executar({ ver }, { pedido: '' } as never); return { ...r, abriu: mostrar.mock.calls.flat() as string[] }; };
  it('abre a tela e conta primeiro o que espera a pessoa', async () => {
    const r = await usar('tarefas', [t({}), t({ id: '2', titulo: 'apaga a pasta', estado: 'esperando', agora: 'Apagar?' })]);
    expect(r).toMatchObject({ abriu: ['tarefas'], texto: '1 em andamento e 1 esperando você. apaga a pasta: Apagar?.' });
    expect(r.paraIa).toContain('Em andamento: cria o site (agora: Criando index.html)');
  });
  it('sem nada andando, diz isso e não inventa', async () => {
    expect(await usar('tarefas', [])).toMatchObject({ texto: 'Não estou fazendo nada agora.' });
    expect((await usar('tarefas', [t({ estado: 'concluida', fim: '2027-01-01T07:01:00Z', agora: '' })])).texto).toMatch(/já terminei está na tela/);
  });
  it('onde não existe navegador, mostra as tarefas', async () => {
    expect((await usar('navegador', [])).abriu).toEqual(['navegador']);
    expect((await usar('navegador', [], false)).abriu).toEqual(['tarefas']);
  });
});

describe('os botões do quadro', () => {
  it('param, marcam como vista e limpam só o que acabou', () => {
    comecar('1', 'um');
    const outras = (): Tarefa[] => [...quadro({ equipe: { agentes: [], trabalhos: [] }, servicos: [], comandos: [], corte: null, andamento: a.estado() } as unknown as Retrato), { id: 's1', tipo: 'servico', titulo: 's', estado: 'concluida', agora: '', inicio: '' } as unknown as Tarefa, { id: 's2', tipo: 'servico', titulo: 's', estado: 'andamento', agora: '', inicio: '' } as unknown as Tarefa];
    mexerNoQuadro(a, { tipo: 'quadro', fazer: 'parar', id: 'nao-existe' }, outras); expect(parar).not.toHaveBeenCalled();
    mexerNoQuadro(a, { tipo: 'quadro', fazer: 'parar', id: '1' }, outras); expect(parar).toHaveBeenCalledTimes(1);
    mexerNoQuadro(a, { tipo: 'quadro', fazer: 'olhei', id: 'x' }, outras);
    for (const id of [7, '', 'a'.repeat(101), undefined]) mexerNoQuadro(a, { tipo: 'quadro', fazer: 'olhei', id } as never, outras);
    mexerNoQuadro(a, { tipo: 'quadro', fazer: 'limpar' }, outras);
    expect(a.estado().marcas).toEqual({ x: 'olhada', s1: 'fora' });
    expect(pedidos()).toHaveLength(1);
  });
});
