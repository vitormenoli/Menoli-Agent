import { Agentes, type PartesDosAgentes, type TrabalhoDeAgente } from './agentes';
import { Deposito } from './deposito';
import { ErroFerramenta, type Ferramenta } from './ferramentas/registro';
import { ferramentaDeContarAchado } from './ferramentas/ronda';
import { umaLinha } from './habilidades';
import { AJUDANTE_DA_RONDA, ajudanteDaRonda, fatosDaRonda, guardarVolta, oQueOlhou, pedidoDaRonda, resumoDaVolta, vezDaRonda, type Achado, type Ronda, type Volta } from './ronda';
import { novoId, type Dados } from './tipos';

/** O ajudante da ronda entra no lugar dos que a pessoa criou. */
class DepositoDaRonda extends Deposito {
  constructor(private readonly base: Deposito) { super(undefined, base.lembrancas); }
  override ler(): Readonly<Dados> { return { ...this.base.ler(), agentes: [ajudanteDaRonda()] }; }
  override mudar(fn: (d: Dados) => void): void { this.base.mudar(fn); }
}

export interface PartesDaRonda extends Omit<PartesDosAgentes, 'terminou' | 'extras' | 'troca'> {
  comIa(): boolean;
  /** Nada mais importante acontecendo: um pedido da pessoa, uma gravação, uma reunião, um jogo. */
  livre(): boolean;
  /** O que mais dá para saber daqui: disco cheio, uma página vigiada que mudou, os projetos. */
  fatos?(r: Readonly<Ronda>): Promise<string[]>;
}

const FALHAS_PARA_AVISAR = 3;

/** Faz a ronda no horário, ou quando a pessoa pede. Só consulta: nada que mude algo chega até ela, e cartão nenhum aparece. */
export class CuidarDaRonda {
  private readonly equipe: Agentes;
  private achados: Achado[] = [];
  /** O que foi consultado de verdade, contado pelo app: a IA às vezes diz que olhou sem olhar. */
  private usou = new Set<string>();
  private pedida = false;
  private comecando = false;

  constructor(private readonly p: PartesDaRonda) {
    this.equipe = new Agentes({
      ...p, deposito: new DepositoDaRonda(p.deposito), troca: (f) => this.anotando(soOlhar(f)),
      extras: () => [ferramentaDeContarAchado(p.deposito, () => this.achados)],
      // Ninguém está ali para responder, e a ronda não vale um cartão na tela.
      emitir: (m) => { if (m.tipo === 'confirmacao') queueMicrotask(() => this.equipe.confirmar(m.pedido.id, false)); },
      terminou: (t, extra) => this.terminou(t, extra.externo),
    });
  }

  private agora(): Date { return this.p.agora?.() ?? new Date(); }
  private mudar(fn: (r: Ronda) => Ronda): void { this.p.deposito.mudar((d) => { d.ronda = fn(d.ronda); }); this.p.mudou(); }
  get andando(): boolean { return this.comecando || this.equipe.algumRodando; }
  get trabalhos(): readonly TrabalhoDeAgente[] { return this.equipe.trabalhos.filter((t) => t.estado === 'rodando' || t.estado === 'esperando'); }
  parar(): boolean { this.comecando = false; return this.equipe.parar().length > 0; }

  private anotando(f: Ferramenta | null): Ferramenta | null {
    return f && { ...f, executar: async (a, c) => { const r = await f.executar(a, c); this.usou.add(f.titulo); return r; } };
  }

  /** Lança com o motivo quando não dá para começar. */
  async fazer(pedida = true): Promise<void> {
    if (!this.p.comIa()) throw new ErroFerramenta('Para eu fazer a ronda, ligue uma IA em Configurações, na aba Cérebro.');
    if (this.andando) throw new ErroFerramenta('Já estou fazendo a ronda. Conto quando acabar.');
    const impede = this.p.impede?.();
    if (impede) throw new ErroFerramenta(impede);
    this.comecando = true;
    try {
      const d = this.p.deposito.ler(), agora = this.agora();
      const mais = (await this.p.fatos?.(d.ronda).catch(() => [])) ?? [];
      // A pessoa pode ter mandado parar enquanto ele juntava os fatos.
      if (!this.comecando) return;
      this.achados = [];
      this.usou.clear();
      this.pedida = pedida;
      this.equipe.esquecer(AJUDANTE_DA_RONDA);
      this.equipe.mandar(AJUDANTE_DA_RONDA, pedidoDaRonda(d.ronda, [...fatosDaRonda(d, agora), ...mais.map((f) => umaLinha(f, 300))], agora), { pessoa: d.ronda.olhar.join('\n'), semTotal: true });
    } finally { this.comecando = false; this.p.mudou(); }
  }

  private terminou(t: Readonly<TrabalhoDeAgente>, externo: boolean): void {
    const erro = t.estado === 'erro' && !this.achados.length;
    const v: Volta = { id: novoId(), quando: this.agora().toISOString(), achados: this.achados, olhou: erro ? umaLinha(t.resultado ?? '', 400) : oQueOlhou([...this.usou], this.p.deposito.ler().ronda.olhar.length > 0), ...(erro ? { erro: true as const } : {}), ...(externo ? { deFora: true as const } : {}) };
    this.achados = [];
    this.mudar((r) => { const { falhas, ...resto } = guardarVolta(r, v); return erro ? { ...resto, falhas: (falhas ?? 0) + 1 } : resto; });
    const avisar = (texto: string, falar: boolean, tom: 'info' | 'erro' = 'info'): void => this.p.emitir({ tipo: 'aviso', titulo: 'Ronda', texto, falar, tom });
    if (this.pedida) return avisar(resumoDaVolta(v), true, erro ? 'erro' : 'info');
    if (erro) { if (this.p.deposito.ler().ronda.falhas === FALHAS_PARA_AVISAR) avisar(`A ronda não funcionou nas últimas ${FALHAS_PARA_AVISAR} vezes. ${v.olhou}`.trim(), false, 'erro'); return; }
    // Só interrompe pelo que não pode esperar. O que é para hoje aparece calado, e o resto fica na tela.
    const urgente = v.achados.filter((a) => a.importa === 'agora'), hoje = v.achados.filter((a) => a.importa !== 'depois');
    if (hoje.length) avisar(resumoDaVolta({ ...v, achados: urgente.length ? [...urgente, ...hoje.filter((a) => a.importa === 'hoje')] : hoje }), urgente.length > 0);
  }

  /** Chamado a cada minuto. */
  tique(): void {
    const vez = vezDaRonda(this.p.deposito.ler().ronda, this.agora());
    if (!vez || this.andando || !this.p.livre() || !this.p.comIa() || this.p.impede?.()) return;
    this.mudar((r) => ({ ...r, ultima: vez }));
    void this.fazer(false).catch((e) => { if (!(e instanceof ErroFerramenta)) throw e; });
  }
}

const DE_ARQUIVO = new Set(['ver_pr']);
/** Só o que consulta. O que pediria um sim vira cartão, e cartão aqui é sempre não, mesmo com "Permitir tudo". */
export function soOlhar(f: Ferramenta): Ferramenta | null {
  if (!f.soLeitura || (f.grupo === 'arquivos' && !DE_ARQUIVO.has(f.nome)) || f.nome === 'pesquisar_a_fundo') return null;
  return f.exige ? { ...f, exigeSempre: async (a, c, q) => (await f.exigeSempre?.(a, c, q)) ?? (await f.exige!(a, c, q)) } : f;
}
