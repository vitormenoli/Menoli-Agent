import { setTimeout as esperar } from 'node:timers/promises';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import type { FontesDoNavegador } from '../nucleo/ferramentas/navegador';
import { ErroDaMao, type JanelaVista, type Lugar, type MexedorDoNavegador, type NoPonto, type Recusa, type Vista } from '../nucleo/maozinha';
import type { Config } from '../nucleo/tipos';
import type { Mostrador } from '../nucleo/usarTela';
import { tempoDeIr } from './maozinha';
import { ehDeBancoOuSenhas } from '../nucleo/navegador';
import { normalizar } from '../nucleo/texto';

interface Fontes {
  cfg(): Readonly<Config>;
  /** Fala com a janela do navegador. Fora do aplicativo não existe. */
  mandar?: (m: unknown) => void;
  /** A pessoa clicou em Parar, apertou Esc ou fechou a janela. */
  parar(texto: string): void;
  lembrar(): void;
  cor(): string;
  prazoMs?: number;
}

const MOTIVOS: ReadonlySet<string> = new Set<Recusa>(['mudou', 'segredo', 'sem_campo', 'barrado', 'acao', 'caiu', 'lista', 'arquivo', 'caixa', 'fechou']);
const PARTICULAR = 'Aba particular';
/** Pelo endereço, e não pelo título: uma notícia sobre bancos não é a conta de ninguém. */
const fechada = (j: JanelaVista, nunca: readonly string[]): boolean => ehDeBancoOuSenhas(j.programa) || nunca.some((x) => { const n = normalizar(x).trim(); return n.length > 1 && normalizar(`${j.titulo} ${j.programa}`).includes(n); });

/** O navegador do Menoli visto do servidor. Quem abre a janela e toca na página é o aplicativo; aqui cada pedido espera a resposta dele. */
export class NavegadorDoPc implements FontesDoNavegador {
  private n = 0;
  private readonly esperando = new Map<number, { ok: (r: unknown) => void; nao: (e: Error) => void }>();
  private trabalhando = false;
  private onde: Lugar | null = null;
  private parar: (texto: string) => void = (texto) => this.o.parar(texto);
  private feito: (() => void) | null = null;

  constructor(private readonly o: Fontes) {}

  get existe(): boolean { return this.o.mandar !== undefined; }
  semPoder(): string { return this.existe ? (this.trabalhando ? 'Já estou usando o meu navegador. Espere eu terminar, ou clique em Parar.' : '') : 'O meu navegador funciona no aplicativo para Windows, Mac e Linux.'; }
  lembrar(): void { this.o.lembrar(); }

  private pedir<T = null>(fazer: string, m: object = {}, ms = this.o.prazoMs ?? 20_000): Promise<T> {
    const n = ++this.n;
    return new Promise<T>((ok, nao) => {
      const acabar = () => { clearTimeout(prazo); this.esperando.delete(n); };
      const prazo = setTimeout(() => { acabar(); nao(new ErroDaMao('caiu')); }, ms);
      this.esperando.set(n, { ok: (r) => { acabar(); ok(r as T); }, nao: (e) => { acabar(); nao(e); } });
      this.o.mandar?.({ n, fazer, ...m });
    });
  }

  /** O que o aplicativo conta. */
  receber(m: unknown): void {
    const x = Object(m) as { n?: unknown; ok?: unknown; r?: unknown; motivo?: unknown; fazer?: unknown };
    if (x.fazer === 'parar') { if (this.trabalhando) this.parar('Parei. Não mexo mais no navegador.'); return; }
    if (x.fazer === 'feito') { this.feito?.(); return; }
    const p = this.esperando.get(Number(x.n));
    if (x.ok === true) p?.ok(x.r);
    else p?.nao(new ErroDaMao(MOTIVOS.has(String(x.motivo)) ? x.motivo as Recusa : 'caiu'));
  }

  async janela(fazer: 'mostrar' | 'fechar' | 'limpar'): Promise<void> {
    if (fazer !== 'mostrar' && this.trabalhando) this.parar('Parei. Não mexo mais no navegador.');
    await this.pedir(fazer).catch(() => { throw new ErroFerramenta('O meu navegador não respondeu. Tente de novo.'); });
  }

  naoPode(janelas: readonly JanelaVista[]): string | null {
    // Só a aba da frente é lida. As outras, se forem de banco ou senha, aparecem sem nome.
    const j = janelas[0];
    return j && fechada(j, this.o.cfg().nuncaVer) ? 'Não mexi: a página aberta no meu navegador é de banco, de senhas ou da sua lista de "nunca olhar".' : null;
  }

  /** O Menoli está saindo. */
  encerrar(): void { this.trabalhando = false; for (const p of [...this.esperando.values()]) p.nao(new ErroDaMao('caiu')); }

  async dormir(ms: number, sinal?: AbortSignal): Promise<void> { await esperar(ms, undefined, sinal ? { signal: sinal } : {}).catch(() => undefined); }

  mexedor(): MexedorDoNavegador {
    return {
      preparar: () => undefined, encerrar: () => undefined,
      olhar: async (_m, foto = true) => {
        const v = await this.pedir<Vista>('olhar', { foto }, this.o.prazoMs ?? 45_000);
        const { nuncaVer } = this.o.cfg();
        return { ...v, janelas: v.janelas.map((j, i) => (i > 0 && fechada(j, nuncaVer) ? { ...j, titulo: PARTICULAR, programa: '', protegida: true } : j)) };
      },
      ponto: (p) => this.pedir<NoPonto>('ponto', { p }), foco: () => this.pedir<NoPonto>('foco'), trazer: (janela) => this.pedir('trazer', { janela }),
      clicar: (p, jeito, janela) => this.pedir('clicar', { p, jeito, janela }), arrastar: (p, ate, ms, janela) => this.pedir('arrastar', { p, ate, ms, janela }),
      rolar: (p, passos, deLado, janela) => this.pedir('rolar', { p, passos, deLado, janela }), escrever: (texto, janela) => this.pedir('escrever', { texto, janela }),
      tecla: (tecla, ms, janela) => this.pedir('tecla', { tecla, ms, janela }), soltar: () => this.pedir('soltar'),
      escolher: (p, opcao, janela) => this.pedir<string | null>('escolher', { p, opcao, janela }), ler: (de) => this.pedir<{ texto: string; total: number }>('ler', { de }),
      responder: (sim, texto) => this.pedir('responder', { sim, ...(texto === undefined ? {} : { texto }) }), ir: (url, outra) => this.pedir('ir', { url, outra: outra === true }),
    };
  }

  pergunta(sim: boolean): void { if (this.trabalhando) void this.pedir('pergunta', { sim }).catch(() => undefined); }
  vez(texto: string | null): Promise<void> {
    const feito = new Promise<void>((ok) => { this.feito = texto === null ? null : ok; });
    if (this.trabalhando || texto === null) void this.pedir('vez', { texto: texto ?? '' }).catch(() => undefined);
    return texto === null ? Promise.resolve() : feito;
  }

  mostrar(parar?: (texto: string) => void): Mostrador {
    this.parar = parar ?? ((texto) => this.o.parar(texto));
    const desenhar = (jeito: string, texto: string, ms: number) => { if (this.onde && this.trabalhando) void this.pedir('mao', { x: this.onde.x, y: this.onde.y, ms, jeito, texto }).catch(() => undefined); };
    let ultimo = '';
    return {
      comecar: async () => {
        this.trabalhando = true;
        try { await this.pedir('comecar', { nome: this.o.cfg().nome, cor: this.o.cor() }); } catch {
          this.trabalhando = false;
          throw new ErroFerramenta('Não consegui abrir o meu navegador, então não mexi em nada.');
        }
      },
      ir: async (p, texto) => {
        const ms = tempoDeIr(this.onde, p);
        this.onde = p;
        ultimo = texto;
        desenhar('aponta', texto, ms);
        if (ms) await this.dormir(ms + 20);
      },
      jeito: (jeito, texto) => { if (texto !== undefined) ultimo = texto; desenhar(jeito, ultimo, 0); },
      levar: (ate, ms) => { this.onde = ate; desenhar('segura', ultimo, ms); },
      // A tecla vai direto para a página, e o Esc da pessoa chega por outro caminho.
      esc: async () => undefined,
      fim: () => { if (!this.trabalhando) return; this.trabalhando = false; this.onde = null; void this.pedir('fim').catch(() => undefined); },
    };
  }
}
