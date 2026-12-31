import { Eventos } from './eventos';
import { normalizar } from './texto';

/**
 * Memória infinita: tudo que foi guardado fica em um texto que a pessoa pode ler e corrigir. A IA recebe só um
 * resumo curto e o que combina com o pedido. O formato é o do projeto memoria-infinita, então os dois se entendem.
 */
export const TIPOS_DE_LEMBRANCA = ['regra', 'preferencia', 'decisao', 'tarefa', 'fato', 'erro', 'arquivo'] as const;
export type TipoDeLembranca = (typeof TIPOS_DE_LEMBRANCA)[number];
const NOMES: Record<TipoDeLembranca, string> = { regra: 'regra', preferencia: 'preferência', decisao: 'decisão', tarefa: 'tarefa', fato: 'fato', erro: 'erro', arquivo: 'arquivo' };

export interface Lembranca {
  id: number;
  tipo: TipoDeLembranca;
  titulo: string;
  /** "2026-12-30 17:45", no horário local. */
  quando: string;
  resumo: string;
  /** Entra sempre no resumo que a IA recebe. */
  fixa: boolean;
  /** Número da lembrança que ficou no lugar desta. */
  trocada: number | null;
  texto: string;
}
export type NovaLembranca = Partial<Omit<Lembranca, 'id' | 'trocada'>> & { texto: string; /** Número da lembrança antiga que esta substitui. */ troca?: number };

/** O que uma ferramenta fez com um arquivo, para ele saber responder "cadê aquele html?". */
export interface Rastro { fez: 'criou' | 'moveu' | 'editou' | 'apagou'; caminho: string; /** De onde saiu, quando mudou de lugar. */ de?: string; pasta?: true }

export const MAX_TEXTO = 4000;
const LIMITE_DO_RESUMO = 4800;
const CRIADOS_NO_RESUMO = 6;

const umaLinha = (s: string): string => s.replace(/[\u0000-\u001f\s]+/g, ' ').trim();
const cortar = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…`);
const dois = (n: number): string => String(n).padStart(2, '0');
export const horaLocal = (d: Date): string => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())} ${dois(d.getHours())}:${dois(d.getMinutes())}`;
/** "30/12/2026", ou vazio se a data foi mexida à mão. */
export const diaFalado = (quando: string): string => /^(\d{4})-(\d\d)-(\d\d)/.exec(quando)?.slice(1).reverse().join('/') ?? '';

// ---------- o arquivo ----------
const CABECALHO = `# Memória completa

Tudo que o assistente guardou. Você pode ler, corrigir e apagar à vontade.
A IA não lê este arquivo inteiro: ela recebe um resumo curto e busca aqui quando precisa.
`;

export function escreverLembranca(l: Lembranca): string {
  return `## #${l.id} · ${NOMES[l.tipo]} · ${l.titulo}
- quando: ${l.quando}
- resumo: ${l.resumo}
${l.fixa ? '- fixa: sim\n' : ''}${l.trocada ? `- trocada por: #${l.trocada}\n` : ''}
${l.texto.replace(/^(\\*)## #/gm, '$1\\## #')}
`;
}
export const escreverMemoria = (itens: readonly Lembranca[]): string => `${CABECALHO}\n${itens.map(escreverLembranca).join('\n')}`;

export function lerMemoria(bruto: string): Lembranca[] {
  const itens: Lembranca[] = [];
  const usados = new Set<number>();
  for (const bloco of bruto.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split(/^(?=## #\d+ · )/m)) {
    const m = /^## #(\d{1,9}) · ([^·\n]+) · (.+)\n([\s\S]*)$/.exec(bloco);
    if (!m || usados.has(Number(m[1]))) continue;
    const tipo = normalizar(m[2]!.trim()) as TipoDeLembranca;
    const l: Lembranca = { id: Number(m[1]), tipo: TIPOS_DE_LEMBRANCA.includes(tipo) ? tipo : 'fato', titulo: cortar(m[3]!.trim(), 200), quando: '', resumo: '', fixa: false, trocada: null, texto: '' };
    const linhas = m[4]!.split('\n');
    let i = 0;
    for (; i < linhas.length; i++) {
      const c = /^- (quando|resumo|fixa|trocada por): (.*)$/.exec(linhas[i]!);
      if (!c) break;
      const v = c[2]!.trim();
      if (c[1] === 'fixa') l.fixa = v === 'sim';
      else if (c[1] === 'trocada por') l.trocada = Number(v.replace('#', '')) || null;
      else if (c[1] === 'quando') l.quando = v.slice(0, 16);
      else l.resumo = v;
    }
    l.texto = linhas.slice(i).join('\n').replace(/^(\\*)\\(## #)/gm, '$1$2').trim();
    l.resumo ||= cortar(umaLinha(l.texto || l.titulo), 200);
    usados.add(l.id);
    itens.push(l);
  }
  return itens;
}

// ---------- achar (BM25, sem internet e sem IA) ----------
const VAZIAS = new Set('para pra pro pelo pela como mais uma uns umas com sem que dos das nos nas por foi ser tem ter esta este isso esse essa aquele aquela aqueles aquelas quando onde muito cada entre sobre depois antes todo toda todos todas seu sua seus suas meu minha meus minhas nao sim ele ela eles elas voce ontem hoje agora ficou fazer feito fez cade qual quais lembra lembrar mim ainda tambem'.split(' '));
export const palavrasDe = (s: string): string[] => (normalizar(s).match(/[a-z0-9][a-z0-9.+#-]*[a-z0-9]|[a-z0-9]/g) ?? []).flatMap((p) => (/[.-]/.test(p) ? [p, ...p.split(/[.-]+/)] : [p])).filter((p) => p.length > 2 && !VAZIAS.has(p));
/** Palavras com o mesmo começo contam: "decidimos" acha "decidido". */
const combina = (a: string, b: string): boolean => a === b || (a.length > 3 && b.length > 3 && (a.startsWith(b) || b.startsWith(a) || (a.length > 5 && b.length > 5 && a.slice(0, 5) === b.slice(0, 5))));

/** As palavras de cada lembrança ficam prontas entre uma busca e outra. O título conta três vezes. */
const prontas = new WeakMap<Lembranca, { de: string; p: string[] }>();
function lidas(l: Lembranca): string[] {
  const de = `${l.titulo}\n${l.texto}`;
  const ja = prontas.get(l);
  if (ja?.de === de) return ja.p;
  const t = palavrasDe(l.titulo);
  const p = [...t, ...t, ...t, ...palavrasDe(l.texto)];
  prontas.set(l, { de, p });
  return p;
}

export function buscarLembrancas(itens: readonly Lembranca[], pergunta: string, n = 5): Lembranca[] {
  const q = [...new Set(palavrasDe(pergunta))].slice(0, 24);
  if (!q.length || !itens.length) return [];
  const docs = itens.map((l) => ({ l, p: lidas(l) }));
  const media = docs.reduce((s, d) => s + d.p.length, 0) / docs.length || 1;
  const vezes = q.map((t) => docs.map((d) => d.p.reduce((s, p) => s + (p === t ? 1 : combina(p, t) ? 0.6 : 0), 0)));
  return docs.map((d, k) => {
    let nota = 0;
    let achadas = 0;
    q.forEach((_t, j) => {
      const df = vezes[j]!.filter(Boolean).length;
      const f = vezes[j]![k]!;
      if (f) achadas++;
      nota += (Math.log(1 + (docs.length - df + 0.5) / (df + 0.5)) * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * d.p.length) / media));
    });
    // Em um pedido comprido, uma palavra só em comum é coincidência.
    return { l: d.l, nota: achadas * 3 < q.length ? 0 : d.l.trocada ? nota * 0.4 : nota };
  }).filter((r) => r.nota > 0).sort((a, b) => b.nota - a.nota || b.l.id - a.l.id).slice(0, n).map((r) => r.l);
}

// ---------- o resumo que a IA sempre recebe ----------
const linhaDe = (l: Lembranca): string => {
  const c = l.tipo === 'arquivo' ? caminhosDe(l)[0] : undefined;
  if (c) return `- #${l.id} (${diaFalado(l.quando)}) ${cortar(c, 220)}${pedidoDe(l) ? `, pedido: "${cortar(pedidoDe(l), 90)}"` : ''}`;
  return `- #${l.id} ${cortar(umaLinha(l.resumo), 220)}`;
};
const GRUPOS: ReadonlyArray<readonly [TipoDeLembranca, string]> = [['regra', 'Regras da pessoa'], ['preferencia', 'Preferências'], ['tarefa', 'Em aberto'], ['decisao', 'Decisões'], ['fato', 'Fatos'], ['erro', 'Problemas já resolvidos']];

/** Um pedaço do resumo. Sem nome, é um recado solto. */
export interface ParteDaMemoria { nome: string; linhas: string[] }

export function partesDoResumo(itens: readonly Lembranca[], pedido = '', max = LIMITE_DO_RESUMO): ParteDaMemoria[] {
  const vivas = itens.filter((l) => !l.trocada);
  const peso = (l: Lembranca) => (l.fixa ? 3 : l.tipo === 'regra' || l.tipo === 'preferencia' ? 2 : l.tipo === 'tarefa' ? 1 : 0);
  const dentro = new Map<number, string>();
  let gasto = 0;
  const criados = vivas.filter((l) => l.tipo === 'arquivo').sort((a, b) => b.id - a.id).slice(0, CRIADOS_NO_RESUMO);
  for (const l of [...criados, ...vivas.filter((x) => x.tipo !== 'arquivo').sort((a, b) => peso(b) - peso(a) || b.id - a.id)]) {
    const linha = linhaDe(l);
    if (gasto + linha.length > max) continue;
    gasto += linha.length + 1;
    dentro.set(l.id, linha);
  }
  const lista = (l: Lembranca[]) => l.flatMap((x) => dentro.get(x.id) ?? []);
  const partes: ParteDaMemoria[] = GRUPOS.map(([tipo, nome]) => ({ nome, linhas: lista(vivas.filter((l) => l.tipo === tipo).sort((a, b) => b.id - a.id)) }));
  partes.push({ nome: 'O que você criou por último', linhas: lista(criados) });
  const combinam = pedido ? buscarLembrancas(vivas, pedido, 4).filter((l) => !dentro.has(l.id)) : [];
  partes.push({ nome: 'Lembranças que podem ter a ver com este pedido', linhas: combinam.map(linhaDe) });
  const fora = vivas.length - dentro.size - combinam.length;
  if (fora > 0) partes.push({ nome: '', linhas: [`E mais ${fora} ${fora === 1 ? 'guardada' : 'guardadas'}, que você acha com buscar_memoria.`] });
  return partes.filter((p) => p.linhas.length);
}

// ---------- arquivos criados ----------
const caminhosDe = (l: Lembranca): string[] => [...l.texto.matchAll(/^(?:Caminho|Antes): (.+)$/gm)].map((m) => m[1]!.trim());
const pedidoDe = (l: Lembranca): string => /^Pedido: (.+)$/m.exec(l.texto)?.[1] ?? '';
export const caminhosDaLembranca = caminhosDe;
const nomeDe = (c: string): string => c.split(/[\\/]/).filter(Boolean).at(-1) ?? c;
const mesmo = (a: string, b: string): boolean => (/^[a-z]:/i.test(a) ? a.toLowerCase() === b.toLowerCase() : a === b);
/** O caminho novo, se `c` é o que saiu do lugar ou está dentro dele. */
const seguir = (c: string, de: string, para: string): string | null => (mesmo(c, de) ? para : /[\\/]/.test(c[de.length] ?? '') && mesmo(c.slice(0, de.length), de) ? para + c.slice(de.length) : null);

const SEGREDOS = [/\bsk-[A-Za-z0-9_-]{16,}/, /\bnvapi-[A-Za-z0-9_-]{16,}/, /\bgh[pousr]_[A-Za-z0-9]{20,}/, /\bgithub_pat_\w{20,}/, /\bAKIA[0-9A-Z]{16}\b/, /\bAIza[\w-]{30,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\b(?:senha|password|secret|cvv|token|api[ _-]?key|chave (?:de api|pix))\b/i];
export const temSegredo = (s: string): boolean => SEGREDOS.some((r) => r.test(s));

/** Guarda na memória do programa. O app troca `gravar` por uma versão que escreve no arquivo. */
export class Lembrancas {
  readonly eventos = new Eventos<{ mudou: null }>();
  protected itens: Lembranca[] = [];

  /** Relê se alguém mexeu por fora. */
  protected conferir(): void { /* só quem tem arquivo precisa */ }
  /** `nova` vem sozinha quando nada do que já existia mudou. */
  protected gravar(_nova?: Lembranca): void { /* fica só aqui */ }
  private mudou(nova?: Lembranca): void { this.gravar(nova); this.eventos.emitir('mudou', null); }

  todas(): readonly Lembranca[] { this.conferir(); return this.itens; }

  guardar(n: NovaLembranca, agora = new Date()): { item: Lembranca; repetida: boolean } {
    this.conferir();
    const texto = n.texto.replace(/\r\n/g, '\n').trim().slice(0, MAX_TEXTO);
    const tipo = n.tipo ?? 'fato';
    const titulo = cortar(umaLinha(n.titulo || texto).replace(/·/g, '-'), 120);
    const igual = this.itens.find((l) => !l.trocada && l.tipo === tipo && l.texto === texto && l.titulo === titulo);
    if (igual) return { item: igual, repetida: true };
    const item: Lembranca = { id: this.itens.reduce((m, l) => Math.max(m, l.id), 0) + 1, tipo, titulo, quando: n.quando || horaLocal(agora), resumo: cortar(umaLinha(n.resumo || texto), 220), fixa: n.fixa === true, trocada: null, texto };
    const antiga = n.troca === undefined ? undefined : this.itens.find((l) => l.id === n.troca && !l.trocada);
    if (antiga) antiga.trocada = item.id;
    this.itens.push(item);
    this.mudou(antiga ? undefined : item);
    return { item, repetida: false };
  }

  /** Apaga de verdade, e devolve o que saiu para poder voltar. */
  esquecer(ids: readonly number[]): Lembranca[] {
    this.conferir();
    const fora = this.itens.filter((l) => ids.includes(l.id));
    if (!fora.length) return [];
    this.itens = this.itens.filter((l) => !ids.includes(l.id));
    // Quem tinha sido trocada por uma que saiu volta a valer.
    for (const l of this.itens) if (l.trocada && ids.includes(l.trocada)) l.trocada = null;
    this.mudou();
    return fora;
  }
  devolver(itens: readonly Lembranca[]): void {
    this.conferir();
    const novas = itens.filter((l) => !this.itens.some((x) => x.id === l.id));
    if (!novas.length) return;
    this.itens = [...this.itens, ...novas].sort((a, b) => a.id - b.id);
    this.mudou();
  }

  substituir(itens: readonly Lembranca[]): void { this.itens = itens.map((l) => ({ ...l })); this.mudou(); }

  /** Põe as que ainda não existem, com números novos. */
  juntar(itens: readonly Lembranca[]): number {
    this.conferir();
    const chave = (l: Lembranca) => `${l.tipo}|${l.titulo}|${l.texto}`;
    const tem = new Map(this.itens.map((l) => [chave(l), l.id]));
    const novo = new Map<number, number>();
    let id = this.itens.reduce((m, l) => Math.max(m, l.id), 0);
    const entram: Lembranca[] = [];
    for (const l of itens) {
      const ja = tem.get(chave(l));
      if (ja !== undefined) { novo.set(l.id, ja); continue; }
      novo.set(l.id, ++id);
      tem.set(chave(l), id);
      entram.push({ ...l, id });
    }
    if (!entram.length) return 0;
    for (const l of entram) l.trocada = l.trocada ? novo.get(l.trocada) ?? null : null;
    this.itens = [...this.itens, ...entram];
    this.mudou();
    return entram.length;
  }

  resumo(pedido = ''): ParteDaMemoria[] { return partesDoResumo(this.todas(), pedido); }
  /** As linhas de tudo que ainda vale, escritas como no resumo. */
  linhas(): Set<string> { return new Set(this.todas().filter((l) => !l.trocada).map(linhaDe)); }
  buscar(pergunta: string, n = 5): Lembranca[] { return buscarLembrancas(this.todas(), pergunta, n); }

  /** O que ele criou, do mais novo para o mais velho. */
  criados(busca = ''): Lembranca[] {
    const l = this.todas().filter((x) => x.tipo === 'arquivo');
    return palavrasDe(busca).length ? buscarLembrancas(l, busca, 30) : [...l].reverse();
  }

  /** O que um agente fez em uma pasta também conta como criado. */
  seguirServico(agente: string, pasta: string, pedido: string, agora = new Date()): void {
    const p = umaLinha(pedido);
    if (temSegredo(p)) return;
    this.guardar({ tipo: 'arquivo', titulo: `${nomeDe(pasta)}: ${cortar(p, 70)}`, texto: `Caminho: ${pasta.replace(/[\r\n]+/g, ' ')}\nÉ uma pasta. Quem fez foi o ${agente}.\nPedido: ${cortar(p, 300)}` }, agora);
  }

  /** Anota o que nasceu e acompanha o que mudou de lugar. */
  seguirRastro(rastros: readonly Rastro[], pedido: string, agora = new Date()): void {
    if (!rastros.length) return;
    this.conferir();
    let mexeu = false;
    const quando = horaLocal(agora);
    for (const cru of rastros) {
      const r = { ...cru, caminho: cru.caminho.replace(/[\r\n]+/g, ' ') };
      if (r.fez === 'criou') {
        const p = umaLinha(pedido);
        this.guardar({ tipo: 'arquivo', titulo: nomeDe(r.caminho), quando, texto: [`Caminho: ${r.caminho}`, r.pasta ? 'É uma pasta.' : '', p && !temSegredo(p) ? `Pedido: ${cortar(p, 300)}` : ''].filter(Boolean).join('\n') }, agora);
        continue;
      }
      for (const l of this.itens) {
        const c = l.tipo === 'arquivo' ? caminhosDe(l)[0] : undefined;
        if (!c) continue;
        if (r.fez === 'moveu') {
          const novo = r.de ? seguir(c, r.de, r.caminho) : null;
          if (!novo) continue;
          l.texto = l.texto.replace(`Caminho: ${c}`, () => `Caminho: ${novo}\nAntes: ${c}`);
          l.titulo = cortar(nomeDe(novo).replace(/·/g, '-'), 120);
          l.resumo = cortar(umaLinha(l.texto), 220);
        } else {
          if (!mesmo(c, r.caminho)) continue;
          const nota = r.fez === 'editou' ? 'Última edição' : 'Foi para a Lixeira';
          l.texto = `${l.texto.split('\n').filter((x) => !x.startsWith(`${nota}: `)).join('\n')}\n${nota}: ${quando}`;
        }
        mexeu = true;
      }
    }
    if (mexeu) this.mudou();
  }
}

/** O que a tela mostra sem pedir: a conta e as mais novas. */
export function resumirMemoria(todas: readonly Lembranca[]): { total: number; criados: number; ultimas: Lembranca[] } {
  const valem = todas.filter((l) => !l.trocada);
  const criados = valem.filter((l) => l.tipo === 'arquivo').length;
  return { total: valem.length - criados, criados, ultimas: valem.slice(-40).reverse() };
}
