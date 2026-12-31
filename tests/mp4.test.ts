import { closeSync, ftruncateSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';
import { GRAVADOR_PADRAO } from '../nucleo/captura';
import { GravadorDaTela } from '../servidor/gravador';
import { indexarMp4 } from '../servidor/mp4';

/** Um MP4 em pedaços montado à mão, com o mesmo desenho do que o Chromium escreve. */
const u32 = (...l: number[]) => { const b = Buffer.alloc(l.length * 4); l.forEach((n, i) => b.writeUInt32BE(n >>> 0, i * 4)); return b; };
const cx = (tipo: string, ...p: Buffer[]) => { const c = Buffer.concat(p); return Buffer.concat([u32(c.length + 8), Buffer.from(tipo, 'latin1'), c]); };
const trak = (id: number, escala: number) => cx('trak', cx('tkhd', u32(0x01000003, 0, 0, 0, 0, id, 0, 0, 0), Buffer.alloc(60)), cx('mdia', cx('mdhd', u32(0x01000000, 0, 0, 0, 0, escala, 0, 0, 0)), cx('hdlr', Buffer.alloc(25)), cx('minf', cx('dinf'), cx('stbl', cx('stsc', u32(0, 0)), cx('stts', u32(0, 0)), cx('stsz', u32(0, 0, 0)), cx('stco', u32(0, 0)), cx('stsd', u32(0, 1), Buffer.from(`formato${id}`))))));
const moov = (...ids: number[]) => cx('moov', cx('mvhd', u32(0x01000000, 0, 0, 0, 0, 1000, 0, 0), Buffer.alloc(80)), ...ids.map((i) => trak(i, i * 1000)), cx('mvex', ...ids.map((i) => cx('trex', u32(0, i, 1, 0, 0, 0)))));
interface Parte { id: number; de: number; quadros: Array<[duracao: number, dados: string]>; chave?: boolean }
const fragmento = (...partes: Parte[]) => {
  const montar = (lugar: (i: number) => number) => cx('moof', cx('mfhd', u32(0, 1)), ...partes.map((p, i) => cx('traf', cx('tfhd', u32(0x020020, p.id, p.chave === false ? 0x1010000 : p.id === 2 ? 0x2000000 : 0x1010000)), cx('tfdt', u32(0x01000000, 0, p.de)), cx('trun', u32(p.chave === false || p.id === 2 ? 0x301 : 0x305, p.quadros.length, lugar(i), ...(p.chave === false || p.id === 2 ? [] : [0x2000000]), ...p.quadros.flatMap(([d, t]) => [d, t.length]))))));
  const cabeca = montar(() => 0).length + 8;
  const dados = partes.map((p) => p.quadros.map(([, t]) => t).join(''));
  return Buffer.concat([montar((i) => cabeca + dados.slice(0, i).join('').length), cx('mdat', Buffer.from(dados.join('')))]);
};
const ftyp = cx('ftyp', Buffer.from('isom0000'));
const mfra = cx('mfra', cx('mfro', u32(0, 24)));

/** Lê como um player comum: só pelo índice, sem saber dos pedaços. */
function abrir(b: Buffer) {
  const lista = (x: Buffer, em = 8) => { const r: Array<{ t: string; b: Buffer }> = []; while (em < x.length) { const n = x.readUInt32BE(em); r.push({ t: x.toString('latin1', em + 4, em + 8), b: x.subarray(em, em + n) }); em += n; } return r; };
  const acha = (x: Buffer, ...c: string[]) => c.reduce((p, t) => lista(p).find((y) => y.t === t)!.b, x);
  const topo = lista(b, 0);
  const m = topo.find((c) => c.t === 'moov')!.b;
  const n = (x: Buffer, i: number) => x.readUInt32BE(12 + i * 4);
  const trilhas = lista(m).filter((c) => c.t === 'trak').map(({ b: t }) => {
    const s = acha(t, 'mdia', 'minf', 'stbl');
    const [stts, stsc, stsz, co64] = ['stts', 'stsc', 'stsz', 'co64'].map((x) => acha(s, x)) as [Buffer, Buffer, Buffer, Buffer];
    const duracoes = Array.from({ length: n(stts, 0) }, (_, i) => Array<number>(n(stts, 1 + i * 2)).fill(n(stts, 2 + i * 2))).flat();
    const quadros: string[] = [];
    let q = 0;
    for (let i = 0; i < n(co64, 0); i++) {
      let quantos = 0;
      for (let k = 0; k < n(stsc, 0); k++) if (n(stsc, 1 + k * 3) <= i + 1) quantos = n(stsc, 2 + k * 3);
      let em = Number(co64.readBigUInt64BE(16 + i * 8));
      for (let k = 0; k < quantos; k++) { const t2 = n(stsz, 2 + q++); quadros.push(b.toString('latin1', em, em + t2)); em += t2; }
    }
    const stss = lista(s).find((x) => x.t === 'stss')?.b;
    return { formato: acha(s, 'stsd').toString('latin1', 16), duracoes, quadros, chaves: stss ? Array.from({ length: n(stss, 0) }, (_, i) => n(stss, 1 + i)) : 'todas', dura: Number(acha(t, 'mdia', 'mdhd').readBigUInt64BE(32)), noFilme: Number(acha(t, 'tkhd').readBigUInt64BE(36)), espera: lista(t).some((x) => x.t === 'edts') ? n(acha(t, 'edts', 'elst'), 1) : 0 };
  });
  return { topo: topo.map((c) => c.t), dura: Number(acha(m, 'mvhd').readBigUInt64BE(32)), trilhas };
}

let pasta: string;
let f: string;
beforeEach(() => { pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'menoli-mp4-'))); f = join(pasta, 'Gravação x.mp4'); vi.spyOn(console, 'error').mockImplementation(() => undefined); return () => { vi.restoreAllMocks(); rmSync(pasta, { recursive: true, force: true }); }; });
const normal = () => Buffer.concat([ftyp, moov(1, 2), fragmento({ id: 1, de: 0, quadros: [[400, 'AAAA'], [100, 'b'], [500, 'cc']] }, { id: 2, de: 500, quadros: [[600, 'som1'], [600, 's2']] }), fragmento({ id: 1, de: 1200, quadros: [[300, 'DDDDD'], [500, 'e']] }), mfra]);

it('cria um índice só, com som, buraco no meio e trilha que começa depois', async () => {
  const antes = normal();
  writeFileSync(f, antes);
  expect(await indexarMp4(f)).toBe(true);
  const depois = readFileSync(f);
  const v = abrir(depois);
  expect(v.topo).toEqual(['ftyp', 'free', 'free', 'mdat', 'free', 'mdat', 'free', 'moov']);
  expect(v.dura).toBe(2000);
  expect(v.trilhas).toEqual([
    { formato: 'formato1', duracoes: [400, 100, 700, 300, 500], quadros: ['AAAA', 'b', 'cc', 'DDDDD', 'e'], chaves: [1, 4], dura: 2000, noFilme: 2000, espera: 0 },
    { formato: 'formato2', duracoes: [600, 600], quadros: ['som1', 's2'], chaves: 'todas', dura: 1200, noFilme: 850, espera: 250 },
  ]);
  // Fora o índice novo, só mudou o nome das caixas antigas.
  expect([...antes].filter((x, i) => x !== depois[i]).length).toBeLessThanOrEqual(16);
  expect(await indexarMp4(f)).toBe(false);
  expect(readFileSync(f)).toEqual(depois);
});

it.each([
  ['cortado no meio de um quadro', () => normal().subarray(0, -mfra.length - 3)],
  ['cortado no meio do índice', () => Buffer.concat([ftyp, moov(1), fragmento({ id: 1, de: 0, quadros: [[1, 'a']] }).subarray(0, 40)])],
  ['com uma caixa desconhecida', () => Buffer.concat([normal(), cx('xyzw')])],
  ['com o último pedaço sem tamanho', () => { const b = Buffer.concat([ftyp, moov(1), fragmento({ id: 1, de: 0, quadros: [[1, 'aaaa']] })]); b.writeUInt32BE(0, b.length - 12); return b; }],
  ['com quadro que passa do pedaço', () => { const b = Buffer.concat([ftyp, moov(1), fragmento({ id: 1, de: 0, quadros: [[1, 'aaaa']] })]); b.writeUInt32BE(900, b.length - 16); return b; }],
  ['sem nenhum quadro', () => Buffer.concat([ftyp, moov(1)])],
  ['vazio', () => Buffer.alloc(0)],
  ['que não é vídeo', () => Buffer.from('isto é um texto qualquer, e não um vídeo')],
])('não mexe em um arquivo %s', async (_n, montar) => {
  const b = Buffer.from(montar());
  writeFileSync(f, b);
  expect(await indexarMp4(f)).toBe(false);
  expect(readFileSync(f).equals(b)).toBe(true);
});

it('com o disco cheio no meio do índice, o vídeo volta a ser o que era', async () => {
  writeFileSync(f, normal());
  const h = await open(f, 'r');
  const jeito = Object.getPrototypeOf(h) as { write(...a: unknown[]): Promise<{ bytesWritten: number }> };
  await h.close();
  const escrever = jeito.write;
  vi.spyOn(jeito, 'write').mockImplementation(function (this: object, b: unknown, de: unknown, n: unknown, em: unknown) { return escrever.call(this, b, de, Math.floor(Number(n) / 2), em); });
  expect(await indexarMp4(f)).toBe(false);
  vi.restoreAllMocks();
  expect(readFileSync(f)).toEqual(normal());
  expect(await indexarMp4(f)).toBe(true);
});

it('se caiu com o índice novo escrito e ainda sem valer, só troca o antigo', async () => {
  writeFileSync(f, normal());
  await indexarMp4(f);
  const pronto = readFileSync(f);
  const meio = Buffer.concat([normal(), pronto.subarray(normal().length)]);
  writeFileSync(f, meio);
  expect(await indexarMp4(f)).toBe(true);
  expect(readFileSync(f)).toEqual(pronto);
});

it('passa de 4 GB sem ler o vídeo inteiro', async (ctx) => {
  const longe = 5 * 1024 ** 3;
  const comeco = Buffer.concat([ftyp, moov(1), fragmento({ id: 1, de: 0, quadros: [[1000, 'AAAA']] })]);
  const h = openSync(f, 'w');
  try {
    writeSync(h, comeco, 0, comeco.length, 0);
    // Um pedaço enorme e vazio no meio, com o tamanho em 64 bits. No Linux e no macOS ele não ocupa espaço.
    const grande = Buffer.alloc(16); grande.writeUInt32BE(1, 0); grande.write('mdat', 4, 'latin1'); grande.writeBigUInt64BE(BigInt(longe), 8);
    writeSync(h, grande, 0, 16, comeco.length);
    const fim = fragmento({ id: 1, de: 1000, quadros: [[1000, 'LONGE']] });
    if (process.platform === 'win32') { closeSync(h); const { execFileSync } = await import('node:child_process'); try { execFileSync('fsutil', ['sparse', 'setflag', f], { windowsHide: true }); } catch { return ctx.skip(); } const k = openSync(f, 'r+'); try { ftruncateSync(k, comeco.length + longe); writeSync(k, fim, 0, fim.length, comeco.length + longe); } finally { closeSync(k); } }
    else writeSync(h, fim, 0, fim.length, comeco.length + longe);
  } finally { try { closeSync(h); } catch { /* já fechou */ } }
  const tamanho = statSync(f).size;
  expect(await indexarMp4(f)).toBe(true);
  const novo = Buffer.alloc(statSync(f).size - tamanho);
  const l = openSync(f, 'r');
  try {
    readSync(l, novo, 0, novo.length, tamanho);
    const co64 = novo.indexOf('co64');
    expect(novo.readUInt32BE(co64 + 8)).toBe(2);
    const em = Number(novo.readBigUInt64BE(co64 + 20));
    expect(em).toBeGreaterThan(longe);
    const q = Buffer.alloc(5); readSync(l, q, 0, 5, em);
    expect(q.toString()).toBe('LONGE');
  } finally { closeSync(l); }
}, 60_000);

it('pede um quadro completo a cada 2 segundos, para o vídeo ir ao disco durante a gravação', () => {
  // Medido no aplicativo: sem isto, 25 segundos de gravação ficavam em 0 byte até parar.
  expect(readFileSync(join(import.meta.dirname, '..', 'src', 'gravador', 'gravador.ts'), 'utf8')).toMatch(/videoKeyFrameIntervalDuration: 2000/);
});

it('o gravador indexa antes de entregar, e termina na próxima abertura o que ficou no meio', async () => {
  const anotacao = join(pasta, 'gravando.json');
  const ordens: Array<Record<string, unknown>> = [];
  const novo = () => new GravadorDaTela({ pedir: (m) => { ordens.push(m as Record<string, unknown>); }, pasta: async () => pasta, programas: async () => '', livre: async () => 50e9, anotacao });
  const comecar = async (g: GravadorDaTela) => { const p = g.comecar(GRAVADOR_PADRAO); await vi.waitFor(() => expect(ordens.at(-1)).toMatchObject({ fazer: 'gravar' })); writeFileSync(String(ordens.at(-1)!.caminho), normal()); g.receber({ n: ordens.at(-1)!.n, abriu: {} }); await p; return String(ordens.at(-1)!.caminho); };
  const g = novo();
  const a = await comecar(g);
  expect(JSON.parse(readFileSync(anotacao, 'utf8'))).toEqual({ caminho: a });
  const p = g.parar();
  g.receber({ n: 1, fim: { bytes: 1 } }); g.receber({ n: 1, fim: { bytes: 1 } });
  await p;
  expect(abrir(readFileSync(a)).dura).toBe(2000);
  expect(() => readFileSync(anotacao)).toThrow();
  // O aplicativo fechou no meio.
  const morto = novo();
  const b = await comecar(morto); morto.fechar();
  await novo().retomar();
  expect(abrir(readFileSync(b)).dura).toBe(2000);
  expect(() => readFileSync(anotacao)).toThrow();
  // Uma anotação que aponta para outro arquivo não vale.
  const outro = join(pasta, 'férias.mp4');
  writeFileSync(outro, normal()); writeFileSync(anotacao, JSON.stringify({ caminho: outro }));
  await novo().retomar();
  expect(readFileSync(outro)).toEqual(normal());
});
