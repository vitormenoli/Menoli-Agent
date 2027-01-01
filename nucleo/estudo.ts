import { acharBaralhos, diasEntre, falarDias, filaDe, limparFrente, limparVerso, MAIS_NOVOS, MAX_BARALHOS, MAX_CARTOES, MAX_TOTAL, nomeDoBaralho, NOTAS, novoCartao, prazosDe, responder, resumir, resumos, type Baralho, type Cartao, type Nota, type ResumoDoBaralho } from './cartoes';
import type { Deposito } from './deposito';
import type { Args } from './esquema';
import { diaIso } from './pessoas';
import type { DoCliente, DoServidor } from './protocolo';
import { limparPontas, normalizar, semGentileza } from './texto';
import { novoId } from './tipos';

/** O cartão que está na mesa, com o que a tela precisa para mostrar. */
export interface CartaoNaMesa { id: string; frente: string; verso: string; de?: string; novo?: true; /** Errou antes, ainda hoje. */ denovo?: true; /** Quando volta em cada resposta: errei, difícil, bom, fácil. */ prazos: string[] }
export interface EstudoNaTela { baralho: string; cartao: CartaoNaMesa | null; /** Contando o que está na mesa. */ faltam: number; feitos: number; certos: number; podeVoltar: boolean; /** Quantos novos ainda há, para quem quer ir além do dia. */ novosGuardados: number; proximo?: string }
export interface CartaoNaLista { id: string; frente: string; verso: string; de?: string; quando?: string; erros: number; vezes: number }

type Pedido = Extract<DoCliente, { tipo: 'cartoes' }>;
interface Sessao { aMais: number; feitos: number; certos: number; pilha: Array<{ antes: Cartao; certo: boolean }> }
const MAX_VOLTAR = 50;

/** A mesa de estudo: a fila de cada baralho, a resposta de cada cartão e o voltar. A tela e a conversa usam a mesma. */
export class MesaDeEstudo {
  private readonly sessoes = new Map<string, Sessao>();
  constructor(private readonly deposito: Deposito, private readonly agora: () => Date = () => new Date()) {}

  private sessao(id: string): Sessao { let s = this.sessoes.get(id); if (!s) this.sessoes.set(id, s = { aMais: 0, feitos: 0, certos: 0, pilha: [] }); return s; }
  baralho(id: string): Readonly<Baralho> | undefined { return this.deposito.ler().baralhos.find((b) => b.id === id); }
  resumos(): ResumoDoBaralho[] { return resumos(this.deposito.ler().baralhos, this.agora()); }
  comecar(id: string): void { this.sessoes.delete(id); }

  estudo(id: string): EstudoNaTela | null {
    const b = this.baralho(id), agora = this.agora(), hoje = diaIso(agora);
    if (!b) return null;
    const s = this.sessao(id), fila = filaDe(b, hoje, s.aMais), c = fila[0], { proximo } = resumir(b, hoje);
    return {
      baralho: id, faltam: fila.length, feitos: s.feitos, certos: s.certos, podeVoltar: s.pilha.length > 0, novosGuardados: b.cartoes.filter((x) => x.s === undefined).length - fila.filter((x) => x.s === undefined).length, ...(!c && proximo ? { proximo } : {}),
      cartao: c ? { id: c.id, frente: c.frente, verso: c.verso, ...(c.de ? { de: c.de } : {}), ...(c.s === undefined ? { novo: true as const } : {}), ...(c.denovo !== undefined && c.ultima === hoje ? { denovo: true as const } : {}), prazos: prazosDe(b, c, agora) } : null,
    };
  }
  /** Só vale para o cartão que está na mesa: dois cliques seguidos não respondem dois. */
  nota(id: string, cartao: string, nota: Nota): boolean {
    const b = this.baralho(id), c = b && filaDe(b, diaIso(this.agora()), this.sessao(id).aMais)[0];
    if (!b || !c || c.id !== cartao) return false;
    const antes = structuredClone(c) as Cartao, depois = responder(b, c, nota, this.agora()), s = this.sessao(id);
    this.trocar(id, depois);
    s.pilha.push({ antes, certo: nota > 1 });
    if (s.pilha.length > MAX_VOLTAR) s.pilha.shift();
    s.feitos++;
    if (nota > 1) s.certos++;
    return true;
  }
  voltar(id: string): boolean {
    const s = this.sessao(id), u = s.pilha.pop();
    if (!u) return false;
    s.feitos--;
    if (u.certo) s.certos--;
    this.trocar(id, u.antes);
    return true;
  }
  /** O texto fica o de agora: ele pode ter sido corrigido depois da resposta. */
  private trocar(id: string, c: Cartao): void {
    this.deposito.mudar((d) => { const b = d.baralhos.find((x) => x.id === id), i = b?.cartoes.findIndex((x) => x.id === c.id) ?? -1; if (b && i >= 0) b.cartoes[i] = { ...c, frente: b.cartoes[i]!.frente, verso: b.cartoes[i]!.verso }; });
  }
  lista(id: string): CartaoNaLista[] {
    return (this.baralho(id)?.cartoes ?? []).map((c) => ({ id: c.id, frente: c.frente, verso: c.verso, ...(c.de ? { de: c.de } : {}), ...(c.s === undefined ? {} : { quando: c.quando }), erros: c.erros, vezes: c.vezes }));
  }

  /** Os botões da tela de estudo. */
  atender(m: Pedido): DoServidor | null {
    const erro = (texto: string): DoServidor => ({ tipo: 'aviso', titulo: 'Estudar', texto, falar: false, tom: 'erro' });
    const id = typeof m.baralho === 'string' ? m.baralho : '', daMesa = (): DoServidor | null => { const e = this.estudo(id); return e && { tipo: 'estudo', ...e }; }, aLista = (): DoServidor => ({ tipo: 'baralho', id, cartoes: this.lista(id) });
    switch (m.fazer) {
      case 'abrir': this.comecar(id); return daMesa();
      case 'mais': this.sessao(id).aMais += MAIS_NOVOS; return daMesa();
      case 'nota': { const n = NOTAS.find(([x]) => x === m.nota)?.[0]; if (n && typeof m.cartao === 'string') this.nota(id, m.cartao, n); return daMesa(); }
      case 'voltar': this.voltar(id); return daMesa();
      case 'ver': return aLista();
      case 'novo': {
        const nome = nomeDoBaralho(m.nome), l = this.deposito.ler().baralhos;
        if (!nome) return erro('Escreva o nome do baralho.');
        if (l.some((b) => normalizar(b.nome) === normalizar(nome))) return erro('Já existe um baralho com esse nome.');
        if (l.length >= MAX_BARALHOS) return erro(`Cabem até ${MAX_BARALHOS} baralhos. Apague um antes.`);
        this.deposito.mudar((d) => { d.baralhos.push({ id: novoId(), nome, cartoes: [], criadoEm: this.agora().toISOString() }); });
        return null;
      }
      case 'baralho': {
        const nome = nomeDoBaralho(m.nome), prova = typeof m.prova === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.prova) ? m.prova : '';
        if (!nome) return erro('Escreva o nome do baralho.');
        if (this.deposito.ler().baralhos.some((b) => b.id !== id && normalizar(b.nome) === normalizar(nome))) return erro('Já existe um baralho com esse nome.');
        this.deposito.mudar((d) => { const b = d.baralhos.find((x) => x.id === id); if (!b) return; b.nome = nome; marcarProva(b, prova, diaIso(this.agora())); });
        return null;
      }
      case 'apagar_baralho': this.sessoes.delete(id); this.deposito.mudar((d) => { d.baralhos = d.baralhos.filter((b) => b.id !== id); }); return null;
      case 'salvar': {
        const frente = limparFrente(m.frente), verso = limparVerso(m.verso), b = this.baralho(id);
        if (!b) return null;
        if (!frente || !verso) return erro('Escreva a pergunta e a resposta.');
        if (!m.cartao && (b.cartoes.length >= MAX_CARTOES || this.deposito.ler().baralhos.reduce((n, x) => n + x.cartoes.length, 0) >= MAX_TOTAL)) return erro(b.cartoes.length >= MAX_CARTOES ? `Cabem até ${MAX_CARTOES} cartões em um baralho.` : `Cabem até ${MAX_TOTAL} cartões ao todo.`);
        this.deposito.mudar((d) => {
          const x = d.baralhos.find((y) => y.id === id)!, c = x.cartoes.find((y) => y.id === m.cartao);
          if (c) { c.frente = frente; c.verso = verso; } else if (!m.cartao) x.cartoes.push(novoCartao({ frente, verso }, diaIso(this.agora())));
        });
        return m.mesa ? daMesa() : aLista();
      }
      case 'apagar': {
        const s = this.sessao(id);
        s.pilha = s.pilha.filter((x) => x.antes.id !== m.cartao);
        this.deposito.mudar((d) => { const b = d.baralhos.find((x) => x.id === id); if (b) b.cartoes = b.cartoes.filter((c) => c.id !== m.cartao); });
        return m.mesa ? daMesa() : aLista();
      }
    }
    return null;
  }
}

/** Com a prova mais perto, o que estava marcado para depois dela vem para antes. */
export function marcarProva(b: Baralho, prova: string, hoje: string): void {
  if (!prova) { delete b.prova; return; }
  b.prova = prova;
  if (prova <= hoje) return;
  const vespera = new Date(Date.parse(`${prova}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  for (const c of b.cartoes) if (c.s !== undefined && c.quando > vespera) c.quando = vespera > hoje ? vespera : hoje;
}

// ---------------------------------------------------------------- Contar e pedir em palavras

const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;
export function contarBaralho(r: Readonly<ResumoDoBaralho>, hoje: string): string {
  const agora = r.hoje ? `${r.hoje} para hoje${r.novos && r.novos < r.hoje ? `, ${plural(r.novos, 'novo', 'novos')}` : ''}` : r.proximo ? `em dia, o próximo volta ${falarDias(diasEntre(hoje, r.proximo))}` : 'vazio';
  return `${r.nome}: ${plural(r.total, 'cartão', 'cartões')}, ${agora}${r.prova ? `. Prova ${r.prova === hoje ? 'hoje' : falarDias(diasEntre(hoje, r.prova))}` : ''}`;
}
/** Para o bom dia. Vazio quando está tudo em dia. */
export function estudoDeHoje(l: readonly Baralho[], agora: Date): string {
  const com = resumos(l, agora).filter((r) => r.hoje > 0), n = com.reduce((t, r) => t + r.hoje, 0);
  return n ? `${plural(n, 'cartão', 'cartões')} para estudar${com.length === 1 ? `, de ${com[0]!.nome}` : `, em ${com.length} baralhos`}` : '';
}

const ESTUDAR = 'estudar|revisar|treinar';
const CARTOES = '(?:cartoes(?: de estudo)?|flash ?cards?|cards?|baralhos?)';
/** "Quero estudar", "abre o baralho de história", "cria 20 cartões do aula.pdf", "cria um cartão: capital da França | Paris". O resto é com a IA. */
export function interpretarEstudo(texto: string, baralhos: readonly Baralho[]): { acao: 'estudar' | 'criar_cartoes'; args: Args } | null {
  const cru = semGentileza(limparPontas(texto.normalize('NFC')), true), n = normalizar(cru);
  if (cru.length !== n.length) return null;
  const pedaco = (m: RegExpExecArray, k: number): string => { const t = m[k]!, i = m.index + m[0].lastIndexOf(t); return cru.slice(i, i + t.length).trim(); };
  const pronto = /^(?:cri[ae]|faz|faca|poe|adiciona|anota|guarda)(?: me)? (?:um |outro |mais um )?(?:cartao|flash ?card)(?: de estudo)?(?: (?:no|na) (?:baralho )?(?:de |do |da )?([^:|]{1,60}))? ?: ?([^|\n]+\|[^|\n]+)$/.exec(n);
  if (pronto) return { acao: 'criar_cartoes', args: { cartoes: pedaco(pronto, 2), ...(pronto[1] ? { baralho: pedaco(pronto, 1) } : {}) } };
  if (n.length > 300) return null;
  const criar = new RegExp(`^(?:cri[ae]|criar|faz|faca|fazer|ger[ae]|gerar|mont[ae]|quero)(?: me)? (?:uns |os )?(?:(\\d{1,3}) )?${CARTOES}(?: de perguntas? e respostas?)? (do|da|dos|das|de|sobre|com) (.+)$`).exec(n);
  if (criar) {
    const resto = pedaco(criar, 3), quantos: Args = criar[1] ? { quantos: Number(criar[1]) } : {}, arquivo = /^(?:arquivo |pdf |video |documento |texto )?(.+\.(?:pdf|docx|pptx|txt|md|csv|tsv|mp4|m4v|mov|mkv|webm)|(?:meu )?[uú]ltimo v[ií]deo)$/i.exec(resto);
    if (arquivo) return { acao: 'criar_cartoes', args: { arquivo: arquivo[1]!, ...quantos } };
    return criar[2] === 'sobre' && !/\b(?:isso|isto|esse|essa|este|esta|conversa|acima)\b/.test(criar[3]!) ? { acao: 'criar_cartoes', args: { assunto: resto, ...quantos } } : null;
  }
  if (/^(?:quantos cartoes (?:eu )?(?:tenho|faltam|tem)(?: (?:para|pra))?(?: (?:estudar|revisar))?(?: (?:para |pra )?hoje)?|o que (?:eu )?tenho (?:para|pra) (?:estudar|revisar)(?: hoje)?|(?:quais (?:sao )?)?(?:os )?meus baralhos)$/.test(n)) return { acao: 'estudar', args: { fazer: 'lista' } };
  const abrir = new RegExp(`^(?:(?:quero|vou|vamos|bora|hora de|deixa eu|preciso) (?:${ESTUDAR})|(?:abr[ae]|mostra|ver|comeca)(?: (?:o|os|a|as))?(?: meus?)? ${CARTOES})(?: (?:os |o |meus? )?${CARTOES})?(?: (?:agora|hoje))?(?: (?:de |do |da |o |a )?(.+?))?$`).exec(n);
  if (!abrir) return /^meus (?:cartoes|flash ?cards)$/.test(n) ? { acao: 'estudar', args: { fazer: 'abrir' } } : null;
  // "Quero estudar inglês" sem um baralho de inglês é uma conversa, ou um objetivo.
  if (!abrir[1]) return baralhos.length || new RegExp(CARTOES).test(n) ? { acao: 'estudar', args: { fazer: 'abrir' } } : null;
  const qual = acharBaralhos(baralhos, pedaco(abrir, 1));
  return qual.length === 1 ? { acao: 'estudar', args: { fazer: 'abrir', baralho: qual[0]!.nome } } : null;
}
