import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { atalhosDaBarra } from '../nucleo/atalhos';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { esquema } from '../nucleo/esquema';
import { Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import { CORRIJA, falaDoPedido, pedidoNoProjeto, temOQueCorrigir } from '../nucleo/noProjeto';
import { pedidoDePlano } from '../nucleo/plano';
import type { DoServidor } from '../nucleo/protocolo';
import type { Passo, PedidoPasso } from '../nucleo/provedores/tipos';

describe('o que é um pedido sobre o código', () => {
  it.each([['/revisar', 'revisar', ''], ['/review o último commit', 'revisar', 'o último commit'], ['/iniciar', 'iniciar', ''], ['/init D:\\site', 'iniciar', 'D:\\site'], ['/Iniciar', 'iniciar', '']])('%s', (t, fazer, resto) => expect(pedidoNoProjeto(t)).toEqual({ fazer, resto }));
  it.each(['revisa as mudanças do projeto', 'Revisa o código que eu mudei', 'confere as minhas alterações antes de commitar', 'revisa o meu último commit', 'faz um code review da minha branch', 'dá uma olhada no que eu mudei no projeto'.replace('no que', 'nas mudanças que').replace('eu mudei no', 'eu fiz no'), 'procura bugs no último commit'])('revisa: %s', (t) => expect(pedidoNoProjeto(t)?.fazer).toBe('revisar'));
  it.each(['cria o AGENTS.md deste projeto', 'escreve o CLAUDE.md', 'atualiza o AGENTS.md do site', 'faz um agents.md para esse projeto'])('inicia: %s', (t) => expect(pedidoNoProjeto(t)?.fazer).toBe('iniciar'));
  it.each(['revisa esse texto', 'revisa as mudanças do contrato', 'revisa o roteiro', 'cria um arquivo claude.md com o texto oi', 'abre o AGENTS.md', 'iniciar o modo live', '/iniciante', 'o que mudou no projeto?', 'faz o commit', 'inicia o cronômetro'])('outra coisa: %s', (t) => expect(pedidoNoProjeto(t)).toBeNull());
  it.each(['/commit', '/commitar só a página', '/Commit'])('commit: %s', (t) => expect(pedidoNoProjeto(t)?.fazer).toBe('commit'));
  it.each(['/commits', '/committer'])('não é commit: %s', (t) => expect(pedidoNoProjeto(t)).toBeNull());
  it.each(['/pr', '/PR para a develop', '/pull-request', 'abre um PR disso', 'Abre um pull request', 'cria um PR com essas mudanças', 'manda isso num PR', 'sobe um pr pra main', 'faz o PR'])('pull request: %s', (t) => expect(pedidoNoProjeto(t)?.fazer).toBe('pr'));
  it.each(['/prs', '/projeto', 'abre o PR 12', 'abre o PR #12', 'abre o PR no navegador', 'como está o PR?', 'abre o projeto', 'faz um prato de comida', 'cria um prazo'])('não é pull request: %s', (t) => expect(pedidoNoProjeto(t)).toBeNull());
  it('o que a pessoa disse vai inteiro, e o Corrigir não vira outra coisa', () => {
    expect(falaDoPedido({ fazer: 'revisar', resto: 'a branch' })).toBe('Revise o que mudou no código deste projeto. a branch');
    expect(interpretar(CORRIJA, new Date())).toBeNull(); expect(pedidoNoProjeto(CORRIJA)).toBeNull(); expect(pedidoDePlano(CORRIJA)).toBeNull();
    expect([temOQueCorrigir('Nada para corrigir: olhei os 3 arquivos.'), temOQueCorrigir('**Nada para corrigir.** Olhei tudo.'), temOQueCorrigir('1. `conta.ts:4` soma errado.')]).toEqual([false, false, true]);
  });
  it('na barra: em um projeto com pasta já vai, fora dele falta dizer onde', () => {
    const r = (projeto: string, pasta: string) => ({ projetos: [{ id: 'p1', nome: 'Site', instrucoes: '', pasta, seguirGuia: false, criadoEm: '' }], projeto, habilidades: { ligadas: [], suas: [] }, rotinas: [] }) as never;
    const faz = (x: never, id: string) => atalhosDaBarra(x).find((a) => a.id === id)?.faz;
    expect(faz(r('p1', '/site'), 'revisar')).toEqual({ tipo: 'pedir', texto: '/revisar' });
    expect(faz(r('p1', ''), 'iniciar')).toEqual({ tipo: 'escrever', texto: '/iniciar ' });
    expect(faz(r('', '/site'), 'revisar')).toEqual({ tipo: 'escrever', texto: '/revisar ' });
  });
});

describe('o pedido inteiro', () => {
  const fez = vi.fn();
  let deposito: Deposito; let saidas: DoServidor[]; let pedidos: PedidoPasso[]; let roda: (n: number) => Passo; let assistente: Assistente;
  const chamar = (nome: string, args = {}): Passo => ({ texto: '', chamadas: [{ id: 'c', nome, args }] });
  const dizer = (texto: string): Passo => ({ texto, chamadas: [] });
  const resposta = () => saidas.findLast((s) => s.tipo === 'resposta') as Extract<DoServidor, { tipo: 'resposta' }>;
  const montar = (pasta: string, ferramentas = ['criar_arquivo', 'ler_arquivo', 'ver_mudancas']) => {
    const f = (nome: string, extra: Partial<Ferramenta> = {}): Ferramenta => ({ nome, titulo: nome, descricao: '', grupo: 'arquivos', nivel: 'livre', parametros: esquema({ pasta: { type: 'string', description: '' } }), executar: (a) => { fez(nome, a.pasta); return { texto: `feito ${nome}` }; }, ...extra });
    const todas = [f('criar_arquivo'), f('ler_arquivo', { soLeitura: true }), f('ver_mudancas', { soLeitura: true, naPasta: true }), f('gravar_commit', { naPasta: true }), f('abrir_pr', { naPasta: true }), f('rodar_comando')].filter((x) => ferramentas.includes(x.nome));
    assistente = new Assistente({
      deposito, registro: new Registro(todas), emitir: (m: DoServidor) => saidas.push(m), nomeProvedor: (id: string) => id, ...(pasta ? { terminal: { pasta: () => pasta } } : {}),
      provedor: () => ({ passo: async (p: PedidoPasso) => { pedidos.push({ ...p, mensagens: [...p.mensagens] }); const r = roda(pedidos.length); if (r.texto) p.aoTexto(r.texto); return r; } }) as never,
    } as never);
  };
  beforeEach(() => { fez.mockClear(); saidas = []; pedidos = []; deposito = new Deposito(); deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama', autonomo: 'tudo' }); }); });

  it('commit só lê o código e grava, e recusa outra ação', async () => {
    montar('/site', ['criar_arquivo', 'ler_arquivo', 'ver_mudancas', 'gravar_commit', 'rodar_comando']);
    roda = (n) => (n === 1 ? chamar('ver_mudancas') : n === 2 ? chamar('rodar_comando') : n === 3 ? chamar('gravar_commit') : dizer('Gravei "Arruma", com 1 arquivo.'));
    await assistente.falar('a', '/commit');
    expect(pedidos[0]!.ferramentas.map((f) => f.nome)).toEqual(['ler_arquivo', 'ver_mudancas', 'gravar_commit']);
    expect(JSON.stringify(pedidos[0])).toContain('A pessoa quer um commit');
    expect(fez.mock.calls).toEqual([['ver_mudancas', '/site'], ['gravar_commit', '/site']]);
    expect(resposta().plano).toBeUndefined();
  });

  it('pull request grava o que faltou, abre, e recusa outra ação', async () => {
    montar('/site', ['criar_arquivo', 'ver_mudancas', 'gravar_commit', 'abrir_pr', 'rodar_comando']);
    roda = (n) => (n === 1 ? chamar('rodar_comando') : n === 2 ? chamar('gravar_commit') : n === 3 ? chamar('abrir_pr') : dizer('Abri o pull request #7.'));
    await assistente.falar('a', '/pr');
    expect(pedidos[0]!.ferramentas.map((f) => f.nome)).toEqual(['ver_mudancas', 'gravar_commit', 'abrir_pr']);
    expect(JSON.stringify(pedidos[0])).toContain('A pessoa quer um pull request');
    expect(JSON.stringify(pedidos[1])).toContain('Neste pedido você só grava commits');
    expect(fez.mock.calls).toEqual([['gravar_commit', '/site'], ['abrir_pr', '/site']]);
  });

  it('revisar olha a pasta certa, não muda nada e oferece corrigir', async () => {
    montar('/site');
    roda = (n) => (n === 1 ? chamar('ver_mudancas') : n === 2 ? chamar('criar_arquivo') : dizer('1. conta.ts:1 subtrai em vez de somar.'));
    await assistente.falar('a', '/revisar');
    expect(pedidos[0]!.ferramentas.map((f) => f.nome)).toEqual(['ler_arquivo', 'ver_mudancas']);
    expect(JSON.stringify(pedidos[0])).toContain('Comece por ver_mudancas');
    expect(fez.mock.calls).toEqual([['ver_mudancas', '/site']]);
    expect(resposta()).toMatchObject({ texto: '1. conta.ts:1 subtrai em vez de somar.', plano: 'revisao' });
    roda = (n) => (n === pedidos.length && n === 4 ? chamar('criar_arquivo') : dizer('Arrumei.'));
    await assistente.falar('b', CORRIJA);
    expect(fez).toHaveBeenLastCalledWith('criar_arquivo', undefined);
    expect(resposta().plano).toBeUndefined();
  });
  it('sem nada para corrigir, não oferece', async () => {
    montar('/site'); roda = () => dizer('Nada para corrigir. Olhei os 2 arquivos que mudaram.');
    await assistente.falar('a', 'revisa as mudanças do projeto');
    expect(resposta().plano).toBeUndefined();
  });
  it('iniciar pode escrever, e leva o roteiro', async () => {
    montar('/site'); roda = (n) => (n === 1 ? chamar('criar_arquivo') : dizer('Criei o AGENTS.md.'));
    await assistente.falar('a', '/iniciar');
    expect(JSON.stringify(pedidos[0])).toContain('Escreva o AGENTS.md deste projeto.'); expect(JSON.stringify(pedidos[0])).toContain('Não invente comando nem regra');
    expect(fez).toHaveBeenCalledWith('criar_arquivo', undefined); expect(resposta().plano).toBeUndefined();
  });
  it('sem pasta, sem IA ou no celular, explica', async () => {
    roda = () => dizer('oi');
    montar(''); await assistente.falar('a', '/revisar'); expect(resposta().texto).toContain('Em qual pasta?');
    await assistente.falar('b', '/revisar Documentos/site'); expect(resposta().texto).toBe('oi');
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'comandos' }); });
    await assistente.falar('c', '/iniciar D:\\site'); expect(resposta().texto).toContain('preciso de uma IA');
    montar('', ['ler_arquivo']); await assistente.falar('d', '/revisar'); expect(resposta().texto).toContain('na janela do computador');
  });
});
