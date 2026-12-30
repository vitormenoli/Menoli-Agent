import { existsSync, renameSync, rmSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { acharReuniao, lerNomeDeReuniao, ordemFalada, PASTA_DAS_REUNIOES, Reuniao, type ArquivoDeReuniao, type Canal } from '../nucleo/reuniao';
import type { Config } from '../nucleo/tipos';
import { gravarCifrado, lerCifrado } from './cofre';
import type { Lugares } from './lugares';
import { ErroVoz } from './voz/local';

const SALVA_A_CADA = 30_000;
const TAXA = 16_000;
/** Um segundo de som por vez, em 16 bits. */
const PEDACO = TAXA * 2;
/** Dez minutos na fila: este PC não está dando conta de escrever. */
const MAX_FILA = 600;
/** Quanto espera a última frase ficar escrita. */
const MAX_FIM = 90_000;

interface Transcricao { ouvir(pcm: ArrayBuffer, fim: boolean): Promise<Array<{ de: number; texto: string }>>; fechar(): void }

/** Um lado da conversa. O som entra, vira texto e some: nada dele vai para o disco. */
class Ouvido {
  private juntos: Buffer[] = [];
  private tamanho = 0;
  private amostras = 0;
  private fila = 0;
  /** Onde cada trecho contínuo do som cai no tempo da reunião. Mudo e pausa abrem buracos. */
  private marcos: Array<{ seg: number; ms: number }> = [];
  private ultimo: Promise<void> = Promise.resolve();

  constructor(private readonly t: Transcricao, private readonly agora: () => number, private readonly escreveu: (em: number, texto: string) => void, private readonly atrasou: () => void, private readonly caiu: () => void) {}

  som(b: Buffer): void {
    const seg = this.amostras / TAXA;
    const ms = this.agora() - (b.length / 2 / TAXA) * 1000;
    const m = this.marcos.at(-1);
    if (!m || Math.abs(m.ms + (seg - m.seg) * 1000 - ms) > 1500) this.marcos.push({ seg, ms: Math.max(0, ms) });
    this.amostras += b.length / 2;
    this.juntos.push(b);
    this.tamanho += b.length;
    if (this.tamanho >= PEDACO) this.mandar(false);
  }

  private mandar(fim: boolean): void {
    if (!fim && this.fila >= MAX_FILA) { this.juntos = []; this.tamanho = 0; return this.atrasou(); }
    const junto = new Uint8Array(Buffer.concat(this.juntos)).buffer;
    this.juntos = [];
    this.tamanho = 0;
    this.fila++;
    this.ultimo = this.t.ouvir(junto, fim).then(
      (falas) => { for (const f of falas) this.escreveu(this.onde(f.de), f.texto); },
      () => this.caiu(),
    ).finally(() => { this.fila--; });
  }

  /** Na pausa, a frase que ficou pela metade já é escrita. */
  soltar(): void { this.mandar(true); }

  private onde(seg: number): number {
    const m = this.marcos.findLast((x) => x.seg <= seg + 0.05) ?? this.marcos[0];
    return m ? m.ms + (seg - m.seg) * 1000 : 0;
  }

  async terminar(): Promise<void> {
    this.mandar(true);
    let prazo: NodeJS.Timeout | undefined;
    await Promise.race([this.ultimo, new Promise<void>((ok) => { prazo = setTimeout(ok, MAX_FIM); })]);
    clearTimeout(prazo);
    this.t.fechar();
  }
  fechar(): void { this.t.fechar(); }
}

interface Fontes {
  arquivo: string;
  transcrever(): Transcricao;
  nome(): { nome: string; grafias: readonly string[] };
  mutado(): boolean;
  mudou(): void;
  /** Os avisos que esperaram a reunião acabar. */
  acabou(avisos: string[]): void;
  aviso(texto: string, tom: 'info' | 'erro'): void;
}

const SO_O_PC = 'O seu microfone está no mudo, então anoto só o som do PC.';

/** Liga o som ao caderno e guarda o texto cifrado aos poucos, para uma queda não levar tudo. */
export class ReuniaoDoPc {
  readonly reuniao = new Reuniao({ mudou: () => { this.mexeu = true; this.f.mudou(); } });
  private ouvidos: Partial<Record<Canal, Ouvido>> = {};
  private mexeu = false;
  private salvoEm = 0;
  private fila: Promise<void> = Promise.resolve();

  constructor(private readonly f: Fontes) {}

  /** Devolve à tela a reunião que ficou para trás quando o programa fechou. */
  async abrir(): Promise<void> {
    if (!existsSync(this.f.arquivo)) return;
    try { this.reuniao.abrir(await lerCifrado(this.f.arquivo)); } catch {
      console.warn('[reuniao] Não consegui abrir a reunião guardada. Deixei o arquivo de lado.');
      try { renameSync(this.f.arquivo, `${this.f.arquivo}.antigo`); } catch { /* continua no lugar */ }
    }
  }

  /** Só chega aqui pelo clique em Começar. */
  comecar(mic: boolean, pc: boolean): void {
    if (mic && !pc && this.f.mutado()) throw new ErroFerramenta('O microfone está no mudo e o som do PC está desligado, então não tenho o que anotar.');
    this.reuniao.comecar({ mic, pc });
    if (mic && this.f.mutado()) this.reuniao.avisar(SO_O_PC);
    this.salvoEm = Date.now();
  }

  /** Falso quando esse lado não foi ligado no cartão ou a reunião já acabou. */
  aceita(canal: Canal): boolean {
    const e = this.reuniao.estado();
    return (e.etapa === 'anotando' || e.etapa === 'pausada') && (canal === 'voce' ? e.mic : e.pc);
  }

  som(canal: Canal, b: Buffer): void {
    if (this.reuniao.onde !== 'anotando' || !this.aceita(canal) || (canal === 'voce' && this.f.mutado())) return;
    try {
      (this.ouvidos[canal] ??= new Ouvido(this.f.transcrever(), () => this.reuniao.tempoAgora, (em, texto) => {
        // A ordem dada a ele não é parte da conversa.
        const { nome, grafias } = this.f.nome();
        if (canal === 'outros' || !ordemFalada(texto, nome, grafias)) this.reuniao.ouviu(canal, em, texto);
      }, () => this.reuniao.avisar('Este PC não está conseguindo escrever tão rápido quanto a conversa, então um pedaço ficou de fora.'), () => {
        // Continuar abre uma escuta nova.
        delete this.ouvidos[canal];
        this.pausar('A escuta parou no meio. O que já foi escrito está guardado. Clique em Continuar para tentar de novo.');
      })).som(b);
    } catch (e) { this.pausar(e instanceof ErroVoz ? e.message : 'A escuta não conseguiu começar.'); }
  }

  mudo(sim: boolean): void {
    if (!this.reuniao.ligada) return;
    const e = this.reuniao.estado();
    if (sim && e.mic) this.reuniao.avisar(e.pc ? SO_O_PC : 'O seu microfone está no mudo, então não estou anotando nada.');
    else if (!sim && /microfone está no mudo/.test(e.aviso)) this.reuniao.avisar('');
  }

  pausar(aviso = ''): void {
    if (!this.reuniao.pausar(aviso)) return;
    for (const o of Object.values(this.ouvidos)) o.soltar();
    void this.guardar();
  }
  continuar(): void { if (this.reuniao.continuar()) this.mudo(this.f.mutado()); }

  async terminar(aviso = ''): Promise<void> {
    if (!this.reuniao.fechar(aviso)) return;
    const ouvidos = Object.values(this.ouvidos);
    this.ouvidos = {};
    await Promise.all(ouvidos.map((o) => o.terminar()));
    const tem = this.reuniao.pronta();
    if (!tem) this.f.aviso('Não ouvi ninguém falar, então não há nada para salvar.', 'info');
    this.f.acabou(this.reuniao.soltarAvisos());
    await this.guardar();
  }

  descartar(): void {
    for (const o of Object.values(this.ouvidos)) o.fechar();
    this.ouvidos = {};
    const avisos = this.reuniao.soltarAvisos();
    this.reuniao.descartar();
    if (avisos.length) this.f.acabou(avisos);
    void this.guardar();
  }

  tique(): void {
    if (this.reuniao.tique() === 'fim') void this.terminar('Parei no limite de 4 horas.');
    if (Date.now() - this.salvoEm > SALVA_A_CADA) void this.guardar();
  }

  /** Depois de salvar ou descartar não sobra nada para guardar, e o arquivo cifrado é apagado. */
  guardar(): Promise<void> {
    this.fila = this.fila.then(async () => {
      if (!this.mexeu) return;
      this.mexeu = false;
      this.salvoEm = Date.now();
      const texto = this.reuniao.escrever();
      try {
        if (texto) await gravarCifrado(this.f.arquivo, texto);
        else if (this.reuniao.onde === 'parado') rmSync(this.f.arquivo, { force: true });
      } catch (e) {
        this.mexeu = true;
        console.error('[reuniao] Não consegui guardar.', e instanceof Error ? e.name : '');
      }
    });
    return this.fila;
  }

  /** Ao fechar o programa: o que já foi escrito fica guardado e volta na próxima abertura. */
  fechar(): Promise<void> {
    for (const o of Object.values(this.ouvidos)) o.fechar();
    this.ouvidos = {};
    this.reuniao.pausar();
    return this.guardar();
  }
}

/** Acha e lê só o que está na pasta das reuniões, pelas mesmas cercas de sempre. */
export function arquivosDeReuniao(lugares: Lugares, config: () => Readonly<Config>): { achar(qual: string): Promise<(ArquivoDeReuniao & { caminho: string }) | null>; ler(caminho: string): Promise<string> } {
  return {
    achar: async (qual) => {
      const pasta = await lugares.conferir(PASTA_DAS_REUNIOES, config());
      if (!pasta.existe) return null;
      const nomes = (await readdir(pasta.caminho)).map(lerNomeDeReuniao).filter((x) => x !== null);
      const x = acharReuniao(nomes, qual, new Date());
      return x && { ...x, caminho: join(pasta.caminho, x.arquivo) };
    },
    ler: async (caminho) => {
      // Pelo nome dentro da pasta, porque a pasta liberada pode ser um atalho e o caminho real ficaria fora dela.
      const { caminho: real } = await lugares.conferir(join(PASTA_DAS_REUNIOES, basename(caminho)), config());
      if (!lerNomeDeReuniao(basename(real)) || (await stat(real)).size > 2_000_000) throw new ErroFerramenta('Esse arquivo não parece uma reunião que eu salvei.');
      return (await readFile(real, 'utf8')).replace(/^\ufeff/, '');
    },
  };
}

