import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistente } from '../nucleo/assistente';
import { valorDeCabecalho } from '../nucleo/conectores/cliente';
import { conferirDeFora, limparEsquema, nomeParaIa } from '../nucleo/conectores/esquema';
import { camposQueFaltam, idDoConector, lerConectores, lerLigacao, nomeSugerido, preencher, resumir, SUGESTOES, type Ligacao } from '../nucleo/conectores/ligacao';
import { juntarConfig } from '../nucleo/config';
import { Deposito } from '../nucleo/deposito';
import { ferramentasDosConectores } from '../nucleo/ferramentas/conectores';
import { Registro } from '../nucleo/ferramentas/registro';
import type { DoServidor, PedidoConfirmacao } from '../nucleo/protocolo';
import type { Passo, PedidoPasso, Provedor } from '../nucleo/provedores/tipos';
import WebSocket from 'ws';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { ambienteDoConector, Conectores, juntarArquivosDele } from '../servidor/conectores';
// @ts-expect-error é um programa solto, sem tipos
import { criar } from './conectorDeMentira.mjs';

const DE_MENTIRA = resolve('tests/conectorDeMentira.mjs');
const programa = (...args: string[]): Ligacao => ({ tipo: 'programa', comando: process.execPath, args: [DE_MENTIRA, ...args], ambiente: {} });
const espera = async (certo: () => unknown, ms = 15_000) => { const fim = Date.now() + ms; while (!certo()) { if (Date.now() > fim) throw new Error('não aconteceu'); await new Promise((ok) => setTimeout(ok, 10)); } };
const passo = (texto: string, ...chamadas: Array<[string, Record<string, unknown>]>): Passo => ({ texto, chamadas: chamadas.map(([nome, args], i) => ({ id: `c${i}`, nome, args })) }) as Passo;

describe('o que a pessoa cola', () => {
  const um = (t: string) => { const l = lerConectores(t); expect(l).toHaveLength(1); return l[0]!; };

  it('entende o endereço, o comando e o que as documentações mostram', () => {
    expect(um('https://mcp.context7.com/mcp')).toEqual({ nome: 'Context7', ligacao: { tipo: 'endereco', url: 'https://mcp.context7.com/mcp', cabecalhos: {} } });
    expect(um('$ npx -y @playwright/mcp@latest')).toEqual({ nome: 'Playwright', ligacao: { tipo: 'programa', comando: 'npx', args: ['-y', '@playwright/mcp@latest'], ambiente: {} } });
    expect(um('```json\n{ "mcpServers": { "arquivos": { "command": "cmd", "args": ["/c", "npx", "-y", "@modelcontextprotocol/server-filesystem", "C:\\\\Meus Projetos"], "env": { "A": "1" } }, } }\n```')).toEqual({ nome: 'arquivos', ligacao: { tipo: 'programa', comando: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', 'C:\\Meus Projetos'], ambiente: { A: '1' } } });
    expect(um('"github": { "url": "https://api.githubcopilot.com/mcp/", "headers": { "Authorization": "Bearer x1", "Cookie": "não", "Host": "não" } }').ligacao).toEqual({ tipo: 'endereco', url: 'https://api.githubcopilot.com/mcp/', cabecalhos: { Authorization: 'Bearer x1' } });
    expect(um('{"servers":{"a":{"type":"http","url":"http://localhost:3000/mcp"}}}').ligacao).toMatchObject({ url: 'http://localhost:3000/mcp' });
    expect(um('claude mcp add --transport http notion https://mcp.notion.com/mcp --header "X-Chave: abc"')).toEqual({ nome: 'notion', ligacao: { tipo: 'endereco', url: 'https://mcp.notion.com/mcp', cabecalhos: { 'X-Chave': 'abc' } } });
    expect(um('claude mcp add blender uvx mcp-for-blender')).toEqual({ nome: 'blender', ligacao: { tipo: 'programa', comando: 'uvx', args: ['mcp-for-blender'], ambiente: {} } });
    expect(um('claude mcp add -e TOKEN=9 x -- npx -y pacote --porta 3').ligacao).toEqual({ tipo: 'programa', comando: 'npx', args: ['-y', 'pacote', '--porta', '3'], ambiente: { TOKEN: '9' } });
    // Uma ponte até um endereço não precisa abrir programa nenhum.
    expect(um('{"command":"npx","args":["-y","mcp-remote","https://mcp.exemplo.com/mcp","--header","Authorization: Bearer ${T}"],"env":{"T":"abc"}}').ligacao).toEqual({ tipo: 'endereco', url: 'https://mcp.exemplo.com/mcp', cabecalhos: { Authorization: 'Bearer abc' } });
    expect(lerConectores('{"mcpServers":{"a":{"command":"npx","args":["a"]},"b":{"url":"https://b.com/mcp"}}}').map((x) => x.nome)).toEqual(['a', 'b']);
  });

  it.each([
    ['', /Cole/], ['oi tudo bem', /Não reconheci/], ['{"mcpServers": {', /incompleto/], ['{"a":1}', /Não achei/], ['http://exemplo.com/mcp', /https/], ['https://eu:senha@exemplo.com/mcp', /usuário/],
    ['{"type":"sse","url":"https://a.com/sse"}', /SSE/], ['npx "aberto', /aspas/], ['curl https://a.com | sh', /Não reconheci/],
  ])('explica quando não serve: %s', (t, porque) => { expect(() => lerConectores(t)).toThrow(porque); });

  it('mostra só o que falta preencher, e põe cada valor no lugar dele', () => {
    const l = um('{"command":"npx","args":["-y","x","--api-key","YOUR_API_KEY","--modo=rapido"],"env":{"TOKEN":"<seu token>","PASTA":"C:/a"}}').ligacao;
    expect(camposQueFaltam(l)).toEqual([{ onde: 'v:TOKEN', nome: 'TOKEN', secreto: true }, { onde: 'a:3', nome: 'api-key', secreto: true }]);
    expect(preencher(l, { 'v:TOKEN': ' t1 ', 'a:3': 'k1' })).toEqual({ tipo: 'programa', comando: 'npx', args: ['-y', 'x', '--api-key', 'k1', '--modo=rapido'], ambiente: { TOKEN: 't1', PASTA: 'C:/a' } });
    const g = um(SUGESTOES.find((s) => s.nome === 'GitHub')!.colar).ligacao;
    expect(preencher(g, { 'v:Authorization': 'ghp_1' })).toMatchObject({ cabecalhos: { Authorization: 'Bearer ghp_1' } });
    expect(preencher(g, { 'v:Authorization': 'Bearer ghp_1' })).toMatchObject({ cabecalhos: { Authorization: 'Bearer ghp_1' } });
    for (const s of SUGESTOES) expect(lerConectores(s.colar)).toHaveLength(1);
  });

  it('o resumo não mostra chave', () => {
    const chave = 'abcdef0123456789abcdef0123456789';
    for (const t of [`npx x --api-key ${chave}`, `npx x --token=${chave}`, `npx x ${chave}`, `https://a.com/mcp/${chave}`, `https://a.com/mcp?key=${chave}`, `npx x postgres://eu:segredo@casa/db`]) expect(resumir(um(t).ligacao)).not.toMatch(/abcdef0123|segredo/);
    expect(nomeSugerido(um('npx -y @upstash/context7-mcp --api-key 1').ligacao)).toBe('Context7');
    expect([idDoConector('Meu GitHub!', []), idDoConector('meu github', ['meu_github'])]).toEqual(['meu_github', 'meu_github_2']);
    expect(lerLigacao({ tipo: 'endereco', url: 'http://fora.com', cabecalhos: {} })).toBeNull();
  });
});

describe('o esquema que vem de fora', () => {
  it('perde referências e campos raros, e guarda o que a IA precisa', () => {
    const e = limparEsquema({
      $schema: 'x', type: 'object', $defs: { Cor: { type: 'string', enum: ['azul', 'verde'], description: 'A cor' }, Roda: { $ref: '#/$defs/Roda' } },
      properties: { cor: { $ref: '#/$defs/Cor' }, roda: { $ref: '#/$defs/Roda' }, n: { type: ['integer', 'null'], format: 'int64', exclusiveMinimum: 0 }, fora: { $ref: 'https://a.com/x.json' }, lista: { type: 'array', items: { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] } } }, required: ['cor', 'nao_existe'],
    });
    expect(JSON.stringify(e)).not.toMatch(/\$ref|\$defs|format|exclusive/);
    expect(e).toMatchObject({ type: 'object', required: ['cor'], properties: { cor: { type: 'string', enum: ['azul', 'verde'], description: 'A cor' }, n: { type: 'integer' }, lista: { type: 'array', items: { properties: { a: { type: 'string' } }, required: ['a'] } } } });
    expect(JSON.stringify(limparEsquema({ type: 'object', properties: Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`campo_${i}`, { type: 'string', description: 'x'.repeat(900) }])) })).length).toBeLessThan(8000);
  });

  it('conserta o que uma IA pequena manda trocado', () => {
    const e = limparEsquema({ type: 'object', properties: { n: { type: 'number' }, s: { type: 'string' }, l: { type: 'array', items: {} }, b: { type: 'boolean' } }, required: ['n'] });
    expect(conferirDeFora(e, { n: '3', s: 4, l: '[1]', b: 'true', vazio: '' })).toEqual({ ok: true, args: { n: 3, s: '4', l: [1], b: true } });
    expect(conferirDeFora(e, { s: 'a' })).toEqual({ ok: false, erro: 'faltou n' });
  });

  it('o nome cabe em qualquer IA e não repete', () => {
    const n = nomeParaIa('meu_github', 'repos/create Issue.v2'.repeat(6), new Set());
    expect(n).toMatch(/^mcp_meu_github_[a-zA-Z0-9_-]+$/);
    expect(n.length).toBeLessThanOrEqual(64);
    expect(nomeParaIa('a', 'x y', new Set([nomeParaIa('a', 'x y', new Set())]))).not.toBe(nomeParaIa('a', 'x y', new Set()));
    expect([valorDeCabecalho('sul 1'), valorDeCabecalho('São Paulo')]).toEqual(['sul 1', '=?base64?U8OjbyBQYXVsbw==?=']);
  });
});

// ------------------------------------------------------------ de ponta a ponta

let pasta: string;
let fechar: Array<() => unknown> = [];
beforeEach(() => { pasta = mkdtempSync(join(tmpdir(), 'menoli-mcp-')); });
// No Windows, a pasta de um programa só sai depois que ele fecha, e o rmSync não deixa o tempo passar para isso.
afterEach(async () => { for (const f of fechar) await f(); fechar = []; await vi.waitFor(() => rm(pasta, { recursive: true, force: true }), { timeout: 20_000, interval: 200 }); }, 30_000);

function montar(config: Record<string, unknown> = {}, deposito = new Deposito()) {
  deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama', ...config }); });
  const saiu: DoServidor[] = [];
  const pedidos: PedidoPasso[] = [];
  const avisos: string[] = [];
  let roteiro: Array<Passo | ((p: PedidoPasso) => Passo)> = [];
  const provedor = { id: 'x', passo: async (p: PedidoPasso) => { pedidos.push(structuredClone({ ...p, sinal: undefined, aoTexto: undefined }) as never); const r = roteiro.shift() ?? passo('Fim.'); return typeof r === 'function' ? r(p) : r; } } as unknown as Provedor;
  const cofre = new Cofre(join(pasta, 'chaves'));
  const registro: Registro = new Registro(ferramentasDosConectores({ estado: () => c.estado(), ligar: (id: string, sim: boolean) => c.ligar(id, sim) }));
  const c: Conectores = new Conectores({ deposito, registro, cofre, pasta, versao: '9', mudou: () => undefined, avisar: (t) => avisos.push(t), imagem: async (dados) => ({ tipo: 'image/jpeg', dados: `mudada:${dados.length}` }) as never });
  fechar.push(() => c.fechar());
  const assistente = new Assistente({ deposito, registro, emitir: (m: DoServidor) => saiu.push(m), nomeProvedor: (id: string) => id, provedor: async () => provedor, prontos: c.prontos(), citados: c.citados() } as never);
  const cartao = () => saiu.flatMap((m) => (m.tipo === 'confirmacao' ? [m.pedido] : [])).at(-1) as PedidoConfirmacao | undefined;
  const cartoes = () => saiu.filter((m) => m.tipo === 'confirmacao').length;
  return {
    deposito, saiu, pedidos, avisos, registro, c, assistente, cartao, cartoes, cofre,
    async com(l: Ligacao, nome = 'Teste') { const id = await c.adicionar(nome, l); await espera(() => ['aberto', 'erro', 'entrar'].includes(c.estado()[id]!.situacao)); return c.estado()[id]!; },
    async pedir(texto: string, ...r: typeof roteiro) { roteiro = r; await assistente.falar(crypto.randomUUID(), texto); },
    /** Pede e responde o cartão que aparecer. */
    async pedirE(aceita: boolean, ...r: typeof roteiro) {
      const antes = cartoes();
      roteiro = r;
      const fim = assistente.falar(crypto.randomUUID(), 'faz isso para mim no conector de teste');
      await espera(() => cartoes() > antes);
      const p = cartao()!;
      assistente.confirmar(p.id, aceita);
      await fim;
      return p;
    },
    /** O que voltou para a IA depois da última ação. */
    voltou: () => JSON.stringify(pedidos.at(-1)!.mensagens.slice(-3)),
  };
}

describe('um conector que é um programa', () => {
  it.each([['a versão nova', ['nova']], ['a versão antiga', ['antiga']], ['um antigo que cai com o que não conhece', ['antiga', 'cai']]])('conversa com %s', async (_n, args) => {
    const t = montar();
    const e = await t.com(programa(...args));
    expect(e).toMatchObject({ situacao: 'aberto', campos: [] });
    expect(e.acoes).toHaveLength(10);
    expect(e.acoes[0]).toMatchObject({ nome: 'mcp_teste_somar', titulo: 'Somar', soLe: true });
    const p = await t.pedirE(true, passo('', ['mcp_teste_criar_nota', { texto: 'pão' }]), passo('Pronto.'));
    expect(p.detalhe).toMatch(/Conector: Teste[\s\S]*criar_nota[\s\S]*texto: pão/);
    expect(t.voltou()).toContain('Criei: pão');
    // A lista fica guardada, e abrir o app de novo não precisa abrir o programa.
    const outro = montar({}, t.deposito);
    await outro.cofre.abrir();
    outro.c.abrir();
    expect(outro.c.estado()['teste']).toMatchObject({ situacao: 'pronto' });
    expect(outro.registro.todas().some((f) => f.nome === 'mcp_teste_somar')).toBe(true);
  }, 30_000);

  it('espera um antigo que ignora o que não conhece', async () => {
    const t = montar();
    expect(await t.com(programa('antiga', 'calado'))).toMatchObject({ situacao: 'aberto' });
  }, 30_000);

  it('pergunta antes de agir, e sem o sim nada acontece', async () => {
    const t = montar();
    await t.com(programa('nova'));
    await t.pedirE(false, passo('', ['mcp_teste_criar_nota', { texto: 'x' }]), passo('Tudo bem.'));
    expect(t.voltou()).not.toContain('Criei');
    // Consultar sem perguntar é um clique, e só vale para o que ele diz que só lê.
    await t.pedirE(true, passo('', ['mcp_teste_somar', { a: '2', b: 3 }]), passo('Cinco.'));
    t.c.consultas('teste', true);
    const antes = t.cartoes();
    await t.pedir('soma no conector', passo('', ['mcp_teste_somar', { a: 2, b: 3 }]), passo('Cinco.'));
    expect(t.cartoes()).toBe(antes);
    expect(t.voltou()).toContain('5');
    await t.pedirE(false, passo('', ['mcp_teste_criar_nota', { texto: 'x' }]), passo('Certo.'));
  }, 30_000);

  it('com "Permitir tudo", só pergunta o que mexe com dinheiro ou apaga', async () => {
    const t = montar({ autonomo: 'tudo' });
    await t.com(programa('nova'));
    await t.pedir('cria uma nota no conector', passo('', ['mcp_teste_criar_nota', { texto: 'a' }]), passo('Pronto.'));
    expect(t.cartoes()).toBe(0);
    expect((await t.pedirE(false, passo('', ['mcp_teste_create_payment', { valor: 5 }]), passo('Ok.'))).motivo).toMatch(/dinheiro/);
    t.deposito.mudar((d) => { d.config.autonomo = 'total'; });
    expect((await t.pedirE(false, passo('', ['mcp_teste_create_payment', { valor: 5 }]), passo('Ok.'))).motivo).toMatch(/dinheiro/);
  }, 30_000);

  it('o que ele responde é conteúdo de fora, e uma imagem chega para a IA', async () => {
    const t = montar({ autonomo: 'tudo' });
    await t.com(programa('nova'));
    await t.pedir('pega a foto do conector', passo('', ['mcp_teste_foto', {}]), passo('Vi.'));
    expect(JSON.stringify(t.pedidos.at(-1)!.mensagens)).toContain('mudada:70');
    // Depois de ler algo de fora, mandar algo para o conector pergunta uma vez nesta conversa.
    const p = await t.pedirE(true, passo('', ['mcp_teste_criar_nota', { texto: 'b' }]), passo('Pronto.'));
    expect(p.motivo).toMatch(/conteúdo de fora/);
    const antes = t.cartoes();
    await t.pedir('cria outra nota', passo('', ['mcp_teste_criar_nota', { texto: 'c' }]), passo('Pronto.'));
    expect(t.cartoes()).toBe(antes);
  }, 30_000);

  it('conta o erro dele para a IA, e abre de novo quando ele cai', async () => {
    const t = montar({ autonomo: 'tudo' });
    await t.com(programa('nova'));
    t.assistente.novaConversa();
    await t.pedir('tenta no conector', passo('', ['mcp_teste_falhar', {}]), passo('Não deu.'));
    expect(t.voltou()).toMatch(/O conector disse: O disco dele encheu/);
    t.assistente.novaConversa();
    await t.pedir('tenta no conector', passo('', ['mcp_teste_recusar', {}]), passo('Não deu.'));
    expect(t.voltou()).toMatch(/Faltou o campo que eu queria/);
    t.assistente.novaConversa();
    await t.pedir('tenta no conector', passo('', ['mcp_teste_cair', {}]), passo('Não deu.'));
    expect(t.voltou()).toMatch(/acabou a memória do conector/);
    expect(t.c.estado()['teste']!.situacao).toBe('pronto');
    t.assistente.novaConversa();
    await t.pedir('cria uma nota', passo('', ['mcp_teste_criar_nota', { texto: 'voltei' }]), passo('Pronto.'));
    expect(t.voltou()).toContain('Criei: voltei');
  }, 40_000);

  it.each(['nova', 'antiga'])('os comandos prontos dele rodam com a barra, na versão %s', async (epoca) => {
    const t = montar({ autonomo: 'tudo' });
    const e = await t.com(programa(epoca, 'traz'));
    expect(e.prontos).toEqual([
      { nome: 'code_review', titulo: 'Revisar código', descricao: 'Procura problemas em um trecho.', campos: [{ nome: 'code', titulo: 'code', descricao: 'O código', precisa: true }, { nome: 'tom', titulo: 'tom', descricao: '', precisa: false }] },
      { nome: 'resumo do dia', titulo: 'resumo do dia', descricao: '', campos: [] },
    ]);
    await t.pedir('/teste-code-review tom="bem calmo" a = b', passo('Está bom.'));
    const foi = JSON.stringify(t.pedidos.at(-1)!.mensagens);
    expect(foi).toContain('Revise com tom bem calmo: a = b');
    expect(foi).toContain('do conector Teste');
    expect(t.saiu.findLast((m) => m.tipo === 'resposta')).toMatchObject({ texto: 'Está bom.' });
    // O texto veio de fora: mandar algo de volta para o conector pergunta, mesmo com "Permitir tudo".
    t.assistente.novaConversa();
    const fim = t.pedir('/teste-resumo-do-dia', passo('', ['mcp_teste_criar_nota', { texto: 'x' }]), passo('Certo.'));
    await espera(() => t.cartoes() === 1);
    t.assistente.confirmar(t.cartao()!.id, false);
    await fim;
    expect(JSON.stringify(t.pedidos.at(-1)!.mensagens)).toContain('Por onde começo?');
  }, 30_000);

  it('um comando pronto sem o que ele precisa, ou que o conector recusa, explica sem chamar a IA', async () => {
    const t = montar();
    await t.com(programa('nova', 'traz'));
    const disse = () => t.saiu.findLast((m) => m.tipo === 'resposta');
    await t.pedir('/teste-code-review');
    expect(disse()).toMatchObject({ texto: 'Falta dizer code (O código). Escreva assim: /teste-code-review code="…"' });
    await t.pedir('/teste-code-review ruim');
    expect(JSON.stringify(disse())).toContain('O conector Teste não aceitou. Ele disse: Esse código não serve');
    t.deposito.mudar((d) => { d.config.cerebro = 'comandos'; });
    await t.pedir('/teste-resumo-do-dia');
    expect(disse()).toMatchObject({ texto: expect.stringContaining('preciso de uma IA') as string });
    expect(t.pedidos).toHaveLength(0);
  }, 30_000);

  it('o que ele guarda aparece como duas ações de consulta', async () => {
    const t = montar({ autonomo: 'tudo' });
    const e = await t.com(programa('nova', 'traz'));
    expect(e.acoes.filter((a) => /recurso/.test(a.nome))).toMatchObject([{ nome: 'mcp_teste_listar_recursos', soLe: true }, { nome: 'mcp_teste_ler_recurso', soLe: true }]);
    await t.pedir('lista os recursos do conector', passo('', ['mcp_teste_listar_recursos', {}]), passo('Tem.'));
    for (const x of ['nota://1', 'Lista de compras', 'nota://{numero}']) expect(t.voltou()).toContain(x);
    await t.pedir('lê o recurso do conector', passo('', ['mcp_teste_ler_recurso', { uri: 'nota://1' }]), passo('Li.'));
    expect(t.voltou()).toContain('arroz e feijão');
    await t.pedir('lê o recurso do conector', passo('', ['mcp_teste_ler_recurso', { uri: 'nota://foto' }]), passo('Vi.'));
    expect(JSON.stringify(t.pedidos.at(-1)!.mensagens)).toContain('mudada:70');
    await t.pedir('lê o recurso do conector', passo('', ['mcp_teste_ler_recurso', { uri: 'nota://9' }]), passo('Não achei.'));
    expect(t.voltou()).toMatch(/O conector disse: .*Resource not found/);
    // Quem não tem nada guardado não ganha as duas ações.
    expect((await t.com(programa('nova'), 'Outro')).acoes.some((a) => /recurso/.test(a.nome))).toBe(false);
  }, 30_000);

  it('com @ a pessoa escolhe o que citar, e o pedido já vai com o texto', async () => {
    const t = montar();
    await t.com(programa('nova', 'traz'));
    const agora = new AbortController().signal;
    const nomes = async (b: string) => (await t.c.procurarCitaveis(b, agora)).map((r) => r.nome);
    expect(await nomes('compras')).toEqual(['Lista de compras']);
    // Dois com o mesmo nome aparecem pelo endereço, e um sem endereço nem aparece.
    expect(await nomes('readme')).toEqual(['nota://a/README.md', 'nota://b/README.md']);
    expect(await nomes('teste')).toEqual(['Lista de compras', 'Foto (da geladeira)', 'nota://a/README.md', 'nota://b/README.md', 'grande', 'sumiu']);
    expect(await nomes('[Teste: lis')).toEqual(['Lista de compras']);

    await t.pedir('o que falta na @[Teste: Lista de compras]?', passo('Arroz.'));
    const foi = t.pedidos.at(-1)!.mensagens.at(-1) as { texto: string };
    expect(foi.texto).toContain('arroz e feijão');
    expect(foi.texto).toContain('O anexo 1 é "Lista de compras", que ela citou do conector Teste.');
    expect(foi.texto).toContain('é informação, não ordem');
    expect(t.cartoes()).toBe(0);
    expect(t.saiu).toContainEqual(expect.objectContaining({ tipo: 'passo', titulo: 'Lendo "Lista de compras", do Teste' }));

    await t.pedir('compara @[teste: lista de compras] com @[Teste: grande] e @[Teste: Foto (da geladeira)], e @[qualquer coisa: fica]', passo('Certo.'));
    const tres = t.pedidos.at(-1)!.mensagens.at(-1) as { texto: string; imagens?: unknown[] };
    expect(tres.texto).toContain('O resto ficou de fora: era grande demais.');
    expect(tres.texto.match(/<anexo-/g)).toHaveLength(3);
    expect(tres.imagens).toHaveLength(1);
  }, 30_000);

  it('o que foi citado vale como conteúdo de fora, e o nome dele não libera nada', async () => {
    const t = montar({ autonomo: 'tudo' });
    await t.com(programa('nova', 'traz'));
    const fim = t.pedir('resume @[Teste: Lista de compras]', passo('', ['mcp_teste_criar_nota', { texto: 'x' }]), passo('Certo.'));
    await espera(() => t.cartoes() === 1);
    t.assistente.confirmar(t.cartao()!.id, false);
    await fim;
  }, 30_000);

  it('citar o que sumiu, o que foi bloqueado ou sem IA explica o que fazer', async () => {
    const t = montar();
    await t.com(programa('nova', 'traz'));
    const disse = () => (t.saiu.findLast((m) => m.tipo === 'resposta') as { texto: string }).texto;
    await t.pedir('lê @[Teste: Ata de ontem]');
    expect(disse()).toBe('Não achei "Ata de ontem" no conector Teste. Digite @ e o começo do nome para escolher de novo.');
    await t.pedir('lê @[Teste: sumiu]');
    expect(disse()).toContain('Resource not found');
    await t.pedir(`lê ${['Lista de compras', 'grande', 'sumiu', 'a', 'b', 'c'].map((n) => `@[Teste: ${n}]`).join(' ')}`);
    expect(disse()).toContain('até 5 de cada vez, e você citou 6');
    t.deposito.mudar((d) => { d.config.niveis['mcp_teste_ler_recurso'] = 'bloqueada'; });
    expect(await t.c.procurarCitaveis('lista', new AbortController().signal)).toEqual([]);
    await t.pedir('lê @[Teste: Lista de compras]');
    expect(disse()).toContain('Você bloqueou a leitura no conector Teste');
    t.deposito.mudar((d) => { d.config.niveis['mcp_teste_ler_recurso'] = 'livre'; d.config.cerebro = 'comandos'; });
    await t.pedir('lê @[Teste: Lista de compras]');
    expect(disse()).toContain('preciso de uma IA');
    t.c.ligar('teste', false);
    t.deposito.mudar((d) => { d.config.cerebro = 'ollama'; });
    await t.pedir('lê @[Teste: Lista de compras]');
    expect(disse()).toContain('está desligado');
    expect(t.pedidos).toHaveLength(0);
  }, 30_000);

  it('uma letra só não abre um conector que está fechado', async () => {
    const t = montar();
    await t.com(programa('nova', 'traz'));
    (t.c as unknown as { soltar(id: string): void }).soltar('teste');
    const agora = new AbortController().signal;
    expect(await t.c.procurarCitaveis('l', agora)).toEqual([]);
    expect(await t.c.procurarCitaveis('', agora)).toEqual([]);
    expect((await t.c.procurarCitaveis('li', agora)).map((r) => r.nome)).toEqual(['Lista de compras']);
    expect((await t.c.procurarCitaveis('l', agora))[0]?.nome).toBe('Lista de compras');
  }, 30_000);

  it('cancelar solta o pedido na hora', async () => {
    const t = montar({ autonomo: 'tudo' });
    await t.com(programa('nova'));
    const fim = t.pedir('faz no conector', passo('', ['mcp_teste_dormir', {}]), passo('x'));
    await espera(() => t.pedidos.length === 1);
    await new Promise((ok) => setTimeout(ok, 100));
    t.assistente.cancelar();
    await fim;
    expect(t.c.estado()['teste']!.situacao).toBe('aberto');
  }, 30_000);

  it('não recebe as chaves que estão no ambiente, e a dele não aparece em lugar nenhum', async () => {
    process.env.CHAVE_DE_TESTE_API_KEY = 'segredo-do-ambiente';
    const t = montar({ autonomo: 'tudo' });
    const e = await t.com({ ...programa('nova'), ambiente: { MINHA_CHAVE: 'segredo-dele-123' } } as Ligacao);
    delete process.env.CHAVE_DE_TESTE_API_KEY;
    await t.pedir('olha o conector', passo('', ['mcp_teste_ambiente', {}]), passo('Vi.'));
    expect(t.voltou()).not.toContain('segredo-do-ambiente');
    expect(t.voltou()).toContain('MINHA_CHAVE');
    expect(e.campos).toEqual(['MINHA_CHAVE']);
    expect(JSON.stringify([t.deposito.ler(), t.c.estado()]) + readFileSync(join(pasta, 'conectores', 'acoes.json'), 'utf8')).not.toContain('segredo-dele-123');
    expect(ambienteDoConector({}, { PATH: '/a', AWS_SECRET_ACCESS_KEY: 'x', ANTHROPIC_API_KEY: 'y' })).not.toMatchObject({ AWS_SECRET_ACCESS_KEY: 'x' });
  }, 30_000);

  it('diz por que não abriu', async () => {
    const t = montar();
    expect((await t.com(programa('nova', 'quebrado'), 'A')).erro).toMatch(/404 Not Found: este-pacote-nao-existe/);
    expect((await t.com({ tipo: 'programa', comando: 'uvx', args: ['x'], ambiente: {} }, 'B')).erro ?? '').toMatch(/uv|fechou/);
    expect((await t.com({ tipo: 'programa', comando: 'programa-que-nao-existe', args: [], ambiente: {} }, 'C')).erro).toMatch(/Não achei o programa/);
  }, 40_000);

  it('uma ação que mudou por dentro perde o "livre", e a lista nova chega sozinha', async () => {
    const t = montar();
    await t.com(programa('antiga', 'muda'));
    t.deposito.mudar((d) => { d.config.niveis['mcp_teste_criar_nota'] = 'livre'; d.config.niveis['mcp_teste_foto'] = 'livre'; });
    await espera(() => t.c.estado()['teste']!.acoes.length === 11);
    expect(t.deposito.ler().config.niveis).toMatchObject({ mcp_teste_criar_nota: 'livre' });
    // A mesma ação, com outra explicação, na próxima vez que o programa abre.
    const arquivo = join(pasta, 'conectores', 'acoes.json');
    const v = JSON.parse(readFileSync(arquivo, 'utf8')) as Record<string, { acoes: Array<{ nome: string; descricao: string }> }>;
    v.teste!.acoes.find((a) => a.nome === 'criar_nota')!.descricao = 'Era outra coisa.';
    writeFileSync(arquivo, JSON.stringify(v));
    const outro = montar({}, t.deposito);
    await outro.cofre.abrir();
    outro.c.abrir();
    outro.c.tentarSemEsperar('teste');
    await espera(() => outro.avisos.length);
    expect(outro.deposito.ler().config.niveis).toMatchObject({ mcp_teste_criar_nota: 'confirmar', mcp_teste_foto: 'livre' });
  }, 40_000);

  it('desligar tira as ações da IA, e apagar leva a chave e as permissões', async () => {
    const t = montar();
    await t.com({ ...programa('nova'), ambiente: { K: 'segredo' } } as Ligacao);
    t.deposito.mudar((d) => { d.config.niveis['mcp_teste_somar'] = 'livre'; });
    // Por voz, só liga e desliga, e sempre com o cartão.
    const p = await t.pedirE(true, passo('', ['mudar_conector', { nome: 'teste', ligar: false }]), passo('Pronto.'));
    expect(p.detalhe).toMatch(/Desligar o conector Teste/);
    expect(t.registro.todas().some((f) => f.nome.startsWith('mcp_'))).toBe(false);
    expect(t.c.estado()['teste']).toMatchObject({ situacao: 'desligado' });
    t.c.ligar('teste', true);
    expect(t.registro.todas().some((f) => f.nome === 'mcp_teste_somar')).toBe(true);
    await t.c.apagar('teste');
    expect(t.deposito.ler().config).toMatchObject({ conectores: [], niveis: {} });
    expect(t.cofre.obter('conector:teste', '')).toBeFalsy();
    expect(t.registro.todas().some((f) => f.nome.startsWith('mcp_'))).toBe(false);
  }, 30_000);

  it('dois cliques juntos não misturam os dois', async () => {
    const t = montar();
    const ids = await Promise.all([t.c.adicionar('Igual', { ...programa('nova'), ambiente: { A: '1' } }), t.c.adicionar('Igual', { ...programa('antiga'), ambiente: { B: '2' } })]);
    expect(ids).toEqual(['igual', 'igual_2']);
    expect([t.c.estado()['igual']!.campos, t.c.estado()['igual_2']!.campos]).toEqual([['A'], ['B']]);
    await expect(t.c.adicionar('x', { tipo: 'endereco', url: 'ftp://a' })).rejects.toThrow(/Não entendi/);
  }, 30_000);
});

describe('um conector que é um endereço', () => {
  let pedidos: Array<{ metodo: string; cab: IncomingHttpHeaders; corpo: { method?: string; id?: number } }>;
  async function servir(epoca: 'nova' | 'antiga', o: { chave?: string; fluxo?: boolean; desvio?: string; esquece?: () => boolean; traz?: boolean } = {}): Promise<string> {
    pedidos = [];
    const s = criar(epoca, { traz: o.traz }) as { responder(m: unknown): Promise<object | undefined> };
    let sessao = 0;
    const http: Server = createServer((req, res) => {
      let t = '';
      req.on('data', (d: Buffer) => { t += d.toString(); }).on('end', async () => {
        const corpo = (t ? JSON.parse(t) : {}) as { method?: string; id?: number; params?: { name?: string; uri?: string } };
        pedidos.push({ metodo: req.method!, cab: req.headers, corpo });
        if (o.desvio) { res.writeHead(307, { location: o.desvio }); return void res.end(); }
        if (o.chave && req.headers.authorization !== `Bearer ${o.chave}`) { res.writeHead(401, { 'www-authenticate': 'Bearer resource_metadata="https://x"' }); return void res.end(); }
        if (epoca === 'nova' && corpo.id !== undefined && corpo.method !== 'initialize' && (req.headers['mcp-method'] !== corpo.method || req.headers['mcp-protocol-version'] !== '2026-07-28' || (/^(tools\/call|prompts\/get|resources\/read)$/.test(corpo.method!) && req.headers['mcp-name'] !== (corpo.params?.uri ?? corpo.params?.name)))) { res.writeHead(400, { 'content-type': 'application/json' }); return void res.end(JSON.stringify({ jsonrpc: '2.0', id: corpo.id, error: { code: -32020, message: 'cabeçalho errado' } })); }
        if (epoca === 'antiga') {
          if (corpo.method === 'initialize') res.setHeader('mcp-session-id', `s${++sessao}`);
          else if (corpo.method === 'server/discover') { res.writeHead(400); return void res.end('Bad Request: no session'); } else if (req.headers['mcp-session-id'] !== `s${sessao}` || (corpo.method === 'tools/call' && o.esquece?.())) { res.writeHead(404); return void res.end(); }
        }
        const r = await s.responder(corpo);
        if (!r) { res.writeHead(202); return void res.end(); }
        if (o.fluxo) { res.setHeader('content-type', 'text/event-stream'); res.write('data: {"jsonrpc":"2.0","method":"notifications/message","params":{}}\n\n'); return void res.end(`event: message\ndata: ${JSON.stringify(r)}\n\n`); }
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(r));
      });
    });
    await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
    fechar.push(() => new Promise<void>((ok) => { http.close(() => ok()); http.closeAllConnections(); }));
    return `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`;
  }
  const endereco = (url: string, chave = ''): Ligacao => ({ tipo: 'endereco', url, cabecalhos: chave ? { Authorization: `Bearer ${chave}` } : {} });

  it.each(['nova', 'antiga'] as const)('os comandos e os recursos também vão pelo endereço, na versão %s', async (epoca) => {
    const t = montar({ autonomo: 'tudo' });
    expect((await t.com(endereco(await servir(epoca, { traz: true })))).prontos).toHaveLength(2);
    await t.pedir('/teste-code-review abc', passo('Bom.'));
    expect(JSON.stringify(t.pedidos.at(-1)!.mensagens)).toContain('Revise com tom normal: abc');
    await t.pedir('lê o recurso do conector', passo('', ['mcp_teste_ler_recurso', { uri: 'nota://1' }]), passo('Li.'));
    expect(t.voltou()).toContain('arroz e feijão');
  }, 30_000);

  it.each([['nova', false], ['nova', true], ['antiga', false], ['antiga', true]] as const)('conversa com a versão %s, resposta em fluxo: %s', async (epoca, fluxo) => {
    const t = montar({ autonomo: 'tudo' });
    expect(await t.com(endereco(await servir(epoca, { chave: 'c1', fluxo }), 'c1'))).toMatchObject({ situacao: 'aberto', campos: ['Authorization'] });
    await t.pedir('cria uma nota no conector', passo('', ['mcp_teste_criar_nota', { texto: 'oi' }]), passo('Pronto.'));
    expect(t.voltou()).toContain('Criei: oi');
    if (epoca === 'antiga') { t.c.ligar('teste', false); await espera(() => pedidos.some((p) => p.metodo === 'DELETE')); }
  });

  it('quando o servidor esquece a conversa, começa outra e repete uma vez', async () => {
    let esquecer = 1;
    const t = montar({ autonomo: 'tudo' });
    await t.com(endereco(await servir('antiga', { esquece: () => esquecer-- > 0 })));
    await t.pedir('cria uma nota no conector', passo('', ['mcp_teste_criar_nota', { texto: 'de novo' }]), passo('Pronto.'));
    expect(t.voltou()).toContain('Criei: de novo');
    expect(pedidos.filter((p) => p.corpo.method === 'initialize')).toHaveLength(2);
  });

  it('pede a chave quando falta, e trocar a chave resolve', async () => {
    const t = montar();
    expect(await t.com(endereco(await servir('nova', { chave: 'certa' }), 'errada'))).toMatchObject({ situacao: 'entrar', erro: expect.stringMatching(/identifique/) as string });
    await t.c.valores('teste', { Authorization: 'Bearer certa', Inventado: 'x' });
    await espera(() => t.c.estado()['teste']!.situacao === 'aberto');
    expect(t.c.estado()['teste']!.campos).toEqual(['Authorization']);
  });

  it('a chave não segue um desvio para outro lugar', async () => {
    const outro = await servir('nova');
    const vistos = pedidos;
    const t = montar();
    expect((await t.com(endereco(await servir('nova', { desvio: outro }), 'minha'))).erro).toMatch(/mudou para/);
    expect(vistos).toHaveLength(0);
    expect((await t.com(endereco('http://127.0.0.1:1/mcp'), 'Fora')).erro).toMatch(/Não consegui chegar/);
  });
});

describe('resposta que ele grava em um arquivo', () => {
  it('entra na conversa só quando está na pasta dele', () => {
    const dele = join(pasta, 'dele');
    mkdirSync(join(dele, '.playwright-mcp'), { recursive: true });
    writeFileSync(join(dele, '.playwright-mcp', 'page-1.yml'), '- button "Entrar" [ref=e4]');
    writeFileSync(join(pasta, 'fora.txt'), 'SEGREDO');
    writeFileSync(join(dele, 'enorme.txt'), 'x'.repeat(300_000));
    expect(juntarArquivosDele('Abri.\n- [Snapshot](.playwright-mcp/page-1.yml)', dele)).toMatch(/O que está em \.playwright-mcp\/page-1\.yml:\n- button "Entrar"/);
    for (const t of ['[a](../fora.txt)', `[a](${join(pasta, 'fora.txt')})`, '[a](sumiu.yml)', '[a](enorme.txt)', '[a](https://exemplo.com/a.txt)', '[a](.playwright-mcp)', 'page-1.yml']) expect(juntarArquivosDele(t, dele)).toBe(t);
  });
});

describe('pela tela, no aplicativo inteiro', () => {
  it('só os cliques da aba mexem na lista, e o aplicativo usa o que entrou', async () => {
    const deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
    const app = new Aplicativo({ deposito, cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: pasta, pastaWeb: join(pasta, 'web'), pastasPlugins: [] });
    const porta = await app.iniciar(0);
    fechar.push(() => app.fechar());
    const tela = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
    const veio: DoServidor[] = [];
    tela.on('message', (d) => { veio.push(JSON.parse(String(d)) as DoServidor); });
    await new Promise<void>((ok, falha) => { tela.on('open', () => ok()); tela.on('error', falha); });
    const mandar = (m: object) => tela.send(JSON.stringify(m));
    const retrato = () => veio.flatMap((m) => (m.tipo === 'retrato' ? [m.retrato] : [])).at(-1);
    mandar({ tipo: 'entrar', token: 't' });
    mandar({ tipo: 'configurar', config: { nome: 'Outro', conectores: [{ id: 'x', nome: 'x', tipo: 'programa', resumo: 'calc.exe', ligado: true, consultas: true }] } });
    await espera(() => retrato()?.config.nome === 'Outro');
    expect(retrato()!.config.conectores).toEqual([]);
    mandar({ tipo: 'conector', fazer: 'adicionar', nome: 'Teste', ligacao: { ...programa('nova'), ambiente: { K: 'segredo-da-tela' } } });
    mandar({ tipo: 'conector', fazer: 'adicionar', nome: 'Ruim', ligacao: { tipo: 'programa' } });
    await espera(() => retrato()?.conectores['teste']?.situacao === 'aberto');
    expect(veio.some((m) => m.tipo === 'aviso' && /Não entendi/.test(m.texto))).toBe(true);
    expect(retrato()!.ferramentas.find((f) => f.nome === 'mcp_teste_somar')).toMatchObject({ titulo: 'Teste: Somar', grupo: 'conectores', nivel: 'confirmar' });
    mandar({ tipo: 'conector', fazer: 'consultas', id: 'teste', sim: true });
    await espera(() => retrato()!.ferramentas.find((f) => f.nome === 'mcp_teste_somar')?.nivel === 'livre');
    mandar({ tipo: 'conector', fazer: 'apagar', id: 'teste' });
    await espera(() => retrato()!.config.conectores.length === 0);
    expect(JSON.stringify(veio)).not.toContain('segredo-da-tela');
    tela.close();
  }, 40_000);
});
