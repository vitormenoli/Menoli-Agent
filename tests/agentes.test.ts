import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Agentes, agentesDoDisco, configDoAgente, falouDoAgente, guardarAgente, interpretarAgentes, lerAgente, MAX_JUNTOS, serveAoAgente, type Agente, type AgenteNovo, type CopiaDoProjeto, type TrabalhoDeAgente } from '../nucleo/agentes';
import { Assistente } from '../nucleo/assistente';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { agenteSoPrometido, naoChamei } from '../nucleo/disseQueFez';
import { esquema } from '../nucleo/esquema';
import { ferramentasDosAgentes, pediuCopia, mexerNosAgentes } from '../nucleo/ferramentas/agentes';
import { ErroFerramenta, Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import type { DoServidor, PedidoConfirmacao } from '../nucleo/protocolo';
import type { Passo, PedidoPasso, Provedor } from '../nucleo/provedores/tipos';
import type { Config } from '../nucleo/tipos';
import { DepositoEmArquivo } from '../servidor/armazenamento';

const passo = (texto: string, ...chamadas: Array<[string, Record<string, unknown>]>): Passo => ({ texto, chamadas: chamadas.map(([nome, args], i) => ({ id: `c${i}`, nome, args })) }) as Passo;
const base: AgenteNovo = { nome: 'Revisor', faz: 'Revisa código', instrucoes: 'Seja curto.', cerebro: '', modelo: '', pasta: 'C:\\projeto', grupos: ['terminal', 'arquivos'] };
const espera = async (certo: () => boolean) => { for (let i = 0; i < 200; i++) { if (certo()) return; await new Promise((ok) => setTimeout(ok, 5)); } throw new Error('não aconteceu'); };

/** Um PC de mentira: o comando só anota onde rodou. */
function montar(roteiro: (p: PedidoPasso, vez: number) => Passo | Promise<Passo>, config: Record<string, unknown> = {}, copiar?: (pasta: string, nome: string) => Promise<CopiaDoProjeto>) {
  const deposito = new Deposito();
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama', ...config }); });
  const rodou: Array<{ comando: string; pasta: unknown; total: boolean }> = [];
  const pedidos: PedidoPasso[] = [];
  const configs: Config[] = [];
  const saiu: DoServidor[] = [];
  const fim: Array<{ t: Readonly<TrabalhoDeAgente>; externo: boolean; entregue: 'aqui' | 'longe' | false }> = [];
  const f = (nome: string, grupo: Ferramenta['grupo'], mais: Partial<Ferramenta> = {}): Ferramenta => ({ nome, titulo: nome, descricao: nome, grupo, nivel: 'livre', parametros: esquema({}), executar: () => ({ texto: 'ok' }), ...mais });
  const lista: Ferramenta[] = [
    f('rodar_comando', 'terminal', {
      nivel: 'confirmar', nivelMinimo: 'confirmar', exigeSempre: () => 'É um comando.', naPasta: true, titulo: 'Rodar um comando',
      parametros: esquema({ comando: { type: 'string', description: 'c' }, pasta: { type: 'string', description: 'p' } }, ['comando']),
      detalhe: (a) => `${String(a.comando)} em ${String(a.pasta)}`, executar: (a, ctx) => { rodou.push({ comando: String(a.comando), pasta: a.pasta, total: ctx.total === true }); return { texto: 'rodou' }; },
    }),
    f('ler_pagina', 'pc', { executar: () => ({ texto: 'página', externo: true }) }), f('ler_arquivo', 'arquivos'), f('ajustar', 'ajustes'), f('usar_tela', 'tela'), f('salvar_rotina', 'dia'), f('mandar_servico', 'agentes'),
  ];
  let vez = 0;
  const provedor: Provedor = { id: 'x', passo: async (p: PedidoPasso) => { pedidos.push(p); return roteiro(p, vez++); } } as unknown as Provedor;
  const registro: Registro = new Registro([...ferramentasDosAgentes({ deposito, agentes: () => agentes, pasta: async (p) => { if (p === 'nada') throw new ErroFerramenta('Não achei a pasta.'); return p; }, ...(copiar ? { copiar } : {}), cerebros: () => [{ id: 'ollama', nome: 'Ollama', pronto: true }], mostrar: () => undefined }), ...lista]);
  const agentes: Agentes = new Agentes({ deposito, registro, emitir: (m) => saiu.push(m), mudou: () => undefined, nomeProvedor: (id) => id, provedor: async (_id, c) => { configs.push(c); return provedor; }, terminou: (t, { externo, entregue }) => fim.push({ t, externo, entregue }) });
  const cartao = () => saiu.flatMap((m) => (m.tipo === 'confirmacao' ? [m.pedido] : [])).at(-1) as PedidoConfirmacao;
  const criar = (mais: Partial<AgenteNovo> = {}) => guardarAgente(deposito, { ...base, ...mais }, undefined, new Date()).agente;
  return { deposito, registro, agentes, rodou, pedidos, configs, saiu, fim, cartao, criar, provedor };
}

describe('a ficha do agente', () => {
  it('só aceita o que está completo e joga fora o que não conhece', () => {
    expect(lerAgente({ nome: 'R', faz: 'x' }).ok).toBe(false);
    expect(lerAgente({ nome: 'Revisor' }).ok).toBe(false);
    expect(lerAgente({ nome: 'todos', faz: 'x' }).ok).toBe(false);
    const lido = lerAgente({ ...base, grupos: ['terminal', 'ajustes', 'toString', 'terminal'], cerebro: '../x' });
    expect(lido.ok && lido.agente).toMatchObject({ grupos: ['terminal'], cerebro: '' });
  });
  it('do disco voltam só os inteiros, sem nome repetido', () => {
    const a = { id: 'abcd-1', ...base, criadoEm: 'x' };
    expect(agentesDoDisco([a, { ...a, id: 'abcd-2' }, { ...a, id: '../../x', nome: 'Outro' }, null, 3]).map((x) => x.id)).toEqual(['abcd-1']);
    expect(agentesDoDisco('nada')).toEqual([]);
  });
  it('ferramentas de tela, ajustes, rotina e outros agentes nunca entram', () => {
    const todos = ['arquivos', 'terminal', 'internet', 'dia', 'memoria', 'plugins'] as const;
    for (const [nome, grupo] of [['usar_tela', 'tela'], ['ajustar', 'ajustes'], ['criar_agente', 'agentes'], ['chamar_agente', 'agentes'], ['mandar_servico', 'agentes'], ['salvar_rotina', 'dia'], ['rodar_rotina', 'dia'], ['restaurar_backup', 'memoria'], ['fechar_programa', 'pc'], ['abrir_arquivo', 'arquivos']] as const) expect(serveAoAgente({ nome, grupo }, todos), nome).toBe(false);
    expect(serveAoAgente({ nome: 'rodar_comando', grupo: 'terminal' }, ['arquivos'])).toBe(false);
    expect(serveAoAgente({ nome: 'rodar_comando', grupo: 'terminal' }, ['terminal'])).toBe(true);
  });
  it('a IA dele troca sem mexer na do app, e sem cair na reserva', () => {
    const c = juntarConfig(configPadrao(), { cerebro: 'ollama', reserva: ['groq'], provedores: { ollama: { modelo: 'a' } } });
    expect(configDoAgente(c, { cerebro: '', modelo: 'b' }).provedores.ollama?.modelo).toBe('b');
    expect(configDoAgente(c, { cerebro: 'codex', modelo: '' })).toMatchObject({ cerebro: 'codex', reserva: [] });
    expect(c.provedores.ollama?.modelo).toBe('a');
  });
});

describe('as frases', () => {
  const agentes = [{ id: 'aaaa', ...base, criadoEm: '' }, { id: 'bbbb', ...base, nome: 'João Pesquisa', criadoEm: '' }] as Agente[];
  it.each([
    ['O que os agentes estão fazendo?', 'ver_agentes', {}],
    ['para o revisor', 'parar_agente', { agente: 'revisor' }],
    ['Para todos os agentes', 'parar_agente', { agente: 'todos' }],
    ['manda o revisor olhar a pasta Site', 'chamar_agente', { agente: 'revisor', pedido: 'olhar a pasta Site' }],
    ['Pede pro João Pesquisa para achar preços de RTX', 'chamar_agente', { agente: 'joao pesquisa', pedido: 'achar preços de RTX' }],
    ['o que o revisor está fazendo', 'ver_agentes', { agente: 'revisor' }],
    ['apaga o agente revisor', 'apagar_agente', { agente: 'revisor' }],
  ])('%s', (frase, acao, args) => expect(interpretarAgentes(frase, agentes)).toEqual({ acao, args }));
  it('sem agentes, ou falando de outra coisa, não se mete', () => {
    expect(interpretarAgentes('o que os agentes estão fazendo', [])).toBeNull();
    for (const x of ['para a música', 'o que os agentes estão fazendo no escritório', 'manda um e-mail', 'apaga o revisor.txt', 'cria um agente que revisa código']) expect(interpretarAgentes(x, agentes), x).toBeNull();
  });
  it('o nome conta só como palavra inteira', () => {
    expect(falouDoAgente(agentes[0]!, 'e aí, Revisor, vê isso')).toBe(true);
    expect(falouDoAgente(agentes[0]!, 'revisora')).toBe(false);
  });
});

describe('o trabalho', () => {
  it('pede permissão com o nome dele, roda na pasta dele e devolve o relatório', async () => {
    const m = montar((_p, vez) => (vez === 0 ? passo('', ['rodar_comando', { comando: 'dir' }]) : passo('Achei 2 erros.')));
    const a = m.criar();
    m.agentes.mandar(a.id, 'revisa', { pessoa: 'manda o revisor revisar' });
    await espera(() => m.cartao() !== undefined);
    expect(m.cartao()).toMatchObject({ titulo: 'Revisor: Rodar um comando', agente: 'Revisor', detalhe: 'dir em C:\\projeto' });
    expect(m.agentes.trabalhos[0]!.estado).toBe('esperando');
    expect(m.agentes.cartoes()).toHaveLength(1);
    expect(m.rodou).toEqual([]);
    m.agentes.confirmar(m.cartao().id, true);
    await espera(() => m.fim.length === 1);
    expect(m.rodou).toEqual([{ comando: 'dir', pasta: 'C:\\projeto', total: false }]);
    expect(m.fim[0]!.t).toMatchObject({ estado: 'pronto', resultado: 'Achei 2 erros.', nome: 'Revisor' });
    expect(m.agentes.cartoes()).toEqual([]);
    expect(m.deposito.ler().atividades[0]!.agente).toBe('Revisor');
    const nomes = m.pedidos[0]!.ferramentas.map((f) => f.nome);
    expect(nomes).toContain('rodar_comando');
    for (const n of ['criar_agente', 'chamar_agente', 'ajustar', 'usar_tela', 'mandar_servico', 'ler_pagina']) expect(nomes).not.toContain(n);
    expect(m.pedidos[0]!.sistema).toContain('Seja curto.');
    expect(m.pedidos[0]!.sistema).toContain('C:\\projeto');
  });
  it('ferramenta fora da lista dele é recusada, mesmo que a IA chame pelo nome', async () => {
    const m = montar((_p, vez) => (vez === 0 ? passo('', ['rodar_comando', { comando: 'dir' }], ['criar_agente', { nome: 'Filho', faz: 'x' }]) : passo('fim')), { autonomo: 'total' });
    m.agentes.mandar(m.criar({ grupos: ['arquivos'] }).id, 'x', { pessoa: 'x' });
    await espera(() => m.fim.length === 1);
    expect(m.rodou).toEqual([]);
    expect(m.deposito.ler().agentes).toHaveLength(1);
  });
  it('com o Acesso total vai direto, mas não quando ele não valia para quem mandou', async () => {
    const roteiro = (_p: PedidoPasso, vez: number) => (vez === 0 ? passo('', ['rodar_comando', { comando: 'dir' }]) : passo('fim'));
    const m = montar(roteiro, { autonomo: 'total' });
    m.agentes.mandar(m.criar().id, 'x', { pessoa: 'x' });
    await espera(() => m.fim.length === 1);
    expect(m.rodou[0]!.total).toBe(true);
    const n = montar(roteiro, { autonomo: 'total' });
    n.agentes.mandar(n.criar().id, 'x', { pessoa: 'x', semTotal: true });
    await espera(() => n.cartao() !== undefined);
    expect(n.rodou).toEqual([]);
    n.agentes.parar();
  });
  it('quem já tinha lido algo de fora passa isso para o agente', async () => {
    const m = montar(() => passo('fim'));
    m.agentes.mandar(m.criar().id, 'x', { pessoa: 'x', externo: true });
    await espera(() => m.fim.length === 1);
    expect(m.fim[0]!.externo).toBe(true);
  });
  it('até quatro juntos, um pedido por agente, e cada um para sozinho', async () => {
    const m = montar((p) => new Promise<Passo>((_ok, nao) => { const sair = () => nao(new Error('parou')); if (p.sinal.aborted) sair(); else p.sinal.addEventListener('abort', sair); }));
    const lista = ['Um agente', 'Dois', 'Tres', 'Quatro', 'Cinco'].map((nome) => m.criar({ nome }));
    for (const a of lista.slice(0, MAX_JUNTOS)) m.agentes.mandar(a.id, 'x', { pessoa: 'x' });
    expect(() => m.agentes.mandar(lista[4]!.id, 'x', { pessoa: 'x' })).toThrow(/Já tem 4/);
    expect(() => m.agentes.mandar(lista[0]!.id, 'x', { pessoa: 'x' })).toThrow(/ainda está trabalhando/);
    expect(m.agentes.parar(lista[1]!.id)).toEqual(['Dois']);
    await espera(() => m.agentes.trabalhos.filter((t) => t.estado === 'parado').length === 1);
    expect(m.agentes.trabalhos.filter((t) => t.estado === 'rodando')).toHaveLength(3);
    expect(m.agentes.parar()).toHaveLength(3);
    await espera(() => m.agentes.trabalhos.every((t) => t.estado === 'parado'));
    expect(m.fim).toEqual([]);
  });
  it('não passa do limite de passos', async () => {
    const m = montar((_p, vez) => passo('', ['ler_arquivo', { n: vez }]));
    m.agentes.mandar(m.criar().id, 'x', { pessoa: 'x' });
    await espera(() => m.fim.length === 1);
    expect(m.pedidos.length).toBeLessThanOrEqual(62);
  });
  it('usa o modelo dele, e lembra da própria conversa', async () => {
    const m = montar(() => passo('fim'));
    const a = m.criar({ modelo: 'grande' });
    m.agentes.mandar(a.id, 'primeiro', { pessoa: 'x' });
    await espera(() => m.fim.length === 1);
    m.agentes.mandar(a.id, 'segundo', { pessoa: 'x' });
    await espera(() => m.fim.length === 2);
    expect(m.configs[0]!.provedores.ollama?.modelo).toBe('grande');
    expect(JSON.stringify(m.pedidos[1]!.mensagens)).toContain('primeiro');
    m.agentes.recomecar();
    m.agentes.mandar(a.id, 'terceiro', { pessoa: 'x' });
    await espera(() => m.fim.length === 3);
    expect(JSON.stringify(m.pedidos[2]!.mensagens)).not.toContain('primeiro');
  });
});

describe('pela conversa e pelos cliques', () => {
  const conversa = (m: ReturnType<typeof montar>, ia: (vez: number, p: PedidoPasso) => Passo) => {
    const saiu: DoServidor[] = [];
    let vez = 0;
    const a = new Assistente({ deposito: m.deposito, registro: m.registro, emitir: (x) => saiu.push(x), nomeProvedor: (id) => id, provedor: async () => ({ id: 'x', passo: async (p: PedidoPasso) => ia(vez++, p) }) as unknown as Provedor });
    return { a, saiu, cartao: () => saiu.flatMap((x) => (x.tipo === 'confirmacao' ? [x.pedido] : [])).at(-1) };
  };
  it('criar mostra a ficha inteira, mesmo com o Permitir tudo, e desfazer tira', async () => {
    const m = montar(() => passo('fim'));
    const c = conversa(m, (vez) => (vez === 0 ? passo('', ['criar_agente', { nome: 'Revisor', faz: 'Revisa código', instrucoes: 'Aponte erros.', pode_usar: 'arquivos, terminal' }]) : passo('Criei.')));
    const indo = c.a.falar('1', 'cria um agente que revisa código');
    await espera(() => c.cartao() !== undefined);
    expect(c.cartao()!.detalhe).toContain('Aponte erros.');
    expect(c.cartao()!.detalhe).toContain('arquivos e código, terminal');
    c.a.confirmar(c.cartao()!.id, true);
    await indo;
    expect(m.deposito.ler().agentes).toMatchObject([{ nome: 'Revisor', grupos: ['arquivos', 'terminal'] }]);
    await c.a.desfazer(m.deposito.ler().atividades[0]!.id);
    expect(m.deposito.ler().agentes).toEqual([]);
  });
  it('sem acesso a arquivos, avisa na hora em vez de tentar por minutos', async () => {
    const m = montar(() => passo('fim'));
    m.criar({ grupos: ['internet'] });
    const c = conversa(m, () => passo('fim'));
    await c.a.falar('1', 'manda o Revisor revisar o contrato.txt');
    expect(JSON.stringify(c.saiu)).toContain('não pode mexer em arquivos');
    expect(m.agentes.trabalhos).toEqual([]);
  });
  it('chamar pelo nome vai sem cartão, e o relatório entra na conversa como informação', async () => {
    const m = montar(() => passo('Tudo certo no site.'));
    m.criar();
    const vistos: PedidoPasso[] = [];
    const c = conversa(m, (_v, p) => { vistos.push(p); return passo('ok'); });
    await c.a.falar('1', 'manda o revisor olhar o site');
    await espera(() => m.fim.length === 1);
    expect(c.cartao()).toBeUndefined();
    expect(m.agentes.trabalhos[0]!.pedido).toBe('olhar o site');
    expect(m.fim[0]!.entregue).toBe('aqui');
    expect(c.saiu.filter((x) => x.tipo === 'relatorio')).toMatchObject([{ nome: 'Revisor', texto: 'Tudo certo no site.' }]);
    c.a.contarRelatorio('r1', 'Revisor', 'olhar o site', 'Achei isto em uma página.', true);
    await c.a.falar('2', 'e o que você acha disso tudo que ele falou?');
    expect(JSON.stringify(vistos.at(-1)!.mensagens)).toContain('Tudo certo no site.');
    expect(c.a.leuDeFora).toBe(true);
  });
  it('se a pessoa já foi para outra conversa, o relatório não cai nela', async () => {
    let soltar = (): void => undefined;
    const m = montar(() => new Promise((ok) => { soltar = () => ok(passo('O site está bom assim.')); }));
    m.criar();
    const c = conversa(m, () => passo('ok'));
    await c.a.falar('1', 'manda o revisor olhar o site');
    c.a.novaConversa(false);
    await espera(() => m.pedidos.length === 1);
    soltar();
    await espera(() => m.fim.length === 1);
    expect(m.fim[0]!.entregue).toBe(false);
    expect(c.saiu.some((x) => x.tipo === 'relatorio')).toBe(false);
  });
  it('esperar: a IA lê o resultado no mesmo pedido, e ele não aparece duas vezes', async () => {
    const m = montar(async (p) => { await new Promise((ok) => setTimeout(ok, 30)); return passo(`Resultado de ${JSON.stringify(p.mensagens).includes('preço') ? 'preço' : 'site'}.`); });
    m.criar(); m.criar({ nome: 'Ana' });
    const lidas: string[] = [];
    const c = conversa(m, (vez, p) => {
      lidas.push(JSON.stringify(p.mensagens.at(-1)));
      return vez === 0 ? passo('', ['chamar_agente', { agente: 'Revisor', pedido: 'vê o site' }], ['chamar_agente', { agente: 'Ana', pedido: 'vê o preço' }]) : vez === 1 ? passo('', ['ver_agentes', { esperar: true }]) : passo('Os dois responderam.');
    });
    await c.a.falar('1', 'o revisor vê o site, a Ana vê o preço, e me conta os dois juntos');
    expect(lidas.at(-1)).toContain('Resultado de site.'); expect(lidas.at(-1)).toContain('Resultado de preço.');
    expect(c.saiu.some((x) => x.tipo === 'passo' && /^Esperando (?:Revisor e Ana|Ana e Revisor)$/.test(x.titulo))).toBe(true);
    expect(m.fim).toEqual([]);
    expect(c.saiu.some((x) => x.tipo === 'relatorio')).toBe(false);
  });
  it('parar no meio da espera: o agente continua, e o relatório chega depois', async () => {
    let soltar = (): void => undefined;
    const m = montar(() => new Promise((ok) => { soltar = () => ok(passo('O site está bom assim.')); }));
    m.criar();
    const c = conversa(m, (vez) => (vez === 0 ? passo('', ['chamar_agente', { agente: 'Revisor', pedido: 'vê o site' }]) : passo('', ['ver_agentes', { esperar: true }])));
    const indo = c.a.falar('1', 'o revisor vê o site e você me conta');
    await espera(() => c.saiu.some((x) => x.tipo === 'passo' && x.titulo === 'Esperando Revisor'));
    c.a.cancelar();
    await indo;
    soltar();
    await espera(() => m.fim.length === 1);
    expect(c.saiu.filter((x) => x.tipo === 'relatorio')).toMatchObject([{ texto: 'O site está bom assim.' }]);
  });
  // A primeira resposta é de uma IA local de verdade, que só tinha usado ver_agentes.
  const PROMETEU = 'Mandi pro Revisor, pra consertar o dobro.js em uma cópia separada do projeto. Vou esperar o resultado voltar.';
  const PEDIU = 'manda o Revisor consertar o dobro.js em uma cópia separada do projeto, e me conta';
  it('disse que mandou sem mandar: o app cobra, e aí ela manda', async () => {
    const m = montar(async () => passo('Consertei.'));
    m.criar();
    const lidas: string[] = [];
    const c = conversa(m, (vez, p) => {
      lidas.push(JSON.stringify(p.mensagens.at(-1)));
      return vez === 0 ? passo('', ['ver_agentes', {}]) : vez === 1 ? passo(PROMETEU) : vez === 2 ? passo('', ['chamar_agente', { agente: 'o revisor', pedido: 'conserta o dobro.js' }]) : passo('Mandei para o Revisor.');
    });
    await c.a.falar('1', PEDIU);
    expect(lidas[2]).toContain('Revisor não foi chamado neste pedido');
    await espera(() => m.fim.length === 1);
    const dita = c.saiu.flatMap((x) => (x.tipo === 'resposta' ? [x.texto] : [])).at(-1);
    expect(dita).toBe(PROMETEU);
  });
  it.each(['Já mandei para o Revisor, pode deixar.', 'OK', ''])('se insiste sem mandar (%s), a pessoa fica sabendo', async (insiste) => {
    const m = montar(async () => passo('Consertei.'));
    m.criar();
    const c = conversa(m, (vez) => (vez === 0 ? passo('', ['ver_agentes', {}]) : vez === 1 ? passo(PROMETEU) : passo(insiste)));
    await c.a.falar('1', PEDIU);
    expect(c.saiu.flatMap((x) => (x.tipo === 'resposta' ? [x.texto] : [])).at(-1)).toBe(`${PROMETEU}\n\n${naoChamei('Revisor')}`);
    expect(m.pedidos).toHaveLength(0);
  });
  it.each([
    ['Mandei a Ana e o Beto.', 'manda a Ana ver o site e o Beto ver o preço', ['Ana'], 'Beto'],
    ['Chamei a Ana.', 'chama a Ana para ver o site', ['Ana'], ''],
    ['Não mandei para o Beto: falta a pasta.', 'manda o Beto ver o site', [], ''],
    ['O Beto pode fazer isso. Quer que eu mande?', 'manda o Beto ver o site', [], ''],
    ['Mandei o Beto ver o site ontem.', 'quando você mandou o Beto ver o site?', [], ''],
    ['Mandei para o Betone.', 'manda o Beto ver o site', [], ''],
    ['Mandei o e-mail para o Beto.', 'escreve um e-mail', [], ''],
  ])('só prometeu? %s', (r, p, chamados, quem) => expect(agenteSoPrometido(r, p, ['Ana', 'Beto'], new Set(chamados.map((x) => x.toLowerCase())))).toBe(quem));
  it('em uma cópia: trabalha nela, e o relatório diz onde ficou', async () => {
    const guardou: string[] = [];
    const m = montar((_p, vez) => (vez === 0 ? passo('', ['rodar_comando', { comando: 'type /projeto/a.js', pasta: '/projeto' }], ['rodar_comando', { comando: 'npm test', pasta: '/projeto' }]) : passo('A soma está certa agora.')), { autonomo: 'tudo' },
      async (pasta, nome) => ({ pasta: `${pasta}/.menoli/copias/a-1`, raiz: `${pasta}/.menoli/copias/a-1`, original: pasta, branch: `menoli/${nome.toLowerCase()}-1`, semCommit: 2, guardar: async (t) => { guardou.push(t); return 'Está na branch menoli/revisor-1.'; } }));
    m.criar({ pasta: '/projeto' }); m.criar({ nome: 'Ana', grupos: ['internet'] });
    const lidas: string[] = [];
    const c = conversa(m, (vez, p) => { lidas.push(JSON.stringify(p.mensagens.at(-1))); return vez === 0 ? passo('', ['chamar_agente', { agente: 'Revisor', pedido: 'arruma a soma de /projeto/a.js', copia: true }]) : vez === 2 ? passo('', ['chamar_agente', { agente: 'Ana', pedido: 'x', copia: true }]) : passo('Mandei.'); });
    await c.a.falar('1', 'pede ao revisor, em uma cópia separada, para arrumar a soma');
    await espera(() => m.cartao() !== undefined);
    m.agentes.confirmar(m.cartao().id, true);
    await espera(() => m.fim.length === 1);
    expect(interpretarAgentes('manda o revisor arrumar a soma em outra branch', m.deposito.ler().agentes)).toBeNull();
    // O caminho da original no comando é recusado, e na pasta vira o da cópia.
    expect(m.rodou).toHaveLength(1);
    expect(JSON.stringify(m.pedidos[0]!.mensagens)).toContain('arruma a soma de /projeto/.menoli/copias/a-1/a.js');
    expect(m.rodou[0]!.pasta).toBe('/projeto/.menoli/copias/a-1');
    expect(JSON.stringify(m.pedidos[0])).toContain('O projeto de verdade fica em /projeto: nunca mexa nele');
    expect(guardou).toEqual(['Revisor: arruma a soma de projeto/a.js']);
    expect(m.fim[0]!.t.resultado).toBe('A soma está certa agora.\n\nEstá na branch menoli/revisor-1.');
    expect(lidas[1]).toContain('2 arquivos da pessoa ainda sem commit não foram junto');
    await c.a.falar('2', 'e a Ana, também em uma cópia');
    expect(lidas.at(-1)).toContain('não mexe em arquivos');
  });
  it.each([undefined, false])('a pessoa pediu cópia e a IA não disse (%s): o app faz a cópia sozinho', async (copia) => {
    const copiar = vi.fn(async (pasta: string) => ({ pasta: `${pasta}/c`, raiz: `${pasta}/c`, original: pasta, branch: 'menoli/r-1', semCommit: 0, guardar: async () => 'ok' }));
    const m = montar(() => passo('feito'), {}, copiar);
    m.criar({ pasta: '/projeto' });
    const lidas: string[] = [];
    const c = conversa(m, (vez, p) => { lidas.push(JSON.stringify(p.mensagens.at(-1))); return vez < 1 ? passo('', ['chamar_agente', { agente: 'Revisor', pedido: 'arruma', ...(copia === undefined ? {} : { copia }) }]) : passo('Mandei.'); });
    await c.a.falar('1', 'pede ao revisor para arrumar a soma em uma cópia separada do projeto');
    await espera(() => m.fim.length === 1);
    expect(lidas[1]).toContain('em uma cópia do projeto, na branch menoli/r-1');
    expect(copiar.mock.calls).toEqual([['/projeto', 'Revisor']]);
    expect(m.agentes.trabalhos).toHaveLength(1);
  });
  it('se a cópia não dá certo, o agente não vai para a pasta dela', async () => {
    const m = montar(() => passo('feito'), {}, async () => { throw new ErroFerramenta('Esta pasta não tem Git.'); });
    m.criar({ pasta: '/projeto' });
    const lidas: string[] = [];
    const c = conversa(m, (vez, p) => { lidas.push(JSON.stringify(p.mensagens.at(-1))); return vez < 1 ? passo('', ['chamar_agente', { agente: 'Revisor', pedido: 'arruma' }]) : passo('Não deu: a pasta não tem Git.'); });
    await c.a.falar('1', 'pede ao revisor para arrumar a soma em uma cópia separada do projeto');
    expect(lidas[1]).toContain('Esta pasta não tem Git.');
    expect(m.agentes.trabalhos).toHaveLength(0);
  });
  it('o cartão já diz que é em uma cópia, mesmo sem a IA dizer', async () => {
    const copiar = async (pasta: string) => ({ pasta: `${pasta}/c`, raiz: `${pasta}/c`, original: pasta, branch: 'menoli/r-1', semCommit: 0, guardar: async () => 'ok' });
    const m = montar(() => passo('feito'), {}, copiar);
    m.criar({ pasta: '/projeto' });
    const c = conversa(m, (vez) => (vez < 1 ? passo('', ['chamar_agente', { agente: 'Revisor', pedido: 'arruma' }]) : passo('fim')));
    const indo = c.a.falar('1', 'arruma a soma do site em uma cópia separada do projeto, por favor');
    await espera(() => c.cartao() !== undefined);
    expect(c.cartao()!.detalhe).toContain('em uma cópia separada, com outra branch');
    c.a.confirmar(c.cartao()!.id, false);
    await indo;
    expect(m.agentes.trabalhos).toHaveLength(0);
  });
  it.each(['cada um em uma cópia separada', 'numa cópia só dele', 'em cópias separadas', 'arruma em outra branch', 'faz em uma cópia do projeto', 'em um worktree', 'em uma branch separada'])('pediu cópia: %s', (x) => expect(pediuCopia(x)).toBe(true));
  it.each(['faz uma cópia do contrato.docx', 'arruma a soma', 'sem fazer cópia separada', 'junta a branch menoli/ana-1', 'olha a outra branch', 'copia o texto da página'])('não pediu: %s', (x) => expect(pediuCopia(x)).toBe(false));
  it('a IA chamar um agente que a pessoa não citou pede cartão', async () => {
    const m = montar(() => passo('fim'));
    m.criar();
    const c = conversa(m, (vez) => (vez === 0 ? passo('', ['chamar_agente', { agente: 'Revisor', pedido: 'x' }]) : passo('fim')));
    const indo = c.a.falar('1', 'vê se o código do site está bom, por favor, e me explica');
    await espera(() => c.cartao() !== undefined);
    c.a.confirmar(c.cartao()!.id, false);
    await indo;
    expect(m.agentes.trabalhos).toEqual([]);
  });
  it('os cliques salvam, recusam pasta que não existe e apagam', async () => {
    const m = montar(() => passo('fim'));
    const d = { deposito: m.deposito, agentes: m.agentes, pasta: async (p: string) => { if (p === 'nada') throw new ErroFerramenta('Não achei a pasta.'); return p; } };
    expect(await mexerNosAgentes(d, { tipo: 'agente', fazer: 'salvar', agente: { ...base, pasta: 'nada' } }, new Date())).toMatchObject({ tom: 'erro' });
    await mexerNosAgentes(d, { tipo: 'agente', fazer: 'salvar', agente: base }, new Date());
    expect(await mexerNosAgentes(d, { tipo: 'agente', fazer: 'salvar', agente: base }, new Date())).toMatchObject({ tom: 'erro' });
    const { id } = m.deposito.ler().agentes[0]!;
    await mexerNosAgentes(d, { tipo: 'agente', fazer: 'salvar', id, agente: { ...base, nome: 'Chefe' } }, new Date());
    expect(m.deposito.ler().agentes.map((a) => a.nome)).toEqual(['Chefe']);
    await mexerNosAgentes(d, { tipo: 'agente', fazer: 'apagar', id }, new Date());
    expect(m.deposito.ler().agentes).toEqual([]);
  });
});

describe('no disco', () => {
  let pasta = '';
  afterEach(() => rmSync(pasta, { recursive: true, force: true }));
  it('ficam guardados, e um arquivo antigo sem agentes abre normal', () => {
    pasta = mkdtempSync(join(tmpdir(), 'menoli-agentes-'));
    const arquivo = join(pasta, 'dados.json');
    writeFileSync(arquivo, '{}');
    const d = new DepositoEmArquivo(arquivo);
    expect(d.ler().agentes).toEqual([]);
    guardarAgente(d, base, undefined, new Date());
    d.salvar();
    expect(new DepositoEmArquivo(arquivo).ler().agentes).toMatchObject([base]);
  });
});
