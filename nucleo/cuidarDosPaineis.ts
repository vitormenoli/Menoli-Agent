import { DepositoDoAjudante, soOlhar } from './ajudante';
import { Agentes, type Agente, type PartesDosAgentes, type TrabalhoDeAgente } from './agentes';
import { acharMoeda } from './consultas';
import { ferramentaDePreencher } from './ferramentas/paineis';
import { ErroFerramenta } from './ferramentas/registro';
import { umaLinha } from './habilidades';
import { AJUDANTE_DOS_PAINEIS, COMO_PREENCHER, comDado, pedidoDoBloco, tituloDe, vezDoBloco, type Bloco, type Dado, type Fonte, type Painel } from './paineis';
import { julgar, recusa } from './regras';
import type { Dados } from './tipos';

export { AJUDANTE_DOS_PAINEIS };
const ajudante = (): Agente => ({ id: AJUDANTE_DOS_PAINEIS, nome: 'Painéis', faz: 'Busca o que aparece nos seus painéis.', instrucoes: COMO_PREENCHER, cerebro: '', modelo: '', pasta: '', grupos: ['arquivos', 'internet', 'dia', 'memoria', 'conectores'], criadoEm: '' });

export interface PartesDosPaineis extends Omit<PartesDosAgentes, 'terminou' | 'extras' | 'troca'> {
  comIa(): boolean;
  /** Nada mais importante acontecendo. */
  livre(): boolean;
}

/** Cotação e tempo mais velhos que isto são buscados de novo quando o painel abre. */
const VENCE_MS = 30 * 60_000;
/** Sem resposta, só tenta de novo depois disto: a tela pede a cada mudança. */
const INSISTE_MS = 5 * 60_000;

/** Mantém em dia os blocos que dependem de fora: cotação e tempo, quando o painel abre, e os da IA, no horário. Só consulta. */
export class CuidarDosPaineis {
  private readonly equipe: Agentes;
  private readonly fila: string[] = [];
  private bloco = '';
  private dado: Dado | null = null;
  /** As consultas rápidas em andamento. */
  private readonly buscas = new Set<string>();
  private readonly tentou = new Map<string, number>();

  constructor(private readonly p: PartesDosPaineis) {
    this.equipe = new Agentes({
      ...p, deposito: new DepositoDoAjudante(p.deposito, ajudante()), troca: soOlhar,
      extras: () => [ferramentaDePreencher((d) => { this.dado = d; })],
      // Ninguém está ali para responder.
      emitir: (m) => { if (m.tipo === 'confirmacao') queueMicrotask(() => this.equipe.confirmar(m.pedido.id, false)); },
      terminou: (t, extra) => this.terminou(t, extra.externo),
    });
  }

  private agora(): Date { return this.p.agora?.() ?? new Date(); }
  get andando(): boolean { return this.bloco !== ''; }
  get buscando(): ReadonlySet<string> { return new Set([...this.buscas, ...this.fila, ...(this.bloco ? [this.bloco] : [])]); }
  /** O pedido que a IA recebe é comprido e não é da pessoa: quem olha vê só o nome do bloco. */
  get trabalhos(): readonly TrabalhoDeAgente[] { const x = this.achar(this.bloco); return this.equipe.trabalhos.filter((t) => t.estado === 'rodando' || t.estado === 'esperando').map((t) => ({ ...t, pedido: x ? tituloDe(x.bloco, this.agora()) : '' })); }
  parar(): boolean { const tinha = this.andando || this.fila.length > 0; this.fila.length = 0; this.bloco = ''; this.equipe.parar(); if (tinha) this.p.mudou(); return tinha; }

  private achar(id: string): { painel: Painel; bloco: Bloco } | null {
    for (const painel of this.p.deposito.ler().paineis) { const bloco = painel.blocos.find((b) => b.id === id); if (bloco) return { painel, bloco }; }
    return null;
  }
  private trocar(id: string, fn: (b: Bloco) => Bloco): void {
    this.p.deposito.mudar((d: Dados) => { d.paineis = d.paineis.map((p) => (p.blocos.some((b) => b.id === id) ? { ...p, blocos: p.blocos.map((b) => (b.id === id ? fn(b) : b)) } : p)); });
    this.p.mudou();
  }

  /** O painel está na tela: a cotação e o tempo velhos são buscados de novo. */
  abriu(painel: Pick<Painel, 'blocos'>): void {
    const agora = +this.agora();
    for (const b of painel.blocos) {
      if (b.fonte.de !== 'cotacao' && b.fonte.de !== 'tempo') continue;
      if (agora - Date.parse(b.em ?? '1970-01-01') > VENCE_MS && agora - (this.tentou.get(b.id) ?? 0) > INSISTE_MS) void this.consultar(b);
    }
  }

  /** A pessoa pediu para buscar agora. Devolve quantos blocos vão mudar. */
  atualizar(blocos: readonly Bloco[]): number {
    const daqui = blocos.filter((b) => b.fonte.de === 'cotacao' || b.fonte.de === 'tempo'), daIa = blocos.filter((b) => b.fonte.de === 'ia');
    if (daIa.length && !this.p.comIa()) { if (!daqui.length) throw new ErroFerramenta('Para preencher este bloco, ligue uma IA em Configurações, na aba Cérebro.'); } else for (const b of daIa) if (b.id !== this.bloco && !this.fila.includes(b.id)) this.fila.push(b.id);
    for (const b of daqui) void this.consultar(b);
    this.andar();
    return daqui.length + daIa.length;
  }

  private async consultar(b: Bloco): Promise<void> {
    if (this.buscas.has(b.id)) return;
    this.buscas.add(b.id);
    this.tentou.set(b.id, +this.agora());
    const [nome, args] = chamada(b.fonte);
    try {
      const f = this.p.registro.obter(nome);
      if (!f) throw new ErroFerramenta('Este aparelho não faz essa consulta.');
      // Aqui não passa pela conversa, e não há ninguém para responder: uma regra de perguntar também para.
      const regra = julgar(this.p.deposito.ler().regras, { f, args }, this.agora()).find((x) => x.tipo !== 'pode');
      if (regra) {
        if (regra.tipo === 'nunca') this.p.deposito.mudar((d) => { for (const x of d.regras) if (x.id === regra.id) { x.vezes++; x.ultimaEm = this.agora().toISOString(); } });
        throw new ErroFerramenta(recusa(regra, false));
      }
      const r = await f.executar(args, { deposito: this.p.deposito, agora: () => this.agora(), sinal: AbortSignal.timeout(20_000), origem: 'painel', pedido: '', conversa: 0 });
      this.trocar(b.id, (x) => comDado(x, doTexto(b.fonte, r.texto), this.agora()));
    } catch (e) {
      const erro = e instanceof ErroFerramenta ? e.message : 'Não consegui buscar agora.';
      this.trocar(b.id, (x) => ({ ...x, erro: umaLinha(erro, 300) }));
    } finally { this.buscas.delete(b.id); this.p.mudou(); }
  }

  /** Um bloco da IA por vez. */
  private andar(): void {
    while (!this.bloco && this.fila.length) {
      const id = this.fila.shift()!, x = this.achar(id);
      if (!x || x.bloco.fonte.de !== 'ia') continue;
      const impede = this.p.impede?.();
      if (impede) { this.trocar(id, (b) => ({ ...b, erro: umaLinha(impede, 300) })); continue; }
      this.bloco = id;
      this.dado = null;
      this.equipe.esquecer(AJUDANTE_DOS_PAINEIS);
      try { this.equipe.mandar(AJUDANTE_DOS_PAINEIS, pedidoDoBloco(x.painel, x.bloco, this.agora()), { pessoa: x.bloco.fonte.pedido, semTotal: true }); } catch (e) {
        this.bloco = '';
        this.trocar(id, (b) => ({ ...b, erro: e instanceof ErroFerramenta ? umaLinha(e.message, 300) : 'Não consegui começar.' }));
      }
    }
    this.p.mudou();
  }

  private terminou(t: Readonly<TrabalhoDeAgente>, externo: boolean): void {
    const id = this.bloco, d = this.dado;
    this.bloco = '';
    this.dado = null;
    if (id) this.trocar(id, (b) => (d ? comDado(b, { ...d, ...(externo ? { deFora: true as const } : {}) }, this.agora()) : { ...b, erro: umaLinha(t.resultado ?? '', 300) || 'A IA não trouxe nada desta vez.' }));
    this.andar();
  }

  /** Chamado a cada minuto. */
  tique(): void {
    if (this.andando || this.fila.length || !this.p.livre() || !this.p.comIa() || this.p.impede?.()) return;
    const agora = this.agora();
    for (const p of this.p.deposito.ler().paineis) for (const b of p.blocos) {
      const vez = vezDoBloco(b, agora);
      if (!vez) continue;
      this.trocar(b.id, (x) => (x.fonte.de === 'ia' ? { ...x, fonte: { ...x.fonte, ultima: vez } } : x));
      this.fila.push(b.id);
    }
    if (this.fila.length) this.andar();
  }
  /** Para o quadro de tarefas. */
  get oQueFaz(): string { const x = this.bloco ? this.achar(this.bloco) : null; return x ? `${tituloDe(x.bloco, this.agora())}, no painel ${x.painel.nome}` : ''; }
}

function chamada(f: Fonte): [string, Record<string, string>] {
  return f.de === 'cotacao' ? ['cotacao', { de: f.moeda }] : ['previsao_do_tempo', f.de === 'tempo' && f.cidade ? { cidade: f.cidade } : {}];
}
/** As duas consultas respondem em frase: o bloco mostra o número grande e o resto embaixo. */
export function doTexto(f: Fonte, texto: string): Dado {
  if (f.de === 'cotacao') {
    const m = /= (R\$ [\d.,]*\d)(?:, cotação de ([^.]+))?\.?\s*(.*)$/.exec(texto);
    if (m) return { forma: 'numero', valor: m[1]!, legenda: m[3]?.replace(/\.$/, '') || `${acharMoeda(f.moeda)?.um ?? f.moeda} em real` };
  }
  if (f.de === 'tempo') {
    const m = /^([^:]+): (?:(-?\d+ graus) agora, ([^.]+)\. Hoje: )?(.+?)\.?$/.exec(texto);
    if (m?.[2]) return { forma: 'numero', valor: m[2], legenda: `${m[3]} em ${m[1]!.split(',')[0]}. Hoje, ${m[4]}` };
  }
  return { forma: 'texto', valor: umaLinha(texto, 600) };
}
