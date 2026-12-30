import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { configPadrao, juntarConfig } from '../nucleo/config';
import { acharAgentes, descreverAgente, enderecoDoEscritorio, interpretarEscritorio, lerEscritorio, respostaDoAgente, resumirEscritorio, VigiaDoEscritorio } from '../nucleo/escritorio';
import { soPermitido } from '../nucleo/ferramentas/ajustes';
import { interpretar, interpretarVarios } from '../nucleo/intencoes';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { EscritorioDoPc } from '../servidor/escritorio';

const SESSAO = '29cd8c38-1111-4222-8333-944445555666';
const ag = (nome: string, state: string, extra: Record<string, unknown> = {}) => ({
  key: `claude-code:${SESSAO}:${nome}`, sessionId: SESSAO, shortId: 'cc-29cd8c38', provider: 'claude-code', kind: 'main', name: nome, state, stateSince: 1,
  projectName: 'site', projectPath: 'C:\\Users\\Fulana\\site', recent: [{ messageKey: 'x', params: { detalhe: 'segredo do histórico' } }], simulated: false, ...extra,
});
const ADA = ag('Ada', 'working', { currentTool: 'Bash', currentTask: 'Arrumar o teste' });
const GRACE = ag('Grace', 'waiting', { projectName: 'jogo' });
const TIM = ag('Tim', 'available', { projectName: 'notas' });
const ler = (...l: unknown[]) => lerEscritorio({ agents: l }, ['Fulana']);

describe('o endereço', () => {
  it('só aceita este PC', () => {
    expect(enderecoDoEscritorio('http://127.0.0.1:4317/')).toBe('http://127.0.0.1:4317');
    expect(enderecoDoEscritorio(' http://localhost:5000 ')).toBe('http://127.0.0.1:5000');
    for (const x of ['https://127.0.0.1:4317', 'http://192.168.0.5:4317', 'http://127.0.0.1.evil.com', 'http://localhost.evil.com', 'http://a@127.0.0.1', 'http://127.0.0.1@evil.com', 'http://127.0.0.1:4317/x', 'http://127.0.0.1/?a=1', 'http://127.0.0.2', 'http://0.0.0.0', 'file:///c:/x', 'javascript:alert(1)', '', null, 7]) expect(enderecoDoEscritorio(x), String(x)).toBeNull();
  });
  it('um endereço ruim não troca o de antes, e a voz só muda o aviso', () => {
    const c = juntarConfig(configPadrao(), { escritorio: { endereco: 'http://localhost:9000' } });
    expect(c.escritorio).toEqual({ endereco: 'http://127.0.0.1:9000', avisar: false });
    expect(juntarConfig(c, { escritorio: { endereco: 'http://evil.com', avisar: true } }).escritorio).toEqual({ endereco: 'http://127.0.0.1:9000', avisar: true });
    expect(() => soPermitido({ escritorio: { avisar: true } })).not.toThrow();
    expect(() => soPermitido({ escritorio: { endereco: 'http://127.0.0.1:1' } })).toThrow();
  });
});

describe('ler e contar', () => {
  it('diz o nome e o que faz, sem caminho, sessão nem histórico', () => {
    expect(descreverAgente(ler(ADA)[0]!)).toBe('Ada está trabalhando no projeto site, rodando comandos, na tarefa "Arrumar o teste".');
    const { texto, fala } = resumirEscritorio(ler(ADA, GRACE, TIM));
    expect(texto.split('\n').map((l) => l.split(' ')[0])).toEqual(['Grace', 'Ada', 'Tim']);
    expect(fala).toBe('Grace está esperando a sua resposta no projeto jogo. Ada está trabalhando no projeto site, rodando comandos.');
    expect(texto + fala).not.toMatch(/29cd8c38|Fulana|segredo|Users/);
  });
  it('limpa o que tiver dado da pessoa', () => {
    const t = descreverAgente(ler(ag('Ada', 'working', { projectName: 'Fulana', currentTask: 'ler C:\\Users\\Fulana\\senhas.txt e sk-abcdefghijkl123 de a@b.com' }))[0]!);
    expect(t).not.toMatch(/Fulana|senhas|sk-abc|a@b/);
  });
  it('aguenta lixo', () => {
    for (const x of [null, {}, { agents: 'x' }, { agents: [null, 1, {}, { key: 'a' }, { key: 'x'.repeat(301), name: 'A' }] }]) expect(lerEscritorio(x)).toEqual([]);
    expect(ler(ag('Ada', 'constructor'))[0]!.estado).toBe('sem-sinal');
    expect(ler(ag('Ada', 'disconnected'))).toEqual([]);
  });
  it('vazio, ninguém esperando e muita gente', () => {
    expect(resumirEscritorio([]).texto).toContain('sem nenhum agente');
    expect(resumirEscritorio(ler(ADA), true).fala).toBe('Ninguém está esperando por você.');
    expect(resumirEscritorio(ler(...['Ada', 'Tim', 'Ken', 'Joan', 'Rich'].map((n) => ag(n, 'working')))).fala).toBe('Ada, Tim, Ken e mais 2 estão trabalhando.');
  });
  it('acha pelo nome e pelo projeto', () => {
    const l = ler(ADA, GRACE, ag('Ken', 'working', { kind: 'subagent' }));
    expect(acharAgentes(l, 'a áda').map((a) => a.nome)).toEqual(['Ada']);
    expect(acharAgentes(l, 'agente do projeto jogo').map((a) => a.nome)).toEqual(['Grace']);
    expect(acharAgentes(l, 'site').map((a) => a.nome)).toEqual(['Ada']);
    expect(acharAgentes(l, 'x')).toEqual([]);
  });
  it('corta a resposta comprida na tela e mais ainda na voz', () => {
    const r = respostaDoAgente('Ada', 'Uma frase de exemplo. '.repeat(200));
    expect(r.texto.length).toBeLessThan(1700);
    expect(r.fala.length).toBeLessThan(360);
    expect(r.fala).toContain('O resto está na tela.');
    expect(respostaDoAgente('Ada', '').texto).toContain('não respondeu');
  });
});

describe('os avisos', () => {
  it('a primeira olhada é calada, e só a mudança avisa', () => {
    const v = new VigiaDoEscritorio();
    expect(v.olhar(ler(ADA, GRACE))).toBe('');
    expect(v.olhar(ler(ADA, GRACE))).toBe('');
    const pronta = ag('Ada', 'done', { stateSince: 5, stateReason: 'turn.stop' });
    expect(v.olhar(ler(pronta, GRACE))).toBe('Ada terminou no projeto site.');
    expect(v.olhar(ler(ag('Ada', 'available', { stateSince: 9, stateReason: 'idle' }), GRACE))).toBe('');
  });
  it('espera rápida não avisa, e a que continua avisa uma vez', () => {
    const v = new VigiaDoEscritorio();
    const espera = (desde: number) => ler(ag('Ada', 'waiting', { stateSince: desde }));
    v.olhar(ler(ADA));
    expect(v.olhar(espera(2))).toBe('');
    expect(v.olhar(ler(ADA))).toBe('');
    expect(v.olhar(espera(3))).toBe('');
    expect(v.olhar(espera(3))).toContain('Ada está esperando a sua resposta');
    expect(v.olhar(espera(3))).toBe('');
  });
  it('interromper e ajudante que acaba não avisam; erro avisa', () => {
    const v = new VigiaDoEscritorio();
    const aju = ag('Ken', 'working', { kind: 'subagent' });
    v.olhar(ler(ADA, aju));
    expect(v.olhar(ler(ag('Ada', 'available', { stateReason: 'interrupt' }), { ...aju, state: 'done', stateReason: 'subagent.stop' }))).toBe('');
    v.olhar(ler(ADA));
    expect(v.olhar(ler(ag('Ada', 'error')))).toBe('Ada parou com um erro no projeto site.');
  });
  it('depois de zerar, recomeça calada', () => {
    const v = new VigiaDoEscritorio();
    v.olhar(ler(ADA));
    v.zerar();
    expect(v.olhar(ler(ag('Ada', 'done', { stateReason: 'turn.stop' })))).toBe('');
  });
});

describe('as frases', () => {
  it.each([
    ['quem está trabalhando no escritório?', { acao: 'ver_escritorio', args: {} }],
    ['Quem tá no escritório 3D agora?', { acao: 'ver_escritorio', args: {} }],
    ['o que os agentes estão fazendo', { acao: 'ver_escritorio', args: {} }],
    ['como está o escritório', { acao: 'ver_escritorio', args: {} }],
    ['o que a Ada está fazendo?', { acao: 'ver_escritorio', args: { agente: 'Ada' } }],
    ['a Ada já terminou?', { acao: 'ver_escritorio', args: { agente: 'Ada' } }],
    ['o que o agente Zeca tá fazendo', { acao: 'ver_escritorio', args: { agente: 'Zeca' } }],
    ['alguém está esperando por mim?', { acao: 'ver_escritorio', args: { quem: 'esperando' } }],
    ['tem algum agente me esperando?', { acao: 'ver_escritorio', args: { quem: 'esperando' } }],
    ['abre o escritório 3D', { acao: 'abrir_escritorio', args: {} }],
    ['pergunta pra Ada por que o teste falhou', { acao: 'perguntar_agente', args: { agente: 'Ada', pergunta: 'por que o teste falhou' } }],
    ['pergunta para a Ada o que ela está fazendo', { acao: 'ver_escritorio', args: { agente: 'Ada' } }],
    ['manda a Ada corrigir o teste', { acao: 'mandar_agente', args: { agente: 'Ada', pedido: 'corrigir o teste' } }],
    ['pede pro agente Zeca para revisar o site', { acao: 'mandar_agente', args: { agente: 'Zeca', pedido: 'revisar o site' } }],
    ['liga os avisos do escritório', { acao: 'ajustar', args: { opcao: 'avisos_do_escritorio', valor: 'sim' } }],
    ['me avisa quando um agente terminar', { acao: 'ajustar', args: { opcao: 'avisos_do_escritorio', valor: 'sim' } }],
    ['desliga os avisos dos agentes', { acao: 'ajustar', args: { opcao: 'avisos_do_escritorio', valor: 'não' } }],
  ])('%s', (t, certo) => {
    expect(interpretar(t, new Date())).toEqual(certo);
    expect(interpretarVarios(t, new Date())).toEqual([certo]);
  });
  it.each(['o que a Maria está fazendo', 'pergunta pro João se ele vem', 'manda a Maria comprar pão', 'quem está trabalhando hoje', 'abre a pasta escritório', 'pede pro Claude revisar o projeto', 'quem é Ada Lovelace', 'me avisa quando o render terminar', 'usa o OpenCode como agente padrão', 'manda o arquivo para a lixeira'])('não pega: %s', (t) => expect(interpretarEscritorio(t)).toBeNull());
});

interface Falso { url: string; recebidas: Array<{ chave: string; corpo: { message: string }; token: unknown }>; pedidos: string[]; estado: unknown[]; chat: boolean; nome: string; resposta: string; servidor: Server }
const abertos: Server[] = [];
afterEach(async () => { for (const s of abertos.splice(0)) await new Promise((ok) => { s.close(ok); s.closeAllConnections(); }); });

/** Um escritório de mentira com as mesmas rotas do de verdade. */
async function falso(porCima?: (req: IncomingMessage, res: ServerResponse) => boolean): Promise<Falso> {
  const f = { recebidas: [], pedidos: [], estado: [ADA, GRACE], chat: true, nome: 'agent-office-3d', resposta: '' } as unknown as Falso;
  f.resposta = `${JSON.stringify({ type: 'start' })}\n${JSON.stringify({ type: 'delta', text: 'Falt' })}\n${JSON.stringify({ type: 'done', text: 'Faltou um **await** em C:\\Users\\Fulana\\site\\a.ts, a chave é sk-abcdefghijkl123.' })}\n`;
  f.servidor = createServer((req, res) => {
    f.pedidos.push(`${req.method} ${req.url}`);
    if (porCima?.(req, res)) return;
    const json = (c: number, o: unknown) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/api/health') return json(200, { ok: true, name: f.nome });
    if (req.url === '/api/state') return json(200, { agents: f.estado, activity: [], serverTime: 1 });
    if (req.url === '/api/chat') return json(200, f.chat ? { enabled: true, token: 'a'.repeat(48), providers: ['claude-code'] } : { enabled: false, reason: 'disabled', providers: ['claude-code'] });
    let corpo = '';
    req.on('data', (d) => { corpo += d; });
    req.on('end', () => {
      f.recebidas.push({ chave: decodeURIComponent(req.url!.split('/').at(-1)!), corpo: JSON.parse(corpo), token: req.headers['x-agent-office-chat'] });
      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      res.end(f.resposta);
    });
  });
  await new Promise<void>((ok) => f.servidor.listen(0, '127.0.0.1', ok));
  abertos.push(f.servidor);
  f.url = `http://127.0.0.1:${(f.servidor.address() as AddressInfo).port}`;
  return f;
}
const cliente = (url: string, abrirNavegador = vi.fn(async () => undefined)) => new EscritorioDoPc({ endereco: () => url, abrirNavegador, nomes: ['Fulana'] });

describe('falar com o escritório', () => {
  it('lê os agentes e abre a página', async () => {
    const f = await falso();
    const abrir = vi.fn(async () => undefined);
    expect((await cliente(f.url).agentes()).map((a) => a.nome)).toEqual(['Ada', 'Grace']);
    await cliente(f.url, abrir).abrir();
    expect(abrir).toHaveBeenCalledWith(f.url);
  });
  it('fechado, outro programa e endereço de fora', async () => {
    const f = await falso();
    f.nome = 'outro';
    await expect(cliente(f.url).agentes()).rejects.toThrow('não é o Escritório 3D');
    await expect(cliente('http://127.0.0.1:1').agentes()).rejects.toThrow('não está aberto');
    await expect(cliente('http://example.com').agentes()).rejects.toThrow('precisa ser deste PC');
  });
  it('não segue desvio, nem para ler nem para enviar', async () => {
    const outro = await falso();
    const f = await falso((req, res) => { if (req.url !== '/api/state' && req.method !== 'POST') return false; res.writeHead(307, { location: outro.url + req.url }); res.end(); return true; });
    await expect(cliente(f.url).agentes()).rejects.toThrow();
    await expect(cliente(f.url).perguntar('k', 'oi', new AbortController().signal)).rejects.toThrow();
    expect(outro.pedidos).toEqual([]);
  });
  it('conta por que não deu', async () => {
    const f = await falso();
    const pergunta = () => cliente(f.url).perguntar('k', 'oi', new AbortController().signal);
    f.resposta = `${JSON.stringify({ type: 'error', code: 'cli_not_found' })}\n`;
    await expect(pergunta()).rejects.toThrow('não achou o Claude Code');
    f.resposta = `${JSON.stringify({ type: 'delta', text: 'x' })}\n`;
    await expect(pergunta()).rejects.toThrow('pela metade');
    f.resposta = 'x'.repeat(600_000);
    await expect(pergunta()).rejects.toThrow('dados demais');
    const cheio = await falso((req, res) => { if (req.method !== 'POST') return false; res.writeHead(429, { 'content-type': 'application/json' }); res.end('{"error":"busy"}'); return true; });
    await expect(cliente(cheio.url).perguntar('k', 'oi', new AbortController().signal)).rejects.toThrow('já está respondendo');
  });
  it('cancelar solta a conversa', async () => {
    const f = await falso((req) => req.method === 'POST');
    const c = new AbortController();
    const p = cliente(f.url).perguntar('k', 'oi', c.signal);
    setTimeout(() => c.abort(), 50);
    await expect(p).rejects.toThrow('Cancelado');
  });
});

describe('no servidor', () => {
  async function abrir(f: Falso, config: Record<string, unknown> = {}) {
    const pasta = await mkdtemp(join(tmpdir(), 'menoli-escritorio-'));
    const deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
    deposito.mudar((d) => { d.config = juntarConfig(d.config, { cerebro: 'comandos', escritorio: { endereco: f.url }, ...config }); });
    const app = new Aplicativo({ deposito, cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: pasta, pastaWeb: pasta, pastasPlugins: [], olharEscritorioMs: 150 });
    const porta = await app.iniciar(0);
    const s = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: `http://127.0.0.1:${porta}` });
    const vindas: DoServidor[] = [];
    s.on('message', (cru) => vindas.push(JSON.parse(cru.toString()) as DoServidor));
    await new Promise((ok) => s.once('open', ok));
    const mandar = (m: DoCliente) => s.send(JSON.stringify(m));
    mandar({ tipo: 'entrar', token: 't' });
    await vi.waitFor(() => expect(vindas.some((m) => m.tipo === 'retrato')).toBe(true));
    const cartao = () => vi.waitFor(() => { const c = vindas.findLast((m) => m.tipo === 'confirmacao'); if (!c) throw new Error('sem cartão'); return c as Extract<DoServidor, { tipo: 'confirmacao' }>; }, { timeout: 5000 });
    return { deposito, vindas, mandar, cartao, tudo: () => JSON.stringify(vindas), fechar: async () => { s.close(); await app.fechar(); await rm(pasta, { recursive: true, force: true, maxRetries: 5 }); } };
  }

  it('pergunta só depois do clique, mesmo com "Permitir tudo", e nada pessoal volta', async () => {
    const f = await falso();
    const t = await abrir(f, { autonomo: 'tudo' });
    try {
      t.mandar({ tipo: 'falar', id: '1', texto: 'pergunta pra Ada por que o teste falhou' });
      const c = await t.cartao();
      expect(JSON.stringify(c)).toContain('por que o teste falhou');
      expect(JSON.stringify(c)).toMatch(/Para: Ada, no projeto site.*cópia da conversa.*não recebe/);
      expect(JSON.stringify(c)).toContain('cota');
      expect(f.recebidas).toEqual([]);
      t.mandar({ tipo: 'confirmar', id: c.pedido.id, aceita: true });
      await vi.waitFor(() => expect(t.tudo()).toContain('Faltou um await'), { timeout: 5000 });
      expect(f.recebidas).toEqual([{ chave: ADA.key, corpo: { message: 'por que o teste falhou', locale: 'pt-BR' }, token: 'a'.repeat(48) }]);
      expect(t.tudo()).not.toMatch(/Fulana|sk-abc|29cd8c38|aaaaaaaaaaaa/);
      const registro = JSON.stringify(t.deposito.ler().atividades);
      expect(registro).toContain('Perguntei para Ada');
      expect(registro).not.toMatch(/await|teste falhou/);
    } finally { await t.fechar(); }
  });
  it('"não" e agente que saiu não enviam', async () => {
    const f = await falso();
    const t = await abrir(f);
    try {
      t.mandar({ tipo: 'falar', id: '1', texto: 'pergunta pra Ada por que o teste falhou' });
      t.mandar({ tipo: 'confirmar', id: (await t.cartao()).pedido.id, aceita: false });
      await vi.waitFor(() => expect(t.tudo()).toContain('não fiz'), { timeout: 5000 });
      t.vindas.length = 0;
      t.mandar({ tipo: 'falar', id: '2', texto: 'pergunta pra Ada por que o teste falhou' });
      const c = await t.cartao();
      // Outro agente com o mesmo nome não herda o clique.
      f.estado = [{ ...ADA, key: 'claude-code:outra' }];
      t.mandar({ tipo: 'confirmar', id: c.pedido.id, aceita: true });
      await vi.waitFor(() => expect(t.tudo()).toContain('saiu do escritório'), { timeout: 5000 });
      expect(f.recebidas).toEqual([]);
    } finally { await t.fechar(); }
  });
  it('conversas desligadas: explica, sem cartão e sem ligar', async () => {
    const f = await falso();
    f.chat = false;
    const t = await abrir(f);
    try {
      t.mandar({ tipo: 'falar', id: '1', texto: 'pergunta pra Ada por que o teste falhou' });
      await vi.waitFor(() => expect(t.tudo()).toContain('conversas estão desligadas'), { timeout: 5000 });
      expect(t.vindas.some((m) => m.tipo === 'confirmacao')).toBe(false);
      expect(f.pedidos.every((p) => p.startsWith('GET'))).toBe(true);
    } finally { await t.fechar(); }
  });
  it('ordem não envia nada e nem procura o escritório', async () => {
    const f = await falso();
    const t = await abrir(f);
    try {
      t.mandar({ tipo: 'falar', id: '1', texto: 'manda a Ada corrigir o teste' });
      await vi.waitFor(() => expect(t.tudo()).toContain('pede pro Claude'), { timeout: 5000 });
      expect(f.pedidos).toEqual([]);
    } finally { await t.fechar(); }
  });
  it('avisa só depois de ligar por voz, e espera no modo gravação', async () => {
    const f = await falso();
    const t = await abrir(f);
    const avisos = () => t.vindas.filter((m) => m.tipo === 'aviso' && m.titulo === 'Escritório 3D');
    try {
      await new Promise((ok) => setTimeout(ok, 500));
      expect(f.pedidos).toEqual([]);
      t.mandar({ tipo: 'falar', id: '1', texto: 'liga os avisos do escritório' });
      await vi.waitFor(() => expect(f.pedidos).toContain('GET /api/state'), { timeout: 8000 });
      f.estado = [ag('Ada', 'done', { stateSince: 5, stateReason: 'turn.stop' })];
      await vi.waitFor(() => expect(avisos()).toMatchObject([{ texto: 'Ada terminou no projeto site.' }]), { timeout: 8000 });
      t.mandar({ tipo: 'falar', id: '2', texto: 'modo gravação' });
      await vi.waitFor(() => expect(t.deposito.ler().gravacao).toBeTruthy(), { timeout: 5000 });
      const antes = f.pedidos.length;
      f.estado = [ag('Ada', 'working', { stateSince: 6 })];
      await vi.waitFor(() => expect(f.pedidos.length).toBeGreaterThan(antes + 3), { timeout: 14_000 });
      f.estado = [ag('Ada', 'error', { stateSince: 7 })];
      await vi.waitFor(() => expect(t.deposito.ler().gravacao!.avisos.join()).toContain('Ada parou com um erro'), { timeout: 8000 });
      expect(avisos()).toHaveLength(1);
    } finally { await t.fechar(); }
  }, 20_000);
});
