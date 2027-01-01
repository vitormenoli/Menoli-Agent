import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import type { DoServidor } from '../nucleo/protocolo';
import { buscaDeConversas, disseSim, emJson, lerArgumentos, semComandos, type DoTerminal, type ParaTerminal } from '../nucleo/linhaDeComando';
import { juntarConfig } from '../nucleo/config';
import { rodarNaMao } from '../servidor/comandoNaMao';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { Lugares } from '../servidor/lugares';
import { ComandoNoPc } from '../servidor/comandoNoPc';
import { ComandoNoUnix, comoPorNoPath } from '../servidor/comandoNoUnix';
import { PcDeVerdade } from '../servidor/ferramentas/computador';

class PcFalso extends PcDeVerdade {
  override async abrirEndereco() { /* não abre nada */ }
  override async abrirPrograma(n: string) { return n; }
  override async estado() { return { cpu: 1, ramUsada: 1, ramTotal: 2, discos: [], gpu: null, ligadoHa: 1 }; }
}

/** No Windows, a primeira conferida de pasta abre um PowerShell, que na máquina de teste passa de um segundo. */
const esperar = (f: () => void) => vi.waitFor(f, 18_000);

describe('o que a pessoa escreveu depois de menoli', () => {
  it('separa a conversa, o pedido e as opções', () => {
    expect(lerArgumentos([])).toEqual({ fazer: 'conversa' });
    expect(lerArgumentos(['faz tal coisa'])).toEqual({ fazer: 'pedido', texto: 'faz tal coisa', entrada: false });
    expect(lerArgumentos(['faz', 'tal', 'coisa'])).toEqual({ fazer: 'pedido', texto: 'faz tal coisa', entrada: false });
    expect(lerArgumentos(['explica', '-'])).toEqual({ fazer: 'pedido', texto: 'explica', entrada: true });
    expect(lerArgumentos(['agentes'])).toEqual({ fazer: 'agentes' });
    expect(lerArgumentos(['agentes parados?'])).toMatchObject({ fazer: 'pedido' });
    for (const a of ['--ajuda', '--help', '-h', '/?']) expect(lerArgumentos([a])).toEqual({ fazer: 'ajuda' });
    expect(lerArgumentos(['--versao'])).toEqual({ fazer: 'versao' });
    expect(lerArgumentos(['-c'])).toEqual({ fazer: 'conversa', continuar: true });
    expect(lerArgumentos(['--continuar', 'e', 'agora'])).toEqual({ fazer: 'pedido', texto: 'e agora', entrada: false, continuar: true });
    expect(lerArgumentos(['-c', 'agentes'])).toMatchObject({ fazer: 'erro' });
    expect(lerArgumentos(['--apaga'])).toMatchObject({ fazer: 'erro' });
    expect(lerArgumentos(['-'])).toMatchObject({ fazer: 'erro' });
  });
  it('--json vem antes, ou depois de um pedido entre aspas', () => {
    const pedido = { fazer: 'pedido', texto: 'conta algo', entrada: false, json: true };
    expect(lerArgumentos(['--json', 'conta algo'])).toEqual(pedido);
    expect(lerArgumentos(['conta algo', '--json'])).toEqual(pedido);
    expect(lerArgumentos(['conta algo', '-', '--json'])).toEqual({ ...pedido, entrada: true });
    expect(lerArgumentos(['--json', '-c', 'conta', 'algo'])).toEqual({ ...pedido, continuar: true });
    expect(lerArgumentos(['-c', '--json', 'conta algo'])).toEqual({ ...pedido, continuar: true });
    expect(lerArgumentos(['roda', 'npm', 'audit', '--json'])).toEqual({ fazer: 'pedido', texto: 'roda npm audit --json', entrada: false });
    for (const f of ['agentes', 'conversas']) expect(lerArgumentos(['--json', f])).toEqual({ fazer: f, json: true });
    expect(lerArgumentos(['--json'])).toMatchObject({ fazer: 'erro', json: true });
  });
  it('--modelo vale para a conversa ou para um pedido, junto com as outras opções', () => {
    expect(lerArgumentos(['--modelo', 'opus'])).toEqual({ fazer: 'conversa', modelo: 'opus' });
    expect(lerArgumentos(['-m', 'claude opus', 'revisa isto', '-'])).toEqual({ fazer: 'pedido', texto: 'revisa isto', entrada: true, modelo: 'claude opus' });
    expect(lerArgumentos(['-c', '--model=qwen3.5:9b', 'e agora'])).toEqual({ fazer: 'pedido', texto: 'e agora', entrada: false, continuar: true, modelo: 'qwen3.5:9b' });
    expect(lerArgumentos(['--modelo', 'opus', '--json', 'conta'])).toEqual({ fazer: 'pedido', texto: 'conta', entrada: false, json: true, modelo: 'opus' });
    for (const a of [['--modelo'], ['--modelo', '--json', 'x'], ['--modelo', 'opus', 'agentes'], ['--modelo=']]) expect(lerArgumentos(a), a.join(' ')).toMatchObject({ fazer: 'erro' });
  });
  it('o JSON sai só com letras simples e volta igual', () => {
    const v = { ok: true, resposta: 'Ação “feita” 🚀\n\u2028fim' };
    expect(emJson(v)).toMatch(/^[\x20-\x7e]+$/);
    expect(JSON.parse(emJson(v))).toEqual(v);
  });
  it('entende o que procurar nas conversas', () => {
    expect(['/conversas', '/conversas todas', '/Conversas  nota fiscal ', '/conversa', 'conversas', '/conversando'].map(buscaDeConversas)).toEqual([{}, { todas: true }, { busca: 'nota fiscal' }, {}, null, null]);
  });
  it('só um s escrito vale como sim', () => {
    for (const s of ['s', 'S', ' sim ']) expect(disseSim(s)).toBe(true);
    for (const n of ['', ' ', 'n', 'y', 'ss', 'sim, mas não', 'claro']) expect(disseSim(n)).toBe(false);
  });
  it('um texto não mexe no terminal da pessoa', () => {
    expect(semComandos('\u001b[31mvermelho\u001b[0m\u001b[2J')).toBe('vermelho');
    expect(semComandos('a\u001b]52;c;cm91YmFkbw==\u0007b\u001b]0;titulo\u001b\\c')).toBe('abc');
    expect(semComandos('seguro\rtroca\u0008\u009b2K\u202e')).toBe('seguro\ntroca2K');
    expect(semComandos('linha\r\n\tcom ação')).toBe('linha\n\tcom ação');
  });
});

describe('a conversa pelo terminal', () => {
  const TOKEN = 'token-do-teste';
  const copiado: string[] = [];
  /** O que está na área de transferência, como PNG. */
  let print: Uint8Array | null = null;
  const pasta = mkdtempSync(join(tmpdir(), 'menoli-cli-'));
  const trabalho = mkdtempSync(join(homedir(), 'menoli-cli-teste-'));
  let app: Aplicativo;
  let porta: number;
  let deposito: DepositoEmArquivo;
  let ia: Server;
  beforeAll(async () => {
    mkdirSync(join(pasta, 'web'));
    writeFileSync(join(pasta, 'web', 'index.html'), 'oi');
    deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
    app = new Aplicativo({ jogoAberto: () => false, lerImagemCopiada: async () => print, areaDeCopia: { vigia: () => ({ existe: true, ligar() {}, fechar() {} }), copiar: async (t) => { copiado.push(t); } }, deposito, cofre: new Cofre(join(pasta, 'chaves')), token: TOKEN, versao: '0', pastaDados: pasta, pastaWeb: join(pasta, 'web'), pastasPlugins: [], pc: new PcFalso(async () => []),
      // Um PowerShell frio na máquina de teste passa de 15 segundos, e não é disso que estes testes tratam.
      lugares: new Lugares(undefined, undefined, false) });
    porta = await app.iniciar(0);
  });
  afterAll(async () => { ia?.close(); await app.fechar(); for (const p of [pasta, trabalho]) rmSync(p, { recursive: true, force: true }); });

  const ligar = (origem = `http://127.0.0.1:${porta}`) => {
    const ws = new WebSocket(`ws://127.0.0.1:${porta}/terminal`, { origin: origem });
    const chegou: ParaTerminal[] = [];
    ws.on('message', (m) => chegou.push(JSON.parse(String(m)) as ParaTerminal));
    const abriu = new Promise<void>((ok, falha) => { ws.on('open', ok); ws.on('error', falha); });
    const fechou = new Promise<number>((ok) => ws.on('close', ok));
    return { ws, chegou, abriu, fechou, mandar: (m: DoTerminal) => ws.send(JSON.stringify(m)) };
  };
  const entrar = async (mais: { continuar?: true } = {}) => {
    const c = ligar();
    await c.abriu;
    c.mandar({ tipo: 'entrar', token: TOKEN, pasta: trabalho, ...mais });
    await esperar(() => expect(c.chegou.find((m) => m.tipo === 'pronto')).toBeDefined());
    return c;
  };

  it('recusa o token errado e um site de fora', async () => {
    const c = ligar();
    await c.abriu;
    c.mandar({ tipo: 'entrar', token: 'outro', pasta: trabalho });
    expect(await c.fechou).toBe(4401);
    expect(c.chegou).toEqual([]);
    await expect(ligar('https://site.exemplo').abriu).rejects.toThrow();
  });

  it('antes de entrar, nenhum pedido vale', async () => {
    const c = ligar();
    await c.abriu;
    c.mandar({ tipo: 'falar', id: 'a', texto: 'cria uma tarefa escondida' });
    expect(await c.fechou).toBe(4401);
    expect(deposito.ler().tarefas).toHaveLength(0);
  });

  it('faz um pedido, e cada terminal só recebe o que é dele', async () => {
    const [a, b] = [await entrar(), await entrar()];
    a.mandar({ tipo: 'falar', id: 'p1', texto: 'cria uma tarefa comprar pão' });
    await esperar(() => expect(a.chegou.some((m) => m.tipo === 'resposta' && m.id === 'p1')).toBe(true));
    expect(deposito.ler().tarefas.map((t) => t.texto)).toEqual(['comprar pão']);
    expect(b.chegou.some((m) => m.tipo === 'resposta')).toBe(false);
    b.mandar({ tipo: 'agentes' });
    await esperar(() => expect(b.chegou.at(-1)).toEqual({ tipo: 'agentes', agentes: [] }));
    a.ws.close(); b.ws.close();
  });

  it('roda o comando na pasta do terminal, só depois do sim', async () => {
    const instrucoes: string[] = [];
    ia = createServer((q, s) => {
      let corpo = '';
      q.on('data', (x) => { corpo += x; }).on('end', () => {
        if (q.url !== '/api/chat') return void s.end(JSON.stringify({ models: [{ name: 'falso' }], capabilities: ['tools', 'completion'] }));
        const { messages } = JSON.parse(corpo) as { messages: Array<{ role: string; content: string }> };
        instrucoes.push(messages[0]!.content);
        const ultima = messages.at(-1)!;
        const message = ultima.role === 'tool' ? { role: 'assistant', content: `Saiu: ${ultima.content}` } : { role: 'assistant', content: '', tool_calls: [{ function: { name: 'rodar_comando', arguments: { comando: 'echo oi' } } }] };
        s.end(`${JSON.stringify({ model: 'falso', message, done: true, done_reason: 'stop' })}\n`);
      });
    });
    await new Promise<void>((ok) => { ia.listen(0, '127.0.0.1', ok); });
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama', provedores: { ollama: { modelo: 'falso', url: `http://127.0.0.1:${(ia.address() as AddressInfo).port}` } } }); });
    const c = await entrar();
    c.mandar({ tipo: 'falar', id: 'n', texto: 'roda o comando echo oi' });
    const cartao = async (n: number) => { await esperar(() => expect(c.chegou.filter((m) => m.tipo === 'confirmacao')).toHaveLength(n)); const m = c.chegou.findLast((x) => x.tipo === 'confirmacao'); return m!.tipo === 'confirmacao' ? m!.pedido : null!; };
    const um = await cartao(1);
    expect(um.detalhe).toContain(trabalho);
    c.mandar({ tipo: 'confirmar', id: um.id, aceita: false });
    await esperar(() => expect(c.chegou.some((m) => m.tipo === 'resposta' && m.id === 'n')).toBe(true));
    c.mandar({ tipo: 'falar', id: 's', texto: 'roda o comando echo oi' });
    const dois = await cartao(2);
    const outro = await entrar();
    outro.mandar({ tipo: 'confirmar', id: dois.id, aceita: true });
    outro.mandar({ tipo: 'agentes' });
    await esperar(() => expect(outro.chegou.at(-1)!.tipo).toBe('agentes'));
    expect(c.chegou.some((m) => m.tipo === 'resposta' && m.id === 's')).toBe(false);
    c.mandar({ tipo: 'confirmar', id: dois.id, aceita: true });
    await esperar(() => { const r = c.chegou.find((m) => m.tipo === 'resposta' && m.id === 's'); expect(r?.tipo === 'resposta' && r.texto).toMatch(/código 0[^]*oi/); });
    expect(instrucoes[0]).toContain(`Ela está na pasta ${trabalho}`);
    c.ws.close(); outro.ws.close();
  }, 30_000);

  it('uma regra "nunca" vale no terminal, e soltar uma não dá por aqui', async () => {
    const c = await entrar();
    c.mandar({ tipo: 'falar', id: 'r1', texto: 'nunca rode comandos no terminal' });
    await esperar(() => expect(c.chegou.some((m) => m.tipo === 'resposta' && m.id === 'r1')).toBe(true));
    expect(deposito.ler().regras).toMatchObject([{ tipo: 'nunca', ligada: true }]);
    const cartoes = c.chegou.filter((m) => m.tipo === 'confirmacao').length;
    c.mandar({ tipo: 'falar', id: 'r2', texto: 'roda o comando echo oi' });
    await esperar(() => { const r = c.chegou.find((m) => m.tipo === 'resposta' && m.id === 'r2'); expect(r?.tipo === 'resposta' && r.texto).toContain('nunca rode comandos no terminal'); });
    expect(c.chegou.filter((m) => m.tipo === 'confirmacao')).toHaveLength(cartoes);
    c.mandar({ tipo: 'regra', fazer: 'apagar', id: deposito.ler().regras[0]!.id } as never);
    c.mandar({ tipo: 'agentes' });
    await new Promise((ok) => setTimeout(ok, 200));
    expect(deposito.ler().regras).toHaveLength(1);
    deposito.mudar((d) => { d.regras = []; });
    c.ws.close();
  }, 30_000);

  it('conta quais arquivos o pedido mudou, e mostra linha por linha quando a pessoa pede', async () => {
    const arquivo = join(realpathSync.native(trabalho), 'conta.ts');
    writeFileSync(arquivo, 'um\ndois\n');
    let vez = 0;
    const falsa = createServer((q, s) => {
      q.resume().on('end', () => {
        if (q.url !== '/api/chat') return void s.end(JSON.stringify({ models: [{ name: 'falso' }], capabilities: ['tools', 'completion'] }));
        const message = vez++ ? { role: 'assistant', content: 'Pronto.' } : { role: 'assistant', content: '', tool_calls: [{ function: { name: 'editar_arquivo', arguments: { caminho: 'conta.ts', modo: 'trocar', trecho: 'dois', novo: 'três' } } }] };
        s.end(`${JSON.stringify({ model: 'falso', message, done: true, done_reason: 'stop' })}\n`);
      });
    });
    await new Promise<void>((ok) => { falsa.listen(0, '127.0.0.1', ok); });
    const antes = deposito.ler().config;
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { acessoArquivos: 'pc', cerebro: 'ollama', provedores: { ollama: { modelo: 'falso', url: `http://127.0.0.1:${(falsa.address() as AddressInfo).port}` } } }); });
    const c = await entrar();
    c.mandar({ tipo: 'falar', id: 'm', texto: 'no arquivo conta.ts, troca dois por três' });
    await esperar(() => expect(c.chegou.find((m) => m.tipo === 'confirmacao')).toBeDefined());
    const cartao = c.chegou.find((m) => m.tipo === 'confirmacao') as Extract<ParaTerminal, { tipo: 'confirmacao' }>;
    expect(cartao.pedido.diferenca).toMatchObject({ caminho: arquivo, mais: 1, menos: 1 });
    c.mandar({ tipo: 'confirmar', id: cartao.pedido.id, aceita: true });
    await esperar(() => expect(c.chegou.some((m) => m.tipo === 'resposta')).toBe(true));
    // O resumo chega antes da resposta, para o comando escrever os dois juntos.
    expect(c.chegou.filter((m) => m.tipo === 'mudou' || m.tipo === 'resposta')).toMatchObject([{ tipo: 'mudou', id: 'm', arquivos: [{ caminho: arquivo, mais: 1, menos: 1 }] }, { tipo: 'resposta', id: 'm' }]);
    c.mandar({ tipo: 'mudancas', id: 'm' });
    await esperar(() => expect(c.chegou.at(-1)).toMatchObject({ tipo: 'diferencas', id: 'm', arquivos: [{ caminho: arquivo, trechos: [{ linhas: [{ t: ' ', texto: 'um' }, { t: '-', texto: 'dois' }, { t: '+', texto: 'três' }] }] }] }));
    // Outro terminal não vê o que este mudou.
    const outro = await entrar();
    outro.mandar({ tipo: 'mudancas', id: 'm' });
    await esperar(() => expect(outro.chegou.at(-1)).toMatchObject({ tipo: 'diferencas', arquivos: [] }));
    c.ws.close(); outro.ws.close(); falsa.close();
    deposito.mudar((d) => { d.config = antes; });
  }, 30_000);

  it('oferece os comandos que a pasta traz', async () => {
    mkdirSync(join(trabalho, '.claude', 'commands'), { recursive: true });
    writeFileSync(join(trabalho, '.claude', 'commands', 'publicar.md'), '---\ndescription: Publica o site\n---\nPublique em $1.');
    const c = await entrar();
    expect(c.chegou.find((m) => m.tipo === 'pronto')).toMatchObject({ barras: [{ barra: 'publicar', faz: 'Deste projeto: Publica o site', falta: true }] });
    c.ws.close();
    rmSync(join(trabalho, '.claude'), { recursive: true });
  }, 30_000);

  it('continua a última conversa da pasta, e /projeto faz ela seguir o AGENTS.md', async () => {
    writeFileSync(join(trabalho, 'AGENTS.md'), 'Fale sempre dos testes antes.');
    const falou = async (c: Awaited<ReturnType<typeof entrar>>, id: string, texto: string) => { c.mandar({ tipo: 'falar', id, texto }); await esperar(() => expect(c.chegou.some((m) => m.tipo === 'resposta' && m.id === id)).toBe(true)); };
    const pronto = (c: Awaited<ReturnType<typeof entrar>>) => c.chegou.find((m) => m.tipo === 'pronto');
    const a = await entrar();
    expect(pronto(a)).toMatchObject({ guia: 'AGENTS.md' });
    expect(pronto(a)).not.toHaveProperty('continua');
    await falou(a, 'c1', 'cria uma tarefa lavar o carro azul');
    a.mandar({ tipo: 'projeto' });
    await esperar(() => expect(a.chegou.at(-1)).toMatchObject({ tipo: 'projeto', texto: expect.stringContaining('Vou seguir o AGENTS.md') as string }));
    const [p] = deposito.ler().projetos;
    expect(p).toMatchObject({ pasta: trabalho, seguirGuia: true });
    expect(deposito.ler().config.pastasBusca).toContain(trabalho);
    a.mandar({ tipo: 'projeto' });
    await esperar(() => expect(a.chegou.at(-1)).toMatchObject({ texto: expect.stringContaining('já é do projeto') as string }));
    a.ws.close();
    await a.fechou;
    const b = await entrar({ continuar: true });
    expect(pronto(b)).toMatchObject({ projeto: p!.nome, continua: { titulo: 'Cria uma tarefa lavar o carro azul' } });
    expect(pronto(b)).not.toHaveProperty('guia');
    await falou(b, 'c2', 'cria uma tarefa encher o pneu');
    expect((await app.conversas.listar({ pasta: trabalho }))[0]).toMatchObject({ falas: 4, projeto: p!.id });
    expect(app.conversas.aberta).toBeNull();
    b.ws.close();
  }, 30_000);

  it('mostra as conversas da pasta, procura em todas e abre a escolhida', async () => {
    const c = await entrar();
    const pedir = async (m: DoTerminal) => { const antes = c.chegou.length; c.mandar(m); await esperar(() => expect(c.chegou.length).toBeGreaterThan(antes)); return c.chegou.at(-1)!; };
    const lista = await pedir({ tipo: 'conversas' });
    if (lista.tipo !== 'achadas') throw new Error(lista.tipo);
    expect(lista).not.toHaveProperty('todas');
    expect(lista.conversas.every((x) => x.pasta === trabalho)).toBe(true);
    expect(await pedir({ tipo: 'conversas', busca: 'carro azul' })).toMatchObject({ todas: true, conversas: [{ titulo: 'Cria uma tarefa lavar o carro azul' }] });
    const id = lista.conversas.find((x) => x.titulo.includes('carro azul'))!.id;
    expect(await pedir({ tipo: 'abrir', id })).toMatchObject({ tipo: 'aberta', continua: { titulo: 'Cria uma tarefa lavar o carro azul' } });
    expect(await pedir({ tipo: 'abrir', id: '../../dados' })).toEqual({ tipo: 'aberta', continua: null });
    c.ws.close();
  }, 30_000);

  it('/voltar mostra os pedidos, desfaz o que foi feito e deixa a conversa inteira no histórico', async () => {
    const c = await entrar();
    const falou = async (id: string, texto: string) => { c.mandar({ tipo: 'falar', id, texto }); await esperar(() => expect(c.chegou.some((m) => m.tipo === 'resposta' && m.id === id)).toBe(true)); };
    const pedir = async (m: DoTerminal, tipo: string) => { c.mandar(m); await esperar(() => expect(c.chegou.at(-1)!.tipo).toBe(tipo)); return c.chegou.at(-1)!; };
    const tarefas = () => deposito.ler().tarefas.map((t) => t.texto.toLowerCase());
    await falou('v1', 'cria uma tarefa podar a roseira');
    await falou('v2', 'cria uma tarefa regar a horta');
    await falou('v3', 'cria uma tarefa adubar o limoeiro');
    expect(await pedir({ tipo: 'voltar' }, 'pedidos')).toMatchObject({ pedidos: [{ id: 'v3', desfaz: true }, { id: 'v2', texto: 'cria uma tarefa regar a horta', desfaz: true }, { id: 'v1' }] });
    expect(await pedir({ tipo: 'voltar', id: 'v2', desfazer: true }, 'voltou')).toMatchObject({ pedido: 'cria uma tarefa regar a horta', texto: expect.stringContaining('continua no histórico') as string });
    expect(tarefas()).toContain('podar a roseira');
    for (const t of ['regar a horta', 'adubar o limoeiro']) expect(tarefas()).not.toContain(t);
    expect(await pedir({ tipo: 'voltar' }, 'pedidos')).toMatchObject({ pedidos: [{ id: 'v1' }] });
    c.mandar({ tipo: 'voltar', id: 'nao-existe' });
    await esperar(() => expect(c.chegou.at(-1)).toEqual({ tipo: 'voltou', texto: 'Não achei esse pedido nesta conversa.' }));
    const [copia, inteira] = (await app.conversas.listar({ busca: 'podar a roseira' })).map((x) => x.falas).sort((x, y) => x - y);
    expect([copia, inteira]).toEqual([2, 6]);
    c.ws.close();
  }, 30_000);

  it('mostra os quadros, copia a última resposta e entrega a conversa em texto', async () => {
    const c = await entrar();
    const mostrou = async (m: DoTerminal) => { const antes = c.chegou.length; c.mandar(m); await esperar(() => expect(c.chegou.slice(antes).some((x) => x.tipo === 'mostrou' || x.tipo === 'inteira')).toBe(true)); return c.chegou.findLast((x) => x.tipo === 'mostrou' || x.tipo === 'inteira')!; };
    expect(await mostrou({ tipo: 'copiar' })).toEqual({ tipo: 'mostrou', texto: 'Ainda não respondi nada nesta conversa.' });
    expect(await mostrou({ tipo: 'inteira' })).toEqual({ tipo: 'inteira', arquivo: '', texto: '' });
    c.mandar({ tipo: 'falar', id: 'q', texto: 'cria uma tarefa molhar as plantas' });
    await esperar(() => expect(c.chegou.some((m) => m.tipo === 'resposta' && m.id === 'q')).toBe(true));
    const resposta = c.chegou.find((m) => m.tipo === 'resposta' && m.id === 'q');
    expect(await mostrou({ tipo: 'copiar' })).toEqual({ tipo: 'mostrou', texto: 'Copiei a última resposta.' });
    expect(copiado.at(-1)).toBe(resposta?.tipo === 'resposta' && resposta.texto);
    const inteira = await mostrou({ tipo: 'inteira' });
    expect(inteira).toMatchObject({ tipo: 'inteira', arquivo: expect.stringMatching(/plantas\.md$/) as string, texto: expect.stringContaining('cria uma tarefa molhar as plantas') as string });
    for (const quadro of ['permissoes', 'conectores', 'memoria', 'ajustes', 'estado', 'diagnostico'] as const) expect(await mostrou({ tipo: 'mostrar', quadro })).toMatchObject({ tipo: 'mostrou', texto: expect.stringMatching(/\S{3}/) as string });
    expect(await mostrou({ tipo: 'mostrar', quadro: 'estado' })).toMatchObject({ texto: expect.stringContaining(realpathSync.native(trabalho)) as string });
    c.ws.close();
  });

  it('a imagem copiada e a de um arquivo vão com o pedido, na ordem da linha', async () => {
    const vistas: string[][] = [];
    const falsa = createServer((q, s) => {
      let corpo = '';
      q.on('data', (x) => { corpo += x; }).on('end', () => {
        if (q.url === '/api/show') return void s.end(JSON.stringify({ capabilities: ['tools', 'completion', 'vision'] }));
        if (q.url !== '/api/chat') { s.statusCode = 404; return void s.end('{}'); }
        vistas.push((JSON.parse(corpo) as { messages: Array<{ images?: string[] }> }).messages.at(-1)!.images ?? []);
        s.end(`${JSON.stringify({ model: 'v', message: { role: 'assistant', content: 'Certo, entendi.' }, done: true, done_reason: 'stop' })}\n`);
      });
    });
    await new Promise<void>((ok) => { falsa.listen(0, '127.0.0.1', ok); });
    const antes = deposito.ler().config;
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama', provedores: { ollama: { modelo: 'v', url: `http://127.0.0.1:${(falsa.address() as AddressInfo).port}` } } }); });
    const c = await entrar();
    const pedir = async (m: Extract<DoTerminal, { tipo: 'ver_imagem' }>) => { c.mandar(m); await esperar(() => expect(c.chegou.some((x) => x.tipo === 'imagem' && x.n === m.n)).toBe(true)); return c.chegou.find((x) => x.tipo === 'imagem' && x.n === m.n); };
    const falar = async (id: string, imagens: number[]) => { c.mandar({ tipo: 'falar', id, texto: 'o que tem aqui?', imagens }); await esperar(() => expect(c.chegou.some((m) => m.tipo === 'resposta' && m.id === id)).toBe(true)); return c.chegou.find((m) => m.tipo === 'resposta' && m.id === id); };
    expect(await pedir({ tipo: 'ver_imagem', n: 1 })).toMatchObject({ porque: expect.stringContaining('nenhuma imagem copiada') as string });
    print = new Uint8Array([137, 80, 78, 71]);
    expect(await pedir({ tipo: 'ver_imagem', n: 2 })).toMatchObject({ porque: expect.stringContaining('janela aberta') as string });
    // A janela do aplicativo, que é quem abre e encolhe a imagem.
    const abertas: Array<{ bytes: number; veio: Buffer }> = [];
    const janela = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
    const prontas = ['/9j/AAAA', '/9j/BBBB', '/9j/CCCC'];
    janela.on('message', (cru) => {
      const m = JSON.parse(String(cru)) as DoServidor;
      if (m.tipo !== 'abrir_midia') return;
      const qual = prontas[abertas.length]!;
      void fetch(`http://127.0.0.1:${porta}/midia/${m.id}`).then(async (r) => {
        abertas.push({ bytes: m.bytes, veio: Buffer.from(await r.arrayBuffer()) });
        await fetch(`http://127.0.0.1:${porta}/api/midia/${m.id}`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, origin: `http://127.0.0.1:${porta}` }, body: JSON.stringify({ largura: 10, altura: 10, imagens: [qual], falas: [] }) });
      });
    });
    await new Promise((ok) => janela.on('open', ok));
    janela.send(JSON.stringify({ tipo: 'entrar', token: TOKEN }));
    await new Promise((ok) => janela.once('message', ok));
    expect(await pedir({ tipo: 'ver_imagem', n: 3 })).toEqual({ tipo: 'imagem', n: 3 });
    expect(abertas[0]).toEqual({ bytes: 4, veio: Buffer.from(print) });
    writeFileSync(join(trabalho, 'foto.png'), 'png de mentira');
    expect(await pedir({ tipo: 'ver_imagem', n: 4, caminho: join(trabalho, 'foto.png') })).toEqual({ tipo: 'imagem', n: 4 });
    expect(abertas[1]!.veio.toString()).toBe('png de mentira');
    writeFileSync(join(trabalho, 'senhas.txt'), 'x');
    expect(await pedir({ tipo: 'ver_imagem', n: 5, caminho: join(trabalho, 'senhas.txt') })).toMatchObject({ porque: expect.stringContaining('não é uma imagem') as string });
    expect(await falar('im1', [4, 3])).toMatchObject({ texto: 'Certo, entendi.' });
    expect(vistas.at(-1)).toEqual(['/9j/BBBB', '/9j/AAAA']);
    expect(await falar('im2', [1])).toMatchObject({ erro: true, texto: expect.stringContaining('Cole de novo') as string });
    expect(await falar('im3', Array.from({ length: 9 }, () => 3))).toMatchObject({ erro: true, texto: expect.stringContaining('até 8 imagens') as string });
    // Parou enquanto a imagem ainda abria: o pedido não começa depois.
    c.mandar({ tipo: 'ver_imagem', n: 6 });
    c.mandar({ tipo: 'falar', id: 'im4', texto: 'e aqui?', imagens: [6] });
    c.mandar({ tipo: 'parar' });
    await esperar(() => expect(c.chegou.some((x) => x.tipo === 'imagem' && x.n === 6)).toBe(true));
    expect(await falar('im5', [6])).toMatchObject({ texto: 'Certo, entendi.' });
    expect(vistas).toHaveLength(2);
    c.ws.close(); janela.close(); falsa.close();
    print = null;
    deposito.mudar((d) => { d.config = antes; });
  });

  it('/modelo troca a IA só deste terminal, e a conversa não vai sozinha de uma para a outra', async () => {
    const usados: string[] = [];
    const falsa = createServer((q, s) => {
      let corpo = '';
      q.on('data', (x) => { corpo += x; }).on('end', () => {
        const qual = q.url!.startsWith('/lm') ? 'lm' : 'ol';
        if (q.url!.endsWith('/models')) return void s.end(JSON.stringify({ data: [{ id: `${qual}-pequeno` }, { id: `${qual}-grande` }] }));
        if (q.url === '/api/show') return void s.end(JSON.stringify({ capabilities: ['tools', 'completion'] }));
        if (!/\/(?:chat|completions)$/.test(q.url!)) { s.statusCode = 404; return void s.end('{}'); }
        const { model, messages } = JSON.parse(corpo) as { model: string; messages: Array<{ content: string }> };
        usados.push(`${model} ${messages.filter((m) => JSON.stringify(m.content).includes('segredo do gato')).length}`);
        if (qual === 'ol') return void s.end(`${JSON.stringify({ model, message: { role: 'assistant', content: 'Certo, entendi.' }, done: true, done_reason: 'stop' })}\n`);
        s.setHeader('content-type', 'text/event-stream');
        s.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Certo, entendi.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
      });
    });
    await new Promise<void>((ok) => { falsa.listen(0, '127.0.0.1', ok); });
    const url = `http://127.0.0.1:${(falsa.address() as AddressInfo).port}`;
    const antes = deposito.ler().config;
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'ollama', provedores: { ollama: { modelo: 'ol-pequeno', url }, lmstudio: { modelo: 'lm-pequeno', url: `${url}/lm` } } }); });
    const c = await entrar(), outro = await entrar();
    const falou = async (x: typeof c, id: string, texto: string) => { x.mandar({ tipo: 'falar', id, texto }); await esperar(() => expect(x.chegou.find((m) => m.tipo === 'resposta' && m.id === id)).toMatchObject({ texto: 'Certo, entendi.' })); };
    const pedir = async (m: DoTerminal, tipo: string) => { const n = c.chegou.length; c.mandar(m); await esperar(() => expect(c.chegou.slice(n).some((x) => x.tipo === tipo)).toBe(true)); return c.chegou.slice(n).find((x) => x.tipo === tipo)!; };
    expect(c.chegou.find((m) => m.tipo === 'pronto')).toMatchObject({ ia: expect.stringContaining('(ol-pequeno)') as string });
    await falou(c, 'i1', 'conta uma curiosidade sobre o segredo do gato');
    const lista = await pedir({ tipo: 'modelo' }, 'ias');
    if (lista.tipo !== 'ias') throw new Error(lista.tipo);
    expect(lista.ias.map((x) => x.id)).toEqual(expect.arrayContaining(['ollama', 'lmstudio']));
    expect(lista.ias.map((x) => x.id)).not.toContain('gemini');
    // O mesmo lugar, outro modelo: a conversa segue.
    expect(await pedir({ tipo: 'modelo', dito: 'ol grande' }, 'trocou_ia')).toMatchObject({ texto: expect.stringMatching(/\(ol-grande\), só neste terminal\.$/) as string });
    await falou(c, 'i2', 'e por que ele é assim');
    // Outra IA: começa de novo.
    expect(await pedir({ tipo: 'modelo', ia: 'lmstudio' }, 'modelos_da_ia')).toMatchObject({ modelos: ['lm-grande', 'lm-pequeno'] });
    expect(await pedir({ tipo: 'modelo', ia: 'lmstudio', modelo: 'inventado' }, 'trocou_ia')).toMatchObject({ texto: expect.stringContaining('não tem esse modelo') as string });
    expect(await pedir({ tipo: 'modelo', ia: 'lmstudio', dito: 'grande' }, 'trocou_ia')).toMatchObject({ texto: expect.stringContaining('começou de novo') as string });
    await falou(c, 'i3', 'e por que ele é assim');
    await falou(outro, 'o1', 'e por que ele é assim');
    expect(usados).toEqual(['ol-pequeno 1', 'ol-grande 1', 'lm-grande 0', 'ol-pequeno 0']);
    expect(deposito.ler().config).toMatchObject({ cerebro: 'ollama', provedores: { ollama: { modelo: 'ol-pequeno' }, lmstudio: { modelo: 'lm-pequeno' } } });
    // Pedir para o aplicativo inteiro vale também para quem tinha escolhido.
    c.mandar({ tipo: 'falar', id: 'i4', texto: 'muda o modelo para ol grande' });
    await esperar(() => expect(c.chegou.some((m) => m.tipo === 'resposta' && m.id === 'i4')).toBe(true));
    expect(deposito.ler().config.provedores.ollama!.modelo).toBe('ol-grande');
    expect(await pedir({ tipo: 'modelo' }, 'ias')).toMatchObject({ agora: expect.stringContaining('(ol-grande)') as string });
    for (const x of [c, outro]) x.ws.close();
    const torto = ligar();
    await torto.abriu;
    torto.mandar({ tipo: 'entrar', token: TOKEN, pasta: trabalho, modelo: 'nao-existe-esse' });
    expect(await torto.fechou).toBe(4403);
    expect(torto.chegou[0]).toMatchObject({ tipo: 'recusado', porque: 'Não achei a IA nem o modelo "nao-existe-esse".' });
    falsa.close();
    deposito.mudar((d) => { d.config = antes; });
  }, 60_000);

  it('!comando mostra enquanto roda e conta para a IA como terminou', async () => {
    let visto = '';
    const mostrar = (t: string) => { visto += t; };
    expect(await rodarNaMao('echo ação feita', mostrar)).toMatch(/\(código 0\): echo ação feita\n\nação feita$|\(código 0\)[^]*ação\s+feita/);
    expect(visto).toMatch(/ação\s+feita/);
    visto = '';
    expect(await rodarNaMao('exit 3', mostrar)).toContain('(código 3): exit 3\n\n(sem saída)');
    expect(visto).toContain('Terminou com código 3');
  }, 30_000);

  it('uma pasta que não existe não derruba a conversa, e tem um limite de terminais', async () => {
    const c = ligar();
    await c.abriu;
    c.mandar({ tipo: 'entrar', token: TOKEN, pasta: join(trabalho, 'nao-existe') });
    await esperar(() => expect(c.chegou[0]).toMatchObject({ tipo: 'pronto' }));
    c.ws.close();
    await c.fechou;
    const seis = await Promise.all(Array.from({ length: 6 }, entrar));
    const demais = ligar();
    await demais.abriu;
    demais.mandar({ tipo: 'entrar', token: TOKEN, pasta: trabalho });
    expect(await demais.fechou).toBe(4403);
    expect(demais.chegou[0]).toMatchObject({ tipo: 'recusado' });
    for (const x of seis) x.ws.close();
  });
});

describe.runIf(process.platform === 'win32')('o comando no PATH da conta', () => {
  const chave = `Software\\MenoliTeste-${process.pid}`;
  const dados = mkdtempSync(join(tmpdir(), 'menoli-path-'));
  const reg = (...a: string[]) => execFileSync('reg.exe', a, { encoding: 'utf8', windowsHide: true });
  const path = () => /Path\s+(REG_\w+)\s*(.*)/.exec(reg('query', `HKCU\\${chave}`))!.slice(1).map((x) => x.trim());
  afterAll(() => { try { reg('delete', `HKCU\\${chave}`, '/f'); } catch { /* não chegou a criar */ } rmSync(dados, { recursive: true, force: true }); });

  it('entra uma vez só, sai sem deixar rastro e não abre as variáveis dos outros', async () => {
    reg('add', `HKCU\\${chave}`, '/v', 'Path', '/t', 'REG_EXPAND_SZ', '/d', '%USERPROFILE%\\bin;C:\\Outro Programa;', '/f');
    const c = new ComandoNoPc({ pastaDados: dados, programa: "C:\\D'Ávila\\Menoli.exe", cli: 'C:\\x\\cli.cjs', chave });
    expect(c.ligado).toBe(false);
    c.ajustar();
    expect(existsSync(join(dados, 'bin'))).toBe(false);
    await c.mudar(true);
    await c.mudar(true);
    expect(path()).toEqual(['REG_EXPAND_SZ', `%USERPROFILE%\\bin;C:\\Outro Programa;${join(dados, 'bin')}`]);
    expect(readFileSync(join(dados, 'bin', 'menoli-console.ps1'), 'utf8')).toContain("'C:\\D''Ávila\\Menoli.exe'");
    const depois = new ComandoNoPc({ pastaDados: dados, programa: 'D:\\Nova\\Menoli.exe', cli: 'D:\\x\\cli.cjs', chave });
    expect(depois.ligado).toBe(true);
    depois.ajustar();
    expect(readFileSync(join(dados, 'bin', 'menoli-console.ps1'), 'utf8')).toContain("'D:\\Nova\\Menoli.exe'");
    await depois.mudar(false);
    expect(path()).toEqual(['REG_EXPAND_SZ', '%USERPROFILE%\\bin;C:\\Outro Programa']);
    expect(existsSync(join(dados, 'bin', 'menoli.cmd'))).toBe(false);
  }, 30_000);
});

describe.runIf(process.platform !== 'win32')('o comando no Mac e no Linux', () => {
  const casa = mkdtempSync(join(tmpdir(), "menoli d'ávila-"));
  const arquivo = join(casa, '.local', 'bin', 'menoli');
  afterAll(() => rmSync(casa, { recursive: true, force: true }));
  const cli = join(casa, 'cli de teste.cjs');
  const novo = (programa = process.execPath) => new ComandoNoUnix({ pastaDados: join(casa, 'dados'), programa, cli, casa, shell: '/bin/sh', mac: false });

  it('chama o aplicativo com o que a pessoa escreveu, e sai sem deixar rastro', async () => {
    writeFileSync(cli, 'console.log(JSON.stringify([process.env.MENOLI_DADOS, process.env.ELECTRON_RUN_AS_NODE, ...process.argv.slice(2)]));process.exit(3)');
    const c = novo();
    expect(c.ligado).toBe(false);
    c.ajustar();
    expect(existsSync(arquivo)).toBe(false);
    await c.mudar(true);
    let saiu = '';
    try { execFileSync(arquivo, ['faz "isso" $HOME', "d'água", '-'], { encoding: 'utf8' }); } catch (e) { saiu = (e as { stdout: string }).stdout; expect((e as { status: number }).status).toBe(3); }
    expect(JSON.parse(saiu)).toEqual([join(casa, 'dados'), '1', 'faz "isso" $HOME', "d'água", '-']);
    // O teste não mexe no PATH de ninguém, então o terminal não acha.
    expect(c.falta).toBe(comoPorNoPath('/bin/sh', false));
    const depois = novo('/nao/existe/menoli');
    expect(depois.ligado).toBe(true);
    depois.ajustar();
    expect(() => execFileSync(arquivo, { stdio: 'pipe' })).toThrow('não está aberto');
    expect(new ComandoNoUnix({ pastaDados: join(casa, 'outros-dados'), programa: 'x', cli, casa }).ligado).toBe(false);
    await depois.mudar(false);
    expect(existsSync(arquivo)).toBe(false);
  }, 30_000);
  it('não mexe no programa de outra pessoa com o mesmo nome', async () => {
    writeFileSync(arquivo, '#!/bin/sh\necho meu\n');
    await expect(novo().mudar(true)).rejects.toThrow('Já existe outro programa');
    await expect(novo().mudar(false)).rejects.toThrow('Já existe outro programa');
    expect(readFileSync(arquivo, 'utf8')).toContain('echo meu');
  });
  it('a linha para colar combina com o terminal da pessoa', () => {
    expect(comoPorNoPath('/bin/zsh', true)).toContain('~/.zshrc');
    expect(comoPorNoPath('/bin/bash', true)).toContain('~/.bash_profile');
    expect(comoPorNoPath('/usr/bin/bash', false)).toContain('~/.bashrc');
    expect(comoPorNoPath('/usr/bin/fish', false)).toBe('fish_add_path ~/.local/bin');
  });
});
