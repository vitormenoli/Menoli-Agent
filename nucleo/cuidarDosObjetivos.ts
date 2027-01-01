import { Agentes, type PartesDosAgentes, type TrabalhoDeAgente } from './agentes';
import { Deposito } from './deposito';
import { ErroFerramenta, type Ferramenta } from './ferramentas/registro';
import { ferramentaDeRegistrarAvanco } from './ferramentas/objetivos';
import { ajudanteDo, comAPessoa, comNota, estaNaHora, feitos, horaDeLembrar, mudarObjetivo, pedidoDeAvancar, temOQueFazer, trabalhouEmVao, type Objetivo } from './objetivos';
import type { PedidoConfirmacao } from './protocolo';
import { diaLocal } from './rotinas';
import type { Dados } from './tipos';

/** Os ajudantes dos objetivos entram no lugar dos que a pessoa criou. */
class DepositoDosObjetivos extends Deposito {
  constructor(private readonly base: Deposito) { super(undefined, base.lembrancas); }
  override ler(): Readonly<Dados> { const d = this.base.ler(); return { ...d, agentes: d.objetivos.map(ajudanteDo) }; }
  override mudar(fn: (d: Dados) => void): void { this.base.mudar(fn); }
}

export interface PartesDoCuidado extends Omit<PartesDosAgentes, 'terminou' | 'extras' | 'troca'> {
  /** Há uma IA ligada. */
  comIa(): boolean;
  /** Nada mais importante acontecendo: um pedido da pessoa, uma gravação, uma reunião, um jogo. */
  livre(): boolean;
}

const primeiraFrase = (t: string): string => (/^[\s\S]{15,}?[.!?](?=\s|$)/.exec(t.trim())?.[0] ?? t.trim()).replace(/[*#_`]/g, '').replace(/\s+/g, ' ').slice(0, 220);
const idDe = (agente: string): string => agente.replace(/^obj-/, '');

/** Trabalha nos objetivos: na hora combinada ou quando a pessoa pede. Um por vez quando é sozinho. */
export class CuidarDosObjetivos {
  private readonly equipe: Agentes;
  private readonly voltas = new Map<string, { sozinho: boolean; mexeu: boolean; esperava: Set<string> }>();

  constructor(private readonly p: PartesDoCuidado) {
    this.equipe = new Agentes({
      ...p, deposito: new DepositoDosObjetivos(p.deposito),
      extras: (agente) => [ferramentaDeRegistrarAvanco(p.deposito, idDe(agente), () => { const v = this.voltas.get(idDe(agente)); if (v) v.mexeu = true; })],
      troca: maisRigida,
      terminou: (t, extra) => this.terminou(t, extra.externo),
    });
  }

  private agora(): Date { return this.p.agora?.() ?? new Date(); }
  private um(id: string): Objetivo | undefined { return this.p.deposito.ler().objetivos.find((o) => o.id === id); }
  get trabalhos(): readonly TrabalhoDeAgente[] { return this.equipe.trabalhos; }
  get algumRodando(): boolean { return this.equipe.algumRodando; }
  /** Em quais ele está trabalhando agora. */
  get andando(): string[] { return this.trabalhos.filter((t) => t.estado === 'rodando' || t.estado === 'esperando').map((t) => idDe(t.agente)); }
  cartoes(): PedidoConfirmacao[] { return this.equipe.cartoes(); }
  confirmar(id: string, aceita: boolean): void { this.equipe.confirmar(id, aceita); }
  quemDesfaz(id: string): ReturnType<Agentes['quemDesfaz']> { return this.equipe.quemDesfaz(id); }
  parar(id?: string): boolean { return this.equipe.parar(id === undefined ? undefined : id.startsWith('obj-') ? id : `obj-${id}`).length > 0; }

  avancar(id: string, novidade = '', externo = false, sozinho = false): void {
    const o = this.um(id);
    if (!o) throw new ErroFerramenta('Esse objetivo não existe mais.');
    if (!this.p.comIa()) throw new ErroFerramenta('Para eu trabalhar em um objetivo, ligue uma IA em Configurações, na aba Cérebro. Os passos você pode marcar sem ela.');
    // Um objetivo muda muito de um dia para o outro, e tudo que ele precisa saber está no pedido.
    if (!this.andando.includes(id)) this.equipe.esquecer(`obj-${id}`);
    const agora = this.agora();
    // Sem palavras da pessoa, nenhuma trava abre por causa do que está escrito no objetivo. E o "Acesso total" não vale para o que começou sozinho.
    this.equipe.mandar(`obj-${id}`, pedidoDeAvancar(o, agora, novidade), { pessoa: '', externo: externo || o.deFora === true, semTotal: true });
    this.voltas.set(id, { sozinho, mexeu: false, esperava: new Set(comAPessoa(o).map((p) => p.id)) });
    mudarObjetivo(this.p.deposito, id, (x) => ({ ...x, ultima: diaLocal(agora) }));
    this.p.mudou();
  }

  private avisar(texto: string, tom: 'info' | 'ok' | 'erro', falar: boolean): void { this.p.emitir({ tipo: 'aviso', titulo: 'Objetivos', texto, falar, tom }); }

  private terminou(t: Readonly<TrabalhoDeAgente>, externo: boolean): void {
    const id = idDe(t.agente), v = this.voltas.get(id), agora = this.agora();
    this.voltas.delete(id);
    if (!this.um(id) || !v) return;
    const erro = t.estado === 'erro', andou = v.mexeu && !erro;
    mudarObjetivo(this.p.deposito, id, (o) => {
      const { emVao, ...resto } = erro || !t.resultado?.trim() ? o : comNota(o, 'menoli', t.resultado, agora);
      return { ...resto, ...(externo ? { deFora: true as const } : {}), ...(andou || !v.sozinho ? {} : { emVao: (emVao ?? 0) + 1 }) };
    });
    const o = this.um(id)!;
    this.p.mudou();
    if (v.sozinho && trabalhouEmVao(o)) {
      mudarObjetivo(this.p.deposito, id, (x) => ({ ...x, estado: 'pausado' }));
      return this.avisar(`Pausei "${o.titulo}", porque tentei ${o.emVao} vezes e não andei.${erro && t.resultado ? ` O último erro: ${primeiraFrase(t.resultado)}` : ''} Abra Objetivos para ver os passos.`, 'erro', true);
    }
    // Sozinho e de madrugada, um erro passageiro não vale acordar ninguém: fica no quadro.
    if (erro) return this.avisar(`Não consegui avançar em "${o.titulo}": ${primeiraFrase(t.resultado ?? '')}`, 'erro', !v.sozinho);
    const novos = comAPessoa(o).filter((p) => !v.esperava.has(p.id));
    if (novos.length) return this.avisar(`Preciso de você em "${o.titulo}": ${novos[0]!.nota || novos[0]!.texto}${novos.length > 1 ? `. E mais ${novos.length - 1}` : ''}.`.replace(/([.!?])\.$/, '$1'), 'info', true);
    if (o.passos.length && feitos(o) === o.passos.length) return this.avisar(`Todos os passos de "${o.titulo}" estão feitos. Se acabou mesmo, diga "conclui o objetivo ${o.titulo}".`, 'ok', true);
    this.avisar(`Avancei em "${o.titulo}". ${primeiraFrase(t.resultado ?? '')}`.trim(), 'ok', !v.sozinho);
  }

  /** Chamado a cada minuto. */
  tique(): void {
    if (!this.p.livre() || this.andando.length || this.p.impede?.()) return;
    const agora = this.agora();
    for (const o of this.p.deposito.ler().objetivos) {
      if (!estaNaHora(o, agora)) continue;
      const olhou = (mais: Partial<Objetivo> = {}): void => mudarObjetivo(this.p.deposito, o.id, (x) => ({ ...x, ultima: diaLocal(agora), ...mais }));
      if (this.p.comIa() && temOQueFazer(o)) {
        try { this.avancar(o.id, '', false, true); } catch (e) { if (!(e instanceof ErroFerramenta)) throw e; olhou(); }
        return;
      }
      // Nada para ele fazer: lembra a pessoa da parte dela de vez em quando, e não todo dia.
      const dela = comAPessoa(o)[0] ?? o.passos.find((p) => p.situacao !== 'feito');
      const lembra = horaDeLembrar(o, agora) && (dela !== undefined || o.passos.length > 0);
      olhou(lembra ? { lembrou: diaLocal(agora) } : {});
      if (lembra) return this.avisar(dela ? `"${o.titulo}" está esperando você: ${dela.nota || dela.texto}`.replace(/([^.!?])$/, '$1.') : `Todos os passos de "${o.titulo}" estão feitos. Se acabou mesmo, diga "conclui o objetivo ${o.titulo}".`, 'info', true);
    }
  }
}

/** O que sai deste computador só vai com um sim, mesmo com "Permitir tudo": ninguém pediu isso agora. */
export function maisRigida(f: Ferramenta): Ferramenta | null {
  if (f.soLeitura || (f.grupo !== 'conectores' && f.grupo !== 'plugins' && !f.sai)) return f;
  return { ...f, liberada: () => false, exigeSempre: async (a, c, q) => (await f.exigeSempre?.(a, c, q)) ?? 'Comecei isto sozinho, por um objetivo seu. Confira antes de eu mandar.' };
}
