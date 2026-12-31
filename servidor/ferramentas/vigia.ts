import { opendir, readdir, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { escolherJanelas, nomeDaJanela, type Janela } from '../../nucleo/ferramentas/janelas';
import { ErroFerramenta } from '../../nucleo/ferramentas/registro';
import type { Olheiro, TipoVigia, Vigiado } from '../../nucleo/ferramentas/vigia';
import { normalizar } from '../../nucleo/texto';
import type { Acesso, Lugares } from '../lugares';
import { powershell, rodar } from '../processos';

export interface Processo { pid: number; processo: string; nome: string }

/** Nomes que os navegadores dão ao arquivo enquanto baixam. */
export const BAIXANDO = /\.(?:crdownload|part|partial|opdownload|download)$/i;
const SAIDA = new Set('.mp4 .mov .mkv .avi .webm .mxf .m4v .mpg .gif .wav .mp3 .m4a .flac .aac .zip .7z .rar .iso'.split(' '));
const DOIS_DIAS = 48 * 3_600_000;
/** Editores escrevem aos trancos: só vale como fim depois deste tempo parado, ou de três vezes a maior pausa vista. */
const PARADO_MS = 60_000;
const PARADO_MAX_MS = 600_000;

export async function processosDoPc(sistema: NodeJS.Platform = process.platform): Promise<Processo[]> {
  if (sistema === 'win32') {
    const l = JSON.parse(await powershell('ConvertTo-Json -Compress -InputObject @(Get-Process|%{[pscustomobject]@{pid=$_.Id;processo=$_.ProcessName;nome=[string]$_.Description}})')) as Processo[];
    return l.filter((p) => p.pid > 4);
  }
  return (await rodar('ps', ['-A', '-o', 'pid=,comm='])).split('\n').flatMap((l) => {
    const m = /^\s*(\d+)\s+(.+?)\s*$/.exec(l);
    return m ? [{ pid: Number(m[1]), processo: basename(m[2]!), nome: '' }] : [];
  });
}

/** Só pergunta ao sistema se o processo existe. Não manda sinal nenhum. */
export function estaVivo(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

const espera = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
const limpar = (n: string) => n.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g, ' ').trim().slice(0, 80);

/** Tamanho de um arquivo, ou de tudo que está logo dentro de uma pasta, como em um render por imagens. Nulo se sumiu. */
async function medida(caminho: string): Promise<string | null> {
  try {
    const s = await stat(caminho);
    if (!s.isDirectory()) return String(s.size);
    const nomes = await readdir(caminho);
    let total = 0;
    for (const n of nomes.slice(0, 20_000)) total += (await stat(join(caminho, n)).catch(() => null))?.size ?? 0;
    return `${nomes.length}|${total}`;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

export class OlheiroDoPc implements Olheiro {
  constructor(private readonly o: {
    lugares: Lugares; acesso: () => Acesso; processos?: () => Promise<Processo[]>; vivo?: (pid: number) => boolean; amostraMs?: number;
  }) {}

  achar(tipo: TipoVigia, alvo: string): Promise<Vigiado> {
    return tipo === 'programa' ? this.programa(alvo) : tipo === 'download' ? this.download() : this.arquivo(alvo);
  }

  private async programa(alvo: string): Promise<Vigiado> {
    const lista = await (this.o.processos ?? processosDoPc)();
    const como = lista.map((p): Janela => ({ id: String(p.pid), pid: p.pid, processo: p.processo, nome: p.nome, titulo: '', minimizada: false, protegida: false, ocupada: false }));
    const achados = escolherJanelas(como, alvo);
    const vivo = this.o.vivo ?? estaVivo;
    const nome = nomeDaJanela(achados[0]!);
    let pids = achados.map((j) => j.pid);
    return { nome, olhar: async () => { pids = pids.filter(vivo); return pids.length ? null : { texto: `${nome} fechou.`, certo: true }; } };
  }

  private async download(): Promise<Vigiado> {
    const { caminho: pasta } = await this.o.lugares.conferir('Downloads', this.o.acesso());
    const parciais = async () => (await readdir(pasta)).filter((n) => BAIXANDO.test(n));
    const nomes = await parciais();
    if (!nomes.length) throw new ErroFerramenta('Não vi nenhum download em andamento na pasta Downloads.');
    // O navegador só troca o nome no fim: o número do arquivo no disco continua o mesmo.
    const numeros = new Map<string, bigint>();
    for (const n of nomes) { const s = await stat(join(pasta, n), { bigint: true }).catch(() => null); if (s) numeros.set(n, s.ino); }
    const quantos = nomes.length === 1 ? 'o download' : `os ${nomes.length} downloads`;
    return {
      nome: quantos,
      olhar: async () => {
        const agora = new Set(await parciais());
        if (nomes.some((n) => agora.has(n))) return null;
        const quer = new Set([...numeros.values()].filter((x) => x > 0n));
        const prontos: string[] = [];
        for (const n of await readdir(pasta)) {
          if (prontos.length === quer.size) break;
          const s = await stat(join(pasta, n), { bigint: true }).catch(() => null);
          if (s?.isFile() && quer.has(s.ino)) prontos.push(limpar(n));
        }
        if (prontos.length === nomes.length) return { texto: nomes.length === 1 ? `Terminou de baixar: ${prontos[0]!}.` : `Terminaram os ${nomes.length} downloads.`, certo: true };
        if (prontos.length) return { texto: `${prontos.length} de ${nomes.length} downloads terminaram. O resto foi cancelado ou foi para outra pasta.`, certo: false };
        return { texto: `${quantos[0]!.toUpperCase()}${quantos.slice(1)} saiu da pasta Downloads: foi cancelado ou foi para outro lugar.`.replace(/^(Os .*) saiu (.*) foi cancelado ou foi /, '$1 saíram $2 foram cancelados ou foram '), certo: false };
      },
    };
  }

  private async arquivo(alvo: string): Promise<Vigiado> {
    const { lugares } = this.o;
    const acesso = this.o.acesso();
    await lugares.preparar();
    let raizes = lugares.raizes(acesso);
    let filtro = '';
    if (alvo) {
      const r = await lugares.conferir(alvo, acesso).catch((e: unknown) => { if (/[\\/]/.test(alvo)) throw e; return null; });
      if (r?.existe) {
        if (!(await stat(r.caminho)).isDirectory()) return this.escrita(r.caminho, false);
        raizes = [r.caminho];
        const antes = await medida(r.caminho);
        const [um, ...outros] = await this.crescendo(raizes);
        if (um && !outros.length) return this.escrita(um, true);
        if (await medida(r.caminho) !== antes) return this.escrita(r.caminho, false);
        throw new ErroFerramenta('Nada está sendo gravado nessa pasta agora.');
      }
      if (/[\\/]/.test(alvo)) throw new ErroFerramenta('Não achei esse arquivo.');
      filtro = normalizar(alvo);
    }
    if (!raizes.length) throw new ErroFerramenta('Nenhuma pasta foi liberada ainda. Escolha as pastas nas configurações, em Arquivos e agentes.');
    const achados = (await this.crescendo(raizes)).filter((c) => normalizar(basename(c)).includes(filtro));
    if (!achados.length) throw new ErroFerramenta('Não vi nenhum arquivo sendo gravado agora nas pastas que eu acesso. Me diga em qual pasta ele está saindo.');
    // Quem grava a tela enquanto exporta tem dois arquivos crescendo: adivinhar avisaria do errado.
    if (achados.length > 1) throw new ErroFerramenta(`Tem ${achados.length} arquivos sendo gravados agora. Me diga o nome ou a pasta de um deles.`);
    return this.escrita(achados[0]!, true);
  }

  private async escrita(caminho: string, descoberto: boolean): Promise<Vigiado> {
    const nome = limpar(basename(caminho));
    let ultima = await medida(caminho);
    let parado = 0;
    let maiorPausa = 0;
    return {
      nome, descoberto,
      olhar: async (passou) => {
        const agora = await medida(caminho);
        if (agora === null) return { texto: `${nome} sumiu da pasta: o programa cancelou ou trocou o nome dele.`, certo: false };
        if (agora !== ultima) { maiorPausa = Math.max(maiorPausa, parado); ultima = agora; parado = 0; return null; }
        parado += passou;
        // Vazio, ele ainda nem começou.
        if (agora === '0' || agora.startsWith('0|') || parado < Math.min(PARADO_MAX_MS, Math.max(PARADO_MS, maiorPausa * 3))) return null;
        const minutos = Math.max(1, Math.round(parado / 60_000));
        return { texto: `${nome} parou de crescer faz ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}, então deve ter terminado.`, certo: true };
      },
    };
  }

  /** Arquivos de vídeo, áudio e pacotes que aumentaram entre duas olhadas. Só lê nomes e tamanhos. */
  private async crescendo(raizes: string[]): Promise<string[]> {
    const fim = Date.now() + 4000;
    const fila = raizes.map((pasta) => ({ pasta, fundo: 0 }));
    const vistas = new Set<string>();
    const antes = new Map<string, number>();
    while (fila.length && Date.now() < fim && antes.size < 500) {
      const { pasta, fundo } = fila.shift()!;
      if (vistas.has(pasta.toLowerCase()) || this.o.lugares.fechado(pasta)) continue;
      vistas.add(pasta.toLowerCase());
      try {
        for await (const e of await opendir(pasta)) {
          if (Date.now() > fim) break;
          if (e.name.startsWith('.') || e.name === 'node_modules' || e.isSymbolicLink()) continue;
          const c = join(pasta, e.name);
          if (e.isDirectory()) { if (fundo < 4) fila.push({ pasta: c, fundo: fundo + 1 }); continue; }
          if (!SAIDA.has(extname(e.name).toLowerCase())) continue;
          const s = await stat(c);
          if (Date.now() - Math.max(s.birthtimeMs, s.mtimeMs) < DOIS_DIAS) antes.set(c, s.size);
        }
      } catch { /* sem permissão ou sumiu no meio */ }
    }
    if (!antes.size) return [];
    await espera(this.o.amostraMs ?? 3000);
    const cresceu: string[] = [];
    for (const [c, t] of antes) if (((await stat(c).catch(() => null))?.size ?? t) > t) cresceu.push(c);
    return cresceu;
  }
}
