import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { crc32 } from 'node:zlib';
import { lerManifesto, type Extensao, type LugaresDaExtensao, type Sistema } from '../nucleo/conectores/extensao';
import { ErroDeLigacao } from '../nucleo/conectores/ligacao';
import { abrirPeca, pecas, type Peca } from '../nucleo/documentos/zip';
import { descomprimir } from './documentos';

const SISTEMA: Sistema = process.platform === 'win32' || process.platform === 'darwin' ? process.platform : 'linux';
export const MAX_EXTENSAO = 200 * 1024 * 1024;
const MAX_ABERTA = 800 * 1024 * 1024;
const MAX_ARQUIVOS = 60_000;
const MAX_MANIFESTO = 1024 * 1024;
/** Escolheu o arquivo e saiu da tela: ele não fica na memória. */
const ESPERA_MS = 15 * 60_000;
const DE_UMA_VEZ = 16;
export const NOME_DE_PASTA = /^[a-z0-9][a-z0-9_-]{0,60}$/;

const LINK = 0o120000;
const TIPO = 0o170000;
/** O que o Windows não aceita em um nome, ou leva para outro lugar. */
const RUIM_NO_WINDOWS = /[<>:"|?*]|[. ](?:\/|$)|(?:^|\/)(?:con|prn|aux|nul|com\d|lpt\d)(?:\.[^/]*)?(?:\/|$)/i;

/** Onde cada arquivo do zip vai ficar. Nenhum sai da pasta da extensão. */
export function lugarNaPasta(nome: string, pasta: string, windows = SISTEMA === 'win32'): string {
  const n = nome.replaceAll('\\', '/');
  const alvo = resolve(pasta, n);
  if (!n || n.startsWith('/') || /[\u0000-\u001f]/.test(n) || n.split('/').includes('..') || (windows && RUIM_NO_WINDOWS.test(n)) || !alvo.startsWith(resolve(pasta) + sep)) throw new ErroDeLigacao('Esta extensão tem um arquivo com um nome que não é seguro. Não instalei.');
  return alvo;
}

interface Nova { id: string; extensao: Extensao; pecas: Peca[]; quando: NodeJS.Timeout }

/** Guarda as extensões na pasta de dados. A IA não alcança essa pasta, então não muda o que a pessoa aceitou. */
export class Extensoes {
  private readonly pasta: string;
  private readonly lidas = new Map<string, Extensao | null>();
  private nova: Nova | null = null;

  constructor(dados: string) { this.pasta = join(dados, 'extensoes'); }

  /** Só lê. Nada vai para o disco nem roda antes do segundo clique. */
  abrir(zip: Uint8Array): { id: string; extensao: Extensao } {
    this.desistir();
    const dentro = pecas(zip, MAX_ARQUIVOS);
    const m = dentro.find((p) => p.nome === 'manifest.json');
    if (!m) throw new ErroDeLigacao('Este arquivo não é uma extensão. Elas terminam em .mcpb ou .dxt.');
    const cru = abrirPeca(m, descomprimir, MAX_MANIFESTO);
    const extensao = lerManifesto(new TextDecoder().decode(cru), SISTEMA);
    if (dentro.reduce((s, p) => s + p.tamanho, 0) > MAX_ABERTA) throw new ErroDeLigacao('Esta extensão é grande demais.');
    const id = randomUUID();
    const quando = setTimeout(() => this.desistir(), ESPERA_MS);
    quando.unref();
    this.nova = { id, extensao, pecas: dentro, quando };
    return { id, extensao };
  }
  desistir(): void {
    if (this.nova) clearTimeout(this.nova.quando);
    this.nova = null;
  }
  esperando(id: string): Extensao {
    if (this.nova?.id !== id) throw new ErroDeLigacao('Escolha o arquivo da extensão de novo.');
    return this.nova.extensao;
  }

  /** Põe os arquivos em uma pasta nova. Devolve o nome dela. */
  async instalar(id: string, base: string): Promise<string> {
    this.esperando(id);
    const { pecas: dentro, extensao } = this.nova!;
    this.desistir();
    const nome = `${base}-${randomUUID().slice(0, 8)}`;
    const destino = this.caminho(nome);
    const arquivos = dentro.filter((p) => !/[\\/]$/.test(p.nome) && ((p.modo ?? 0) & TIPO) !== LINK).map((p) => ({ p, alvo: lugarNaPasta(p.nome, destino) }));
    try {
      const pastas = new Set(arquivos.map((a) => dirname(a.alvo)));
      for (const x of pastas) await mkdir(x, { recursive: true });
      let resta = MAX_ABERTA;
      const gravar = async ({ p, alvo }: (typeof arquivos)[number]) => {
        const dados = abrirPeca(p, descomprimir, Math.min(resta, p.tamanho + 1));
        resta -= dados.length;
        if (dados.length !== p.tamanho || crc32(dados) !== p.crc) throw new ErroDeLigacao('O arquivo desta extensão está estragado. Baixe de novo.');
        await writeFile(alvo, dados);
        // Quem é programa precisa poder abrir. No Windows isso não existe.
        if (SISTEMA !== 'win32' && (extensao.tipo === 'binary' || (p.modo ?? 0) & 0o111)) await chmod(alvo, 0o755);
      };
      let i = 0;
      const fins = await Promise.allSettled(Array.from({ length: DE_UMA_VEZ }, async () => {
        // Um que falha faz os outros pararem, para nada ser gravado depois que a pasta sai.
        try { while (i < arquivos.length) await gravar(arquivos[i++]!); } catch (e) { i = arquivos.length; throw e; }
      }));
      for (const f of fins) if (f.status === 'rejected') throw f.reason;
    } catch (e) {
      await this.apagar(nome);
      if (e instanceof ErroDeLigacao) throw e;
      const codigo = (e as NodeJS.ErrnoException).code;
      throw new ErroDeLigacao(codigo === 'ENOSPC' ? 'Não tem espaço no disco para esta extensão.' : 'Não consegui gravar os arquivos desta extensão.');
    }
    this.lidas.set(nome, extensao);
    return nome;
  }

  caminho(nome: string): string { return join(this.pasta, nome); }
  /** Nulo quando a pasta sumiu, ou quando os dados vieram de outro computador. */
  ler(nome: string): Extensao | null {
    if (!NOME_DE_PASTA.test(nome)) return null;
    const tem = this.lidas.get(nome);
    if (tem !== undefined) return tem;
    let e: Extensao | null = null;
    try { e = lerManifesto(readFileSync(join(this.caminho(nome), 'manifest.json'), 'utf8'), SISTEMA); } catch { /* fica nulo */ }
    this.lidas.set(nome, e);
    return e;
  }
  /** Um programa que acabou de fechar ainda segura os arquivos por um instante no Windows. */
  async apagar(nome: string): Promise<void> {
    if (!NOME_DE_PASTA.test(nome)) return;
    this.lidas.delete(nome);
    await rm(this.caminho(nome), { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }).catch(() => undefined);
  }
  /** O que ficou de uma instalação que não terminou, ou que o Windows não deixou apagar na hora. */
  limpar(emUso: readonly string[]): void {
    if (!existsSync(this.pasta)) return;
    try { for (const n of readdirSync(this.pasta)) if (NOME_DE_PASTA.test(n) && !emUso.includes(n)) void this.apagar(n); } catch { /* fica para a próxima */ }
  }

  lugares(nome: string, deCostume: Partial<Omit<LugaresDaExtensao, 'pasta' | 'casa' | 'separador'>>): LugaresDaExtensao {
    const casa = homedir();
    return { pasta: this.caminho(nome), casa, separador: sep, desktop: deCostume.desktop ?? join(casa, 'Desktop'), documentos: deCostume.documentos ?? join(casa, 'Documents'), downloads: deCostume.downloads ?? join(casa, 'Downloads') };
  }
}
