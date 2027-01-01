import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, opendir, rename, rm, stat, statfs } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename, join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createDeflateRaw, crc32 } from 'node:zlib';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { existe, nomeLivre } from './ferramentas/mexer';
import type { Acesso, Lugares } from './lugares';
import { guardaSegredo } from './segredo';

const VALE = 15 * 60_000;
const MAX_BILHETES = 60;
const MAX_ARQUIVOS = 20_000;
/** O zip comum conta em 32 bits, e com folga nunca chega perto. */
const MAX_PASTA = 2 * 1024 ** 3;
export const MAX_RECEBIDO = 500 * 1024 ** 2;
const SOBRA_NO_DISCO = 300 * 1024 ** 2;
/** O que se baixa de novo com um comando, ou guarda a chave de alguém. */
const FORA = new Set(['node_modules', '.git', '.venv', '__pycache__']);

interface NoZip { caminho: string; nome: string; modo: number; mudado: Date }
interface Bilhete { caminho: string; nome: string; tamanho: number; ate: number; /** Só nas pastas. */ dentro?: NoZip[] }

/** Leva e traz arquivos entre o servidor e o aparelho da pessoa. No PC dela ninguém precisa disto. */
export class Entregas {
  private readonly bilhetes = new Map<string, Bilhete>();

  constructor(private readonly o: { lugares: Lugares; acesso: () => Acesso; /** Onde cai o que ela manda. */ recebidos: string; agora?: () => number }) {}
  private agora = (): number => (this.o.agora ?? Date.now)();

  /** Confere de novo a cada clique: a pasta pode ter saído da lista desde que o botão apareceu. */
  async preparar(pedido: string): Promise<{ id: string; nome: string; tamanho: number }> {
    const { caminho, existe: la } = await this.o.lugares.conferir(pedido, this.o.acesso());
    if (!la) throw new ErroFerramenta('Esse arquivo não está mais aqui. Ele pode ter mudado de nome ou de lugar.');
    if (guardaSegredo(caminho)) throw new ErroFerramenta('Esse arquivo parece guardar senha ou chave, então eu não entrego por aqui.');
    const s = await stat(caminho);
    if (!s.isDirectory() && !s.isFile()) throw new ErroFerramenta('Isso não é um arquivo que dê para baixar.');
    const dentro = s.isDirectory() ? await this.listar(caminho) : undefined;
    const id = randomBytes(24).toString('base64url');
    for (const [k, b] of this.bilhetes) if (b.ate < this.agora()) this.bilhetes.delete(k);
    for (const k of [...this.bilhetes.keys()].slice(0, Math.max(0, this.bilhetes.size - MAX_BILHETES + 1))) this.bilhetes.delete(k);
    const b: Bilhete = { caminho, nome: basename(caminho) + (dentro ? '.zip' : ''), tamanho: dentro ? -1 : s.size, ate: this.agora() + VALE, ...(dentro ? { dentro } : {}) };
    this.bilhetes.set(id, b);
    return { id, nome: b.nome, tamanho: b.tamanho };
  }

  private async listar(raiz: string): Promise<NoZip[]> {
    const fila = [raiz], achados: NoZip[] = [];
    let total = 0;
    for (let p = fila.pop(); p !== undefined; p = fila.pop()) {
      for await (const e of await opendir(p)) {
        const c = join(p, e.name);
        // Um atalho pode apontar para fora da pasta, então ele não vai.
        if (FORA.has(e.name) || this.o.lugares.fechado(c)) continue;
        if (e.isDirectory()) { fila.push(c); continue; }
        if (!e.isFile() || guardaSegredo(c)) continue;
        const s = await stat(c);
        total += s.size;
        achados.push({ caminho: c, nome: `${basename(raiz)}/${relative(raiz, c).split(sep).join('/')}`, modo: s.mode, mudado: s.mtime });
        if (achados.length > MAX_ARQUIVOS || total > MAX_PASTA) throw new ErroFerramenta('Essa pasta é grande demais para baixar de uma vez. Escolha uma pasta de dentro dela.');
      }
    }
    if (!achados.length) throw new ErroFerramenta('Essa pasta está vazia.');
    return achados.sort((a, b) => (a.nome < b.nome ? -1 : 1));
  }

  async servir(id: string, req: IncomingMessage, res: ServerResponse, cab: Record<string, string>): Promise<boolean> {
    const b = this.bilhetes.get(id);
    if (!b || b.ate < this.agora()) return false;
    const simples = b.nome.replace(/[^\w.() -]/g, '_');
    const fixos = {
      ...cab, 'content-type': 'application/octet-stream', 'cache-control': 'no-store',
      'content-disposition': `attachment; filename="${simples}"; filename*=UTF-8''${encodeURIComponent(b.nome).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
    };
    if (b.dentro) {
      res.writeHead(200, { ...fixos, 'content-type': 'application/zip' });
      if (req.method === 'HEAD') res.end(); else await pipeline(Readable.from(zipar(b.dentro)), res);
      return true;
    }
    const s = await stat(b.caminho).catch(() => null);
    if (!s?.isFile()) return false;
    const m = /^bytes=(\d{1,15})-(\d{0,15})$/.exec(req.headers.range ?? '');
    const de = m ? Number(m[1]) : 0, ate = m?.[2] ? Math.min(Number(m[2]), s.size - 1) : s.size - 1;
    if (m && de > ate) { res.writeHead(416, { ...fixos, 'content-range': `bytes */${s.size}` }).end(); return true; }
    res.writeHead(m ? 206 : 200, { ...fixos, 'accept-ranges': 'bytes', 'content-length': Math.max(0, ate - de + 1), ...(m ? { 'content-range': `bytes ${de}-${ate}/${s.size}` } : {}) });
    if (req.method === 'HEAD' || !s.size) res.end(); else await pipeline(createReadStream(b.caminho, { start: de, end: ate }), res);
    return true;
  }

  /** O arquivo que a pessoa mandou. Ele só ganha o nome depois de chegar inteiro. */
  async receber(pedido: string, req: IncomingMessage): Promise<{ caminho: string; nome: string; tamanho: number }> {
    const nome = nomeLimpo(pedido), espera = Number(req.headers['content-length'] ?? 0);
    const grande = new ErroFerramenta(`Esse arquivo é grande demais. O limite é ${MAX_RECEBIDO / 1024 ** 2} MB.`);
    if (espera > MAX_RECEBIDO) throw grande;
    await mkdir(this.o.recebidos, { recursive: true });
    const disco = await statfs(this.o.recebidos);
    const cabe = disco.bavail * disco.bsize - SOBRA_NO_DISCO;
    if (espera > cabe) throw new ErroFerramenta('O disco do servidor está quase cheio, então este arquivo não coube.');
    const parte = join(this.o.recebidos, `.chegando-${randomBytes(6).toString('hex')}`);
    let tamanho = 0;
    try {
      await pipeline(req, async function* (s: AsyncIterable<Buffer>) {
        for await (const p of s) { tamanho += p.length; if (tamanho > Math.min(MAX_RECEBIDO, cabe)) throw grande; yield p; }
      }, createWriteStream(parte, { flags: 'wx' }));
      if (req.headers['content-length'] !== undefined && tamanho !== espera) throw new ErroFerramenta('O arquivo chegou pela metade. Mande de novo.');
      const caminho = await nomeLivre(join(this.o.recebidos, nome));
      await rename(parte, caminho);
      return { caminho, nome: basename(caminho), tamanho };
    } catch (e) {
      if (await existe(parte)) await rm(parte, { force: true });
      throw e;
    }
  }
}

/** O nome vem de fora: sem pasta, sem ponto escondido e sem letra que algum sistema recusa. */
export function nomeLimpo(pedido: string): string {
  const n = (pedido.split(/[\\/]/).at(-1) ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069<>:"|?*]/g, '').replace(/^[.\s]+|[.\s]+$/g, '');
  const fim = /\.[^.]{1,12}$/.exec(n)?.[0] ?? '';
  return n ? n.slice(0, n.length - fim.length).slice(0, 120) + fim : 'arquivo';
}

/** Um zip feito enquanto é enviado: uma pasta grande não passa pela memória. */
async function* zipar(arquivos: readonly NoZip[]): AsyncGenerator<Buffer> {
  const indice: Buffer[] = [];
  let onde = 0;
  for (const a of arquivos) {
    const nome = Buffer.from(a.nome, 'utf8'), d = a.mudado, aqui = onde;
    const comum = Buffer.alloc(26);
    comum.writeUInt16LE(20, 0);
    comum.writeUInt16LE(0x0808, 2); // Nome em UTF-8, e os tamanhos vêm depois do conteúdo.
    comum.writeUInt16LE(8, 4);
    comum.writeUInt16LE((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), 6);
    comum.writeUInt16LE((Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(), 8);
    comum.writeUInt16LE(nome.length, 22);
    const inicio = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), comum, nome]);
    onde += inicio.length;
    yield inicio;
    let soma = 0, tamanho = 0, menor = 0;
    const aperta = createDeflateRaw();
    const ler = pipeline(createReadStream(a.caminho), async function* (s: AsyncIterable<Buffer>) { for await (const p of s) { soma = crc32(p, soma); tamanho += p.length; yield p; } }, aperta);
    ler.catch(() => { /* quem lê `aperta` recebe o mesmo erro */ });
    for await (const p of aperta as AsyncIterable<Buffer>) { menor += p.length; yield p; }
    await ler;
    const conta = Buffer.alloc(16);
    conta.writeUInt32LE(0x08074b50, 0); conta.writeUInt32LE(soma, 4); conta.writeUInt32LE(menor, 8); conta.writeUInt32LE(tamanho, 12);
    onde += menor + conta.length;
    yield conta;
    conta.copy(comum, 10, 4);
    const ficha = Buffer.from([0x50, 0x4b, 1, 2, 20, 3]); // Feito no Unix: as permissões vão junto.
    const fim = Buffer.alloc(14);
    fim.writeUInt32LE((a.modo & 0xffff) * 0x10000, 6); fim.writeUInt32LE(aqui, 10);
    indice.push(Buffer.concat([ficha, comum, fim, nome]));
  }
  const tudo = Buffer.concat(indice), fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(arquivos.length, 8); fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(tudo.length, 12); fim.writeUInt32LE(onde, 16);
  yield Buffer.concat([tudo, fim]);
}
