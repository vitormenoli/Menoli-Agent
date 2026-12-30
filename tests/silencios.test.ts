import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { configPadrao, juntarConfig } from '../nucleo/config';
import type { Contexto, Ferramenta } from '../nucleo/ferramentas/registro';
import { interpretar } from '../nucleo/intencoes';
import { acharFala, caber, emQuadros, enderecoDoArquivo, filtroDeQuadros, interpretarSilencios, lerFicha, limiarDe, pedeOUltimo, taxaDe, volumeDe, xmlParaEditor } from '../nucleo/silencios';
import { duracaoFalada, ferramentasDeSilencio } from '../servidor/ferramentas/silencios';
import { Lugares } from '../servidor/lugares';
import { acharFfmpeg, CortadorDeSilencios, recortar, type CortePronto } from '../servidor/silencios';

/** Cada letra vale 0,1 segundo: # é fala, . é silêncio. */
const som = (desenho: string) => [...desenho].flatMap((c) => Array<number>(5).fill(c === '#' ? -20 : -70));
const como = { pausa: 0.6, respiro: 0 };
const arredondar = (t: Array<{ de: number; ate: number }>) => t.map((x) => [Number(x.de.toFixed(2)), Number(x.ate.toFixed(2))]);

describe('achar a fala', () => {
  it('mede o limite no próprio som e recusa o que não tem pausa', () => {
    expect(limiarDe(som('####......####'))).toBe(-44);
    expect(limiarDe(som('##############'))).toBeNull();
    expect(limiarDe([])).toBeNull();
    expect(volumeDe(new Int16Array(10))).toBe(-90);
    expect(volumeDe(new Int16Array(10).fill(0x7fff))).toBeCloseTo(0, 3);
  });
  it('corta só as pausas compridas e guarda o respiro', () => {
    expect(arredondar(acharFala(som('..####...####..........###...'), -44, como))).toEqual([[0.2, 1.3], [2.3, 2.6]]);
    expect(arredondar(acharFala(som('####..........####'), -44, { pausa: 0.6, respiro: 0.2 }))).toEqual([[0, 0.53], [1.33, 1.8]]);
  });
  it('um clique do mouse sozinho não conta como fala', () => {
    const v = som('####..............####');
    v[45] = -20; v[46] = -20;
    expect(acharFala(v, -44, como)).toHaveLength(2);
  });
  it('com pausas demais, deixa as menores no vídeo', () => {
    const t = Array.from({ length: 20 }, (_, i) => ({ de: i * 10, ate: i * 10 + 9 - (i % 5) }));
    const r = caber(t, 8);
    expect(r.length).toBeLessThanOrEqual(8);
    expect(r[0]!.de).toBe(0);
    expect(r.at(-1)!.ate).toBe(t.at(-1)!.ate);
  });
  it('em quadros, som e imagem usam a mesma conta', () => {
    expect(emQuadros([{ de: 0, ate: 1 }, { de: 1.01, ate: 2 }, { de: 5, ate: 5.001 }], { num: 30, den: 1 })).toEqual([{ de: 0, ate: 60 }]);
    expect(filtroDeQuadros([{ de: 0, ate: 10 }, { de: 20, ate: 30 }], { num: 30, den: 1 })).toBe("fps=30/1:start_time=0,select='between(n,0,9)+between(n,20,29)',setpts=N*1/30/TB");
    expect([taxaDe(60), taxaDe(29.97), taxaDe(59.94), taxaDe(23.98), taxaDe(12.5)]).toEqual([{ num: 60, den: 1 }, { num: 30000, den: 1001 }, { num: 60000, den: 1001 }, { num: 24000, den: 1001 }, { num: 12500, den: 1000 }]);
  });
});

it('lê a ficha do ffmpeg, com e sem vídeo', () => {
  const obs = 'Input #0, mov, from \'file:a, 10x10, 5 fps.mp4\':\n  Duration: 00:27:10.05, start: 0.000000, bitrate: 6000 kb/s\n  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709), 1920x1080 [SAR 1:1 DAR 16:9], 6000 kb/s, 60 fps, 60 tbr, 15360 tbn (default)\n  Stream #0:1[0x2](und): Audio: aac (LC), 48000 Hz, stereo, fltp, 160 kb/s (default)';
  expect(lerFicha(obs)).toEqual({ duracao: 1630.05, taxa: { num: 60, den: 1 }, largura: 1920, altura: 1080, canais: 2, som: true });
  const mp3 = 'Duration: 00:01:00.00\n Stream #0:0: Audio: mp3, 44100 Hz, mono, fltp\n Stream #0:1: Video: mjpeg, yuvj420p, 500x500, 90k tbr (attached pic)';
  expect(lerFicha(mp3)).toMatchObject({ taxa: null, largura: 0, canais: 1, som: true });
});

it.each([
  ['corta os silêncios do vídeo aula 3.mp4', { arquivo: 'aula 3.mp4' }],
  ['Menoli, tira as pausas do último vídeo'.slice(8), { arquivo: 'último vídeo' }],
  ['corta as pausas do vídeo "Aula Nova.mkv" maiores que 1,5 segundo', { arquivo: 'Aula Nova.mkv', pausa: 1.5 }],
  ['remove os silêncios de D:\\Gravações\\live 1.mp4 pro Premiere', { arquivo: 'D:\\Gravações\\live 1.mp4', para: 'editor' }],
])('"%s"', (t, args) => expect(interpretar(t, new Date())).toMatchObject({ acao: 'cortar_silencios', args }));
it('mede, para e não se confunde', () => {
  expect(interpretarSilencios('quanto silêncio tem no vídeo aula.mp4')).toEqual({ acao: 'medir_silencios', args: { arquivo: 'aula.mp4' } });
  expect(interpretarSilencios('para o corte')).toEqual({ acao: 'parar_corte', args: {} });
  for (const t of ['corta a luz', 'silêncio', 'tira uma foto do vídeo', 'para de falar']) expect(interpretarSilencios(t)).toBeNull();
  expect(pedeOUltimo('último vídeo que eu gravei')).toBe(true);
  expect(pedeOUltimo('último vídeo da viagem.mp4')).toBe(false);
  expect(duracaoFalada(3725)).toBe('1 h 2 min 5 s');
  expect(duracaoFalada(0.2)).toBe('1 s');
});

it('o som recortado tem o tamanho certo, sem estalo na emenda e completo no fim', async () => {
  const cheio = Buffer.alloc(48_000 * 4);
  for (let i = 0; i < cheio.length; i += 2) cheio.writeInt16LE(10_000, i);
  // Pedaços tortos, como chegam de outro programa.
  const fonte = (async function* () { for (let i = 0; i < cheio.length; i += 7001) yield Buffer.from(cheio.subarray(i, i + 7001)); })();
  const partes: Buffer[] = [];
  for await (const p of recortar(fonte, [{ de: 0, ate: 1000 }, { de: 20_000, ate: 21_000 }, { de: 47_900, ate: 48_100 }])) partes.push(p);
  const tudo = Buffer.concat(partes);
  expect(tudo.length).toBe(2200 * 4);
  const em = (k: number) => tudo.readInt16LE(k * 4);
  expect([em(0), em(500), em(1500)]).toEqual([10_000, 10_000, 10_000]);
  expect(Math.abs(em(999))).toBeLessThan(100);
  expect(Math.abs(em(1000))).toBeLessThan(100);
  expect(em(2150)).toBe(0);
});

it('o XML aponta para o original e soma os trechos', () => {
  expect(enderecoDoArquivo('C:\\Vídeos\\aula & 1.mp4')).toBe('file://localhost/C%3a/V%C3%ADdeos/aula%20%26%201.mp4');
  const x = xmlParaEditor({ caminho: 'C:\\a<b.mp4', nome: 'a<b & "c".mp4', taxa: { num: 30000, den: 1001 }, largura: 1920, altura: 1080, total: 900, canais: 2 }, [{ de: 0, ate: 100 }, { de: 200, ate: 350 }]);
  expect(x).toContain('<duration>250</duration>');
  expect(x).toContain('<start>100</start><end>250</end><in>200</in><out>350</out>');
  expect(x.match(/<clipitem /g)).toHaveLength(6);
  expect(x.match(/<pathurl>/g)).toHaveLength(1);
  expect(x).toContain('<ntsc>TRUE</ntsc>');
  expect(x).not.toContain('a<b');
});

// No Mac a pasta de vídeos tem outro nome.
const VIDEOS_DA_CASA = process.platform === 'darwin' ? 'Movies' : 'Videos';
const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-silencios-')));
afterAll(() => rmSync(base, { recursive: true, force: true }));
let n = 0;
let casa: string;
beforeEach(() => { casa = join(base, String(++n)); for (const p of ['Documents', 'Downloads', 'Desktop', `${VIDEOS_DA_CASA}/Aulas`]) mkdirSync(join(casa, p), { recursive: true }); });
const config = juntarConfig(configPadrao(), { acessoArquivos: 'pc' });
const usar = (fs: Ferramenta[], nome: string, args: Record<string, unknown>) => fs.find((f) => f.nome === nome)!.executar(args as never, { deposito: { ler: () => ({ config }) }, agora: () => new Date(), sinal: new AbortController().signal, origem: 'regra', pedido: '', conversa: 1 } as unknown as Contexto);

it('sem ffmpeg, explica como instalar', async () => {
  writeFileSync(join(casa, VIDEOS_DA_CASA, 'a.mp4'), 'x');
  const fs = ferramentasDeSilencio(new Lugares(casa, [], false), new CortadorDeSilencios({ mudou: () => undefined, terminou: () => undefined, achar: () => null }), () => null);
  await expect(usar(fs, 'cortar_silencios', { arquivo: 'a.mp4' })).rejects.toThrow('winget install');
  await expect(usar(fs, 'cortar_silencios', { arquivo: 'nada.mp4' })).rejects.toThrow('Não achei');
  const ocupada = ferramentasDeSilencio(new Lugares(casa, [], false), new CortadorDeSilencios({ mudou: () => undefined, terminou: () => undefined, achar: () => null }), () => 'Você está gravando.');
  await expect(usar(ocupada, 'cortar_silencios', { arquivo: 'a.mp4' })).rejects.toThrow('gravando');
  expect(await fs.find((f) => f.nome === 'cortar_silencios')!.detalhe!({ arquivo: 'último vídeo' }, config)).toContain('a sem silêncios.mp4');
});

const ffmpeg = acharFfmpeg();
describe.skipIf(!ffmpeg)('com o ffmpeg de verdade', () => {
  const ativo = 'lt(mod(t,5),2)';
  const gravar = (arquivo: string, segundos = 20) => execFileSync(ffmpeg!, ['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=s=160x90:r=30:d=${segundos}`, '-f', 'lavfi', '-i', `sine=f=300:r=44100:d=${segundos},volume='if(${ativo},0.5,0.0008)':eval=frame`, '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', arquivo]);
  it('corta, avisa, não toca no original e não sobrescreve', async () => {
    const de = join(casa, VIDEOS_DA_CASA, 'Aulas', 'minha aula.mp4');
    gravar(de);
    const antes = readFileSync(de);
    const fins: Array<CortePronto | { nome: string; erro: string }> = [];
    const c = new CortadorDeSilencios({ mudou: () => undefined, terminou: (r) => fins.push(r) });
    const fs = ferramentasDeSilencio(new Lugares(casa, [], false), c, () => null);
    expect((await usar(fs, 'medir_silencios', { arquivo: 'minha aula' })).texto).toMatch(/4 cortes, 11 s de silêncio\. De 20 s fica com 9 s/);
    expect((await usar(fs, 'cortar_silencios', { arquivo: 'último vídeo' })).texto).toContain('Aviso quando terminar');
    await expect(usar(fs, 'cortar_silencios', { arquivo: 'minha aula' })).rejects.toThrow('Já estou cortando');
    await vi.waitFor(() => expect(fins).toHaveLength(1), { timeout: 30_000 });
    const { destino, analise } = fins[0] as CortePronto;
    expect(destino).toBe(join(casa, VIDEOS_DA_CASA, 'Aulas', 'minha aula sem silêncios.mp4'));
    expect(lerFicha(execErro(destino)).duracao).toBeCloseTo(analise.fica, 0);
    expect(readFileSync(de).equals(antes)).toBe(true);
    const xml = await usar(fs, 'cortar_silencios', { arquivo: 'minha aula.mp4', para: 'editor' });
    expect(xml.rastro).toEqual([{ fez: 'criou', caminho: join(casa, VIDEOS_DA_CASA, 'Aulas', 'minha aula sem silêncios.xml') }]);
    expect(await fs.find((f) => f.nome === 'cortar_silencios')!.detalhe!({ arquivo: 'minha aula.mp4' }, config)).toContain('sem silêncios (2).mp4');
  }, 60_000);
  it('parar no meio tira só o arquivo novo', async () => {
    const de = join(casa, VIDEOS_DA_CASA, 'longa.mp4');
    gravar(de, 300);
    const fins: unknown[] = [];
    const c = new CortadorDeSilencios({ mudou: () => undefined, terminou: (r) => fins.push(r) });
    const fs = ferramentasDeSilencio(new Lugares(casa, [], false), c, () => null);
    await usar(fs, 'cortar_silencios', { arquivo: 'longa.mp4' });
    await vi.waitFor(() => expect(existsSync(join(casa, VIDEOS_DA_CASA, 'longa sem silêncios.mp4'))).toBe(true), { timeout: 10_000, interval: 10 });
    expect((await usar(fs, 'parar_corte', {})).texto).toContain('longa.mp4');
    expect(readdirSync(join(casa, VIDEOS_DA_CASA)).filter((f) => f.startsWith('longa'))).toEqual(['longa.mp4']);
    expect(fins).toEqual([]);
    expect(c.corte).toBeNull();
  }, 60_000);
  it('um arquivo que só parece vídeo vira um erro claro', async () => {
    writeFileSync(join(casa, VIDEOS_DA_CASA, 'falso.mp4'), '#EXTM3U\n#EXTINF:1,\nhttp://127.0.0.1:9/x.ts\n');
    const fs = ferramentasDeSilencio(new Lugares(casa, [], false), new CortadorDeSilencios({ mudou: () => undefined, terminou: () => undefined }), () => null);
    await expect(usar(fs, 'medir_silencios', { arquivo: 'falso.mp4' })).rejects.toThrow('não tem som');
  }, 20_000);
});
/** O ffmpeg conta tudo pela saída de erro e sai com código 1. */
function execErro(arquivo: string): string {
  try { execFileSync(ffmpeg!, ['-hide_banner', '-i', arquivo], { stdio: 'pipe' }); return ''; } catch (e) { return String((e as { stderr: Buffer }).stderr); }
}
