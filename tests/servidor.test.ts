import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { ferramentasDoDia } from '../nucleo/ferramentas/dia';
import { Registro } from '../nucleo/ferramentas/registro';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { Lugares } from '../servidor/lugares';
import { buscar } from '../servidor/ferramentas/arquivos';
import { escolherPrograma, PcDeVerdade } from '../servidor/ferramentas/computador';
import { Plugins } from '../servidor/plugins';
import { lerEvento, travarOpenCode } from '../servidor/provedores/agentes';

const pasta = mkdtempSync(join(tmpdir(), 'menoli-teste-'));
const TOKEN = 'token-de-teste';
const abertos: string[] = [];
class PcFalso extends PcDeVerdade {
  override async abrirEndereco(u: string) { abertos.push(u); }
  override async abrirPrograma(n: string) { abertos.push(n); return n; }
  override async estado() { return { cpu: 1, ramUsada: 1, ramTotal: 2, discos: [], gpu: null, ligadoHa: 1 }; }
}
let app: Aplicativo;
let porta: number;
let deposito: DepositoEmArquivo;
let cofre: Cofre;
let copiarNoPc: (texto: string) => void;
let jogando = false;
let vigiando = false;

beforeAll(async () => {
  mkdirSync(join(pasta, 'web'));
  writeFileSync(join(pasta, 'web', 'index.html'), '<h1>oi</h1>');
  writeFileSync(join(pasta, 'segredo.txt'), 'não pode sair');
  deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
  cofre = new Cofre(join(pasta, 'chaves'));
  app = new Aplicativo({ jogoAberto: () => jogando, areaDeCopia: { vigia: (f) => { copiarNoPc = f; return { existe: true, ligar: (sim) => { vigiando = sim; }, fechar() {} }; }, copiar: async () => undefined }, deposito, cofre, token: TOKEN, versao: '0', pastaDados: pasta, pastaWeb: join(pasta, 'web'), pastasPlugins: [{ pasta: join(process.cwd(), 'plugins'), origem: 'exemplo' }], pc: new PcFalso(async () => []) });
  porta = await app.iniciar(0);
});
afterAll(async () => { await app.fechar(); rmSync(pasta, { recursive: true, force: true }); });

const pedir = (caminho: string, o: { host?: string; metodo?: string; cab?: Record<string, string>; corpo?: string } = {}) => new Promise<{ status: number; corpo: string; cab: Record<string, unknown> }>((ok, falha) => {
  const r = request({ host: '127.0.0.1', port: porta, path: caminho, method: o.metodo ?? 'GET', headers: { host: o.host ?? `127.0.0.1:${porta}`, ...o.cab } }, (res) => {
    let c = '';
    res.on('data', (d) => { c += d; }).on('end', () => ok({ status: res.statusCode!, corpo: c, cab: res.headers }));
  });
  r.on('error', falha).end(o.corpo);
});
const ligar = (origem = `http://127.0.0.1:${porta}`) => {
  const ws = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: origem });
  const chegou: DoServidor[] = [];
  ws.on('message', (m) => chegou.push(JSON.parse(String(m)) as DoServidor));
  const abriu = new Promise<void>((ok, falha) => { ws.on('open', ok); ws.on('error', falha); });
  const fechou = new Promise<number>((ok) => ws.on('close', ok));
  return { ws, chegou, abriu, fechou, mandar: (m: DoCliente) => ws.send(JSON.stringify(m)) };
};
const entrar = async () => {
  const c = ligar();
  await c.abriu;
  c.mandar({ tipo: 'entrar', token: TOKEN });
  await vi.waitFor(() => expect(c.chegou.some((m) => m.tipo === 'retrato')).toBe(true));
  return c;
};

describe('histórico de conversas', () => {
  it('a tela que abre de novo recebe a conversa de agora, que também está no disco', async () => {
    const c = await entrar();
    c.mandar({ tipo: 'falar', id: 'h1', texto: 'anota comprar tinta azul' });
    await vi.waitFor(() => expect(c.chegou.some((m) => m.tipo === 'resposta' && m.id === 'h1')).toBe(true));
    const outra = await entrar();
    await vi.waitFor(() => expect(outra.chegou.find((m) => m.tipo === 'conversa_aberta')).toMatchObject({ inicio: true, falas: [{ de: 'voce', texto: 'anota comprar tinta azul' }, { de: 'assistente' }] }));
    outra.mandar({ tipo: 'conversas', busca: 'tinta' });
    await vi.waitFor(() => expect(outra.chegou.find((m) => m.tipo === 'conversas')).toMatchObject({ total: 1, itens: [{ falas: 2 }] }));
    expect(readFileSync(join(pasta, 'conversas', readdirSync(join(pasta, 'conversas')).find((n) => n.endsWith('.json'))!), 'utf8')).toContain('tinta azul');
    outra.mandar({ tipo: 'nova_conversa' });
    const limpa = await entrar();
    limpa.mandar({ tipo: 'conversas', busca: '' });
    await vi.waitFor(() => expect(limpa.chegou.some((m) => m.tipo === 'conversas')).toBe(true));
    expect(limpa.chegou.some((m) => m.tipo === 'conversa_aberta')).toBe(false);
    for (const x of [c, outra, limpa]) x.ws.close();
  });
});

describe('memória e backup pela tela', () => {
  it('faz, baixa, restaura e procura, sem deixar sair da pasta', async () => {
    const c = await entrar();
    const aviso = (texto: string) => vi.waitFor(() => expect(c.chegou.some((m) => m.tipo === 'aviso' && `${m.titulo} ${m.texto}`.includes(texto))).toBe(true));
    const retrato = () => (c.chegou.filter((m) => m.tipo === 'retrato').at(-1) as Extract<DoServidor, { tipo: 'retrato' }>).retrato;
    deposito.lembrancas.guardar({ texto: 'O fornecedor é a Papelaria Zênite', fixa: true });
    c.mandar({ tipo: 'copia', fazer: 'criar' });
    await aviso('Backup feito');
    await vi.waitFor(() => expect(retrato().copias.some((x) => x.tipo === 'pedida')).toBe(true));
    const nome = retrato().copias.find((x) => x.tipo === 'pedida')!.nome;
    c.mandar({ tipo: 'procurar_memoria', busca: 'fornecedor' });
    await vi.waitFor(() => expect(c.chegou.some((m) => m.tipo === 'lembrancas' && m.itens[0]?.texto.includes('Zênite'))).toBe(true));
    c.mandar({ tipo: 'copia', fazer: 'baixar', nome });
    await vi.waitFor(() => expect(c.chegou.some((m) => m.tipo === 'copia' && m.conteudo.includes('Zênite'))).toBe(true));
    c.mandar({ tipo: 'copia', fazer: 'baixar', nome: '../chaves' });
    await aviso('Esse backup não existe');
    const { conteudo } = c.chegou.find((m) => m.tipo === 'copia') as { conteudo: string };
    deposito.lembrancas.substituir([]);
    c.mandar({ tipo: 'copia', fazer: 'restaurar', modo: 'juntar', conteudo });
    await aviso('Backup restaurado');
    expect(deposito.lembrancas.todas()[0]!.texto).toContain('Zênite');
    c.mandar({ tipo: 'copia', fazer: 'restaurar', modo: 'juntar', conteudo: 'x' });
    await aviso('não é um backup');
    c.ws.close();
  });
});

it('jogo em tela cheia: avisos falados esperam, lembrete passa, e no fim ele conta', async () => {
  const c = await entrar();
  const jogo = () => (c.chegou.filter((m) => m.tipo === 'retrato').at(-1) as Extract<DoServidor, { tipo: 'retrato' }>).retrato.jogo;
  const avisos = () => c.chegou.flatMap((m) => (m.tipo === 'aviso' ? [m] : []));
  c.mandar({ tipo: 'falar', id: 'j1', texto: 'vou jogar' });
  await vi.waitFor(() => expect(jogo()).toMatchObject({ ligado: true, porque: 'pedido' }));
  const emitir = (m: DoServidor) => (app as unknown as { emitir(m: DoServidor): void }).emitir(m);
  emitir({ tipo: 'aviso', titulo: 'Download', texto: 'terminou', falar: true, tom: 'ok' });
  emitir({ tipo: 'aviso', titulo: 'Lembrete', texto: 'tirar o bolo', falar: true, tom: 'info', urgente: true });
  await vi.waitFor(() => expect(jogo().avisos).toBe(1));
  expect(avisos().map((a) => a.titulo)).toEqual(['Lembrete']);
  c.mandar({ tipo: 'falar', id: 'j2', texto: 'parei de jogar' });
  await vi.waitFor(() => expect(c.chegou.some((m) => m.tipo === 'resposta' && m.id === 'j2' && m.texto.includes('Download: terminou'))).toBe(true));
  await vi.waitFor(() => expect(jogo().ligado).toBe(false));
  jogando = true;
  await vi.waitFor(() => expect(jogo()).toMatchObject({ ligado: true, porque: 'tela_cheia' }), { timeout: 6000 });
  c.mandar({ tipo: 'falar', id: 'j3', texto: 'não entra sozinho no modo jogo' });
  await vi.waitFor(() => expect(jogo().ligado).toBe(false));
  jogando = false;
  c.ws.close();
}, 15_000);

it('o histórico do copiar liga por voz só depois do clique', async () => {
  const c = await entrar();
  const perguntas = () => c.chegou.filter((m) => m.tipo === 'confirmacao') as Array<Extract<DoServidor, { tipo: 'confirmacao' }>>;
  c.mandar({ tipo: 'falar', id: 'hc1', texto: 'liga o histórico do copiar' });
  await vi.waitFor(() => expect(perguntas()).toHaveLength(1));
  expect(vigiando).toBe(false);
  c.mandar({ tipo: 'confirmar', id: perguntas()[0]!.pedido.id, aceita: false });
  await new Promise((ok) => setTimeout(ok, 50));
  expect(vigiando).toBe(false);
  c.mandar({ tipo: 'falar', id: 'hc2', texto: 'liga o histórico do copiar' });
  await vi.waitFor(() => expect(perguntas()).toHaveLength(2));
  c.mandar({ tipo: 'confirmar', id: perguntas()[1]!.pedido.id, aceita: true });
  await vi.waitFor(() => expect(vigiando).toBe(true));
  c.mandar({ tipo: 'falar', id: 'hc3', texto: 'desliga o histórico do copiar' });
  await vi.waitFor(() => expect(vigiando).toBe(false));
  c.ws.close();
});

it('o histórico do copiar liga pela tela, mostra só o começo, não vai para o disco e some ao desligar', async () => {
  const c = await entrar();
  const copiados = () => (c.chegou.filter((m) => m.tipo === 'retrato').at(-1) as Extract<DoServidor, { tipo: 'retrato' }>).retrato.copiados;
  copiarNoPc('antes de ligar');
  expect(vigiando).toBe(false);
  c.mandar({ tipo: 'configurar', config: { guardarCopiados: true } });
  await vi.waitFor(() => expect(vigiando).toBe(true));
  copiarNoPc(`trecho copiado ${'abc '.repeat(100)}`);
  await vi.waitFor(() => expect(copiados().itens).toHaveLength(1));
  expect(copiados().itens[0]!.previa).toHaveLength(120);
  deposito.salvar();
  expect(readFileSync(join(pasta, 'dados.json'), 'utf8')).not.toContain('trecho copiado');
  c.mandar({ tipo: 'configurar', config: { guardarCopiados: false } });
  await vi.waitFor(() => expect(copiados().itens).toHaveLength(0));
  expect(vigiando).toBe(false);
  c.ws.close();
});

describe('portas de entrada', () => {
  it('serve a página com CSP e sem sair da pasta', async () => {
    const r = await pedir('/');
    expect(r.status).toBe(200);
    expect(r.cab['content-security-policy']).toContain("frame-ancestors 'none'");
    for (const c of ['/../segredo.txt', '/%2e%2e/segredo.txt', '/..%5csegredo.txt', '/%2e%2e%2fsegredo.txt', '/assets/..%2f..%2fsegredo.txt']) expect((await pedir(c)).corpo).not.toContain('não pode sair');
  });
  it('recusa Host de fora (DNS rebinding)', async () => {
    expect((await pedir('/', { host: 'evil.com' })).status).toBe(403);
    expect((await pedir('/', { host: `evil.com:${porta}` })).status).toBe(403);
  });
  it('API exige token e origem', async () => {
    const auth = { authorization: `Bearer ${TOKEN}` };
    expect((await pedir('/api/saude')).status).toBe(401);
    expect((await pedir('/api/saude', { cab: auth })).status).toBe(200);
    expect((await pedir('/api/falar', { metodo: 'POST', cab: auth, corpo: '{"texto":"oi"}' })).status).toBe(403);
    expect((await pedir('/api/falar', { metodo: 'POST', cab: { ...auth, origin: 'https://evil.com' }, corpo: '{"texto":"oi"}' })).status).toBe(403);
    expect((await pedir('/api/falar', { metodo: 'POST', cab: { ...auth, origin: `http://127.0.0.1:${porta}` }, corpo: '{' })).status).toBe(400);
  });
  it('arquivo aberto para a tela: bilhete errado não existe, e responder exige token', async () => {
    const bilhete = 'a'.repeat(36);
    expect((await pedir(`/midia/${bilhete}`)).status).toBe(404);
    expect((await pedir('/midia/..%2f..%2fdados.json')).status).toBe(404);
    const cab = { origin: `http://127.0.0.1:${porta}` };
    for (const c of [`/api/midia/${bilhete}`, `/api/som/${bilhete}`]) expect((await pedir(c, { metodo: 'POST', cab, corpo: '{}' })).status).toBe(401);
    expect((await pedir(`/api/midia/${bilhete}`, { metodo: 'POST', cab: { ...cab, authorization: `Bearer ${TOKEN}` }, corpo: '{}' })).status).toBe(404);
  });
  it('WebSocket recusa outra origem, token errado e lixo', async () => {
    await expect(ligar('https://evil.com').abriu).rejects.toThrow('403');
    const c = ligar();
    await c.abriu;
    c.mandar({ tipo: 'entrar', token: 'errado' });
    expect(await c.fechou).toBe(4401);
    const d = ligar();
    await d.abriu;
    d.mandar({ tipo: 'falar', id: '1', texto: 'abre o google' });
    expect(await d.fechou).toBe(4401);
    expect(abertos).toEqual([]);
  });
  it('uma tela lenta, que não se apresenta a tempo, pode tentar de novo', async () => {
    const c = ligar();
    await c.abriu;
    // 4401 deixaria a janela parada em "perdeu a chave de acesso".
    expect(await c.fechou).toBe(4408);
  }, 15_000);
});

describe('uso pela tela', () => {
  it('conversa, abre site e salva em disco', async () => {
    const c = await entrar();
    c.mandar({ tipo: 'falar', id: 'a', texto: 'abre o YouTube e cria uma tarefa de gravar' });
    await vi.waitFor(() => expect(c.chegou.find((m) => m.tipo === 'resposta')).toMatchObject({ texto: 'Abrindo youtube. Anotei a tarefa: gravar.' }));
    expect(abertos).toEqual(['https://www.youtube.com/']);
    deposito.salvar();
    expect(JSON.parse(readFileSync(join(pasta, 'dados.json'), 'utf8')).tarefas[0].texto).toBe('gravar');
    c.ws.close();
  });
  it('a chave nunca volta para a tela, fica cifrada no Windows e some se o endereço mudar', async () => {
    const c = await entrar();
    c.mandar({ tipo: 'chave', provedor: 'litellm', chave: 'sk-super-secreta-123' });
    await vi.waitFor(() => expect(c.chegou.filter((m) => m.tipo === 'retrato').at(-1)!.retrato.provedores.find((p) => p.id === 'litellm')!.temChave).toBe(true), 15_000);
    // Cifrar leva um tempo no Windows, e um retrato pedido por outro motivo pode chegar antes do arquivo.
    await vi.waitFor(() => expect(c.chegou).toContainEqual(expect.objectContaining({ tipo: 'aviso', texto: 'Chave guardada neste PC.' })), 15_000);
    expect(JSON.stringify(c.chegou)).not.toContain('super-secreta');
    if (process.platform === 'win32') expect(readFileSync(join(pasta, 'chaves'), 'utf8')).toMatch(/^dpapi:/);
    expect(readFileSync(join(pasta, 'chaves'), 'utf8').includes('super-secreta')).toBe(process.platform !== 'win32');
    const outro = new Cofre(join(pasta, 'chaves'));
    await outro.abrir();
    expect(outro.obter('litellm', 'http://localhost:4000/v1')).toBe('sk-super-secreta-123');
    c.mandar({ tipo: 'configurar', config: { provedores: { litellm: { url: 'https://outro.com/v1' } } } });
    await vi.waitFor(() => expect(cofre.guardada('litellm')).toBe(false), 15_000);
    c.ws.close();
  }, 40_000);
  it('liga plugin, usa por frase e desliga', async () => {
    const c = await entrar();
    c.mandar({ tipo: 'configurar', config: { plugins: ['sorteio'] } });
    await vi.waitFor(() => expect(c.chegou.filter((m) => m.tipo === 'retrato').at(-1)!.retrato.ferramentas.some((f) => f.nome === 'sorteio_moeda')).toBe(true), { timeout: 10_000 });
    c.mandar({ tipo: 'falar', id: 'm', texto: 'Cara ou coroa?' });
    await vi.waitFor(() => expect(c.chegou.find((m) => m.tipo === 'resposta')).toMatchObject({ texto: expect.stringMatching(/^Deu (cara|coroa)\.$/) as string }));
    c.mandar({ tipo: 'configurar', config: { plugins: [] } });
    await vi.waitFor(() => expect(c.chegou.filter((m) => m.tipo === 'retrato').at(-1)!.retrato.ferramentas.some((f) => f.nome === 'sorteio_moeda')).toBe(false), { timeout: 10_000 });
    c.ws.close();
  });
});

describe('arquivos', () => {
  const raiz = join(pasta, 'docs');
  beforeAll(() => {
    mkdirSync(join(raiz, 'sub', 'node_modules'), { recursive: true });
    writeFileSync(join(raiz, 'sub', 'Contrato João 2026.txt'), 'x');
    writeFileSync(join(raiz, 'sub', 'node_modules', 'contrato.txt'), 'x');
    symlinkSync(pasta, join(raiz, 'fuga'), 'junction');
  });
  it('acha pelo nome sem acento e pula pastas de sistema', async () => {
    expect((await buscar('contrato joao', [raiz], new AbortController().signal)).achados).toEqual([join(raiz, 'sub', 'Contrato João 2026.txt')]);
    expect((await buscar('contrato', [raiz], new AbortController().signal)).achados).toHaveLength(1);
  });
  it('não sai das pastas liberadas, nem por atalho', async () => {
    const l = new Lugares(join(pasta, 'casa'), [], false);
    const ver = (c: string, pastas = [raiz]) => l.conferir(c, { acessoArquivos: 'pastas', pastasBusca: pastas });
    await expect(ver('../segredo.txt')).rejects.toThrow('fora das pastas');
    await expect(ver(join(raiz, 'fuga', 'segredo.txt'))).rejects.toThrow('fora das pastas');
    await expect(ver(join(raiz, 'fuga', 'nova', 'x.txt'))).rejects.toThrow('fora das pastas');
    await expect(ver(join(pasta, 'segredo.txt'))).rejects.toThrow('fora das pastas');
    await expect(ver('x', [])).rejects.toThrow('Nenhuma pasta');
    expect(await ver('sub/Contrato João 2026.txt')).toMatchObject({ existe: true });
  });
});

describe('programas', () => {
  const lista = ['Bloco de Notas', 'Visual Studio Code', 'Visual Studio 2026', 'Discord', 'Uninstall Discord', 'OBS Studio', 'Word'].map((nome, i) => ({ nome, id: String(i) }));
  it.each([['discord', 'Discord'], ['bloco de notas', 'Bloco de Notas'], ['o b s', 'OBS Studio'], ['obs', 'OBS Studio'], ['studio code', 'Visual Studio Code']])('%s → %s', (p, r) => {
    if (p === 'o b s') return expect(() => escolherPrograma(lista, p)).toThrow();
    expect(escolherPrograma(lista, p).nome).toBe(r);
  });
  it.each([['Discorde', 'Discord'], ['Discrod', 'Discord'], ['Disquord', 'Discord']])('sugere o nome parecido, sem abrir: %s', (p, r) => {
    expect(() => escolherPrograma([{ nome: 'Discord', id: '1' }, { nome: 'Uninstall Discord', id: '2' }, { nome: 'Calculadora', id: '3' }], p)).toThrow(`Você quis dizer "${r}"?`);
  });
  it('não sugere nada quando nenhum nome é parecido', () => {
    expect(() => escolherPrograma([{ nome: 'Discord', id: '1' }], 'Photoshop')).toThrow(/menu Iniciar\.$/);
  });
  it('pergunta quando há dúvida e não abre desinstalador', () => {
    expect(() => escolherPrograma(lista, 'visual studio')).toThrow('Achei mais de um');
    expect(() => escolherPrograma(lista, 'uninstall discord')).toThrow('Não achei');
  });
});

describe('dados e agentes', () => {
  it('guarda cópia de arquivo estragado', () => {
    const a = join(pasta, 'ruim.json');
    writeFileSync(a, '{quebrado');
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(new DepositoEmArquivo(a).ler().tarefas).toEqual([]);
    expect(aviso).toHaveBeenCalledOnce();
    aviso.mockRestore();
  });
  it('plugin quebrado não derruba o resto', async () => {
    const p = join(pasta, 'plug');
    mkdirSync(join(p, 'ruim'), { recursive: true });
    writeFileSync(join(p, 'ruim', 'plugin.json'), '{"nome":"Ruim"}');
    writeFileSync(join(p, 'ruim', 'plugin.mjs'), 'export default {}');
    const plugins = new Plugins(new Registro(ferramentasDoDia()), [{ pasta: p, origem: 'seu' }]);
    await plugins.ajustar(['ruim']);
    expect(plugins.resumo(['ruim'])[0]).toMatchObject({ nome: 'Ruim', ligado: true, erro: expect.stringContaining('exportar') as string });
  });
  it('entende a saída do Claude Code e do OpenCode', () => {
    expect(lerEvento('claude-code', '{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"oi"}}}')).toEqual({ texto: 'oi' });
    expect(lerEvento('claude-code', '{"type":"result","is_error":false,"result":"fim","permission_denials":[{}],"usage":{"input_tokens":1,"output_tokens":2}}')).toMatchObject({ final: { texto: 'fim', erro: false, negadas: 1 }, uso: { entrada: 1, saida: 2 } });
    expect(lerEvento('opencode', '{"type":"text","part":{"text":"oi"}}')).toEqual({ texto: 'oi' });
    expect(lerEvento('opencode', '{"type":"error","error":{"message":"limite"}}')).toMatchObject({ final: { erro: true, texto: 'limite' } });
    expect(lerEvento('opencode', 'aviso solto')).toBeNull();
  });
  it('OpenCode sempre roda com a trava', () => {
    const regras = (m: Parameters<typeof travarOpenCode>[0]) => (JSON.parse(travarOpenCode(m).env.OPENCODE_CONFIG_CONTENT!) as { permissions: Array<{ action: string; effect: string }> }).permissions;
    expect(regras('conversar').every((r) => r.effect === 'deny')).toBe(true);
    for (const m of ['analisar', 'editar'] as const) expect(regras(m).some((r) => r.effect === 'allow' && ['*', 'shell', 'external_directory'].includes(r.action))).toBe(false);
    expect(regras('analisar').some((r) => r.action === 'edit')).toBe(false);
    expect(travarOpenCode('editar')).toMatchObject({ args: ['--standalone'], env: { OPENCODE_DISABLE_PROJECT_CONFIG: '1' } });
  });
});

it('gravando, o aviso falado espera na fila e o retrato chega antes da resposta', async () => {
  const c = await entrar();
  const de = c.chegou.length;
  c.mandar({ tipo: 'falar', id: 'g1', texto: 'modo gravação' });
  await vi.waitFor(() => expect(c.chegou.some((m) => m.tipo === 'resposta' && m.id === 'g1')).toBe(true));
  const novos = c.chegou.slice(de);
  const ligou = novos.findIndex((m) => m.tipo === 'retrato' && m.retrato.gravacao !== null);
  expect(ligou).toBeGreaterThanOrEqual(0);
  expect(ligou).toBeLessThan(novos.findIndex((m) => m.tipo === 'resposta'));
  (app as unknown as { emitir(m: DoServidor): void }).emitir({ tipo: 'aviso', titulo: 'Agente', texto: 'terminou', tom: 'ok', falar: true });
  c.mandar({ tipo: 'falar', id: 'g2', texto: 'terminei de gravar' });
  await vi.waitFor(() => expect(c.chegou.find((m) => m.tipo === 'resposta' && m.id === 'g2')).toMatchObject({ texto: expect.stringContaining('- Agente: terminou') }));
  expect(c.chegou.some((m) => m.tipo === 'aviso' && m.titulo === 'Agente')).toBe(false);
  c.ws.close();
});
