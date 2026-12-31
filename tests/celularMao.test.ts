import { afterEach, describe, expect, it, vi } from 'vitest';
import { interpretarAparelho } from '../nucleo/ferramentas/aparelho';
import type { Alvo } from '../nucleo/maozinha';
import type { DoServidor } from '../nucleo/protocolo';
import { AplicativoDoCelular, type Sobre } from '../src/celular/aplicativo';
import { ehBanco } from '../src/celular/aparelho';
import { DepositoNoAparelho } from '../src/celular/guarda';
import { abrirPonte, Canal } from '../src/celular/ponte';
import { baixarPagina, fetchDoAparelho } from '../src/celular/rede';
import { NativoDeMentira } from './nativoDeMentira';

const abertos: AplicativoDoCelular[] = [];
afterEach(() => { abertos.splice(0).forEach((a) => a.fechar()); vi.unstubAllGlobals(); });

const nao = (motivo: string) => Object.assign(new Error(motivo), { motivo });
const botao = (nome: string, y: number): Alvo => ({ tipo: 'botao', nome, area: { x: 40, y, l: 200, a: 48 } });

/** Um celular com um aplicativo aberto atrás do Menoli. */
async function comTela(tela: { programa?: string; titulo?: string; alvos?: Alvo[] } = {}) {
  const n = new NativoDeMentira();
  const janela = { id: 'j1', titulo: tela.titulo ?? 'Loja', programa: tela.programa ?? 'com.loja', area: { x: 0, y: 0, l: 400, a: 800 }, protegida: false, eu: false };
  const alvos = tela.alvos ?? [botao('Dizer olá', 100), botao('Enviar', 200)];
  const emCima = (x: number, y: number) => alvos.find(({ area: a }) => x >= a.x && x <= a.x + a.l && y >= a.y && y <= a.y + a.a) ?? null;
  n.funcoes = {
    tela_olhar: () => ({ largura: 400, altura: 800, foto: 'AAAA', janela, alvos }),
    tela_ponto: ({ x, y }) => ({ janela, alvo: emCima(x as number, y as number) }),
    tela_foco: () => ({ janela, alvo: null }),
  };
  const recebidas: DoServidor[] = [];
  const deposito = await DepositoNoAparelho.abrir(n.canal);
  const app = new AplicativoDoCelular({ ponte: n.canal, sobre: n.sobre as Sobre, deposito, entregar: (m) => recebidas.push(m), vozes: () => [] });
  abertos.push(app);
  await app.abrir();
  app.receber({ tipo: 'configurar', config: { usarTela: true, verTela: true } });
  const resposta = (id: string) => vi.waitFor(() => { const r = recebidas.find((m) => m.tipo === 'resposta' && m.id === id); expect(r).toBeDefined(); return (r as Extract<DoServidor, { tipo: 'resposta' }>).texto; }, { timeout: 8000 });
  return { n, app, recebidas, resposta, dizer: (texto: string, id = 'm') => { app.receber({ tipo: 'falar', id, texto }); return resposta(id); } };
}

describe('mãozinha no celular', () => {
  it('toca pelo nome, com a mãozinha à vista antes do toque', async () => {
    const { n, dizer } = await comTela();
    expect(await dizer('clica em Dizer olá')).toMatch(/Cliquei em "Dizer olá"/);
    const ordem = n.pedidos.filter((p) => p.f === 'tela_clicar' || p.f === 'luva').map((p) => p.f === 'luva' ? p.a.fazer as string : 'toque');
    expect(ordem[0]).toBe('comecar');
    expect(ordem.indexOf('toque')).toBeGreaterThan(ordem.indexOf('ir'));
    expect(ordem.at(-1)).toBe('fim');
    const [t] = n.pediu('tela_clicar');
    expect(t).toMatchObject({ janela: 'j1' });
    expect(t!.y).toBeGreaterThanOrEqual(100);
    expect(t!.y).toBeLessThanOrEqual(148);
  });

  it('sem a mãozinha na tela, não toca em nada', async () => {
    const { n, dizer } = await comTela();
    n.funcoes.luva = ({ fazer }) => { if (fazer === 'comecar') throw nao('sem_permissao'); };
    expect(await dizer('clica em Dizer olá')).toMatch(/não mexi em nada/);
    expect(n.pediu('tela_clicar')).toHaveLength(0);
  });

  it('em aplicativo de banco não olha nem toca', async () => {
    const { n, dizer } = await comTela({ programa: 'com.nu.production', titulo: 'Nubank' });
    expect(await dizer('clica em Enviar')).toMatch(/banco/);
    expect(n.pediu('tela_clicar')).toHaveLength(0);
  });

  it('o que o sistema recusa vira uma frase que ajuda', async () => {
    const { n, dizer } = await comTela();
    n.funcoes.tela_olhar = () => { throw nao('tela_segura'); };
    expect(await dizer('clica em Enviar', 'a')).toMatch(/não deixa ninguém ver/);
    n.funcoes.tela_olhar = () => { throw nao('bloqueado'); };
    expect(await dizer('clica em Enviar', 'b')).toMatch(/Desbloqueie/);
  });

  it('Parar no meio interrompe antes do toque', async () => {
    const { n, dizer } = await comTela();
    // O dedo ainda está a caminho quando a pessoa toca em Parar.
    n.funcoes.dormir = async () => { n.mandar('parar', { motivo: 'pessoa' }); await new Promise((ok) => setTimeout(ok, 50)); };
    await dizer('clica em Dizer olá');
    expect(n.pediu('tela_clicar')).toHaveLength(0);
    await vi.waitFor(() => expect(n.pediu('luva').at(-1)).toMatchObject({ fazer: 'fim' }));
    expect(n.pediu('tela_clicar')).toHaveLength(0);
  });

  it('no iPhone ele explica por que não toca na tela', async () => {
    const n = new NativoDeMentira();
    n.sobre = { ...n.sobre, sistema: 'iphone', versao: 'iOS 26', mao: 'nao_existe' };
    const recebidas: DoServidor[] = [];
    const app = new AplicativoDoCelular({ ponte: n.canal, sobre: n.sobre as Sobre, deposito: await DepositoNoAparelho.abrir(n.canal), entregar: (m) => recebidas.push(m), vozes: () => [] });
    abertos.push(app);
    await app.abrir();
    app.receber({ tipo: 'falar', id: 'm', texto: 'abre o whatsapp' });
    await vi.waitFor(() => expect(recebidas.some((m) => m.tipo === 'resposta')).toBe(true));
    expect(n.pediu('abrir_app')).toEqual([{ pacote: 'whatsapp://' }]);
    const r = recebidas.findLast((m) => m.tipo === 'retrato')!;
    app.receber({ tipo: 'falar', id: 'a', texto: 'roda o atalho Modo estudo & foco' });
    await vi.waitFor(() => expect(n.pediu('abrir_app')).toHaveLength(2));
    const u = new URL(n.pediu('abrir_app')[1]!.pacote as string);
    expect([u.protocol, u.searchParams.get('name'), u.searchParams.get('x-success')]).toEqual(['shortcuts:', 'Modo estudo & foco', 'menoli://']);
    expect(r.retrato.ferramentas.map((f) => f.nome)).toContain('rodar_atalho');
    expect(r.retrato.ferramentas.map((f) => f.nome)).not.toContain('usar_tela');
    expect(r.retrato.ferramentas.some((f) => ['volume_do_celular', 'criar_alarme', 'cronometro', 'abrir_painel', 'ver_tela'].includes(f.nome))).toBe(false);
  });

  it('reconhece aplicativo de banco e de senha pelo nome do pacote', () => {
    for (const p of ['com.nu.production', 'com.itau', 'br.com.bb.android', 'com.picpay', 'com.x8bit.bitwarden', 'com.google.android.apps.authenticator2', 'com.google.android.apps.walletnfcrel']) expect(ehBanco(p), p).toBe(true);
    for (const p of ['com.whatsapp', 'com.google.android.youtube', 'com.instagram.android', 'com.spotify.music', 'com.nubia.camera']) expect(ehBanco(p), p).toBe(false);
  });
});

describe('frases do celular', () => {
  const agora = new Date(2026, 11, 31, 15, 0);
  it.each([
    ['acende a lanterna', 'lanterna', { ligar: true }], ['apaga a lanterna', 'lanterna', { ligar: false }], ['quanto de bateria eu tenho?', 'estado_do_celular', {}],
    ['volume da música em 30', 'volume_do_celular', { valor: 30 }], ['pula essa música', 'controlar_musica', { fazer: 'proxima' }], ['coloca um timer de 10 minutos', 'cronometro', { segundos: 600 }],
    ['me acorda às 7', 'criar_alarme', { hora: '07:00', repetir: 'nunca' }], ['manda no zap que eu já estou indo', 'mandar_mensagem', { onde: 'whatsapp', texto: 'eu já estou indo' }],
    ['como eu chego na Avenida Paulista', 'abrir_mapa', { lugar: 'Avenida Paulista', rota: true }], ['liga o bluetooth', 'abrir_painel', { qual: 'bluetooth' }], ['liga para 11 99999-0000', 'ligar_para', { numero: '11 99999-0000' }],
  ])('%s', (frase, acao, args) => { expect(interpretarAparelho(frase, agora, 'android')).toEqual({ acao, args }); });

  it('no iPhone o alarme vira lembrete, e o que ele não deixa vai para a IA', () => {
    expect(interpretarAparelho('me acorda às 7', agora, 'iphone')).toMatchObject({ acao: 'criar_lembrete', args: { texto: 'Acordar' } });
    expect(interpretarAparelho('volume da música em 30', agora, 'iphone')).toBeNull();
    expect(interpretarAparelho('executa o atalho "Luz da sala"', agora, 'iphone')).toEqual({ acao: 'rodar_atalho', args: { nome: 'Luz da sala' } });
    expect(interpretarAparelho('executa o atalho Luz da sala', agora, 'android')).toBeNull();
    expect(interpretarAparelho('manda no whatsapp pro João que eu já vou', agora, 'iphone')).toBeNull();
  });
});

describe('internet do celular', () => {
  it('junta os pedaços, corta quando a pessoa cancela e não segue desvio sozinha', async () => {
    const n = new NativoDeMentira();
    n.rede = ({ url }) => url.endsWith('/vai') ? { status: 302, cabecalhos: { location: '/veio' } } : { status: 200, corpo: 'olá, você' };
    const buscar = fetchDoAparelho(n.canal);
    expect(await (await buscar('https://a.com/x')).text()).toBe('olá, você');
    await expect(buscar('https://a.com/vai')).rejects.toThrow('outro lugar');
    n.funcoes.buscar = () => new Promise(() => undefined);
    const corte = new AbortController();
    const presa = buscar('https://a.com/lenta', { signal: corte.signal });
    corte.abort();
    await expect(presa).rejects.toThrow();
    expect(n.pediu('parar_busca').length).toBeGreaterThan(0);
  });

  it('confere de novo cada desvio de uma página', async () => {
    const n = new NativoDeMentira();
    const ler = (u: string) => baixarPagina(n.canal, u, new AbortController().signal);
    n.rede = ({ url }): ReturnType<NativoDeMentira['rede']> => {
      if (url === 'https://a.com/') return { status: 301, cabecalhos: { location: 'https://b.com/fim' } };
      return { status: 200, cabecalhos: { 'content-type': 'text/html' }, corpo: '<p>oi</p>' };
    };
    expect(await ler('https://a.com/')).toMatchObject({ endereco: 'https://b.com/fim', cortado: false });
    expect(n.pediu('buscar').every((p) => p.publico === true)).toBe(true);
    n.rede = () => ({ status: 302, cabecalhos: { location: 'http://roteador.local/' } });
    await expect(ler('https://a.com/')).rejects.toThrow('rede particular');
    n.rede = () => { throw nao('rede_particular'); };
    await expect(ler('https://a.com/')).rejects.toThrow('rede particular');
    n.rede = () => ({ status: 200, cabecalhos: { 'content-type': 'application/zip' }, corpo: 'x' });
    await expect(ler('https://a.com/')).rejects.toThrow('não é uma página');
  });
});

describe('ponte', () => {
  it('no iPhone conversa pelo canal do WebKit', async () => {
    const mandadas: string[] = [];
    const janela: { menoliRecebe?: (t: string) => void; webkit: object } = { webkit: { messageHandlers: { menoli: { postMessage: (t: string) => mandadas.push(t) } } } };
    vi.stubGlobal('window', janela);
    const ponte = await abrirPonte();
    const estado = ponte.pedir('estado');
    expect(JSON.parse(mandadas[0]!)).toEqual({ id: 1, f: 'estado', a: {} });
    janela.menoliRecebe!('{"id":1,"ok":true,"r":5}');
    expect(await estado).toBe(5);
    const nada = ponte.pedir('x');
    janela.menoliRecebe!('{"id":2,"ok":false,"erro":"nao_existe"}');
    await expect(nada).rejects.toMatchObject({ motivo: 'nao_existe' });
  });

  it('um ouvinte que saiu não ouve mais, e uma resposta repetida não faz nada', async () => {
    const c = new Canal(() => undefined);
    const ouviu: unknown[] = [];
    const largar = c.em('x', (d) => ouviu.push(d));
    c.receber('{"ev":"x","d":1}');
    largar();
    c.receber('{"ev":"x","d":2}');
    c.receber('{"id":9,"ok":true}');
    expect(ouviu).toEqual([1]);
  });
});
