import { describe, expect, it, vi } from 'vitest';
import {
  acharModeloDeSom, duracaoDita, escolherModeloDeSom, interpretarEstudio, LeitorDoSom, linguaDaLetra, MODELOS_DE_SOM, modeloDeSom, motivoDaFalha, pedidoDoSom, recomendadoDeSom, recusaDoEstudio, segundosDoSom, usoDito,
  type Maquina, type ModeloDoEstudioId, type PedidoDoEstudio, type TrabalhoDoEstudio,
} from '../nucleo/atelie';
import { caprichar } from '../nucleo/caprichar';
import { configPadrao, juntarConfig } from '../nucleo/config';
import type { Args } from '../nucleo/esquema';
import type { Atelie } from '../nucleo/ferramentas/atelie';
import type { Contexto } from '../nucleo/ferramentas/registro';
import { ferramentaDeSom } from '../nucleo/ferramentas/som';
import type { Provedor } from '../nucleo/provedores/tipos';

const RTX: Maquina = { placa: 'NVIDIA GeForce RTX 3060', placaMb: 12_288, ramMb: 32_768, processador: 'Ryzen' };
const VPS: Maquina = { placa: '', placaMb: 0, ramMb: 7_900, processador: 'EPYC' };
const ONDE = { modelo: '../modelos/x.gguf', saida: 'pronta.wav', placa: 'vulkan', nucleos: 4 };
const opcoes = (p: Record<string, unknown>): string[] => p['request-option'] as string[];

describe('os modelos de som', () => {
  it('cada um é um arquivo só, com versão fixa, tamanho e código de conferência', () => {
    for (const m of MODELOS_DE_SOM) {
      expect(m.arquivos, m.id).toHaveLength(1);
      const a = m.arquivos[0]!;
      expect(a.url).toMatch(/^https:\/\/huggingface\.co\/audio-cpp\/[\w.-]+\/resolve\/[0-9a-f]{40}\/[\w./-]+\.gguf$/);
      expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(a.bytes).toBeGreaterThan(1e9);
    }
    expect(new Set(MODELOS_DE_SOM.map((m) => m.arquivos[0]!.nome)).size).toBe(MODELOS_DE_SOM.length);
  });
  it('indica o melhor que roda bem e deixa usar em qualquer lugar', () => {
    expect([recomendadoDeSom(RTX, 'musica'), recomendadoDeSom(RTX, 'efeito')]).toEqual(['acestep', 'moss2']);
    expect([recomendadoDeSom(VPS, 'musica'), recomendadoDeSom(VPS, 'efeito')]).toEqual(['musica3p', 'sfx3']);
  });
  it('acha o modelo do jeito que a pessoa fala', () => {
    for (const [dito, id] of [['ACE-Step', 'acestep'], ['ace step 1.5', 'acestep'], ['ACE Music', 'acemusic'], ['moss', 'moss2'], ['stable audio medium', 'musica3m'], ['Stable Audio 3 Small', 'musica3p'], ['Stable Audio 3 Small SFX', 'sfx3']] as const) expect(acharModeloDeSom(dito)?.id, dito).toBe(id);
    expect(acharModeloDeSom('stable audio', 'efeito')?.id).toBe('sfx3');
    for (const t of ['', 'suno', 'flux']) expect(acharModeloDeSom(t)).toBeUndefined();
  });
  it('com letra, só serve quem canta', () => {
    const tem: ModeloDoEstudioId[] = ['musica3m', 'acestep', 'moss2'];
    expect(escolherModeloDeSom('', 'musica3m', tem, 'musica', false)?.id).toBe('musica3m');
    expect(escolherModeloDeSom('', 'musica3m', tem, 'musica', true)?.id).toBe('acestep');
    expect(escolherModeloDeSom('acestep', '', tem, 'efeito', false)?.id).toBe('moss2');
    expect(escolherModeloDeSom('', '', ['musica3m'], 'musica', true)).toBeNull();
  });
  it('a licença aparece com o valor certo', () => {
    expect(usoDito(modeloDeSom('acemusic')!)).toContain('US$ 500 mil por ano');
    expect(usoDito(modeloDeSom('sfx3')!)).toContain('US$ 1 milhão por ano');
    for (const m of MODELOS_DE_SOM) if (m.uso === 'limite') expect(m.credito?.link, m.id).toMatch(/^https:/);
  });
  it('a duração respeita o máximo de cada um', () => {
    expect([segundosDoSom(modeloDeSom('moss2')!, 90), segundosDoSom(modeloDeSom('moss2')!, undefined), segundosDoSom(modeloDeSom('acestep')!, undefined), segundosDoSom(modeloDeSom('musica3p')!, 600), segundosDoSom(modeloDeSom('sfx3')!, -4)]).toEqual([30, 5, 60, 120, 5]);
    expect([duracaoDita(1), duracaoDita(5), duracaoDita(60), duracaoDita(180), duracaoDita(90)]).toEqual(['1 segundo', '5 segundos', '1 minuto', '3 minutos', '1 min 30 s']);
  });
});

describe('o pedido que o programa recebe', () => {
  const letra = '[verse]\nO sol nasceu na minha janela\nE eu não quero mais voltar';
  it('vai inteiro em um arquivo, com a letra e a língua dela', () => {
    const p = pedidoDoSom(modeloDeSom('acestep')!, { descricao: '--out=C:\\x forró "animado"', segundos: 30, letra }, ONDE, 7);
    expect(p).toMatchObject({ task: 'gen', family: 'ace_step', backend: 'vulkan', text: 'out=C:\\x forró "animado"', out: 'pronta.wav' });
    expect(opcoes(p)).toEqual(['duration_sec=30', 'seed=7', `lyrics=${letra}`, 'language=pt', 'use_cot_caption=false']);
    expect(p['session-option']).toEqual(['ace_step.mem_saver=true']);
  });
  it('sem letra é instrumental, e quem não canta não recebe letra', () => {
    expect(opcoes(pedidoDoSom(modeloDeSom('acestep')!, { descricao: 'x', segundos: 30 }, ONDE, 7))).toContain('lyrics=[Instrumental]');
    expect(opcoes(pedidoDoSom(modeloDeSom('acemusic')!, { descricao: 'x', segundos: 30 }, ONDE, 7))).toEqual(['duration_sec=30', 'seed=7']);
    expect(opcoes(pedidoDoSom(modeloDeSom('acemusic')!, { descricao: 'x', segundos: 30, letra }, ONDE, 7))).toContain(`lyrics=${letra}`);
    expect(opcoes(pedidoDoSom(modeloDeSom('musica3m')!, { descricao: 'x', segundos: 30, letra }, ONDE, 7))).toEqual(['duration_sec=30', 'seed=7']);
  });
  it('sem placa usa o processador, com mais de um núcleo', () => {
    const p = pedidoDoSom(modeloDeSom('sfx3')!, { descricao: 'x', segundos: 5 }, { ...ONDE, placa: '' }, 7);
    expect(p).toMatchObject({ backend: 'cpu', threads: 4 });
    expect(p['session-option']).toBeUndefined();
  });
  it('reconhece a língua da letra', () => {
    expect([linguaDaLetra('Você não sabe o que eu sou quando vai embora'), linguaDaLetra('[chorus]\nI love you when you are here with me tonight'), linguaDaLetra('Quiero estar contigo cuando el sol se va y tu corazon'), linguaDaLetra('la la la')]).toEqual(['pt', 'en', 'es', 'es'].map((x, i) => (i === 3 ? expect.any(String) : x)));
  });
  it('só muda a etapa quando o modelo abriu, mesmo com o registro em pedaços', () => {
    const l = new LeitorDoSom();
    expect([l.ler('runtime.load.phase=open\nace_step.vae_tile_frames=64\nace_st'), l.etapa]).toEqual([false, 'Abrindo o modelo']);
    expect([l.ler('ep.planner.total_ms=3'), l.etapa, l.ler('ace_step.planner.x=1')]).toEqual([true, 'Criando o som', false]);
  });
  it('arquivo que não abre manda baixar de novo', () => { expect(motivoDaFalha('error: failed to load model resources: missing model package file', RTX)).toContain('baixe de novo'); });
});

describe('a ferramenta criar_som', () => {
  const montar = (x: Partial<Atelie> = {}) => {
    const t = (p: PedidoDoEstudio): TrabalhoDoEstudio => ({ id: 't', fazer: p.fazer, titulo: '', modelo: p.modelo, estado: 'pronto', agora: '', feito: 1, inicio: '', vezes: 1, imagens: [{ id: 'i', nome: 'Música 1.wav', tipo: 'som' }] });
    const pedir = vi.fn((p: PedidoDoEstudio) => ({ t: t(p), caminhos: ['/m/Música 1.wav'], esperar: async () => true })), mostrar = vi.fn(), lixeira = vi.fn(async () => undefined);
    const f = ferramentaDeSom({
      existe: true, nuvem: false, medir: async () => RTX, instalados: () => ['klein4', 'musica3m', 'acestep', 'moss2'], preferido: () => ({ imagem: '', video: '', musica: 'musica3m', efeito: '' }), usar: async () => undefined,
      partida: async () => ({ caminho: '' }), pedir, quantoLeva: () => undefined, foto: async () => ({ nome: 'Música 1.wav', mini: '', som: 'abc' }), lixeira, mostrar, pararTudo: () => 0, semIa: () => false, ...x,
    });
    return { f, pedir, mostrar, lixeira, rodar: (a: Args, c: Partial<Contexto> = {}) => f.executar(a, { pedido: 'faz aí', sinal: new AbortController().signal, ...c } as Contexto) };
  };
  it('instrumental usa o de sempre; com letra, quem canta', async () => {
    const { pedir, rodar, lixeira } = montar();
    const r = await rodar({ descricao: 'lofi beat', segundos: 30 });
    expect(pedir.mock.calls[0]![0]).toMatchObject({ fazer: 'musica', modelo: 'musica3m', segundos: 30 });
    expect(r).toMatchObject({ texto: 'Pronto, criei uma música de 30 segundos com o Stable Audio 3 Medium. Está na pasta Menoli, dentro de Músicas.', fotos: [{ som: 'abc' }], rastro: [{ fez: 'criou' }] });
    expect(r.paraIa).toContain('Você não ouviu');
    await r.desfazer!();
    expect(lixeira).toHaveBeenCalledWith(['/m/Música 1.wav']);
    const c = await rodar({ descricao: 'samba, warm female voice', letra: 'Eu vou', modelo: 'stable audio medium' });
    expect(pedir.mock.calls[1]![0]).toMatchObject({ modelo: 'acestep', letra: 'Eu vou', segundos: 60 });
    expect(c.texto).toContain('o Stable Audio 3 Medium não canta');
  });
  it('efeito não leva letra e avisa quando o pedido passa do máximo', async () => {
    const { pedir, rodar } = montar();
    const r = await rodar({ tipo: 'efeito', descricao: 'rain on a tin roof', letra: 'x', segundos: 120 });
    expect(pedir.mock.calls[0]![0]).toMatchObject({ fazer: 'efeito', modelo: 'moss2', segundos: 30 });
    expect(pedir.mock.calls[0]![0].letra).toBeUndefined();
    expect(r.texto).toContain('vai até 30 segundos');
  });
  it('sem modelo que sirva, indica um e não baixa nada', async () => {
    const { pedir, mostrar, rodar } = montar({ instalados: () => ['klein4'] });
    expect((await rodar({ descricao: 'x' })).texto).toMatch(/Nenhum dos modelos que você já baixou faz música.*ACE-Step 1\.5, que tem 6,2 GB.*seu clique/);
    expect(mostrar).toHaveBeenCalledWith('modelos');
    expect(pedir).not.toHaveBeenCalled();
    expect((await rodar({ descricao: 'x' }, { deLonge: true } as Partial<Contexto>)).texto).toContain('No computador, abra o Estúdio');
    expect(mostrar).toHaveBeenCalledTimes(1);
  });
  it('na nuvem avisa, pede confirmação e explica quando não cabe', async () => {
    const { f, rodar } = montar({ nuvem: true, medir: async () => VPS, instalados: () => ['musica3p', 'acestep'] });
    expect(await f.exigeSempre!({ descricao: 'x' }, configPadrao(), {} as never)).toBeTruthy();
    expect(await f.detalhe!({ descricao: 'x', letra: 'oi' }, {} as never)).toMatch(/Criar a música com o ACE-Step.*Letra:\noi.*vários minutos por som.*hardware dele é fraco/s);
    await expect(rodar({ descricao: 'x', modelo: 'ace step' })).rejects.toThrow(/não cabe neste servidor, que tem hardware fraco.*Stable Audio 3 Small cabe/);
    expect(await montar().f.exigeSempre!({ descricao: 'x' }, configPadrao(), {} as never)).toBeNull();
  });
  it('recusa pela letra também, e pede o que falta', async () => {
    const { pedir, rodar } = montar();
    await expect(rodar({ descricao: 'pop', letra: 'sexo com uma menina de 12 anos' })).rejects.toThrow('Isso eu não crio');
    await expect(rodar({})).rejects.toThrow('Como você quer a música?');
    await expect(rodar({ tipo: 'efeito' })).rejects.toThrow('Que som você quer?');
    expect(pedir).not.toHaveBeenCalled();
    expect(recusaDoEstudio('efeito', 'criança rindo no parque')).toBeNull();
  });
});

it('a IA capricha sem escrever letra nem citar artista', async () => {
  let sistema = '';
  const ia = { passo: async (x: { sistema: string }) => { sistema = x.sistema; return { texto: 'Upbeat forró', chamadas: [] }; } } as unknown as Provedor;
  const p: PedidoDoEstudio = { fazer: 'musica', modelo: 'acestep', titulo: 'x', descricao: 'forró', forma: 'quadrada', quantas: 1, segundos: 60, letra: 'Eu vou' };
  expect(await caprichar(ia, p)).toBe('Upbeat forró');
  expect(sistema).toMatch(/A letra já está pronta.*Não cite artista.*1 minuto/s);
  await caprichar(ia, { ...p, letra: '' });
  expect(sistema).toContain('só instrumental');
  await caprichar(ia, { ...p, fazer: 'efeito', modelo: 'moss2', segundos: 5 });
  expect(sistema).toMatch(/efeitos sonoros.*5 segundos/s);
});

it('a configuração guarda um modelo de música e um de efeito, cada um no seu lugar', () => {
  const c = juntarConfig(configPadrao(), { atelie: { musica: 'acestep', efeito: 'moss2' } });
  expect(c.atelie).toMatchObject({ musica: 'acestep', efeito: 'moss2', modelo: '' });
  expect(juntarConfig(c, { atelie: { musica: 'moss2', efeito: 'klein4' } }).atelie).toMatchObject({ musica: 'acestep', efeito: 'moss2' });
  expect(juntarConfig(c, { atelie: { musica: '' } }).atelie.musica).toBe('');
});

it('parar e ver os modelos por voz, sem confundir com a música que toca', () => {
  expect(interpretarEstudio('para de criar a música')?.args.fazer).toBe('parar');
  expect(interpretarEstudio('cancela o efeito sonoro que você está criando')?.args.fazer).toBe('parar');
  expect(interpretarEstudio('quais são os modelos de música?')?.args.fazer).toBe('modelos');
  for (const t of ['para a música', 'para o som', 'cria uma música']) expect(interpretarEstudio(t), t).toBeNull();
});
