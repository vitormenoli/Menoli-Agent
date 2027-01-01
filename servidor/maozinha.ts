import { setTimeout as esperar } from 'node:timers/promises';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import type { FontesDaMaozinha } from '../nucleo/ferramentas/maozinha';
import type { Area, JanelaVista, Lugar, Mexedor, Vista } from '../nucleo/maozinha';
import type { Config } from '../nucleo/tipos';
import type { Mostrador } from '../nucleo/usarTela';
import { MexedorDoWindows } from './maozinhaWindows';
import { proibida, type Fotografar } from './tela';

/** O ajudante leva mais de um segundo para abrir: fica pronto por um tempo depois de cada uso. */
const FICA = 10 * 60_000;
const PRAZO_DA_TELA = 5000;
const GRAVADOR = /^(?:obs(?:64|32)?|streamlabs.*|xsplit.*|camtasia.*|bandicam)$/i;

interface Fontes {
  cfg(): Readonly<Config>;
  /** Fala com a mãozinha desenhada. Fora do aplicativo para Windows não existe. */
  mandar?: (m: unknown) => void;
  /** Tira as janelinhas do Menoli da foto. */
  semMini?: (sim: boolean) => Promise<void>;
  /** O modo gravação está ligado. */
  gravando(): boolean;
  /** A pessoa apertou Esc ou clicou em Parar. */
  parar(texto: string): void;
  /** A pessoa clicou em "Deixar" no primeiro cartão. */
  lembrar(): void;
  /** Trocado nos testes. */
  novo?: () => Mexedor;
  prazoMs?: number;
}

/** Quanto a mãozinha demora para chegar: perto é rápido, longe dá para acompanhar com o olho. */
export const tempoDeIr = (de: Lugar | null, ate: Lugar): number => {
  const d = de ? Math.hypot(ate.x - de.x, ate.y - de.y) : 700;
  return d < 4 ? 0 : Math.round(Math.min(620, 200 + d * 0.32));
};

/** Junta a mão que mexe, que fica em um processo do Windows, com a mãozinha desenhada, que fica no aplicativo. */
export class MaozinhaDoPc implements FontesDaMaozinha {
  private real: Mexedor | null = null;
  private relogio: NodeJS.Timeout | null = null;
  private trabalhando = false;
  private pronta: (() => void) | null = null;
  private n = 0;
  private readonly oks = new Map<number, () => void>();
  private gravador = false;

  constructor(private readonly o: Fontes) {}

  get existe(): boolean { return this.o.mandar !== undefined; }
  semPoder(): string { return this.existe ? (this.trabalhando ? 'Já estou usando a tela. Espere eu terminar, ou aperte Esc.' : '') : 'Usar o mouse e o teclado funciona no aplicativo para Windows.'; }
  lembrar(): void { this.o.lembrar(); }

  private mao(): Mexedor {
    const m = this.real ??= (this.o.novo ?? (() => new MexedorDoWindows()))();
    if (this.relogio) clearTimeout(this.relogio);
    this.relogio = setTimeout(() => { if (!this.trabalhando) this.largar(); }, FICA);
    this.relogio.unref();
    return m;
  }
  private largar(): void { this.real?.encerrar(); this.real = null; }

  /** Vem coisa da tela por aí: adianta o que demora. */
  aquecer(): void { const c = this.o.cfg(); if (this.existe && (c.usarTela || (c.verTela && c.telaSempre))) this.mao().preparar(); }

  mexedor(): Mexedor {
    const m = this.mao();
    return {
      preparar: () => m.preparar(), ponto: (p) => m.ponto(p), foco: () => m.foco(), trazer: (j) => m.trazer(j), clicar: (p, jeito, j) => m.clicar(p, jeito, j),
      arrastar: (de, ate, ms, j) => m.arrastar(de, ate, ms, j), rolar: (p, passos, deLado, j) => m.rolar(p, passos, deLado, j), escrever: (t, j) => m.escrever(t, j), tecla: (t, ms, j) => m.tecla(t, ms, j),
      soltar: () => m.soltar(), encerrar: () => undefined,
      olhar: (n, comAlvos) => this.olhar(m, n, comAlvos),
    };
  }

  /** Sair da foto é sair do OBS também: com alguém gravando, a mãozinha fica na foto para não piscar no vídeo. */
  private async olhar(m: Mexedor, n?: number, comAlvos = true): Promise<Vista> {
    const some = !this.gravador && !this.o.gravando();
    try {
      if (some) await this.o.semMini?.(true);
      const v = await m.olhar(n, comAlvos);
      this.gravador = v.janelas.some((j) => GRAVADOR.test(j.programa));
      return v;
    } finally { if (some) void this.o.semMini?.(false); }
  }

  /** A mesma foto, sem abrir um PowerShell para cada uma. Quem chama já tirou as janelinhas da frente. */
  readonly fotografar: Fotografar = async (monitor) => {
    const v = await this.mao().olhar(monitor || undefined, false);
    return { monitor: v.monitor, monitores: v.monitores, janelas: v.janelas.map((j) => ({ titulo: j.titulo, programa: j.programa })), foto: v.imagem.dados };
  };

  naoPode(janelas: readonly JanelaVista[]): string | null {
    return janelas.some((j) => proibida(j, this.o.cfg().nuncaVer)) ? 'Não mexi: nessa tela tem uma janela de senhas ou chaves, banco, navegação privada ou da sua lista de "nunca olhar". Feche ou minimize e peça de novo.' : null;
  }

  async dormir(ms: number, sinal?: AbortSignal): Promise<void> { await esperar(ms, undefined, sinal ? { signal: sinal } : {}).catch(() => undefined); }

  private parar: (texto: string) => void = (texto) => this.o.parar(texto);

  mostrar(parar?: (texto: string) => void): Mostrador {
    this.parar = parar ?? ((texto) => this.o.parar(texto));
    const mandar = (m: object) => this.o.mandar?.(m);
    let onde: Lugar | null = null;
    return {
      comecar: async (area: Area) => {
        this.trabalhando = true;
        const abriu = new Promise<boolean>((ok) => {
          const prazo = setTimeout(() => ok(false), this.o.prazoMs ?? PRAZO_DA_TELA);
          this.pronta = () => { clearTimeout(prazo); ok(true); };
        });
        mandar({ fazer: 'comecar', area, nome: this.o.cfg().nome });
        // Ninguém mexe sem a pessoa ver a mãozinha e o botão de parar.
        if (!await abriu) throw new ErroFerramenta('Não consegui mostrar a mãozinha na tela, então não mexi em nada.');
      },
      ir: async (p, texto) => {
        const ms = tempoDeIr(onde, p);
        onde = p;
        mandar({ fazer: 'ir', x: p.x, y: p.y, texto, ms });
        if (ms) await this.dormir(ms + 20);
      },
      jeito: (jeito, texto) => mandar({ fazer: 'jeito', jeito, ...(texto === undefined ? {} : { texto }) }),
      levar: (ate, ms) => { onde = ate; mandar({ fazer: 'levar', x: ate.x, y: ate.y, ms }); },
      esc: async (livre) => {
        const n = ++this.n;
        await new Promise<void>((ok) => {
          const pronto = () => { clearTimeout(prazo); this.oks.delete(n); ok(); };
          const prazo = setTimeout(pronto, 500);
          this.oks.set(n, pronto);
          mandar({ fazer: 'esc', livre, n });
        });
      },
      fim: () => { this.trabalhando = false; this.pronta = null; mandar({ fazer: 'fim' }); },
    };
  }

  /** O que o aplicativo conta. */
  receber(m: unknown): void {
    const x = Object(m) as { fazer?: unknown; n?: unknown };
    if (x.fazer === 'pronta') this.pronta?.();
    else if (x.fazer === 'ok') this.oks.get(Number(x.n))?.();
    else if (!this.trabalhando) return;
    else if (x.fazer === 'parar') this.parar('Parei. Não mexo mais em nada.');
    else if (x.fazer === 'caiu') this.parar('A mãozinha sumiu da tela, então parei.');
  }

  fechar(): void {
    if (this.relogio) clearTimeout(this.relogio);
    this.largar();
  }
}
