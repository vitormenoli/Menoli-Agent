import { setTimeout as esperar } from 'node:timers/promises';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import type { FontesDoNavegador } from '../nucleo/ferramentas/navegador';
import { ErroDaMao, type JanelaVista, type Lugar, type MexedorDoNavegador, type NoPonto, type Recusa, type Vista } from '../nucleo/maozinha';
import type { Config } from '../nucleo/tipos';
import type { Mostrador } from '../nucleo/usarTela';
import { tempoDeIr } from './maozinha';
import { COM_A_PESSOA, ehDeBancoOuSenhas, NAVEGADOR_FECHADO, type Mexida, type NavegadorAoVivo, type ResumoDoNavegador } from '../nucleo/navegador';
import { normalizar } from '../nucleo/texto';

interface Fontes {
  cfg(): Readonly<Config>;
  /** Fala com a janela do navegador. Fora do aplicativo não existe. */
  mandar?: (m: unknown) => void;
  /** A pessoa clicou em Parar, apertou Esc ou fechou a janela. */
  parar(texto: string): void;
  lembrar(): void;
  cor(): string;
  /** Os sites em que a IA não entra, por uma regra da pessoa. */
  proibidos?(): string[];
  /** O resumo mudou: todas as telas precisam saber. */
  mudou?(): void;
  prazoMs?: number;
}

const MOTIVOS: ReadonlySet<string> = new Set<Recusa>(['mudou', 'segredo', 'sem_campo', 'barrado', 'acao', 'caiu', 'lista', 'arquivo', 'caixa', 'fechou']);
const PARTICULAR = 'Aba particular';
/** Pelo endereço, e não pelo título: uma notícia sobre bancos não é a conta de ninguém. */
const fechada = (j: JanelaVista, nunca: readonly string[]): boolean => ehDeBancoOuSenhas(j.programa) || nunca.some((x) => { const n = normalizar(x).trim(); return n.length > 1 && normalizar(`${j.titulo} ${j.programa}`).includes(n); });

/** Uma tela que está vendo o navegador. */
export interface QuemVe { estado(e: NavegadorAoVivo): void; quadro(dados: string): void }

/** O navegador do Menoli visto do servidor. Quem abre a janela e toca na página é o aplicativo; aqui cada pedido espera a resposta dele. */
export class NavegadorDoPc implements FontesDoNavegador {
  private n = 0;
  private readonly esperando = new Map<number, { ok: (r: unknown) => void; nao: (e: Error) => void }>();
  private trabalhando = false;
  private onde: Lugar | null = null;
  private parar: (texto: string) => void = (texto) => this.o.parar(texto);
  private feito: (() => void) | null = null;
  private visto: NavegadorAoVivo = NAVEGADOR_FECHADO;
  /** Quem está vendo, e se já mostrou o último quadro. */
  private readonly vendo = new Map<QuemVe, boolean>();
  /** A pessoa pegou o controle: desde quando, e quem espera ela devolver. */
  private comEla: { desde: number; volta: Promise<void>; devolver: () => void } | null = null;
  private esperou = 0;
  /** Ela mexeu, e ele ainda não olhou de novo. */
  private mexeram = false;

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
    if (x.fazer === 'feito') { void this.devolver(); return; }
    if (x.fazer === 'assumir') { void this.assumir(); return; }
    if (x.fazer === 'estado') { this.anotar((m as { estado: NavegadorAoVivo }).estado); return; }
    if (x.fazer === 'quadro') { this.passarQuadro(String((m as { dados?: unknown }).dados)); return; }
    const p = this.esperando.get(Number(x.n));
    if (x.ok === true) p?.ok(x.r);
    else p?.nao(new ErroDaMao(MOTIVOS.has(String(x.motivo)) ? x.motivo as Recusa : 'caiu'));
  }

  // ---------------------------------------------------------------- a pessoa acompanha e assume

  get resumo(): ResumoDoNavegador { const { aberto, vez } = this.visto; return { existe: this.existe, aberto, usando: this.trabalhando, assumido: this.comEla !== null, vez: this.trabalhando && !this.comEla ? vez : '' }; }
  private anotar(e: NavegadorAoVivo): void {
    const antes = JSON.stringify(this.resumo);
    this.visto = e;
    for (const q of this.vendo.keys()) q.estado(e);
    if (JSON.stringify(this.resumo) !== antes) this.o.mudou?.();
  }
  private passarQuadro(dados: string): void {
    for (const [q, pronto] of this.vendo) if (pronto) { this.vendo.set(q, false); q.quadro(dados); }
    this.pedirOutro();
  }
  /** O aplicativo só manda o próximo quadro quando alguém já mostrou este. */
  private pedirOutro(): void { if ([...this.vendo.values()].some(Boolean)) this.o.mandar?.({ n: 0, fazer: 'quadro_ok' }); }
  ver(q: QuemVe): void {
    if (!this.existe) return;
    this.vendo.set(q, true);
    q.estado(this.visto);
    // Mesmo com outra tela já vendo: a página pode estar parada, e quem chega precisa de um quadro inteiro.
    void this.pedir('espelhar', { ligar: true }).catch(() => undefined);
  }
  naoVer(q: QuemVe): void { if (this.vendo.delete(q) && !this.vendo.size && this.existe) void this.pedir('espelhar', { ligar: false }).catch(() => undefined); }
  recebi(q: QuemVe): void { if (this.vendo.has(q)) { this.vendo.set(q, true); this.pedirOutro(); } }

  /** No meio do trabalho, a pessoa pega o navegador. Ele termina o gesto em que está e espera. */
  async assumir(): Promise<void> {
    if (!this.trabalhando || this.comEla || this.feito) return;
    let devolver = (): void => undefined;
    const volta = new Promise<void>((ok) => { devolver = ok; });
    this.comEla = { desde: Date.now(), volta, devolver };
    this.mexeram = true;
    this.o.mudou?.();
    await this.pedir('vez', { texto: COM_A_PESSOA, assumido: true }).catch(() => undefined);
  }
  async devolver(): Promise<void> {
    if (!this.comEla) { this.feito?.(); return; }
    await this.pedir('vez', { texto: '', recado: 'A pessoa assumiu o navegador por um tempo e acabou de devolver. Olhe como ficou e continue daí, sem desfazer o que ela fez.' }).catch(() => undefined);
    this.soltarVez();
  }
  private soltarVez(): void {
    const e = this.comEla;
    if (!e) return;
    this.comEla = null;
    this.esperou += Date.now() - e.desde;
    e.devolver();
    this.o.mudou?.();
  }
  private async esperarElaDevolver(sinal?: AbortSignal): Promise<void> {
    while (this.comEla) {
      if (sinal?.aborted) return;
      let parou = (): void => undefined;
      await Promise.race([this.comEla.volta, new Promise<void>((ok) => { parou = ok; sinal?.addEventListener('abort', parou, { once: true }); })]);
      sinal?.removeEventListener('abort', parou);
    }
  }
  /** Só na vez da pessoa: com ele trabalhando, dois mexendo na mesma página se atrapalham. */
  async mexer(o: Mexida): Promise<void> { if (this.existe && (!this.trabalhando || this.comEla || this.feito)) await this.pedir('mexer', { o }).catch(() => undefined); }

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
  encerrar(): void { this.trabalhando = false; this.soltarVez(); this.vendo.clear(); for (const p of [...this.esperando.values()]) p.nao(new ErroDaMao('caiu')); }

  async dormir(ms: number, sinal?: AbortSignal): Promise<void> { await esperar(ms, undefined, sinal ? { signal: sinal } : {}).catch(() => undefined); }

  mexedor(sinal?: AbortSignal): MexedorDoNavegador {
    /** Com a pessoa no controle ele espera. Depois, o que ele ia fazer era para a página de antes: olha de novo primeiro. */
    const age = async <T = null>(fazer: string, m: object = {}): Promise<T> => {
      await this.esperarElaDevolver(sinal);
      if (sinal?.aborted || this.mexeram) throw new ErroDaMao('mudou');
      return this.pedir<T>(fazer, m);
    };
    return {
      esperou: () => this.esperou + (this.comEla ? Date.now() - this.comEla.desde : 0),
      preparar: () => undefined, encerrar: () => undefined,
      olhar: async (_m, foto = true) => {
        await this.esperarElaDevolver(sinal);
        if (sinal?.aborted) throw new ErroDaMao('mudou');
        this.mexeram = false;
        const v = await this.pedir<Vista>('olhar', { foto }, this.o.prazoMs ?? 45_000);
        const { nuncaVer } = this.o.cfg();
        return { ...v, janelas: v.janelas.map((j, i) => (i > 0 && fechada(j, nuncaVer) ? { ...j, titulo: PARTICULAR, programa: '', protegida: true } : j)) };
      },
      ponto: (p) => age<NoPonto>('ponto', { p }), foco: () => age<NoPonto>('foco'), trazer: (janela) => age('trazer', { janela }),
      clicar: (p, jeito, janela) => age('clicar', { p, jeito, janela }), arrastar: (p, ate, ms, janela) => age('arrastar', { p, ate, ms, janela }),
      rolar: (p, passos, deLado, janela) => age('rolar', { p, passos, deLado, janela }), escrever: (texto, janela) => age('escrever', { texto, janela }),
      tecla: (tecla, ms, janela) => age('tecla', { tecla, ms, janela }), soltar: () => this.pedir('soltar'),
      escolher: (p, opcao, janela) => age<string | null>('escolher', { p, opcao, janela }), ler: (de) => age<{ texto: string; total: number }>('ler', { de }),
      responder: (sim, texto) => age('responder', { sim, ...(texto === undefined ? {} : { texto }) }), ir: (url, outra) => age('ir', { url, outra: outra === true }),
    };
  }

  pergunta(sim: boolean): void { if (this.trabalhando) void this.pedir('pergunta', { sim }).catch(() => undefined); }
  vez(texto: string | null): Promise<void> {
    // Ele pediu ajuda com a pessoa já no controle: agora é o pedido dele que vale.
    if (texto !== null) this.soltarVez();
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
        this.mexeram = false;
        this.o.mudou?.();
        try { await this.pedir('comecar', { nome: this.o.cfg().nome, cor: this.o.cor(), proibidos: this.o.proibidos?.() ?? [] }); } catch {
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
      fim: () => { if (!this.trabalhando) return; this.trabalhando = false; this.onde = null; this.soltarVez(); this.o.mudou?.(); void this.pedir('fim').catch(() => undefined); },
    };
  }
}
