import type { ChildProcess } from 'node:child_process';
import { statSync } from 'node:fs';
import { rm, stat } from 'node:fs/promises';
import { availableParallelism, constants, setPriority } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { acharFala, caber, emQuadros, filtroDeQuadros, JANELA_S, lerFicha, limiarDe, somar, volumeDe, type ComoCortar, type Taxa, type Trecho } from '../nucleo/silencios';
import { acharNoPath, encerrar, iniciar, linhas } from './processos';

const TAXA_DA_ESCUTA = 16_000;
const TAXA_DO_SOM = 48_000;
/** Dois canais de 16 bits. */
const BYTES = 4;
/** Em cada emenda o som sobe e desce neste tempo, para não estalar. */
const SUAVE = Math.round(TAXA_DO_SOM * 0.005);
/** Áudio sozinho não tem quadros, então ganha uma conta fina o bastante. */
const SEM_VIDEO: Taxa = { num: 100, den: 1 };
export const SEM_FFMPEG = 'Para cortar vídeos eu uso o ffmpeg, um programa gratuito que não está neste PC. No Windows, abra o terminal, rode "winget install Gyan.FFmpeg" e me peça de novo.';

/** Só no PATH e onde os instaladores conhecidos põem. O PATH deste programa não muda quando alguém instala algo com ele aberto. */
export function acharFfmpeg(): string | null {
  const noPath = acharNoPath('ffmpeg');
  if (noPath && !/\.cmd$/i.test(noPath)) return noPath;
  const outros = process.platform === 'win32' ? [join(process.env.LOCALAPPDATA ?? 'C:\\', 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe')] : ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'];
  return outros.find((c) => { try { return statSync(c).isFile(); } catch { return false; } }) ?? null;
}

/** `file` só: um vídeo de mentira não consegue mandar o ffmpeg buscar nada na internet. */
const entrada = (caminho: string): string[] => ['-hide_banner', '-nostdin', '-protocol_whitelist', 'file', '-i', `file:${caminho}`];
const soSom = (canais: number, taxa: number): string[] => ['-v', 'error', '-map', '0:a:0', '-vn', '-ac', String(canais), '-ar', String(taxa), '-af', 'aresample=async=1:first_pts=0', '-f', 's16le', 'pipe:1'];

function rodando(p: ChildProcess): { saiu: Promise<number>; erro(): string } {
  let erro = '';
  p.stderr!.setEncoding('utf8').on('data', (t: string) => { erro = (erro + t).slice(-20_000); });
  p.stdin!.on('error', () => undefined);
  return { saiu: new Promise((ok) => { p.once('error', () => ok(-1)); p.once('close', (c) => ok(c ?? -1)); }), erro: () => erro };
}

/** Deixa passar só os trechos, contados em amostras, com uma subida e descida curta em cada emenda. */
export async function* recortar(fonte: AsyncIterable<Buffer>, trechos: readonly Trecho[]): AsyncGenerator<Buffer> {
  let onde = 0;
  let i = 0;
  let sobra: Buffer = Buffer.alloc(0);
  if (!trechos.length) return;
  for await (const novo of fonte) {
    const tudo = Buffer.concat([sobra, novo]);
    const n = Math.floor(tudo.length / BYTES);
    sobra = tudo.subarray(n * BYTES);
    const fim = onde + n;
    for (; i < trechos.length && trechos[i]!.de < fim; i++) {
      const t = trechos[i]!;
      const de = Math.max(t.de, onde);
      const ate = Math.min(t.ate, fim);
      const p = tudo.subarray((de - onde) * BYTES, (ate - onde) * BYTES);
      for (let k = de; k < ate; k++) {
        const g = Math.min(1, i ? (k - t.de) / SUAVE : 1, i < trechos.length - 1 ? (t.ate - 1 - k) / SUAVE : 1);
        if (g < 1) for (let c = 0; c < BYTES; c += 2) { const x = (k - de) * BYTES + c; p.writeInt16LE(Math.round(p.readInt16LE(x) * g), x); }
      }
      if (p.length) yield p;
      if (t.ate > fim) break;
    }
    onde = fim;
    if (i >= trechos.length) return;
  }
  // O som acabou antes da imagem: completa com silêncio para o resto não adiantar.
  for (; i < trechos.length; i++) {
    let falta = trechos[i]!.ate - Math.max(trechos[i]!.de, onde);
    for (; falta > 0; falta -= TAXA_DO_SOM) yield Buffer.alloc(Math.min(falta, TAXA_DO_SOM) * BYTES);
  }
}

export interface Analise {
  caminho: string; taxa: Taxa; largura: number; altura: number; canais: number; duracao: number;
  /** O que fica, em quadros. */
  quadros: Trecho[];
  /** Segundos que ficam. */
  fica: number;
  cortes: number;
}
export interface Corte { nome: string; /** De 0 a 1. */ feito: number }
export interface CortePronto { destino: string; analise: Analise }

export class CortadorDeSilencios {
  private medido: { chave: string; volumes: Float32Array; ficha: ReturnType<typeof lerFicha> } | null = null;
  private agora: { corte: Corte; parar(): void; fim: Promise<void> } | null = null;

  constructor(private readonly o: { mudou(): void; terminou(r: CortePronto | { nome: string; erro: string }): void; achar?(): string | null }) {}

  get corte(): Corte | null { return this.agora?.corte ?? null; }
  private programa(): string {
    const p = (this.o.achar ?? acharFfmpeg)();
    if (!p) throw new ErroFerramenta(SEM_FFMPEG);
    return p;
  }

  async analisar(caminho: string, como: ComoCortar, sinal: AbortSignal): Promise<Analise> {
    const programa = this.programa();
    const s = await stat(caminho);
    const chave = `${caminho}|${s.size}|${s.mtimeMs}`;
    if (this.medido?.chave !== chave) this.medido = { chave, ...(await this.medir(programa, caminho, sinal)) };
    const { volumes, ficha } = this.medido;
    const limiar = limiarDe(volumes);
    if (limiar === null) throw new ErroFerramenta('Não consegui separar a fala do silêncio nesse arquivo. Isso acontece quando tem música ou barulho o tempo todo, ou quando o som está muito baixo.');
    const taxa = ficha.taxa ?? SEM_VIDEO;
    const total = ficha.duracao || volumes.length * JANELA_S;
    const quadros = emQuadros(caber(acharFala(volumes, limiar, como)), taxa).map((q) => ({ de: q.de, ate: Math.min(q.ate, Math.floor((total * taxa.num) / taxa.den)) })).filter((q) => q.ate > q.de);
    if (!quadros.length) throw new ErroFerramenta('Não ouvi ninguém falando nesse arquivo.');
    const fica = (somar(quadros) * taxa.den) / taxa.num;
    const cortes = quadros.length - 1 + (quadros[0]!.de > 0 ? 1 : 0) + (total - (quadros.at(-1)!.ate * taxa.den) / taxa.num > 0.1 ? 1 : 0);
    return { caminho, taxa, largura: ficha.taxa ? ficha.largura : 0, altura: ficha.altura, canais: ficha.canais, duracao: total, quadros, fica: Math.min(fica, total), cortes };
  }

  private async medir(programa: string, caminho: string, sinal: AbortSignal): Promise<{ volumes: Float32Array; ficha: ReturnType<typeof lerFicha> }> {
    const pasta = dirname(programa);
    const conta = iniciar(programa, entrada(caminho), pasta);
    const c = rodando(conta);
    conta.stdout!.resume();
    if ((await c.saiu) === -1 && !c.erro()) throw new ErroFerramenta('O ffmpeg deste PC não abriu.');
    const ficha = lerFicha(c.erro());
    if (!ficha.som) throw new ErroFerramenta('Esse arquivo não tem som, ou está em um formato que o ffmpeg não abre.');
    sinal.throwIfAborted();
    const p = iniciar(programa, [...entrada(caminho), ...soSom(1, TAXA_DA_ESCUTA)], pasta);
    const r = rodando(p);
    const parar = () => encerrar(p);
    sinal.addEventListener('abort', parar, { once: true });
    const passo = TAXA_DA_ESCUTA * JANELA_S * 2;
    const volumes: number[] = [];
    let sobra: Buffer = Buffer.alloc(0);
    try {
      for await (const novo of p.stdout! as AsyncIterable<Buffer>) {
        const tudo = Buffer.concat([sobra, novo]);
        let i = 0;
        for (; i + passo <= tudo.length; i += passo) volumes.push(volumeDe(new Int16Array(tudo.buffer.slice(tudo.byteOffset + i, tudo.byteOffset + i + passo))));
        sobra = tudo.subarray(i);
      }
      const codigo = await r.saiu;
      sinal.throwIfAborted();
      if (codigo !== 0 && !volumes.length) throw new ErroFerramenta('Não consegui ouvir esse arquivo. Ele pode estar incompleto: se ainda está gravando, espere terminar.');
    } finally { sinal.removeEventListener('abort', parar); }
    return { volumes: Float32Array.from(volumes), ficha };
  }

  /** Começa a gravar o arquivo novo e volta na hora. Quem avisa o fim é `terminou`. */
  comecar(analise: Analise, destino: string): void {
    if (this.agora) throw new ErroFerramenta(`Já estou cortando ${this.agora.corte.nome}. Espere terminar, ou diga "para o corte".`);
    const programa = this.programa();
    const corte: Corte = { nome: basename(analise.caminho), feito: 0 };
    let parou = false;
    const abertos: ChildProcess[] = [];
    const abrir = (args: string[]): ChildProcess => {
      const p = iniciar(programa, args, dirname(programa));
      abertos.push(p);
      // O PC continua leve para o que a pessoa estiver fazendo.
      try { if (p.pid) setPriority(p.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* segue na prioridade normal */ }
      return p;
    };
    const fim = this.gravar(analise, destino, abrir, (feito) => { corte.feito = feito; this.o.mudou(); })
      .then((erro) => { this.agora = null; if (!parou) this.o.terminou(erro ? { nome: corte.nome, erro } : { destino, analise }); this.o.mudou(); });
    this.agora = { corte, fim, parar: () => { parou = true; abertos.forEach(encerrar); } };
    this.o.mudou();
  }

  async parar(): Promise<string | null> {
    const a = this.agora;
    if (!a) return null;
    a.parar();
    await a.fim;
    return a.corte.nome;
  }

  /** Devolve o motivo quando não deu certo. O arquivo pela metade é nosso, então sai. */
  private async gravar(a: Analise, destino: string, abrir: (args: string[]) => ChildProcess, andou: (feito: number) => void): Promise<string> {
    let certo = false;
    let comecou = false;
    try {
      if (await stat(destino).then(() => true, () => false)) return 'Já existe um arquivo com esse nome.';
      const { num, den } = a.taxa;
      const amostra = (q: number) => Math.round((q * den * TAXA_DO_SOM) / num);
      const som = abrir([...entrada(a.caminho), ...soSom(2, TAXA_DO_SOM)]);
      const s = rodando(som);
      const metade = Math.max(1, Math.floor(availableParallelism() / 2));
      const par = a.largura % 2 || a.altura % 2 ? ',scale=trunc(iw/2)*2:trunc(ih/2)*2' : '';
      const video = a.largura ? ['-map', '0:v:0', '-map', '1:a:0', '-vf', filtroDeQuadros(a.quadros, a.taxa) + par, '-r', `${num}/${den}`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-threads', String(metade), '-movflags', '+faststart'] : [];
      comecou = true;
      const saida = abrir([...(a.largura ? ['-protocol_whitelist', 'file', '-i', `file:${a.caminho}`] : []), '-f', 's16le', '-ar', String(TAXA_DO_SOM), '-ac', '2', '-i', 'pipe:0', ...video, '-c:a', 'aac', '-b:a', '192k', '-v', 'error', '-progress', 'pipe:1', '-nostats', '-n', `file:${destino}`]);
      const r = rodando(saida);
      const contar = (async () => {
        let visto = 0;
        for await (const l of linhas(saida)) {
          const us = Number(/^out_time_us=(\d+)$/.exec(l)?.[1]);
          if (us && Date.now() - visto > 1000) { visto = Date.now(); andou(Math.min(0.99, us / 1e6 / a.fica)); }
        }
      })().catch(() => undefined);
      for await (const p of recortar(som.stdout! as AsyncIterable<Buffer>, a.quadros.map((q) => ({ de: amostra(q.de), ate: amostra(q.ate) })))) {
        if (saida.exitCode !== null || saida.stdin!.destroyed) break;
        if (!saida.stdin!.write(p)) await new Promise<void>((ok) => { const segue = () => { saida.stdin!.off('drain', segue); saida.off('close', segue); ok(); }; saida.stdin!.on('drain', segue); saida.on('close', segue); });
      }
      saida.stdin!.end();
      const codigo = await r.saiu;
      encerrar(som);
      await Promise.all([s.saiu, contar]);
      certo = codigo === 0;
      if (certo) return '';
      console.error('[silencios] O ffmpeg parou:', codigo, r.erro().split(a.caminho).join('(arquivo)').split(destino).join('(arquivo)').slice(-600));
      return /No space left/i.test(r.erro()) ? 'O disco encheu.' : /Unknown encoder/i.test(r.erro()) ? 'O ffmpeg deste PC não sabe gravar MP4. Instale a versão completa.' : 'O ffmpeg parou no meio.';
    } catch (e) {
      console.error('[silencios]', e instanceof Error ? e.name : 'erro');
      return 'Não consegui gravar o arquivo novo.';
    } finally {
      if (comecou && !certo) await rm(destino, { force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
    }
  }
}
