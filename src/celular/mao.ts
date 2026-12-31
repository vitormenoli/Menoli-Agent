import { ErroFerramenta } from '../../nucleo/ferramentas/registro';
import type { FontesDaMaozinha } from '../../nucleo/ferramentas/maozinha';
import { conferirIa, type Olhar, type Olhos } from '../../nucleo/ferramentas/tela';
import { ErroDaMao, type Alvo, type Area, type JanelaVista, type Lugar, type Mexedor, type NoPonto, type Recusa, type Vista } from '../../nucleo/maozinha';
import { proibida } from '../../nucleo/privado';
import type { EsteCelular } from '../../nucleo/protocolo';
import { normalizar } from '../../nucleo/texto';
import type { Config } from '../../nucleo/tipos';
import type { Mostrador } from '../../nucleo/usarTela';
import { ehBanco } from './aparelho';
import { ErroDaPonte, type Ponte } from './ponte';

const RECUSAS: ReadonlySet<string> = new Set<Recusa>(['mudou', 'protegida', 'eu', 'segredo', 'sem_campo', 'ocupado', 'barrado', 'acao', 'caiu']);
/** Campos que só a pessoa preenche. O sistema já marca os de senha: aqui entram os que ele não marca. */
const SEGREDO = /\bsenha\b|\bpassword\b|\bpasscode\b|\bpin\b|\bcvv\b|\bcvc\b|\bcodigo de (?:seguranca|verificacao|acesso|confirmacao)\b|\bverification code\b|\botp\b|\bnumero do cartao\b|\bcard number\b|\bvalidade do cartao\b/;

type VistaCrua = { largura: number; altura: number; foto: string; janela: Omit<JanelaVista, 'pid'> | null; alvos: Alvo[] };
type PontoCru = { janela: Omit<JanelaVista, 'pid'> | null; alvo: Alvo | null };

const janelaDe = (j: Omit<JanelaVista, 'pid'>): JanelaVista => ({ ...j, pid: 0 });
const alvoDe = (a: Alvo): Alvo => {
  if (!a.segredo && !(a.tipo === 'campo' && SEGREDO.test(normalizar(a.nome)))) return a;
  const { valor: _, ...resto } = a;
  return { ...resto, segredo: true };
};

export const tempoDoDedo = (de: Lugar | null, ate: Lugar): number => {
  const d = de ? Math.hypot(ate.x - de.x, ate.y - de.y) : 900;
  return d < 4 ? 0 : Math.round(Math.min(560, 180 + d * 0.22));
};

/** A mão no Android: quem toca é o serviço de acessibilidade do aplicativo, que confere de novo se o aplicativo na frente é o que a IA viu. */
export class MaoDoCelular implements FontesDaMaozinha, Olhos {
  readonly celular = true;
  private trabalhando = false;

  constructor(private readonly ponte: Ponte, private readonly o: { cfg(): Readonly<Config>; estado(): EsteCelular['mao']; lembrar(): void; parar(texto: string): void; corpo(): { forma: string; pecas: string; cor: string } }) {
    ponte.em<{ motivo: 'pessoa' | 'caiu' }>('parar', ({ motivo }) => { if (this.trabalhando) o.parar(motivo === 'caiu' ? 'A mãozinha sumiu da tela, então parei.' : 'Parei. Não mexo mais em nada.'); });
  }

  semPoder(): string {
    if (this.trabalhando) return 'Já estou usando a tela. Espere eu terminar, ou toque em Parar.';
    return { ligada: '', desligada: 'Para eu ver a tela e tocar nela, o Android pede que você ligue o Menoli em Acessibilidade. Abra Configurações, na aba Este celular: eu mostro o caminho.', antigo: 'Para ver a tela e tocar nela eu preciso do Android 11 ou mais novo.', nao_existe: 'O iPhone não deixa um aplicativo ver nem tocar na tela de outro.' }[this.o.estado()];
  }
  lembrar(): void { this.o.lembrar(); }

  private async pedir<T = null>(f: string, a: Record<string, unknown> = {}): Promise<T> {
    try { return await this.ponte.pedir<T>(f, a); } catch (e) {
      if (!(e instanceof ErroDaPonte)) throw e;
      if (e.motivo === 'tela_segura') throw new ErroFerramenta('Esse aplicativo não deixa ninguém ver a tela dele, então não mexi.');
      if (e.motivo === 'bloqueado') throw new ErroFerramenta('O celular está bloqueado. Desbloqueie e peça de novo.');
      throw new ErroDaMao(RECUSAS.has(e.motivo) ? e.motivo as Recusa : 'caiu');
    }
  }
  private readonly ponto = async (f: string, a: Record<string, unknown> = {}): Promise<NoPonto> => {
    const r = await this.pedir<PontoCru>(f, a);
    return { janela: r.janela && janelaDe(r.janela), alvo: r.alvo && alvoDe(r.alvo) };
  };

  private async fotografar(comAlvos: boolean, voltar: boolean): Promise<Vista> {
    const v = await this.pedir<VistaCrua>('tela_olhar', { alvos: comAlvos, voltar });
    return { imagem: { tipo: 'image/jpeg', dados: v.foto }, monitor: 1, monitores: 1, area: { x: 0, y: 0, l: v.largura, a: v.altura }, janelas: v.janela ? [janelaDe(v.janela)] : [], alvos: v.alvos.map(alvoDe) };
  }

  mexedor(): Mexedor {
    return {
      preparar: () => undefined, encerrar: () => undefined,
      olhar: (_n, comAlvos = true) => this.fotografar(comAlvos, false),
      ponto: (p) => this.ponto('tela_ponto', { x: p.x, y: p.y }),
      foco: () => this.ponto('tela_foco'),
      trazer: async (janela) => { await this.pedir('tela_trazer', { janela }); },
      clicar: async (p, jeito, janela) => { await this.pedir('tela_clicar', { x: p.x, y: p.y, jeito, janela }); },
      arrastar: async (de, ate, ms, janela) => { await this.pedir('tela_arrastar', { x: de.x, y: de.y, ate_x: ate.x, ate_y: ate.y, ms, janela }); },
      rolar: async (p, passos, deLado, janela) => { await this.pedir('tela_rolar', { x: p.x, y: p.y, passos, deLado, janela }); },
      escrever: async (texto, janela) => { await this.pedir('tela_escrever', { texto, janela }); },
      tecla: async (tecla, _ms, janela) => { await (tecla === 'shift+enter' ? this.pedir('tela_escrever', { texto: '\n', janela }) : this.pedir('tela_tecla', { tecla, janela })); },
      soltar: async () => { await this.pedir('tela_soltar'); },
    };
  }

  naoPode(janelas: readonly JanelaVista[]): string | null {
    return janelas.some((j) => proibida(j, this.o.cfg().nuncaVer) || ehBanco(j.programa)) ? 'Não mexi: esse aplicativo é de senhas, de banco ou está na sua lista de "nunca olhar".' : null;
  }

  /** O relógio da página fica lento com outro aplicativo na frente. O do sistema, não. */
  async dormir(ms: number, sinal?: AbortSignal): Promise<void> {
    if (sinal?.aborted) return;
    await Promise.race([this.ponte.pedir('dormir', { ms: Math.round(ms) }).catch(() => undefined), new Promise<void>((ok) => sinal?.addEventListener('abort', () => ok(), { once: true }))]);
  }

  mostrar(): Mostrador {
    const mandar = (fazer: string, a: Record<string, unknown> = {}) => void this.ponte.pedir('luva', { fazer, ...a }).catch(() => undefined);
    let onde: Lugar | null = null;
    return {
      comecar: async (_area: Area) => {
        this.trabalhando = true;
        // Só volta com a mãozinha e o botão de parar à vista: ninguém mexe sem a pessoa ver.
        try { await this.ponte.pedir('luva', { fazer: 'comecar', nome: this.o.cfg().nome, corpo: this.o.corpo() }); } catch { throw new ErroFerramenta('Não consegui mostrar a mãozinha na tela, então não mexi em nada.'); }
      },
      ir: async (p, texto) => {
        const ms = tempoDoDedo(onde, p);
        onde = p;
        mandar('ir', { x: p.x, y: p.y, texto, ms });
        if (ms) await this.dormir(ms + 20);
      },
      jeito: (jeito, texto) => mandar('jeito', { jeito, ...(texto === undefined ? {} : { texto }) }),
      levar: (ate, ms) => { onde = ate; mandar('levar', { x: ate.x, y: ate.y, ms }); },
      esc: () => Promise.resolve(),
      fim: () => { this.trabalhando = false; mandar('fim'); },
    };
  }

  podeVer(c: Readonly<Config>): void {
    const nao = this.semPoder();
    if (nao) throw new ErroFerramenta(nao);
    conferirIa(c);
  }

  /** O Menoli sai da frente, a foto sai do que estava atrás dele, e ele volta. */
  async ver(): Promise<Olhar> {
    let v: Vista;
    try { v = await this.fotografar(false, true); } catch (e) {
      if (e instanceof ErroDaMao) throw new ErroFerramenta('Não consegui fotografar a tela.');
      throw e;
    }
    if (this.naoPode(v.janelas)) throw new ErroFerramenta('Não olhei: esse aplicativo é de senhas, de banco ou está na sua lista de "nunca olhar".');
    const [j] = v.janelas;
    return { imagem: v.imagem, monitor: 1, monitores: 1, ...(j ? { frente: `"${j.titulo.slice(0, 160)}"` } : {}) };
  }
  acompanhar(): void { /* No celular ele só olha quando a pessoa pede. */ }
  parar(): boolean { return false; }
}
