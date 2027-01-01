import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { TAXA_DO_FILME, desempacotar } from '../nucleo/filmagem';
import { interpretarNarracao, vozesProntas, type Pronto } from '../nucleo/narracao';
import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import { abrirMistura, amostrasDaMistura, CAUDA_S, lerTrilha, misturar, pacoteDaMistura, taxaDaMistura, vozParaMistura, type Volume } from '../nucleo/trilha';
import type { PedidoDoEstudio } from '../nucleo/atelie';
import { Aplicativo } from '../servidor/aplicativo';
import { EstudioDoPc, type OpcoesDoEstudio } from '../servidor/atelie';
import { Cofre } from '../servidor/cofre';
import { DepositoEmArquivo } from '../servidor/armazenamento';
import { Lugares, type Acesso } from '../servidor/lugares';
import { MusicasDoPc } from '../servidor/musicas';
import { abrirWav } from '../servidor/voz/estudio';


const tom = (s: number, taxa = 24_000, forca = 8000, hz = 220): Int16Array => Int16Array.from({ length: Math.round(s * taxa) }, (_, i) => forca * Math.sin((2 * Math.PI * hz * i) / taxa));
const juntar = (...p: Int16Array[]): Int16Array => { const r = new Int16Array(p.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of p) { r.set(x, o); o += x.length; } return r; };
const db = (x: Int16Array, de: number, ate: number, taxa: number): number => { let s = 0; const a = Math.round(de * taxa), b = Math.round(ate * taxa); for (let i = a; i < b; i++) s += x[i]! ** 2; return 10 * Math.log10(s / (b - a) + 1e-9); };

describe('o que a pessoa disse', () => {
  it.each<[string, string, Volume]>([
    ['chuva.mp3', 'chuva.mp3', 'media'],
    ['chuva.mp3, bem baixinha', 'chuva.mp3', 'baixa'],
    ['a música forró do vô.wav, alta', 'forró do vô.wav', 'alta'],
    ['última', '', 'media'],
    ['a última música que você criou', '', 'media'],
    ['última, mais baixa', '', 'baixa'],
    ['D:\\sons\\lo fi.mp3', 'D:\\sons\\lo fi.mp3', 'media'],
    ['Música alta.mp3', 'alta.mp3', 'media'],
  ])('%s', (dito, qual, volume) => { expect(lerTrilha(dito)).toEqual({ qual, volume }); });

  it.each<[string, object | null]>([
    ['narra o conto.txt em áudio com a música chuva.mp3 de fundo', { arquivo: 'conto.txt', trilha: 'chuva.mp3' }],
    ['narra o conto.txt com chuva.mp3 de fundo bem baixinho', { arquivo: 'conto.txt', trilha: 'chuva.mp3, bem baixinho' }],
    ['narra o conto.txt com a última música que você criou', { arquivo: 'conto.txt', trilha: 'última' }],
    ['narra o Conto.txt com a voz da mulher calma e com a música Forró do Vô.mp3', { arquivo: 'Conto.txt', vozes: 'mulher calma', trilha: 'Forró do Vô.mp3' }],
    ['narra o conto.txt em vídeo em pé com as últimas 4 imagens e com a última música de fundo, alta', { arquivo: 'conto.txt', video: 'em_pe', fundo: 'ultimas 4 imagens', trilha: 'última, alta' }],
    ['narra o conto.txt em vídeo com a última imagem de fundo', { arquivo: 'conto.txt', video: 'em_pe', fundo: 'ultima imagem' }],
    ['narra o conto.txt com a voz da mulher calma', { arquivo: 'conto.txt', vozes: 'mulher calma' }],
    ['toca a música chuva.mp3', null],
  ])('%s', (frase, args) => { const r = interpretarNarracao(frase); expect(r && r.args).toEqual(args && { tipo: 'narracao', ...args }); });
});

describe('a mistura', () => {
  const taxa = 24_000, musica = tom(4, taxa, 9000, 90);
  // Fala, três segundos calado, fala.
  const voz = juntar(tom(3, taxa, 4000, 400), new Int16Array(3 * taxa), tom(3, taxa, 4000, 400)), tempos = [{ de: 0, ate: 3 }, { de: 6, ate: 9 }];
  const soMusica = (volume: Volume): Int16Array => misturar(voz, musica, taxa, tempos, volume)!.map((x, i) => x - (voz[i] ?? 0));
  it('fica baixa enquanto alguém fala, sobe na pausa e some depois da última palavra', () => {
    const m = soMusica('media'), fala = db(voz, 0.5, 2.5, taxa), sob = db(m, 1, 2.5, taxa), pausa = db(m, 4.2, 5.5, taxa);
    expect(m.length).toBe(voz.length + Math.round(CAUDA_S * taxa));
    expect(fala - sob).toBeGreaterThan(18);
    expect(fala - sob).toBeLessThan(22);
    expect(pausa - sob).toBeGreaterThan(5);
    expect(pausa - sob).toBeLessThan(7);
    expect(db(m, 5.95, 6.3, taxa) - sob).toBeLessThan(2);
    expect(db(m, 9 + CAUDA_S - 0.05, 9 + CAUDA_S, taxa)).toBeLessThan(sob - 15);
    expect(Math.abs(m[0]!)).toBeLessThan(5);
  });
  it('os três volumes, sem estourar nem com a voz no máximo', () => {
    const [baixa, media, alta] = (['baixa', 'media', 'alta'] as const).map((v) => db(soMusica(v), 1, 2.5, taxa));
    expect([Math.round(media! - baixa!), Math.round(alta! - media!)]).toEqual([6, 6]);
    const forte = tom(2, taxa, 32_000, 400), r = misturar(forte, musica, taxa, [{ de: 0, ate: 2 }], 'alta')!;
    expect(Math.max(...r)).toBeLessThan(32_767);
    expect(Math.min(...r)).toBeGreaterThan(-32_768);
  });
  it('uma música curta volta ao começo sem tranco nem buraco', () => {
    const calado = new Int16Array(12 * taxa), m = misturar(calado, juntar(new Int16Array(taxa), tom(3, taxa, 9000, 90), new Int16Array(taxa)), taxa, [], 'alta')!;
    const passo = (de: number, ate: number): number => { let maior = 0; for (let i = Math.round(de * taxa) + 1; i < ate * taxa; i++) maior = Math.max(maior, Math.abs(m[i]! - m[i - 1]!)); return maior; };
    expect(passo(1, 11)).toBeLessThan(passo(1, 1.5) * 1.6);
    // Na emenda, um tom puro se soma fora de fase com ele mesmo. Uma música de verdade perde bem menos.
    for (let s = 1; s < 11; s += 0.25) expect(db(m, s, s + 0.25, taxa)).toBeGreaterThan(db(m, 1, 2, taxa) - 10);
  });
  it('sem som, ou curta demais, não dá', () => {
    expect(misturar(voz, new Int16Array(5 * taxa), taxa, tempos, 'media')).toBeNull();
    expect(misturar(voz, tom(0.5, taxa), taxa, tempos, 'media')).toBeNull();
  });
  it('o pacote volta inteiro, e o tamanho combinado é o que sai', () => {
    const p: Pronto = { taxa, pcm: voz, tempos: tempos.map((t) => ({ ...t, texto: 'Oi', quem: 0, trecho: 0 })) };
    const r = abrirMistura(pacoteDaMistura(p, new Uint8Array([1, 2, 3]), 'baixa'))!;
    expect([r.taxa, r.volume, r.tempos, [...r.musica], r.voz.length]).toEqual([taxa, 'baixa', tempos, [1, 2, 3], voz.length]);
    expect(abrirMistura(pacoteDaMistura(p, new Uint8Array(3), 'baixa').slice(0, -1))).toBeNull();
    const v = vozParaMistura(voz, taxa);
    expect(v.taxa).toBe(TAXA_DO_FILME);
    expect(misturar(v.voz, tom(4, v.taxa), v.taxa, tempos, 'media')!.length).toBe(amostrasDaMistura(voz.length, taxa));
    // Um livro inteiro fica na taxa da voz, para não dobrar o tamanho.
    expect(taxaDaMistura(taxa * 1300, taxa)).toBe(taxa);
  });
});

describe('no computador', () => {
  let pasta = '';
  const pc: Acesso = { acessoArquivos: 'pc', pastasBusca: [] };
  const por = (onde: string, dias: number): void => { writeFileSync(join(pasta, onde), 'som'); const t = new Date(2027, 0, 1 - dias); utimesSync(join(pasta, onde), t, t); };
  beforeEach(() => {
    pasta = realpathSync.native(mkdtempSync(join(tmpdir(), 'trilha-')));
    for (const p of ['Music/Discos/Forró', 'Music/Menoli', 'Downloads', 'Desktop']) mkdirSync(join(pasta, p), { recursive: true });
    por('Music/Discos/Forró/Sanfona do Vô.mp3', 9);
    por('Music/Menoli/Música 2027-01-01 05h00m00.wav', 1);
    por('Music/Menoli/Narração 2027-01-01 06h00m00.wav', 0);
    por('Downloads/chuva-forte (1).ogg', 3);
    por('Downloads/boleto.pdf', 0);
    por('Downloads/vazia.mp3', 0);
    writeFileSync(join(pasta, 'Downloads/vazia.mp3'), '');
  });
  afterEach(() => { rmSync(pasta, { recursive: true, force: true }); });
  it('lista da mais nova para a mais antiga, sem narração, sem outro tipo de arquivo e só do que foi liberado', async () => {
    const m = new MusicasDoPc(new Lugares(pasta, [], false));
    expect((await m.listar(pc)).map((x) => x.nome)).toEqual(['Música 2027-01-01 05h00m00.wav', 'chuva-forte (1).ogg', 'Sanfona do Vô.mp3']);
    expect((await m.listar({ acessoArquivos: 'pastas', pastasBusca: [join(pasta, 'Downloads')] })).map((x) => x.nome)).toEqual(['Música 2027-01-01 05h00m00.wav', 'chuva-forte (1).ogg']);
  });
  it('acha pelo nome, por um pedaço dele, pelo caminho, e a última que ele criou', async () => {
    const m = new MusicasDoPc(new Lugares(pasta, [], false)), nome = async (q: string): Promise<string> => (await m.achar(q, pc)).nome;
    expect([await nome(''), await nome('chuva forte'), await nome('sanfona do vo.mp3'), await nome('vô'), await nome(join(pasta, 'Downloads', 'chuva-forte (1).ogg'))]).toEqual(['Música 2027-01-01 05h00m00.wav', 'chuva-forte (1).ogg', 'Sanfona do Vô.mp3', 'Sanfona do Vô.mp3', 'chuva-forte (1).ogg']);
    await expect(nome('samba')).rejects.toThrow('Não achei a música "samba"');
    await expect(nome('boleto.pdf')).rejects.toThrow('como MP3 ou WAV');
    await expect(nome('vazia')).rejects.toThrow('vazia');
    por('Desktop/chuva fina.mp3', 0);
    await expect(nome('chuva')).rejects.toThrow('mais de uma música');
    await expect(m.achar('sanfona', { acessoArquivos: 'pastas', pastasBusca: [join(pasta, 'Downloads')] })).rejects.toThrow('nas pastas liberadas. Se ela estiver em outra pasta, escolha no Estúdio');
  });

  describe('no Estúdio', () => {
    let e: EstudioDoPc;
    const nova = (o: Partial<OpcoesDoEstudio>): void => {
      e = new EstudioDoPc({
        pasta: () => join(pasta, 'estudio'), saida: async () => { const s = join(pasta, 'sai'); mkdirSync(s, { recursive: true }); return s; }, mudou: () => undefined, salvou: () => undefined, descartar: async () => undefined, emMp4: async () => null, sozinho: () => undefined,
        pc: { ocupado: async () => false, placaLivreMb: async () => null } as unknown as OpcoesDoEstudio['pc'], nuvem: false, tempos: join(pasta, 't.json'), motor: null, motorDeSom: null, medir: async () => ({ placa: '', placaMb: 0, ramMb: 8000, processador: '' }),
        narrar: { prontas: () => vozesProntas(true, new Set()), deSempre: () => 7, podeUsar: async () => true, dizer: async () => ({ taxa: 24_000, pcm: tom(1) }) }, agora: () => new Date(2027, 0, 1, 5, 30, 7), ...o,
      });
    };
    const pedido = (): PedidoDoEstudio => ({ fazer: 'narracao', modelo: 'vozes', titulo: 'Oi', descricao: 'Oi, gente.', forma: 'em_pe', quantas: 1, vozes: [7], trilha: { caminho: join(pasta, 'Downloads', 'chuva-forte (1).ogg'), nome: 'chuva-forte (1).ogg', volume: 'baixa' } });
    afterEach(() => e.fechar());
    it('o que volta da janela é o que vai para o arquivo, e o vídeo acende as palavras pela voz, e não pela música', async () => {
      let cena: ReturnType<typeof desempacotar> = null;
      nova({ misturar: async (b, bytes) => { const p = abrirMistura(b)!; expect([Buffer.from(p.musica).toString(), p.volume]).toEqual(['som', 'baixa']); return Buffer.from(new Int16Array(bytes / 2).fill(900).buffer); }, filmar: async (b) => { cena = desempacotar(b); return { pronta: Buffer.from('MP4'), mini: '' }; } });
      const w = e.pedir(pedido());
      await w.esperar(new AbortController().signal, 9000);
      expect([w.t.estado, w.t.agora, w.t.trilha]).toEqual(['pronto', '', 'chuva-forte (1).ogg']);
      const lido = abrirWav(readFileSync(w.caminhos[0]!))!, som = { taxa: lido.taxa, pcm: new Int16Array(new Uint8Array(lido.pcm).buffer) };
      expect([som.taxa, som.pcm[0], som.pcm.at(-1)]).toEqual([48_000, 900, 900]);
      const v = e.pedir({ ...pedido(), filme: true });
      await v.esperar(new AbortController().signal, 9000);
      expect(cena!.cena.taxa).toBe(48_000);
      expect(cena!.pcm[0]).toBe(900);
      expect(cena!.cena.dura).toBeCloseTo(som.pcm.length / 48_000, 3);
      expect(cena!.cena.blocos.flatMap((b) => b.linhas.flat()).map((p) => p.texto)).toEqual(['Oi,', 'gente.']);
    });
    it('sem janela, ou se a música não abrir, a narração fica e ele diz por quê', async () => {
      const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      for (const [misturarAqui, motivo] of [[async () => null, 'janela do Menoli aberta'], [async () => { throw new Error('x'); }, 'não consegui abrir ela'], [undefined, 'janela do Menoli']] as const) {
        nova(misturarAqui ? { misturar: misturarAqui } : {});
        const w = e.pedir(pedido());
        await w.esperar(new AbortController().signal, 9000);
        expect([w.t.estado, w.t.trilha, abrirWav(readFileSync(w.caminhos[0]!))!.taxa]).toEqual(['pronto', undefined, 24_000]);
        expect(w.t.agora).toMatch(/^Ficou sem a música de fundo/);
        expect(w.t.agora).toContain(motivo);
        e.fechar();
      }
      erro.mockRestore();
    });
  });

  it('no aplicativo: pela frase e pela tela, e a tela só usa música da lista', async () => {
    writeFileSync(join(pasta, 'conto.txt'), 'Era uma vez.');
    const deposito = new DepositoEmArquivo(join(pasta, 'dados.json'));
    deposito.mudar((d) => { Object.assign(d.config, { primeiraVez: false, cerebro: 'comandos', acessoArquivos: 'pastas', pastasBusca: [pasta] }); });
    const app = new Aplicativo({
      deposito, cofre: new Cofre(join(pasta, 'chaves')), token: 't', versao: '0', pastaDados: join(pasta, 'dados'), pastaWeb: join(pasta, 'web'), pastasPlugins: [], lugares: new Lugares(pasta, [], false),
      estudio: { medir: async () => ({ placa: '', placaMb: 0, ramMb: 8000, processador: '' }) }, narrar: { prontas: () => vozesProntas(true, new Set()), dizer: async () => ({ taxa: 24_000, pcm: tom(0.5) }) },
    });
    const porta = await app.iniciar(0), base = `http://127.0.0.1:${porta}`, chegou: DoServidor[] = [], volumes: string[] = [], sai = join(pasta, 'sai');
    mkdirSync(sai);
    (app as unknown as { atelie: { trabalho: { o: OpcoesDoEstudio } } }).atelie.trabalho.o.saida = async () => sai;
    const c = new WebSocket(`ws://127.0.0.1:${porta}/ws`, { origin: base }), mandar = (m: DoCliente): void => c.send(JSON.stringify(m));
    const postar = async (onde: string, body: string | Uint8Array<ArrayBuffer>): Promise<number> => (await fetch(`${base}/api/${onde}`, { method: 'POST', headers: { authorization: 'Bearer t', origin: base }, body })).status;
    const juntarNaJanela = async (id: string): Promise<void> => {
      const p = abrirMistura(new Uint8Array(await (await fetch(`${base}/midia/${id}`)).arrayBuffer()))!;
      volumes.push(p.volume);
      await postar(`midia/${id}/andou`, '0.5');
      await postar(`imagem/${id}`, new Uint8Array(amostrasDaMistura(p.voz.length, p.taxa) * 2));
      await postar(`midia/${id}`, JSON.stringify({ largura: 0, altura: 0, duracao: 1, imagens: [], de: 0, ate: 1, falas: [], semSom: '' }));
    };
    try {
      c.on('message', (m) => { const r = JSON.parse(String(m)) as DoServidor; chegou.push(r); if (r.tipo === 'abrir_midia' && r.misturar) void juntarNaJanela(r.id); });
      await new Promise((ok) => c.on('open', ok));
      mandar({ tipo: 'entrar', token: 't' });
      await vi.waitFor(() => expect(chegou.some((m) => m.tipo === 'retrato')).toBe(true));
      mandar({ tipo: 'falar', id: 'a', texto: 'narra o conto.txt com a música sanfona do vô.mp3 de fundo, baixinha' });
      await vi.waitFor(() => expect(chegou.some((m) => m.tipo === 'resposta' && m.texto.includes('e Sanfona do Vô.mp3 tocando atrás'))).toBe(true));
      expect(volumes).toEqual(['baixa']);
      mandar({ tipo: 'atelie', fazer: 'olhar' });
      const musicas = await vi.waitFor(() => { const l = chegou.filter((m) => m.tipo === 'atelie').at(-1)!.atelie.musicas!; expect(l.length).toBeGreaterThan(0); return l; });
      expect(JSON.stringify(musicas)).not.toContain(JSON.stringify(pasta).slice(1, -1));
      const criar = (de: string): void => mandar({ tipo: 'atelie', fazer: 'criar', pedido: { fazer: 'narracao', modelo: 'vozes', descricao: 'Oi.', forma: 'quadrada', quantas: 1, caprichar: false, trilha: { de, volume: 'alta' } } });
      criar(musicas.find((m) => m.nome.startsWith('chuva'))!.id);
      await vi.waitFor(() => expect(readdirSync(sai).filter((n) => n.endsWith('.wav'))).toHaveLength(2));
      expect(volumes).toEqual(['baixa', 'alta']);
      criar(join(pasta, 'Downloads', 'chuva-forte (1).ogg'));
      await vi.waitFor(() => expect(JSON.stringify(chegou)).toContain('Não achei mais essa música'));
      expect(volumes).toHaveLength(2);
    } finally { c.close(); await app.fechar(); }
  });
});
