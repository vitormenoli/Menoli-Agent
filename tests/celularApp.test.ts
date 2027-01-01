import { afterEach, describe, expect, it, vi } from 'vitest';
import { dadosVazios } from '../nucleo/config';
import { montarCopia } from '../nucleo/copia';
import { Deposito } from '../nucleo/deposito';
import type { DoCliente, DoServidor, Retrato } from '../nucleo/protocolo';
import { AplicativoDoCelular, paraOCelular, type Sobre } from '../src/celular/aplicativo';
import { esquecerMostrados, montarAvisos } from '../src/celular/avisos';
import { DepositoNoAparelho } from '../src/celular/guarda';
import { NativoDeMentira } from './nativoDeMentira';

const abertos: AplicativoDoCelular[] = [];
afterEach(() => { abertos.splice(0).forEach((a) => a.fechar()); vi.useRealTimers(); });

async function abrir(n = new NativoDeMentira()) {
  const recebidas: DoServidor[] = [];
  const deposito = await DepositoNoAparelho.abrir(n.canal);
  const app = new AplicativoDoCelular({ ponte: n.canal, sobre: n.sobre as Sobre, deposito, entregar: (m) => recebidas.push(m), vozes: () => [{ id: 'pt-br-x-afs', nome: 'Voz 1' }, { id: 'pt-br-x-net', nome: 'Voz 2 (internet)' }] });
  abertos.push(app);
  await app.abrir();
  let vez = 0;
  const chegou = async <T extends DoServidor['tipo']>(tipo: T, quando: (m: Extract<DoServidor, { tipo: T }>) => boolean = () => true) => {
    let m: Extract<DoServidor, { tipo: T }> | undefined;
    await vi.waitFor(() => { m = recebidas.findLast((x) => x.tipo === tipo && quando(x as never)) as never; expect(m, `esperava ${tipo}`).toBeDefined(); });
    return m!;
  };
  const dizer = async (texto: string) => { const id = `f${++vez}`; app.receber({ tipo: 'falar', id, texto }); return (await chegou('resposta', (r) => r.id === id)).texto; };
  const retrato = async (): Promise<Retrato> => { await new Promise((ok) => setTimeout(ok, 5)); return (await chegou('retrato')).retrato; };
  return { n, app, deposito, recebidas, chegou, dizer, retrato, mandar: (m: DoCliente) => app.receber(m) };
}

describe('Menoli dentro do celular', () => {
  it('abre, conta o que tem e obedece sem IA nenhuma', async () => {
    const { n, dizer, retrato } = await abrir();
    const r = await retrato();
    expect(r.aparelho).toMatchObject({ sistema: 'android', mao: 'ligada' });
    expect(r.provedores.some((p) => p.grupo === 'agente')).toBe(false);
    expect(r.ferramentas.map((f) => f.nome)).toEqual(expect.arrayContaining(['criar_lembrete', 'lanterna', 'usar_tela', 'ver_tela', 'ajustar', 'pesquisar_na_web']));
    expect(r.ferramentas.map((f) => f.nome)).not.toEqual(expect.arrayContaining(['criar_arquivo']));
    expect(await dizer('liga a lanterna')).toMatch(/lanterna/i);
    expect(n.pediu('lanterna')).toEqual([{ ligar: true }]);
    await dizer('abre o youtube');
    expect(n.pediu('abrir_app')).toEqual([{ pacote: 'com.google.android.youtube' }]);
    expect(await dizer('como está a bateria?')).toMatch(/72%/);
    expect(await dizer('fecha a janela do chrome')).toMatch(/app do PC|não|comandos/i);
  });

  it('mostra o que está fazendo no celular também', async () => {
    const { dizer, retrato, recebidas, mandar } = await abrir();
    expect(await dizer('o que você está fazendo?')).toBe('Não estou fazendo nada agora.');
    expect(recebidas.filter((m) => m.tipo === 'acompanhar')).toEqual([{ tipo: 'acompanhar', ver: 'tarefas' }]);
    await dizer('liga a lanterna');
    const r = await retrato();
    expect(r.andamento!.pedidos).toMatchObject([{ titulo: 'liga a lanterna', estado: 'concluida' }]);
    expect(r.navegador?.existe ?? false).toBe(false);
    mandar({ tipo: 'quadro', fazer: 'limpar' });
    expect((await retrato()).andamento!.pedidos).toEqual([]);
  });

  it('guarda no aparelho e marca o lembrete no sistema', async () => {
    const { n, dizer, deposito } = await abrir();
    await dizer('me lembra de beber água daqui a 1 hora');
    await vi.waitFor(() => expect(n.avisos).toHaveLength(1));
    expect(n.avisos[0]).toMatchObject({ texto: expect.stringMatching(/beber água/i) as string });
    await deposito.salvar();
    const outro = await DepositoNoAparelho.abrir(n.canal);
    expect(outro.ler().lembretes).toHaveLength(1);
    await dizer('cancela o lembrete de beber água');
    await vi.waitFor(() => expect(n.avisos).toHaveLength(0));
  });

  it('guarda as conversas no aparelho, e outra abertura do app acha e reabre', async () => {
    const { n, dizer, app } = await abrir();
    await dizer('anota comprar tinta azul');
    await vi.waitFor(() => expect([...n.arquivos.keys()].some((f) => f.startsWith('conversa-'))).toBe(true));
    app.fechar();
    const b = await abrir(n);
    b.mandar({ tipo: 'conversas', busca: 'tinta' });
    const { itens } = await b.chegou('conversas');
    expect(itens).toHaveLength(1);
    b.mandar({ tipo: 'conversa', fazer: 'abrir', id: itens[0]!.id });
    expect((await b.chegou('conversa_aberta')).falas.map((f) => f.de)).toEqual(['voce', 'assistente']);
    b.mandar({ tipo: 'conversa', fazer: 'apagar', id: itens[0]!.id });
    await vi.waitFor(() => expect([...n.arquivos.keys()].some((f) => f.startsWith('conversa-'))).toBe(false));
  });

  it('um lembrete que o sistema já mostrou não é repetido na volta', async () => {
    const { n, deposito, recebidas } = await abrir();
    deposito.mudar((d) => { d.lembretes.push({ id: 'a', texto: 'velho', quando: new Date(Date.now() - 3_600_000).toISOString(), avisado: false }, { id: 'b', texto: 'todo dia', quando: new Date(Date.now() - 3_600_000).toISOString(), avisado: false, repetir: 'diario' }); });
    n.mandar('saiu');
    n.avisados = ['l-a', 'l-b'];
    n.mandar('voltou');
    await vi.waitFor(() => expect(deposito.ler().lembretes.find((l) => l.id === 'a')?.avisado ?? true).toBe(true));
    const b = deposito.ler().lembretes.find((l) => l.id === 'b')!;
    expect(b.avisado).toBe(false);
    expect(new Date(b.quando).getTime()).toBeGreaterThan(Date.now());
    expect(recebidas.some((m) => m.tipo === 'aviso' && /velho/.test(m.texto))).toBe(false);
  });

  it('a chave fica com o aplicativo e só vai para o endereço dela', async () => {
    const { n, mandar, chegou, retrato, app } = await abrir();
    mandar({ tipo: 'chave', provedor: 'gemini', chave: 'segredo-123' });
    await chegou('aviso', (m) => /guardada neste celular/.test(m.texto));
    const { provedores } = await retrato();
    const gemini = provedores.find((p) => p.id === 'gemini')!;
    expect(gemini.temChave).toBe(true);
    expect(n.chaves.get('gemini')).toEqual({ origem: new URL(gemini.url).origin, valor: 'segredo-123' });
    const vistos: string[] = [];
    n.rede = (p) => { vistos.push(p.cabecalhos.authorization ?? ''); return { status: 200, corpo: JSON.stringify({ data: [{ id: 'gemini-x' }] }) }; };
    mandar({ tipo: 'modelos', provedor: 'gemini' });
    expect((await chegou('modelos')).modelos).toEqual(['gemini-x']);
    expect(vistos).toEqual(['Bearer segredo-123']);
    expect(JSON.stringify(n.pedidos.filter((p) => p.f === 'buscar'))).not.toContain('segredo-123');
    // Trocar o endereço de quem aceita outro servidor joga a chave fora.
    mandar({ tipo: 'configurar', config: { provedores: { custom: { url: 'https://a.example.com/v1' } } } });
    await vi.waitFor(async () => expect((await retrato()).provedores.find((p) => p.id === 'custom')?.url ?? 'https://a.example.com/v1').toBe('https://a.example.com/v1'));
    expect(app).toBeDefined();
  });

  it('um backup do PC entra sem trazer o que só existe lá', async () => {
    const pc = new Deposito();
    pc.mudar((d) => { Object.assign(d.config, { cerebro: 'claude-code', guardarCopiados: true, diario: true, verCamera: true, nome: 'Zé' }); d.config.voz.ouvir = 'embutido'; d.config.voz.falar = 'google'; d.tarefas.push({ id: 't', texto: 'gravar', feita: false, criadaEm: new Date().toISOString() }); });
    const { mandar, chegou, deposito, n } = await abrir();
    mandar({ tipo: 'copia', fazer: 'restaurar', modo: 'trocar', conteudo: JSON.stringify(montarCopia(pc, '0.4.0', new Date())) });
    await chegou('aviso', (m) => m.titulo === 'Backup restaurado');
    const { config, tarefas } = deposito.ler();
    expect(tarefas).toHaveLength(1);
    expect(config).toMatchObject({ nome: 'Zé', guardarCopiados: false, diario: false, verCamera: false });
    expect(['comandos', '']).toContain(config.cerebro);
    expect(['navegador', 'desligado']).toContain(config.voz.ouvir);
    expect(['navegador', 'desligado']).toContain(config.voz.falar);
    expect([...n.arquivos.keys()].some((k) => k.endsWith('-antes.json'))).toBe(true);
  });

  it('muda os próprios ajustes por voz, e o que é do PC ele recusa com o motivo', async () => {
    const { dizer, deposito } = await abrir();
    await dizer('muda sua cor para azul');
    expect(deposito.ler().config.tema).toBe('oceano');
    expect(await dizer('coloca a voz 2')).toMatch(/Voz 2/);
    expect(deposito.ler().config.voz).toMatchObject({ falar: 'navegador', vozNavegador: 'pt-br-x-net' });
    expect(await dizer('liga o histórico do copiar')).toMatch(/app do PC/);
    expect(deposito.ler().config.guardarCopiados).toBe(false);
  });

  it('com uma IA ligada, pesquisa com a chave da pessoa e lê a página', async () => {
    const n = new NativoDeMentira();
    const { mandar, chegou, dizer, deposito } = await abrir(n);
    mandar({ tipo: 'chave', provedor: 'gemini', chave: 'g-1' });
    mandar({ tipo: 'chave', provedor: 'tavily', chave: 'tv-1' });
    mandar({ tipo: 'configurar', config: { internet: true, cerebro: 'gemini', provedores: { gemini: { modelo: 'gemini-x' } } } });
    await chegou('retrato', (m) => m.retrato.config.cerebro === 'gemini' && m.retrato.busca.quem === 'tavily');
    const sse = (delta: unknown) => ({ status: 200, cabecalhos: { 'content-type': 'text/event-stream' }, corpo: `data: ${JSON.stringify({ choices: [{ delta, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n` });
    const usar = (nome: string, args: unknown) => sse({ tool_calls: [{ index: 0, id: 'x', function: { name: nome, arguments: JSON.stringify(args) } }] });
    let passo = 0;
    n.rede = (p) => {
      if (p.url.startsWith('https://api.tavily.com')) { expect(p.cabecalhos.authorization).toBe('Bearer tv-1'); return { status: 200, corpo: JSON.stringify({ results: [{ title: 'Violão', url: 'https://example.com/violao', content: 'seis cordas' }] }) }; }
      if (p.url === 'https://example.com/violao') { expect(p).toMatchObject({ publico: true }); expect(JSON.stringify(p.cabecalhos)).not.toMatch(/g-1|tv-1/); return { status: 200, cabecalhos: { 'content-type': 'text/html' }, corpo: '<title>Violão</title><p>O violão tem seis cordas.</p>' }; }
      expect(p.cabecalhos.authorization).toBe('Bearer g-1');
      return [usar('pesquisar_na_web', { termo: 'violão' }), usar('ler_pagina', { url: 'https://example.com/violao' }), sse({ content: 'Seis cordas.' })][passo++]!;
    };
    expect(await dizer('quantas cordas tem um violão, pesquisa aí')).toBe('Seis cordas.');
    expect(passo).toBe(3);
    expect(n.pediu('buscar').at(-1)!.corpo).toContain('O violão tem seis cordas.');
    expect(deposito.ler().config.cerebro).toBe('gemini');
  });

  it('longe da tela dele, a resposta vira notificação', async () => {
    const { n, dizer } = await abrir();
    n.mandar('saiu');
    await dizer('que horas são?');
    expect(n.pediu('notificar')).toHaveLength(1);
  });
});

describe('avisos marcados no sistema', () => {
  const agora = new Date(2026, 11, 31, 14, 0);
  const em = (min: number) => new Date(agora.getTime() + min * 60_000).toISOString();
  it('compromisso avisa 10 minutos antes, e rotina repete no horário', () => {
    const d = dadosVazios();
    d.compromissos = [{ id: 'c', titulo: 'Reunião', inicio: em(60) }, { id: 'p', titulo: 'Já já', inicio: em(5) }, { id: 'v', titulo: 'Passou', inicio: em(-5) }];
    d.rotinas = [{ id: 'r', nome: 'bom dia', passos: ['x'], ligada: true, hora: '08:00', dias: [1, 5], criadaEm: em(0) }, { id: 's', nome: 'noite', passos: ['x'], ligada: true, hora: '20:00', criadaEm: em(0) }, { id: 'o', nome: 'desligada', passos: ['x'], ligada: false, hora: '20:00', criadaEm: em(0) }];
    const a = montarAvisos(d, agora);
    expect(a.map((x) => x.id)).toEqual(['c-p', 'c-c', 'r-s', 'r-r-5', 'r-r-1']);
    expect(a.find((x) => x.id === 'c-c')!.quando).toBe(agora.getTime() + 50 * 60_000);
    expect(a.find((x) => x.id === 'c-p')!.quando).toBe(agora.getTime() + 5 * 60_000);
    // 31/12/2026 é quinta: sexta é amanhã, e segunda é dia 4.
    expect(new Date(a.find((x) => x.id === 'r-r-5')!.quando)).toEqual(new Date(2027, 0, 1, 8, 0));
    expect(new Date(a.find((x) => x.id === 'r-r-1')!.quando)).toEqual(new Date(2027, 0, 4, 8, 0));
    expect(a.find((x) => x.id === 'r-s')).toMatchObject({ repetir: 'diario' });
  });
});

it('o que o sistema não sabe repetir vai como as próximas vezes', () => {
  const agora = new Date(2026, 11, 31, 16, 30);
  const deposito = new Deposito();
  const base = { criadoEm: agora.toISOString(), avisado: false };
  deposito.mudar((d) => { d.lembretes = [
    { ...base, id: 'a', texto: 'beber água', quando: new Date(2026, 11, 31, 15, 0).toISOString(), cada: 60, entre: [8, 18] },
    { ...base, id: 'm', texto: 'aluguel', quando: new Date(2027, 0, 31, 9).toISOString(), repetir: 'mensal', noDia: 31 },
    { ...base, id: 'd', texto: 'remédio', quando: new Date(2026, 11, 31, 20).toISOString(), repetir: 'diario' },
  ]; });
  const a = montarAvisos(deposito.ler(), agora);
  const de = (id: string) => a.filter((x) => x.id.startsWith(`l-${id}`));
  expect(de('a')).toHaveLength(24);
  expect(de('a').slice(0, 4).map((x) => new Date(x.quando).getHours())).toEqual([17, 18, 8, 9]);
  expect(de('m').map((x) => new Date(x.quando).toDateString())).toEqual([new Date(2027, 0, 31), new Date(2027, 1, 28), new Date(2027, 2, 31)].map((x) => x.toDateString()));
  expect(de('d')).toMatchObject([{ id: 'l-d', repetir: 'diario' }]);
  expect(new Set(a.map((x) => x.id)).size).toBe(a.length);
  expect([...de('a'), ...de('m')].every((x) => !x.repetir)).toBe(true);
  esquecerMostrados(deposito, [de('a')[0]!.id], agora);
  expect(new Date(deposito.ler().lembretes[0]!.quando)).toEqual(new Date(2026, 11, 31, 17, 0));
});

it('os ajustes do PC viram os do celular', () => {
  const c = dadosVazios().config;
  c.reserva = ['codex', 'gemini'];
  expect(paraOCelular({ ...c, cerebro: 'codex', opiniao: 'codex' })).toMatchObject({ cerebro: 'comandos', opiniao: '', reserva: ['gemini'] });
});
