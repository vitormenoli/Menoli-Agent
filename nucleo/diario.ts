import { pareceSegredo } from './copiados';
import { normalizar, limparPontas, semGentileza } from './texto';

export interface Foco { programa: string; titulo: string }
/** Um tempo seguido no mesmo programa e na mesma janela. */
export interface Trecho { programa: string; janela: string; de: number; ate: number }
export interface DoPrograma { programa: string; ms: number; janelas: Array<{ janela: string; ms: number }> }
/** O que a tela mostra. Os títulos das janelas só saem quando a pessoa pede. */
export interface ResumoDiario { existe: boolean; hoje: Array<{ programa: string; ms: number }>; dias: number }
export const SEM_DIARIO: ResumoDiario = { existe: false, hoje: [], dias: 0 };

export const DIAS_GUARDADOS = 14;
export const DIARIO_DETALHE = `Anoto qual programa está na frente, o título da janela e o horário, enquanto você usa o PC. Fica só neste PC, cifrado com a sua conta do Windows, por ${DIAS_GUARDADOS} dias. A IA recebe só o nome dos programas e o tempo, nunca os títulos.\n\nFicam de fora senhas, bancos, navegação privada e a sua lista de "nunca olhar". O reconhecimento é pelo título, então pode falhar. Dá para apagar quando quiser.`;
/** Sem notícia por mais tempo que isto, a pessoa saiu ou o PC dormiu. */
const EMENDA_MS = 90_000;
const PAUSA_MS = 30 * 60_000;
/** Trocar de janela sem parar não pode encher o disco. Daí em diante, só o nome do programa. */
const MAX_TRECHOS = 1500;
const MAX_JANELA = 100;

const dois = (n: number) => String(n).padStart(2, '0');
export const chaveDoDia = (d: Date): string => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
const inicioDoDia = (d: Date, mais = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + mais);
const horaCurta = (ms: number) => { const d = new Date(ms); return `${d.getHours()}h${d.getMinutes() ? dois(d.getMinutes()) : ''}`; };

export function tempoCurto(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  return [m >= 60 && `${Math.floor(m / 60)} h`, m % 60 && `${m % 60} min`].filter(Boolean).join(' ');
}
export function tempoFalado(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  const [h, r] = [Math.floor(m / 60), m % 60];
  return [h && (h === 1 ? '1 hora' : `${h} horas`), r && (r === 1 ? '1 minuto' : `${r} minutos`)].filter(Boolean).join(' e ');
}

/** Tira do título o que muda sem parar e o que é da vida da pessoa: e-mail, número comprido, contador de mensagens. */
export function limparJanela(titulo: string, programa: string): string {
  let t = titulo.slice(0, 400).normalize('NFC').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().replace(/^(?:[(\[]\d{1,4}\+?[)\]]|[●•*])\s*/u, '');
  if (pareceSegredo(t)) return '';
  t = t.replace(/[\w.+-]{1,64}@[\w-]{1,64}(?:\.[\w-]{1,20}){1,4}/g, '…').replace(/\d(?:[ .-]?\d){6,}/g, '…');
  const partes = t.split(/\s[-–—|]\s/);
  // "roteiro.docx - Word": o programa já aparece ao lado.
  const p = normalizar(programa);
  const fim = normalizar(partes.at(-1) ?? '').trim();
  if (fim && (p.includes(fim) || fim.includes(p) && p !== '')) partes.pop();
  return partes.join(' - ').trim().slice(0, MAX_JANELA).replace(/[\ud800-\udbff]$/, '');
}

const juntarTempo = <T>(m: Map<T, number>, k: T, ms: number) => m.set(k, (m.get(k) ?? 0) + ms);

/** O que ficou na frente em cada hora. Mora neste PC, e a IA só recebe o nome dos programas e o tempo. */
export class Diario {
  private readonly dias = new Map<string, Trecho[]>();
  private atual: Trecho | null = null;
  private visto = 0;
  /** Tem algo que ainda não foi para o disco. */
  mudou = false;

  /** `null`: ninguém no PC, ou uma janela que não entra. */
  olhar(foco: Foco | null, agora: number): void {
    if (agora < this.visto) this.atual = null;
    const seguido = agora - this.visto <= EMENDA_MS;
    const chave = chaveDoDia(new Date(agora));
    if (this.atual && seguido && chave === chaveDoDia(new Date(this.atual.de))) { this.atual.ate = agora; this.mudou = true; } else this.atual = null;
    this.visto = agora;
    if (!foco?.programa) { this.atual = null; return; }
    const lista = this.dias.get(chave) ?? [];
    const programa = foco.programa.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, 60);
    const janela = lista.length < MAX_TRECHOS ? limparJanela(foco.titulo, programa) : '';
    if (this.atual?.programa === programa && this.atual.janela === janela) return;
    this.atual = { programa, janela, de: agora, ate: agora };
    lista.push(this.atual);
    this.dias.set(chave, lista);
    this.mudou = true;
    this.esquecerVelhos(agora);
  }
  parar(): void { this.atual = null; }

  private esquecerVelhos(agora: number): void {
    const limite = chaveDoDia(inicioDoDia(new Date(agora), -DIAS_GUARDADOS));
    for (const k of [...this.dias.keys()]) if (k < limite) { this.dias.delete(k); this.mudou = true; }
  }

  entre(de: number, ate: number): Trecho[] {
    const de0 = chaveDoDia(new Date(de)), ate0 = chaveDoDia(new Date(ate));
    return [...this.dias].filter(([k]) => k >= de0 && k <= ate0).sort(([a], [b]) => a.localeCompare(b)).flatMap(([, l]) => l)
      .map((t) => ({ ...t, de: Math.max(t.de, de), ate: Math.min(t.ate, ate) })).filter((t) => t.ate > t.de);
  }

  programas(de: number, ate: number): DoPrograma[] {
    const total = new Map<string, number>();
    const janelas = new Map<string, Map<string, number>>();
    for (const t of this.entre(de, ate)) {
      juntarTempo(total, t.programa, t.ate - t.de);
      if (!janelas.has(t.programa)) janelas.set(t.programa, new Map());
      if (t.janela) juntarTempo(janelas.get(t.programa)!, t.janela, t.ate - t.de);
    }
    return [...total].sort((a, b) => b[1] - a[1]).map(([programa, ms]) => ({ programa, ms, janelas: [...janelas.get(programa)!].sort((a, b) => b[1] - a[1]).map(([janela, x]) => ({ janela, ms: x })) }));
  }

  /** O fim da última vez que a pessoa ficou no PC antes de uma pausa grande, ou antes de hoje. */
  onde(agora: number, soAntesDeHoje = false): Trecho[] {
    const hoje = inicioDoDia(new Date(agora)).getTime();
    const todos = this.entre(hoje - 7 * 86_400_000, soAntesDeHoje ? hoje - 1 : agora).filter((t) => t.ate - t.de >= 20_000 || t.janela);
    let fim = todos.length;
    if (!soAntesDeHoje) {
      let depois = agora;
      while (fim > 0 && depois - todos[fim - 1]!.ate < PAUSA_MS) depois = todos[--fim]!.de;
      if (fim === 0) return [];
    }
    const vistos = new Set<string>();
    const lista: Trecho[] = [];
    for (let i = fim - 1; i >= 0 && lista.length < 3; i--) {
      const t = todos[i]!;
      if (lista[0] && lista[0].ate - t.ate > 2 * 3_600_000) break;
      const k = `${t.programa}\n${t.janela}`;
      if (!vistos.has(k)) { vistos.add(k); lista.push(t); }
    }
    return lista;
  }

  resumo(agora: number): Omit<ResumoDiario, 'existe'> {
    return { dias: this.dias.size, hoje: this.programas(inicioDoDia(new Date(agora)).getTime(), agora).slice(0, 8).map(({ programa, ms }) => ({ programa, ms })) };
  }

  apagar(de: number, ate: number): boolean {
    let mudou = false;
    for (const [k, l] of [...this.dias]) {
      const fica = l.flatMap((t) => (t.ate <= de || t.de >= ate ? [t] : [...(t.de < de ? [{ ...t, ate: de }] : []), ...(t.ate > ate ? [{ ...t, de: ate }] : [])]));
      if (fica.length === l.length && fica.every((t, i) => t.de === l[i]!.de && t.ate === l[i]!.ate)) continue;
      mudou = this.mudou = true;
      if (fica.length) this.dias.set(k, fica); else this.dias.delete(k);
    }
    this.atual = null;
    return mudou;
  }

  escrever(): string {
    return this.dias.size ? JSON.stringify([...this.dias].map(([k, l]) => [k, l.map((t) => [t.programa, t.janela, t.de, t.ate])])) : '';
  }
  /** Junta com o que já foi anotado desde que o programa abriu. */
  abrir(texto: string, agora: number): void {
    const cru = JSON.parse(texto) as unknown;
    for (const x of Array.isArray(cru) ? cru as unknown[] : []) {
      const [dia, trechos] = Array.isArray(x) ? x as unknown[] : [];
      if (typeof dia !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(dia) || !Array.isArray(trechos)) continue;
      const lista = trechos.flatMap((t: unknown): Trecho[] => {
        const [programa, janela, de, ate] = Array.isArray(t) ? t as unknown[] : [];
        return typeof programa === 'string' && typeof janela === 'string' && typeof de === 'number' && typeof ate === 'number' && ate >= de ? [{ programa: programa.slice(0, 60), janela: janela.slice(0, MAX_JANELA), de, ate }] : [];
      });
      if (lista.length) this.dias.set(dia, [...lista, ...(this.dias.get(dia) ?? [])]);
    }
    this.esquecerVelhos(agora);
  }
}

const SEMANA = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
export const PARTES = ['manha', 'tarde', 'noite'] as const;
export type Parte = (typeof PARTES)[number];

/** "ontem", "segunda" (a última que passou), "28/12" ou "2026-12-28". Vazio é hoje. */
export function lerDia(texto: string, agora: Date): Date | null {
  const n = normalizar(texto).replace(/\b(?:de|na|no|a|o|ultima|ultimo|passada|passado|feira|dia)\b|-feira/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n || n === 'hoje') return inicioDoDia(agora);
  if (n === 'ontem') return inicioDoDia(agora, -1);
  if (n === 'anteontem' || n === 'antes ontem') return inicioDoDia(agora, -2);
  const s = SEMANA.indexOf(n);
  if (s >= 0) return inicioDoDia(agora, -((agora.getDay() - s + 7) % 7 || 7));
  const iso = /^(\d{4})-(\d\d)-(\d\d)$/.exec(n);
  const br = /^(\d{1,2})\/(\d{1,2})$/.exec(n);
  const d = iso ? new Date(+iso[1]!, +iso[2]! - 1, +iso[3]!) : br ? new Date(agora.getFullYear(), +br[2]! - 1, +br[1]!) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  if (br && d > agora) d.setFullYear(d.getFullYear() - 1);
  return d;
}

export function falarDia(d: Date, agora: Date): string {
  const dif = Math.round((inicioDoDia(agora).getTime() - inicioDoDia(d).getTime()) / 86_400_000);
  return dif === 0 ? 'hoje' : dif === 1 ? 'ontem' : dif === 2 ? 'anteontem' : `${d.toLocaleDateString('pt-BR', { weekday: 'long' }).replace('-feira', '')}, ${dois(d.getDate())}/${dois(d.getMonth() + 1)}`;
}

/** A madrugada conta como noite do dia que começou. */
export function intervalo(dia: Date, parte: Parte | undefined, agora: Date): { de: number; ate: number } {
  const [a, b] = parte === 'manha' ? [5, 12] : parte === 'tarde' ? [12, 18] : parte === 'noite' ? [18, 24] : [0, 24];
  const em = (h: number) => new Date(dia.getFullYear(), dia.getMonth(), dia.getDate(), h).getTime();
  return { de: em(a), ate: Math.min(em(b), agora.getTime()) };
}
export const nomeDaParte = (p: Parte | undefined): string => (p === 'manha' ? ' de manhã' : p === 'tarde' ? ' à tarde' : p === 'noite' ? ' à noite' : '');
export { horaCurta };

const DIA = '(?:(?: d[eo]| n[ao])?(?: ultim[ao])? (hoje|ontem|anteontem|segunda|terca|quarta|quinta|sexta|sabado|domingo)(?: feira)?(?: passad[ao])?)?';
const PARTE = '(?: (?:de |a |pela |na )?(manha|tarde|noite))?';
const FIZ = new RegExp(`^(?:me (?:fala|diz|conta|mostra) |mostra |conta )?o que (?:que |foi que )?eu (?:fiz|estava fazendo|tava fazendo|andei fazendo|trabalhei)(?: n[oe](?:sse|ste)? (?:pc|computador))?${DIA}${PARTE}$`);
const FOI = new RegExp(`^(?:como foi (?:o )?meu dia|(?:me )?resum[aeo] (?:o que eu fiz|(?:d?o )?meu dia de))${DIA}${PARTE}$`);
const TEMPO = new RegExp(`^quanto tempo (?:que )?(?:eu )?(?:fiquei|passei|usei|trabalhei|gastei|joguei)(?: (?:n[oa]|com o|com a|com|em|o|a))? ([^ ].{0,58}?)${DIA}${PARTE}$`);
const APAGA = /^(?:apaga|apague|limpa|limpe|esquece|esqueca) (?:toda )?(?:a )?memoria do dia(?: (?:d[eoa] |inteira|toda)?(hoje|ontem|ultima hora|tudo)?)?$/;

type Pedido =
  | { acao: 'o_que_eu_fiz'; args: { dia?: string; parte?: Parte; programa?: string } }
  | { acao: 'onde_parei' | 'bom_dia'; args: Record<string, never> }
  | { acao: 'apagar_memoria_do_dia'; args: { quanto: 'hoje' | 'ontem' | 'ultima_hora' | 'tudo' } }
  | { acao: 'ajustar'; args: { opcao: 'memoria_do_dia'; valor: 'sim' | 'não' } };

/** A pessoa falou mesmo disto, e não foi ideia da IA. */
export const falouDoDiario = (pedido: string): boolean => /\b(?:memoria|registro|diario) do (?:meu )?dia\b|\bo que eu (?:fiz|faco)\b|\bonde eu parei\b/.test(normalizar(pedido));

export function interpretarDiario(texto: string): Pedido | null {
  const n = normalizar(semGentileza(limparPontas(texto.normalize('NFC')), true)).replace(/-feira/g, ' feira').replace(/[,?!.]/g, '').replace(/\s+/g, ' ').trim();
  if (/^bom dia$/.test(normalizar(limparPontas(texto)).replace(/[,!.]/g, '').trim())) return { acao: 'bom_dia', args: {} };
  const chave = /^(liga|ligue|ativa|ative|desliga|desligue|desativa|desative|para|pare) (?:com )?(?:a |o )?(?:memoria|registro|diario) do dia$/.exec(n);
  if (chave) return { acao: 'ajustar', args: { opcao: 'memoria_do_dia', valor: /^(?:liga|ligue|ativa|ative)$/.test(chave[1]!) ? 'sim' : 'não' } };
  const apaga = APAGA.exec(n);
  if (apaga) return { acao: 'apagar_memoria_do_dia', args: { quanto: apaga[1] === 'hoje' || apaga[1] === 'ontem' ? apaga[1] : apaga[1] === 'ultima hora' ? 'ultima_hora' : 'tudo' } };
  if (/^(?:me (?:fala|diz|lembra) )?onde (?:que |foi que )?eu parei(?: ontem| antes)?$|^o que eu (?:estava|tava) fazendo antes(?: de (?:sair|parar))?$/.test(n)) return { acao: 'onde_parei', args: {} };
  const fiz = FIZ.exec(n) ?? FOI.exec(n);
  const args = (dia?: string, parte?: string) => ({ ...(dia ? { dia } : {}), ...(parte ? { parte: parte as Parte } : {}) });
  if (fiz) return { acao: 'o_que_eu_fiz', args: args(fiz[1], fiz[2]) };
  const tempo = TEMPO.exec(n);
  if (tempo) {
    const alvo = tempo[1]!;
    // "Quanto tempo eu joguei hoje": o dia não é um programa, e jogo ele não sabe reconhecer.
    if (new RegExp(`^(?:${SEMANA.join('|')}|hoje|ontem|anteontem)$`).test(alvo)) return null;
    const i = normalizar(texto).indexOf(alvo);
    return { acao: 'o_que_eu_fiz', args: { ...args(tempo[2], tempo[3]), ...(/^(?:pc|computador|frente do (?:pc|computador))$/.test(alvo) ? {} : { programa: i < 0 ? alvo : texto.slice(i, i + alvo.length) }) } };
  }
  return null;
}
