import { randomBytes } from 'node:crypto';
import { open, stat, type FileHandle } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename, extname } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import type { OlhosDeArquivo } from '../nucleo/ferramentas/midia';
import { tipoDaImagem, type Edicao } from '../nucleo/edicao';
import { conferirVisto, IMAGENS, SEM_ESCUTA, SONS, VIDEOS, type Trecho, type Visto } from '../nucleo/midia';
import { vozesInstaladas } from './voz/modelos';
import type { Conversao } from '../nucleo/conversao';
import type { Recorte } from '../nucleo/cortes';
import type { Ouvida } from '../nucleo/ouvidas';
import { conferirTexto, type PaginaDeTexto } from '../nucleo/textoDoPdf';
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
  '.pdf': 'application/pdf', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac',
};

/** Um arquivo aberto do PC ou uma imagem que só existe na conversa. */
type Fonte = Pick<FileHandle, 'read' | 'close'>;
interface Bilhete { arquivo: Fonte; tamanho: number; tipo: string; /** Os que vêm depois dele, para virar um só. */ mais?: readonly Aberto[]; /** A página devolve um arquivo, e não só o que viu. */ devolve?: true; /** A pessoa está arrumando as páginas dele. */ arruma?: true; pronta?: Buffer; ok(v: Visto): void; falha(e: Error): void; vivo(): void; andou?(feito: number): void; /** O que a escuta já entendeu deste arquivo. */ ouvidas?: Ouvida[]; destino?: Destino }
/** Para onde vai um arquivo novo que a página manda em pedaços. `teto`: passou disto, alguma coisa está errada. */
export interface Destino { arquivo: Pick<FileHandle, 'write' | 'truncate'>; teto: number; /** Até onde já chegou. */ ate?: number; /** O tamanho final, quando a página disse que acabou. */ inteiro?: number }
/** O que a página precisa saber para abrir um arquivo. */
type Abertura = Omit<Extract<DoServidor, { tipo: 'abrir_midia' }>, 'tipo' | 'id' | 'bytes'>;
/** O que foi dito em um vídeo, e o tamanho dele. */
export interface Escutado { dura: number; largura: number; altura: number; palavras: Ouvida[]; semSom: boolean }

const EH_MP4 = (p: Buffer | undefined, v: Visto): boolean => p?.toString('latin1', 4, 8) === 'ftyp' && v.imagens[0] !== undefined;
interface Aberto { arquivo: Fonte; tamanho: number; tipo: string; mais?: readonly Aberto[] }
/** Muda quando o arquivo é salvo de novo. */
const marcaDe = async (caminho: string): Promise<string> => { const s = await stat(caminho).catch(() => null); return s ? `${s.size} ${s.mtimeMs}` : ''; };
const daqui = (cru: Buffer, tipo: string) => async (): Promise<Aberto> => ({ arquivo: daMemoria(cru), tamanho: cru.length, tipo });
const daMemoria = (dados: Buffer): Fonte => ({
  close: async () => undefined,
  read: (async (para: Buffer, _de: number, _n: number | null, onde: number) => ({ buffer: para, bytesRead: dados.copy(para, 0, onde) })) as unknown as FileHandle['read'],
});

/** O pedaço que o navegador pediu. Nulo: o arquivo inteiro. */
export function pedaco(range: string | undefined, tamanho: number): { de: number; ate: number } | 'fora' | null {
  const m = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(range ?? '');
  if (!m || (!m[1] && !m[2])) return null;
  const de = m[1] ? Number(m[1]) : Math.max(0, tamanho - Number(m[2])), ate = m[1] && m[2] ? Math.min(tamanho - 1, Number(m[2])) : tamanho - 1;
  return de > ate ? 'fora' : { de, ate };
}

export interface OpcoesDeMidia {
  lugares: Lugares;
  temTela(): boolean;
  /** Manda para uma janela só. Falso se não houver nenhuma. `foram`: as que já tentaram e não conseguiram. A escolhida entra nela. */
  pedirATela(m: Extract<DoServidor, { tipo: 'abrir_midia' | 'soltar_midia' }>, foram?: Set<object>): boolean;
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
  /** O PDF com as páginas abertas na janela. Um de cada vez. */
  private arrumando: { caminho: string; marca: string; fim: AbortController } | null = null;

  constructor(private readonly o: OpcoesDeMidia, private readonly silencioMs = SILENCIO_MS) {}

  async achar(pedido: string, especie: 'imagem' | 'video' | 'pdf', acesso: Parameters<Lugares['conferir']>[1]): Promise<string> {
    const r = await this.o.lugares.conferir(pedido, acesso);
    if (!r.existe) throw new ErroFerramenta('Não achei esse arquivo.');
    if (guardaSegredo(r.caminho)) throw new ErroFerramenta('Esse arquivo parece guardar senha ou chave, então eu não abro.');
    const fim = extname(r.caminho).toLowerCase();
    if (!(especie === 'imagem' ? IMAGENS : especie === 'pdf' ? ['.pdf'] : [...VIDEOS, ...SONS]).includes(fim)) {
      throw new ErroFerramenta(especie !== 'video' ? `Esse tipo de imagem eu não abro. Eu vejo ${IMAGENS.join(', ')} e as páginas de um PDF.` : 'Esse formato eu não abro. Eu vejo MP4, M4V, MOV, MKV e WEBM.');
    }
    return r.caminho;
  }

  /** `de`: o caminho, ou a própria imagem. */
  async ver(de: string | Buffer, especie: 'imagem' | 'video', pedaco: { inicio?: number; fim?: number; regua?: true }, sinal: AbortSignal): Promise<Visto> {
    return (await this.pelaPagina(await this.fonte(de), { especie, ...(pedaco.regua ? { regua: true } : {}), ...(pedaco.inicio ? { inicio: pedaco.inicio } : {}), ...(pedaco.fim ? { fim: pedaco.fim } : {}) }, sinal)).visto;
  }

  /** A página desenha as mudanças e devolve a imagem pronta. Quem grava é a ferramenta, sempre em outro arquivo. */
  async editar(de: string | Buffer, editar: Edicao, sinal: AbortSignal, regua = false): Promise<{ pronta: Buffer; visto: Visto }> {
    const { pronta, visto } = await this.pelaPagina(await this.fonte(de), { especie: 'imagem', editar, ...(regua ? { regua } : {}) }, sinal);
    if (!pronta || !visto.imagens.length || tipoDaImagem(pronta) !== editar.formato) throw new ErroFerramenta('A imagem editada não chegou inteira. Tente de novo.');
    return { pronta, visto };
  }

  /** As páginas de um PDF desenhadas, uma imagem para cada. Quem desenha é a janela, então abre até página de fax. */
  async paginas(de: string | Buffer, paginas: { de: number; quantas: number; lado: number }, sinal: AbortSignal): Promise<Visto> {
    const fonte = typeof de === 'string' ? await this.abrir(de) : { arquivo: daMemoria(de), tamanho: de.length, tipo: TIPOS['.pdf']! };
    return (await this.pelaPagina(fonte, { especie: 'imagem', paginas }, sinal)).visto;
  }

  /** O que está escrito nas páginas de um PDF, com o lugar de cada pedaço. `quais` conta do 1, e vazio são todas. Nulo no lugar da página que não abriu. */
  async texto(de: string, quais: number[], sinal: AbortSignal, andou: (feito: number) => void): Promise<Array<PaginaDeTexto | null>> {
    const { pronta, visto } = await this.pelaPagina(await this.abrir(de), { especie: 'imagem', texto: quais }, sinal, undefined, andou), espera = quais.length || visto.paginas?.total || 0;
    let cru: unknown;
    try { cru = JSON.parse(pronta?.toString('utf8') ?? ''); } catch { cru = null; }
    if (!Array.isArray(cru) || !espera || cru.length !== espera) throw new ErroFerramenta('O texto do PDF não chegou inteiro. Tente de novo.');
    return cru.map((p) => (p === null ? null : conferirTexto([p], 1)?.[0] ?? null));
  }

  /** As páginas de um PDF em miniatura, para a pessoa arrumar. Responde quando elas aparecem, e o arquivo fica aberto, só para ler, até ela fechar. Falso quando não há janela. */
  async mostrarPaginas(caminho: string, sinal: AbortSignal): Promise<boolean> {
    if (!this.o.temTela()) return false;
    const marca = await marcaDe(caminho), f = await this.abrir(caminho), a = { caminho, marca, fim: new AbortController() }, foram = new Set<object>();
    this.arrumando?.fim.abort();
    this.arrumando = a;
    return new Promise<boolean>((ok, falha) => {
      const desistiu = (): void => a.fim.abort(), abriu = (): void => { sinal.removeEventListener('abort', desistiu); ok(true); };
      sinal.addEventListener('abort', desistiu, { once: true });
      void this.pelaPagina(f, { especie: 'imagem', arrumar: basename(caminho) }, a.fim.signal, foram, abriu).then(abriu, (e: unknown) => { if (foram.size) falha(e as Error); else ok(false); }).finally(() => { if (this.arrumando === a) this.arrumando = null; });
    });
  }
  /** De qual PDF é a janela que mandou salvar. Nulo: ela já fechou. */
  async pdfArrumado(id: string): Promise<string | null> {
    const b = this.bilhetes.get(id), a = this.arrumando;
    if (!b?.arruma || !a) return null;
    b.vivo();
    if (await marcaDe(a.caminho) !== a.marca) throw new ErroFerramenta('Esse PDF mudou depois que você abriu as páginas. Feche e abra de novo.');
    return a.caminho;
  }

  /** O vídeo cru do Estúdio vira MP4 na página, que já traz o codificador. `mini`: um quadro do meio, para a conversa. Nulo quando não há janela aberta. */
  async emMp4(avi: Buffer, sinal: AbortSignal): Promise<{ pronta: Buffer; mini: string } | null> {
    return this.filme(avi, 'video/x-msvideo', { emMp4: true }, sinal);
  }
  /** A narração vira vídeo na página: ela desenha as palavras e as imagens e junta o som. */
  async filmar(pacote: Uint8Array, sinal: AbortSignal, andou: (feito: number) => void): Promise<{ pronta: Buffer; mini: string } | null> {
    return this.filme(Buffer.from(pacote.buffer, pacote.byteOffset, pacote.byteLength), 'application/octet-stream', { filmar: true }, sinal, andou);
  }
  /** A narração com uma música atrás, no mesmo som cru que entrou. É a página que sabe abrir MP3. Nulo quando não há janela aberta. */
  async misturar(pacote: Uint8Array, bytes: number, sinal: AbortSignal): Promise<Buffer | null> {
    const r = await this.emUmaJanela(daqui(Buffer.from(pacote.buffer, pacote.byteOffset, pacote.byteLength), 'application/octet-stream'), { misturar: true }, sinal, () => undefined, (p) => p?.length === bytes);
    return r?.pronta ?? null;
  }
  /** Ouve um vídeo do disco, do tamanho que for: a página manda o som em pedaços, e o arquivo não cabe inteiro em lugar nenhum. `soMedir`: nem ouve. Nulo quando não há janela aberta. */
  async escutar(caminho: string, { de = 0, ate = 0, soMedir }: { de?: number; ate?: number; soMedir?: boolean }, sinal: AbortSignal, andou: (feito: number) => void): Promise<Escutado | null> {
    const ouvidas: Ouvida[] = [];
    const r = await this.emUmaJanela(() => { ouvidas.length = 0; return this.abrir(caminho); }, { escutar: soMedir ? 'medir' : 'ouvir', ...(de ? { inicio: de } : {}), ...(ate ? { fim: ate } : {}) }, sinal, andou, (_, v) => v.duracao > 0, ouvidas);
    return r && { dura: r.visto.duracao, largura: r.visto.largura, altura: r.visto.altura, palavras: ouvidas.map(([t, a, b]) => [t, a + de, b + de]), semSom: r.visto.semSom !== '' };
  }
  /** Um pedaço de um vídeo do disco vira outro vídeo, em pé, com a legenda e o título. O original só é lido. */
  async recortar(caminho: string, recortar: Recorte, sinal: AbortSignal, andou: (feito: number) => void): Promise<{ pronta: Buffer; mini: string } | null> {
    const r = await this.emUmaJanela(() => this.abrir(caminho), { recortar }, sinal, andou, EH_MP4);
    return r && { pronta: r.pronta!, mini: r.visto.imagens[0]!.dados };
  }
  /** Um vídeo ou som do disco em outro formato ou tamanho, do tamanho que for: entra e sai em pedaços. Com mais de um caminho, eles viram um só. O original só é lido. Nulo quando não há janela aberta. */
  async converter(caminhos: readonly string[], converter: Conversao, destino: Destino, sinal: AbortSignal, andou: (feito: number) => void): Promise<Visto | null> {
    const deNovo = async (): Promise<Aberto> => { await destino.arquivo.truncate(0); destino.ate = 0; delete destino.inteiro; const abertos: Aberto[] = []; try { for (const c of caminhos) abertos.push(await this.abrir(c)); } catch (e) { await Promise.all(abertos.map((a) => a.arquivo.close().catch(() => undefined))); throw e; } const [um, ...mais] = abertos; return { ...um!, ...(mais.length ? { mais } : {}) }; };
    return (await this.emUmaJanela(deNovo, { converter }, sinal, andou, () => destino.inteiro !== undefined, undefined, destino))?.visto ?? null;
  }
  private async filme(cru: Buffer, tipo: string, como: { emMp4: true } | { filmar: true }, sinal: AbortSignal, andou?: (feito: number) => void): Promise<{ pronta: Buffer; mini: string } | null> {
    const r = await this.emUmaJanela(daqui(cru, tipo), como, sinal, andou, EH_MP4);
    return r && { pronta: r.pronta!, mini: r.visto.imagens[0]!.dados };
  }
  /** `abrir` roda de novo a cada janela: a que não conseguiu fecha o arquivo. */
  private async emUmaJanela(abrir: () => Promise<Aberto>, como: Omit<Abertura, 'especie'>, sinal: AbortSignal, andou: ((feito: number) => void) | undefined, inteiro: (pronta: Buffer | undefined, visto: Visto) => boolean, ouvidas?: Ouvida[], destino?: Destino): Promise<{ pronta: Buffer | undefined; visto: Visto } | null> {
    if (!this.o.temTela()) return null;
    // Uma janela pode não ter o codificador, ou estar travada: a próxima tenta.
    const foram = new Set<object>();
    for (let erro: unknown; ;) {
      const antes = foram.size;
      try {
        const { pronta, visto } = await this.pelaPagina(await abrir(), { especie: 'video', ...como }, sinal, foram, andou, ouvidas, destino);
        if (!inteiro(pronta, visto)) throw new ErroFerramenta(`O ${'misturar' in como ? 'som' : 'converter' in como ? 'arquivo novo' : 'vídeo'} não chegou inteiro. Tente de novo.`);
        return { pronta, visto };
      } catch (e) {
        if (sinal.aborted || foram.size === antes) throw erro ?? e;
        erro = e;
      }
    }
  }

  private async fonte(de: string | Buffer): Promise<Aberto> {
    return typeof de === 'string' ? this.abrir(de) : { arquivo: daMemoria(de), tamanho: de.length, tipo: 'image/jpeg' };
  }

  private async abrir(caminho: string): Promise<Aberto> {
    const arquivo = await open(caminho, 'r').catch(() => { throw new ErroFerramenta('Não consegui abrir esse arquivo.'); });
    const s = await arquivo.stat().catch(() => null);
    if (!s?.isFile() || !s.size) { await arquivo.close().catch(() => undefined); throw new ErroFerramenta('Esse arquivo está vazio.'); }
    return { arquivo, tamanho: s.size, tipo: TIPOS[extname(caminho).toLowerCase()] ?? 'application/octet-stream' };
  }

  private async pelaPagina(f: Aberto, pedido: Abertura, sinal: AbortSignal, foram?: Set<object>, andou?: (feito: number) => void, ouvidas?: Ouvida[], destino?: Destino): Promise<{ visto: Visto; pronta?: Buffer }> {
    const id = randomBytes(24).toString('base64url');
    let relogio: NodeJS.Timeout | undefined;
    let bilhete: Bilhete | undefined;
    try {
      sinal.throwIfAborted();
      const visto = await new Promise<Visto>((ok, falha) => {
        // O PC pode dormir com as páginas abertas. Quando ele acorda, este relógio venceu antes de a janela dar sinal: ela ganha mais uma chance.
        const contar = (chance: boolean): void => { clearTimeout(relogio); relogio = setTimeout(() => (chance ? contar(false) : falha(new ErroFerramenta('A janela parou de responder enquanto abria o arquivo.'))), this.silencioMs); }, vivo = () => contar(pedido.arrumar !== undefined);
        sinal.addEventListener('abort', () => falha(new ErroFerramenta('Cancelado.')), { once: true });
        this.bilhetes.set(id, bilhete = { ...f, ...(pedido.editar || pedido.emMp4 || pedido.filmar || pedido.misturar || pedido.recortar || pedido.texto ? { devolve: true as const } : {}), ...(pedido.arrumar !== undefined ? { arruma: true as const } : {}), ok, falha, vivo, ...(andou ? { andou } : {}), ...(ouvidas ? { ouvidas } : {}), ...(destino ? { destino } : {}) });
        vivo();
        const pediu = this.o.pedirATela({ tipo: 'abrir_midia', id, bytes: f.tamanho, ...pedido, ...(f.mais ? { mais: f.mais.map((x) => x.tamanho) } : {}) }, foram);
        if (!pediu) falha(new ErroFerramenta(pedido.editar ? 'Preciso da janela aberta para editar imagens.' : 'Preciso da janela aberta para ver esse arquivo.'));
      });
      return { visto, ...(bilhete?.pronta ? { pronta: bilhete.pronta } : {}) };
    } catch (e) {
      if (sinal.aborted) throw new ErroFerramenta('Cancelado.');
      throw e;
    } finally {
      clearTimeout(relogio);
      // Parou no meio, ou a janela fechou: a escuta não fica presa a ele.
      if (this.escuta?.id === id) this.pararDeOuvir(this.escuta);
      if (this.bilhetes.delete(id)) this.o.pedirATela({ tipo: 'soltar_midia', id });
      await Promise.all([f, ...f.mais ?? []].map((x) => x.arquivo.close().catch(() => undefined)));
    }
  }

  /** Só recebe arquivo quem pediu um de volta. */
  esperaPronta(id: string): boolean { return this.bilhetes.get(id)?.devolve === true; }
  /** Um vídeo inteiro é bem maior do que uma imagem. */
  eFilme(id: string): boolean { return this.bilhetes.get(id)?.andou !== undefined; }
  receberPronta(id: string, pronta: Buffer): boolean {
    const b = this.bilhetes.get(id);
    if (!b?.devolve) return false;
    b.vivo();
    b.pronta = pronta;
    return true;
  }

  /** Um pedaço do arquivo novo, no lugar dele. Falso quando ninguém mais espera. */
  async guardarPedaco(id: string, onde: number, dados: Buffer): Promise<boolean> {
    const b = this.bilhetes.get(id), d = b?.destino;
    if (!b || !d || d.inteiro !== undefined || !Number.isSafeInteger(onde) || onde < 0) return false;
    b.vivo();
    if (onde + dados.length > d.teto) throw new ErroFerramenta('O arquivo novo passou do tamanho esperado.');
    for (let foi = 0; foi < dados.length;) foi += (await d.arquivo.write(dados, foi, dados.length - foi, onde + foi).catch((e: unknown) => { throw (e as NodeJS.ErrnoException).code === 'ENOSPC' ? new ErroFerramenta('O disco está cheio.') : e; })).bytesWritten;
    d.ate = Math.max(d.ate ?? 0, onde + dados.length);
    b.vivo();
    return true;
  }
  /** A página mandou tudo. O tamanho que ela diz tem que bater com o que chegou. */
  fecharPedacos(id: string, tamanho: number): boolean {
    const d = this.bilhetes.get(id)?.destino;
    if (!d || !tamanho || d.ate !== tamanho) return false;
    d.inteiro = tamanho;
    return true;
  }

  /** A página ainda está montando o vídeo, e conta quanto já fez, de 0 a 1. */
  andou(id: string, feito: number): boolean {
    const b = this.bilhetes.get(id);
    if (!b) return false;
    b.vivo();
    if (feito >= 0 && feito <= 1) b.andou?.(feito);
    return true;
  }

  /** Entrega o arquivo do bilhete, inteiro ou em pedaços: sem os pedaços, o vídeo não pula para o meio. */
  servir(id: string, req: IncomingMessage, res: ServerResponse, cab: Record<string, string>, qual = 0): boolean {
    const dono = this.bilhetes.get(id), a = qual ? dono?.mais?.[qual - 1] : dono;
    if (!dono || !a) return false;
    const b = { ...a, vivo: () => dono.vivo() };
    b.vivo();
    const m = pedaco(req.headers.range, b.tamanho);
    if (m === 'fora') { res.writeHead(416, { ...cab, 'content-range': `bytes */${b.tamanho}` }).end(); return true; }
    const { de, ate } = m ?? { de: 0, ate: b.tamanho - 1 };
    res.writeHead(m ? 206 : 200, { ...cab, 'content-type': b.tipo, 'accept-ranges': 'bytes', 'content-length': ate - de + 1, 'cache-control': 'no-store', ...(m ? { 'content-range': `bytes ${de}-${ate}/${b.tamanho}` } : {}) });
    if (req.method === 'HEAD') { res.end(); return true; }
    void this.mandar(b, res, de, ate).catch(() => res.destroy());
    return true;
  }

  /** Lê aos poucos com o mesmo arquivo aberto. Um fluxo pronto do Node fecharia o arquivo quando o vídeo pulasse para outro ponto. */
  private async mandar(b: Pick<Bilhete, 'arquivo' | 'vivo'>, res: ServerResponse, de: number, ate: number): Promise<void> {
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
      this.bilhetes.get(id)?.ouvidas?.push(...r.flatMap((f) => f.palavras ?? []));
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
