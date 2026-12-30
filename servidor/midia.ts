import { randomBytes } from 'node:crypto';
import { open, type FileHandle } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import type { OlhosDeArquivo } from '../nucleo/ferramentas/midia';
import { conferirVisto, IMAGENS, SEM_ESCUTA, SONS, VIDEOS, type Trecho, type Visto } from '../nucleo/midia';
import { vozesInstaladas } from './voz/modelos';
import type { DoServidor } from '../nucleo/protocolo';
import type { Lugares } from './lugares';
import { guardaSegredo } from './segredo';
import type { Transcricao } from './voz/motor';
import { perguntarAoYoutube } from './youtube';

/** A janela tem este tempo entre um sinal de vida e outro. */
const SILENCIO_MS = 90_000;
const BLOCO = 256 * 1024;
const TIPOS: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.avif': 'image/avif',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/webm',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac',
};

interface Bilhete { arquivo: FileHandle; tamanho: number; tipo: string; ok(v: Visto): void; falha(e: Error): void; vivo(): void }

export interface OpcoesDeMidia {
  lugares: Lugares;
  /** Manda para uma janela só. Falso se não houver nenhuma aberta. */
  pedirATela(m: Extract<DoServidor, { tipo: 'abrir_midia' | 'soltar_midia' }>): boolean;
  chaveDoGoogle(): string | undefined;
  modeloDoGoogle(): string;
  pastaDasVozes(): string;
  transcrever(): Transcricao;
}

/**
 * Quem abre imagem, vídeo e som é a página, porque o navegador já traz tudo para isso.
 * O servidor confere o caminho, abre o arquivo e entrega só ele, por um endereço sorteado que morre no fim.
 */
export class MidiaDoPc implements OlhosDeArquivo {
  private readonly bilhetes = new Map<string, Bilhete>();
  private escuta: { id: string; som: Transcricao; fim: NodeJS.Timeout } | null = null;

  constructor(private readonly o: OpcoesDeMidia, private readonly silencioMs = SILENCIO_MS) {}

  async achar(pedido: string, especie: 'imagem' | 'video', acesso: Parameters<Lugares['conferir']>[1]): Promise<string> {
    const r = await this.o.lugares.conferir(pedido, acesso);
    if (!r.existe) throw new ErroFerramenta('Não achei esse arquivo.');
    if (guardaSegredo(r.caminho)) throw new ErroFerramenta('Esse arquivo parece guardar senha ou chave, então eu não abro.');
    const fim = extname(r.caminho).toLowerCase();
    if (!(especie === 'imagem' ? IMAGENS : [...VIDEOS, ...SONS]).includes(fim)) {
      throw new ErroFerramenta(especie === 'imagem' ? `Esse tipo de imagem eu não abro. Eu vejo ${IMAGENS.join(', ')}.` : `Esse formato eu não abro. Converta para MP4 e me peça de novo.`);
    }
    return r.caminho;
  }

  async ver(caminho: string, especie: 'imagem' | 'video', pedaco: { inicio?: number; fim?: number }, sinal: AbortSignal): Promise<Visto> {
    const arquivo = await open(caminho, 'r').catch(() => { throw new ErroFerramenta('Não consegui abrir esse arquivo.'); });
    const id = randomBytes(24).toString('base64url');
    let relogio: NodeJS.Timeout | undefined;
    try {
      const s = await arquivo.stat();
      if (!s.isFile() || !s.size) throw new ErroFerramenta('Esse arquivo está vazio.');
      sinal.throwIfAborted();
      return await new Promise<Visto>((ok, falha) => {
        const vivo = () => { clearTimeout(relogio); relogio = setTimeout(() => falha(new ErroFerramenta('A janela parou de responder enquanto abria o arquivo.')), this.silencioMs); };
        sinal.addEventListener('abort', () => falha(new ErroFerramenta('Cancelado.')), { once: true });
        this.bilhetes.set(id, { arquivo, tamanho: s.size, tipo: TIPOS[extname(caminho).toLowerCase()] ?? 'application/octet-stream', ok, falha, vivo });
        vivo();
        const pediu = this.o.pedirATela({ tipo: 'abrir_midia', id, especie, bytes: s.size, ...(pedaco.inicio ? { inicio: pedaco.inicio } : {}), ...(pedaco.fim ? { fim: pedaco.fim } : {}) });
        if (!pediu) falha(new ErroFerramenta('Preciso da janela aberta para ver esse arquivo.'));
      });
    } catch (e) {
      if (sinal.aborted) throw new ErroFerramenta('Cancelado.');
      throw e;
    } finally {
      clearTimeout(relogio);
      if (this.bilhetes.delete(id)) this.o.pedirATela({ tipo: 'soltar_midia', id });
      await arquivo.close().catch(() => undefined);
    }
  }

  /** Entrega o arquivo do bilhete, inteiro ou em pedaços: sem os pedaços, o vídeo não pula para o meio. */
  servir(id: string, req: IncomingMessage, res: ServerResponse, cab: Record<string, string>): boolean {
    const b = this.bilhetes.get(id);
    if (!b) return false;
    b.vivo();
    const m = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(req.headers.range ?? '');
    let de = 0;
    let ate = b.tamanho - 1;
    if (m && (m[1] || m[2])) {
      if (m[1]) { de = Number(m[1]); if (m[2]) ate = Math.min(ate, Number(m[2])); } else de = Math.max(0, b.tamanho - Number(m[2]));
      if (de > ate) { res.writeHead(416, { ...cab, 'content-range': `bytes */${b.tamanho}` }).end(); return true; }
    }
    res.writeHead(m ? 206 : 200, { ...cab, 'content-type': b.tipo, 'accept-ranges': 'bytes', 'content-length': ate - de + 1, 'cache-control': 'no-store', ...(m ? { 'content-range': `bytes ${de}-${ate}/${b.tamanho}` } : {}) });
    if (req.method === 'HEAD') { res.end(); return true; }
    void this.mandar(b, res, de, ate).catch(() => res.destroy());
    return true;
  }

  /** Lê aos poucos com o mesmo arquivo aberto. Um fluxo pronto do Node fecharia o arquivo quando o vídeo pulasse para outro ponto. */
  private async mandar(b: Bilhete, res: ServerResponse, de: number, ate: number): Promise<void> {
    for (let onde = de; onde <= ate && !res.destroyed;) {
      const { buffer, bytesRead } = await b.arquivo.read(Buffer.allocUnsafe(Math.min(BLOCO, ate - onde + 1)), 0, null, onde);
      if (!bytesRead) return void res.destroy();
      onde += bytesRead;
      b.vivo();
      if (!res.write(buffer.subarray(0, bytesRead))) await new Promise<void>((ok) => { const segue = () => { res.off('drain', segue); res.off('close', segue); ok(); }; res.on('drain', segue); res.on('close', segue); });
    }
    res.end();
  }

  /** O que a página achou. `erro` já vem escrito para a pessoa. */
  receber(id: string, corpo: unknown): boolean {
    const b = this.bilhetes.get(id);
    if (!b) return false;
    const o = Object(corpo) as Record<string, unknown>;
    if (typeof o.erro === 'string') b.falha(new ErroFerramenta(o.erro.slice(0, 300)));
    else {
      const v = conferirVisto(corpo);
      if (v) b.ok(v); else b.falha(new ErroFerramenta('Não consegui entender esse arquivo.'));
    }
    return true;
  }

  /** Som em pedaços, em ordem, 16 bits e 16 kHz. Um arquivo por vez, para não carregar o modelo duas vezes. */
  async ouvir(id: string, som: Buffer, fim: boolean): Promise<Trecho[]> {
    if (!vozesInstaladas(this.o.pastaDasVozes())) throw new ErroFerramenta(SEM_ESCUTA);
    if (this.escuta && this.escuta.id !== id) throw new ErroFerramenta('Já estou ouvindo outro arquivo. Espere ele terminar.');
    const e = this.escuta ??= { id, som: this.o.transcrever(), fim: setTimeout(() => undefined, 0) };
    clearTimeout(e.fim);
    for (const b of this.bilhetes.values()) b.vivo();
    let certo = false;
    try {
      const r = await e.som.ouvir(new Uint8Array(som).buffer, fim);
      certo = true;
      return r;
    } finally {
      for (const b of this.bilhetes.values()) b.vivo();
      if (fim || !certo) this.pararDeOuvir(e); else e.fim = setTimeout(() => this.pararDeOuvir(e), 60_000);
    }
  }

  private pararDeOuvir(e: NonNullable<MidiaDoPc['escuta']>): void {
    clearTimeout(e.fim);
    if (this.escuta === e) this.escuta = null;
    e.som.fechar();
  }

  async youtube(codigo: string, pergunta: string, pedaco: { inicio?: number; fim?: number }, sinal: AbortSignal): Promise<string> {
    const chave = this.o.chaveDoGoogle();
    if (!chave) throw new ErroFerramenta('Para assistir a vídeos do YouTube eu uso o Google, e falta a chave dele. Dá para criar uma de graça e colar em Configurações, na aba Cérebro, em Google Gemini. Se preferir, eu abro o vídeo no navegador.');
    return perguntarAoYoutube({ codigo, pergunta, pedaco, chave, modelo: this.o.modeloDoGoogle(), sinal });
  }

  fechar(): void {
    if (this.escuta) this.pararDeOuvir(this.escuta);
    for (const b of this.bilhetes.values()) b.falha(new ErroFerramenta('Cancelado.'));
  }
}
