import type { Conversas } from './conversas';
import type { Deposito } from './deposito';
import { acharRepetido, DIAS_OLHADOS, marcarMostrado, marcarRespondido, pedidosDaConversa, type JaVisto, type OQueOlhar, type PedidoFeito, type Repetido } from './repete';
import { diaLocal } from './rotinas';

export interface PartesDoQueRepete {
  deposito: Deposito;
  conversas: Conversas;
  serve: OQueOlhar['serve'];
  /** Tem uma janela aberta, e ela não está gravando, jogando, em reunião nem em um modo separado. */
  podeMostrar(): boolean;
  /** Ninguém está no meio de uma resposta nem de um trabalho. */
  livre(): boolean;
  mudou(): void;
  agora?(): Date;
}
/** Ler as conversas dos últimos dias custa disco, então não é a cada frase. */
const DESCANSO_MS = 3_600_000;

/** Percebe o pedido que se repete e oferece, uma vez só, transformar em rotina. Quem cria é o clique da pessoa. */
export class CuidarDoQueRepete {
  private achado: Repetido | null = null;
  private olhou = -Infinity;
  private olhando = false;
  constructor(private readonly p: PartesDoQueRepete) {}

  private agora(): Date { return this.p.agora?.() ?? new Date(); }
  private get ligado(): boolean { const { config } = this.p.deposito.ler(); return config.sugerirRotinas && config.guardarConversas; }
  /** O que a tela mostra agora. Some na hora em que a pessoa desliga ou entra em um modo separado. */
  get atual(): Repetido | null { return this.achado && this.ligado && this.p.podeMostrar() ? this.achado : null; }

  private async procurar(vistos: readonly JaVisto[], sal: string): Promise<Repetido | null> {
    const agora = this.agora(), desde = new Date(+agora - DIAS_OLHADOS * 86_400_000).toISOString(), { rotinas, config } = this.p.deposito.ler();
    const pedidos: PedidoFeito[] = [];
    await this.p.conversas.desde(desde, (c) => pedidos.push(...pedidosDaConversa(c, desde, config.nome)));
    return acharRepetido(pedidos, { agora, rotinas, vistos, sal, serve: this.p.serve });
  }

  async olhar(): Promise<void> {
    const agora = this.agora(), { repete } = this.p.deposito.ler();
    // Ficou na tela até virar o dia e ela não mexeu: sai, e pode voltar mais uma vez.
    if (this.achado && repete.dia !== diaLocal(agora)) { this.achado = null; this.p.mudou(); }
    if (this.olhando || this.achado || !this.p.livre() || !this.ligado || repete.dia === diaLocal(agora) || +agora - this.olhou < DESCANSO_MS || !this.p.podeMostrar()) return;
    this.olhando = true;
    this.olhou = +agora;
    try {
      const sal = repete.sal ?? crypto.randomUUID(), r = await this.procurar(repete.vistos, sal);
      // Enquanto lia, ela pode ter desligado ou começado a gravar.
      if (!r || !this.ligado || !this.p.podeMostrar()) return;
      this.achado = r;
      this.p.deposito.mudar((d) => { d.repete = marcarMostrado(d.repete, r.codigo, sal, agora); });
      this.p.mudou();
    } finally { this.olhando = false; }
  }

  /** Uma conversa saiu do histórico: se a sugestão dependia dela, sai junto. */
  async conferir(): Promise<void> {
    const antes = this.achado;
    if (!antes) return;
    const { vistos, sal = '' } = this.p.deposito.ler().repete;
    const r = await this.procurar(vistos.filter((x) => x.codigo !== antes.codigo), sal);
    if (this.achado === antes && r?.codigo !== antes.codigo) { this.achado = null; this.p.mudou(); }
  }

  /** A pessoa respondeu. Devolve o que estava na tela, se ainda era este. */
  responder(codigo: string): Repetido | null {
    const r = this.achado;
    if (!r || r.codigo !== codigo) return null;
    this.achado = null;
    this.p.deposito.mudar((d) => { d.repete = marcarRespondido(d.repete, codigo); });
    this.p.mudou();
    return r;
  }
}
