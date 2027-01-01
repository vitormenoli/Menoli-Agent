import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { podePeloElo } from '../nucleo/elo';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import { Aplicativo } from '../servidor/aplicativo';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Cofre } from '../servidor/cofre';
import { enderecosDaCasa } from '../servidor/elo';
import { PcDeVerdade } from '../servidor/ferramentas/computador';
import { Lugares } from '../servidor/lugares';
import { lerEndereco, MeuPc } from '../src/celular/pc';
import WebSocket from 'ws';

/** Fora da faixa que o sistema sorteia: lá, outro teste ou o próprio aplicativo poderia pegar a mesma porta antes. */
const livre = async (): Promise<number> => {
  for (;;) {
    const porta = 20_000 + Math.floor(Math.random() * 10_000);
    const s: Server = createServer();
    const foi = await new Promise<boolean>((ok) => { s.once('error', () => ok(false)); s.listen(porta, '127.0.0.1', () => ok(true)); });
    if (foi) { await new Promise((ok) => s.close(ok)); return porta; }
  }
};

describe('regras do elo', () => {
  it('ajustes, chaves, plugins e agentes ficam só na frente do PC', () => {
    for (const n of ['abrir_programa', 'mexer_janela', 'criar_arquivo', 'criar_lembrete', 'controlar_musica']) expect(podePeloElo(n, { tela: false })).toBe(true);
    for (const n of ['ajustar', 'mudar_pastas', 'mudar_alcance', 'mudar_agente', 'mandar_servico', 'perguntar_agente', 'restaurar_backup', 'pegar_copiado', 'ver_copiados', 'gravar_tela', 'ver_camera', 'reuniao', 'legenda', 'plugin_x', 'limpar_faxina']) expect(podePeloElo(n, { tela: true })).toBe(false);
    for (const n of ['ver_tela', 'usar_tela', 'tirar_print']) { expect(podePeloElo(n, { tela: false })).toBe(false); expect(podePeloElo(n, { tela: true })).toBe(true); }
  });
  it('mostra só os endereços em que o celular chega', () => {
    const r = (address: string, internal = false) => ({ address, internal, family: 'IPv4' }) as never;
    expect(enderecosDaCasa({ 'Wi-Fi': [r('192.168.0.10')], Ethernet: [r('169.254.3.3')], 'vEthernet (WSL)': [r('172.20.0.1')], lo: [r('127.0.0.1', true)], fora: [r('8.8.8.8')] })).toEqual(['192.168.0.10']);
  });
  it.each([['192.168.0.10', '192.168.0.10:4730'], [' http://192.168.0.10:99/ ', '192.168.0.10:99'], ['Meu-PC.local', 'meu-pc.local:4730'], ['https://x.com', null], ['x@y', null], ['a/b', null], ['1.1.1.1:70000', null], ['', null]])('endereço %s', (cru, certo) => { expect(lerEndereco(cru)).toBe(certo); });
});

describe('o celular mandando no PC, pela rede', { timeout: 30_000 }, () => {
  let pasta: string, app: Aplicativo, deposito: DepositoEmArquivo, ws: WebSocket, noPc: DoServidor[], noCelular: DoServidor[], porta: number, disco: string | null, cel: MeuPc;
  const abertos: string[] = [];
  class PcFalso extends PcDeVerdade { override async abrirPrograma(n: string) { abertos.push(n); return n; } }
  const fechadas: string[] = [];
  const janelas = { listar: async () => [{ id: '1', pid: 1, processo: 'Discord', nome: 'Discord', titulo: 'Discord', minimizada: false, protegida: false }], fechar: async (l: Array<{ processo: string }>) => { fechadas.push(...l.map((j) => j.processo)); return []; } } as never;
  const clicar = (m: DoCliente) => ws.send(JSON.stringify(m));
  const ate = <T>(f: () => T, ms = 12_000) => vi.waitFor(() => { const v = f(); expect(v).toBeTruthy(); return v; }, { timeout: ms, interval: 10 });
  const retrato = () => (noPc.findLast((m) => m.tipo === 'retrato') as Extract<DoServidor, { tipo: 'retrato' }>).retrato;
  const novoCelular = () => new MeuPc({
    buscar: fetch, rede: async () => ({ enderecos: ['192.168.0.7'], nome: 'Celular de Teste' }), bater: async () => false, ler: async () => disco, guardar: async (t) => { disco = t || null; }, mudou: () => undefined, entregar: (m) => noCelular.push(m), esperas: [30, 60],
  });
  const conectar = async () => {
    clicar({ tipo: 'elo', fazer: 'comecar' });
    await ate(() => retrato().elo.situacao === 'ligado' && retrato().elo.ate);
    void cel.conectar(`127.0.0.1:${porta}`);
    await ate(() => retrato().elo.pedido && cel.estado().situacao === 'conferindo');
    expect(retrato().elo.pedido).toEqual({ nome: 'Celular de Teste', numero: cel.estado().numero });
    cel.conferiu();
    clicar({ tipo: 'elo', fazer: 'aceitar' });
    await ate(() => cel.estado().situacao === 'ligado' && retrato().elo.celulares[0]?.aqui);
  };
  const dizer = async (texto: string) => { const id = crypto.randomUUID(); cel.mandar({ tipo: 'falar', id, texto }); return (await ate(() => noCelular.find((m) => m.tipo === 'resposta' && m.id === id)) as Extract<DoServidor, { tipo: 'resposta' }>); };

  const subir = async () => {
    deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
    deposito.mudar((d) => { d.config.cerebro = 'comandos'; d.config.primeiraVez = false; d.config.autonomo = 'tudo'; });
    const cofre = new Cofre(join(pasta, 'chaves'));
    await cofre.abrir();
    app = new Aplicativo({
      jogoAberto: () => false, areaDeCopia: { vigia: () => ({ existe: false, ligar() {}, fechar() {} }), copiar: async () => undefined }, deposito, cofre, token: 't', versao: 'teste', pastaDados: pasta, pastaWeb: join(pasta, 'web'), pastasPlugins: [],
      pc: new PcFalso(), janelas, lugares: new Lugares(pasta, [], false), portaDoElo: porta, ondeDoElo: '127.0.0.1',
    });
    const p = await app.iniciar(0);
    noPc = [];
    ws = new WebSocket(`ws://127.0.0.1:${p}/ws`, { origin: `http://127.0.0.1:${p}` });
    ws.on('message', (m) => noPc.push(JSON.parse(String(m)) as DoServidor));
    await new Promise((ok) => ws.on('open', ok));
    clicar({ tipo: 'entrar', token: 't' });
    await ate(() => noPc.some((m) => m.tipo === 'retrato'));
  };

  beforeEach(async () => {
    pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-elo-')));
    mkdirSync(join(pasta, 'web'));
    porta = await livre();
    abertos.length = 0; fechadas.length = 0; noCelular = []; disco = null;
    await subir();
    cel = novoCelular();
  });
  afterEach(async () => { cel.fechar(); ws.close(); await app.fechar(); rmSync(pasta, { recursive: true, force: true, maxRetries: 5 }); });

  it('desligado, não existe porta; ligado, conecta com o número nas duas telas e obedece', async () => {
    await expect(fetch(`http://127.0.0.1:${porta}/elo`)).rejects.toThrow();
    await conectar();
    await ate(() => retrato().config.elo.ligado);
    const r = await dizer('abre o discord');
    expect(r).toMatchObject({ por: 'No PC' });
    expect(abertos).toEqual([expect.stringMatching(/discord/i)]);
    // O que vale na frente do PC não vale de longe: ajustes nunca, e a tela só com a chave própria.
    expect((await dizer('muda o tema para verde')).texto).toMatch(/na frente do PC/);
    expect((await dizer('tira um print')).texto).toMatch(/celular está desligado|na frente do PC/);
    expect(JSON.stringify(noCelular)).not.toContain('"tipo":"retrato"');
    await vi.waitFor(() => expect(retrato().elo.celulares).toEqual([{ id: expect.any(String) as string, nome: 'Celular de Teste', aqui: true }]));
  });

  it('a pergunta aparece no celular, mesmo com "Permitir tudo" no PC, e só vale a resposta dele', async () => {
    await conectar();
    const id = crypto.randomUUID();
    // Sem nada andando, não há a que juntar.
    cel.mandar({ tipo: 'juntar', vez: 7, texto: 'em azul' });
    expect(await ate(() => noCelular.find((m) => m.tipo === 'juntar_fim'))).toEqual({ tipo: 'juntar_fim', vez: 7, deu: false, texto: 'em azul' });
    cel.mandar({ tipo: 'falar', id, texto: 'fecha o discord' });
    const cartao = await ate(() => noCelular.find((m) => m.tipo === 'confirmacao')) as Extract<DoServidor, { tipo: 'confirmacao' }>;
    expect(noPc.some((m) => m.tipo === 'confirmacao')).toBe(false);
    expect(cel.ehDoPc(cartao.pedido.id)).toBe(true);
    cel.mandar({ tipo: 'confirmar', id: cartao.pedido.id, aceita: false });
    await ate(() => noCelular.some((m) => m.tipo === 'confirmacao_fim'));
    expect(cel.ehDoPc(cartao.pedido.id)).toBe(false);
    expect(fechadas).toEqual([]);
    noCelular = [];
    cel.mandar({ tipo: 'falar', id: 'de-novo', texto: 'fecha o discord' });
    const outro = await ate(() => noCelular.find((m) => m.tipo === 'confirmacao')) as Extract<DoServidor, { tipo: 'confirmacao' }>;
    cel.mandar({ tipo: 'confirmar', id: outro.pedido.id, aceita: true });
    await ate(() => fechadas.length === 1);
  });

  it('recusado no PC, não conecta; esquecido, para de entrar', async () => {
    clicar({ tipo: 'elo', fazer: 'comecar' });
    await ate(() => retrato().elo.situacao === 'ligado');
    void cel.conectar(`127.0.0.1:${porta}`);
    await ate(() => retrato().elo.pedido && cel.estado().situacao === 'conferindo');
    cel.conferiu();
    clicar({ tipo: 'elo', fazer: 'recusar' });
    await ate(() => cel.estado().situacao === 'sem_pc');
    expect(cel.estado().erro).toMatch(/não confirmou/);
    expect(disco).toBeNull();
    await ate(() => retrato().elo.situacao === 'desligado');

    await conectar();
    clicar({ tipo: 'elo', fazer: 'esquecer', id: retrato().elo.celulares[0]!.id });
    await ate(() => retrato().elo.celulares.length === 0 && retrato().elo.situacao === 'desligado');
    await ate(() => cel.estado().situacao !== 'ligado');
    clicar({ tipo: 'configurar', config: { elo: { ligado: true } } });
    await ate(() => /não reconhece mais/.test(cel.estado().erro));
  });

  it('com o disco lento, conecta logo depois de uma recusa, e quem foi esquecido não volta enquanto grava', async () => {
    vi.spyOn(Cofre.prototype, 'definir').mockImplementation(() => new Promise((ok) => setTimeout(ok, 800)));
    try {
      clicar({ tipo: 'elo', fazer: 'comecar' });
      await ate(() => retrato().elo.situacao === 'ligado');
      void cel.conectar(`127.0.0.1:${porta}`);
      await ate(() => retrato().elo.pedido);
      clicar({ tipo: 'elo', fazer: 'recusar' });
      await ate(() => cel.estado().situacao === 'sem_pc' && retrato().elo.situacao === 'desligado');
      await conectar();
      clicar({ tipo: 'elo', fazer: 'esquecer', id: retrato().elo.celulares[0]!.id });
      await ate(() => /não reconhece mais/.test(cel.estado().erro), 700);
    } finally { vi.restoreAllMocks(); }
  });

  it('volta sozinho quando o PC reabre, e guarda o segredo nos dois', async () => {
    await conectar();
    expect(disco).not.toContain('Permitir');
    ws.close();
    await app.fechar();
    await ate(() => cel.estado().situacao !== 'ligado');
    await subir();
    await ate(() => cel.estado().situacao === 'ligado');
    expect((await dizer('que horas são?')).texto).toMatch(/\d/);
    // Fechar e abrir o aplicativo do celular também não pede para conectar de novo.
    cel.fechar();
    cel = novoCelular();
    await cel.abrir();
    await ate(() => cel.estado().situacao === 'ligado');
  });

  it('por voz no PC: soltar pede clique, prender vale na hora', async () => {
    await conectar();
    deposito.mudar((d) => { d.config.autonomo = ''; });
    const noPcDizer = (texto: string) => { noPc = noPc.filter((m) => m.tipo === 'retrato'); clicar({ tipo: 'falar', id: crypto.randomUUID(), texto }); };
    const cartao = () => ate(() => noPc.find((m) => m.tipo === 'confirmacao')) as Promise<Extract<DoServidor, { tipo: 'confirmacao' }>>;
    noPcDizer('deixa ver a tela do pc pelo celular');
    let c = await cartao();
    expect(c.pedido.titulo).toMatch(/tela deste PC/);
    clicar({ tipo: 'confirmar', id: c.pedido.id, aceita: false });
    await ate(() => noPc.some((m) => m.tipo === 'resposta'));
    expect(deposito.ler().config.elo.tela).toBe(false);
    noPcDizer('deixa ver a tela do pc pelo celular');
    c = await cartao();
    clicar({ tipo: 'confirmar', id: c.pedido.id, aceita: true });
    await ate(() => deposito.ler().config.elo.tela);
    noPcDizer('bloqueia a tela do pc pelo celular');
    await ate(() => !deposito.ler().config.elo.tela);
    noPcDizer('desliga o celular');
    await ate(() => !deposito.ler().config.elo.ligado && cel.estado().situacao !== 'ligado');
    noPcDizer('liga o celular');
    c = await cartao();
    expect(c.pedido.titulo).toBe('Deixar o celular mandar neste PC');
    clicar({ tipo: 'confirmar', id: c.pedido.id, aceita: true });
    await ate(() => cel.estado().situacao === 'ligado');
    // Do próprio celular, nada disso muda.
    expect((await dizer('deixa ver a tela do pc pelo celular')).texto).toMatch(/na frente do PC/);
    expect(deposito.ler().config.elo.tela).toBe(false);
  });

  it('um celular que caiu antes do número não prende a vez de outro', async () => {
    clicar({ tipo: 'elo', fazer: 'comecar' });
    await ate(() => retrato().elo.situacao === 'ligado' && retrato().elo.ate);
    const publica = Buffer.from((await crypto.subtle.exportKey('raw', (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])).publicKey))).toString('base64');
    const pedir = () => fetch(`http://127.0.0.1:${porta}/elo/convite`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ publica, nome: 'Perdido' }) }).then((r) => r.status);
    expect([await pedir(), await pedir()]).toEqual([200, 423]);
    const agora = Date.now();
    const relogio = vi.spyOn(Date, 'now').mockImplementation(() => agora + 9000);
    expect(await pedir()).toBe(200);
    relogio.mockRestore();
    expect(retrato().elo.pedido).toBeNull();
  });

  it('quem não tem o segredo não entra, e página de site nem é respondida', async () => {
    await conectar();
    const pedir = (caminho: string, corpo: unknown, cabecalhos: Record<string, string> = {}) => fetch(`http://127.0.0.1:${porta}${caminho}`, { method: 'POST', headers: { 'content-type': 'application/json', ...cabecalhos }, body: JSON.stringify(corpo) }).then((r) => r.status);
    const { id } = retrato().elo.celulares[0]!;
    const b64 = (n: number) => Buffer.alloc(n, 4).toString('base64');
    expect(await pedir('/elo/entrar', { id, publica: b64(65), nonce: b64(32), prova: b64(32) })).toBe(403);
    expect(await pedir('/elo/convite', { publica: b64(65), nome: 'x' })).toBe(409);
    expect(await pedir('/elo/mandar', { visita: 'x', linha: '1.aaaa' })).toBe(410);
    expect(await pedir('/elo/convite', { nome: 'a'.repeat(5000) })).toBe(413);
    expect(await pedir('/elo/nada', {})).toBe(404);
    const deSite = await new Promise<number>((ok) => { request({ port: porta, host: '127.0.0.1', path: '/elo', headers: { origin: 'https://site.exemplo' } }, (r) => { r.resume(); ok(r.statusCode!); }).end(); });
    expect(deSite).toBe(404);
    for (let i = 0; i < 20; i++) await pedir('/elo/entrar', { id, publica: b64(65), nonce: b64(32), prova: b64(32) });
    expect(await pedir('/elo/entrar', { id, publica: b64(65), nonce: b64(32), prova: b64(32) })).toBe(429);
    // Quem já está dentro continua.
    expect((await dizer('que horas são?')).erro).toBeUndefined();
  });

  it('com o PC longe, avisa em vez de ficar mudo', async () => {
    await conectar();
    ws.close();
    await app.fechar();
    vi.spyOn(cel as unknown as { esperarLigar(): Promise<void> }, 'esperarLigar').mockResolvedValue();
    expect((await dizer('abre o discord'))).toMatchObject({ erro: true, texto: expect.stringMatching(/PC não respondeu/) as string });
    await subir();
  });
});
