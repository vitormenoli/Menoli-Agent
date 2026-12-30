import { limparPontas, normalizar, semGentileza } from './texto';

export const MAX_COPIADOS = 30;
/** Maior que isto não é um trecho, é um arquivo. */
export const MAX_COPIADO = 50_000;

export interface Copiado { id: string; texto: string; quando: string }
/** O que a tela mostra. O texto inteiro só sai do programa quando a pessoa pede. */
export interface ResumoCopiado { id: string; previa: string; letras: number; quando: string }

const CHAVES = /\b(?:sk|pk|rk)[-_](?:[a-z]+[-_])*[A-Za-z0-9_-]{12,}|\bgh[pousr]_[A-Za-z0-9]{16,}|\bgithub_pat_\w{16,}|\bglpat-[\w-]{12,}|\bAIza[\w-]{20,}|\bA(?:KIA|SIA)[A-Z0-9]{12,}|\bxox[a-z]-[\w-]{10,}|\bnvapi-[\w-]{12,}|\bhf_[A-Za-z0-9]{16,}|\beyJ[\w-]{8,}\.[\w-]{8,}|-----BEGIN [A-Z ]*(?:PRIVATE KEY|CERTIFICATE)|\botpauth:\/\/|:\/\/[^\s/:@]+:[^\s/@]+@/;
/** Os espaços têm limite: sem isso, um texto copiado com milhares deles travaria o programa. */
const ROTULO = /(?:\bsenha|\bpass(?:word|wd|phrase|code)?|\bsecret|\btoken|\bapi[ _-]?key|\bchave(?: (?:de |da )?(?:api|acesso|pix))?|\bcredencia(?:l|is)|\bpin|\bcvv|\bcvc|[_-](?:key|secret|token|password))\s{0,4}(?:(?:e|is)\s{0,4})?["']?\s{0,4}[:=]\s{0,4}["']?\S/;
const FALA_DE_CODIGO = /\b(?:codigo|code|verificacao|verification|otp|2fa|token|pin|confirmacao)\b/;

function temCartao(t: string): boolean {
  for (const [achado] of t.matchAll(/(?<!\d)\d(?:[ .-]?\d){12,18}(?!\d)/g)) {
    const d = achado.replace(/\D/g, '');
    let soma = 0;
    for (let i = 0; i < d.length; i++) { let x = Number(d[d.length - 1 - i]); if (i % 2) { x *= 2; if (x > 9) x -= 9; } soma += x; }
    if (soma % 10 === 0) return true;
  }
  return false;
}

/** Na dúvida, não guarda: perder um texto do histórico é bem melhor do que guardar uma senha. */
export function pareceSegredo(texto: string): boolean {
  const t = texto.trim();
  const n = normalizar(t);
  if (CHAVES.test(t) || ROTULO.test(n) || temCartao(t)) return true;
  // Código de verificação: sozinho, ou dentro da mensagem que trouxe ele.
  if (/^(?:[A-Za-z]{1,3}-)?\d(?:[ -]?\d){2,9}$/.test(t) || (/^[A-Z0-9]{4,10}$/.test(t) && /\d/.test(t)) || /^[A-Z0-9]{3,5}(?:-[A-Z0-9]{3,5})+$/.test(t)) return true;
  if (FALA_DE_CODIGO.test(n) && t.length < 600 && /(?<![\d.,/:])\d{3}[ -]?\d{1,5}(?![\d/:]|[.,]\d)/.test(t)) return true;
  // Doze ou mais palavras soltas, sem pontuação, é como uma carteira de cripto guarda a chave.
  const soltas = t.split(/\s+/);
  if ([12, 15, 18, 21, 24].includes(soltas.length) && soltas.every((p) => /^[a-z]{3,8}$/.test(p))) return true;
  const endereco = /^https?:\/\/\S+$/i.test(t);
  if (endereco && /[?&#](?:[\w-]*(?:token|key|sig|signature|secret|senha|password|auth|code|session|invite))=/i.test(t)) return true;
  const tipos = (p: string) => [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  // Uma palavra só que mistura letras, números e sinais.
  if (!/\s/.test(t) && !endereco && !/^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(t) && !/^(?:[A-Za-z]:[\\/]|\/|~\/|\.{1,2}\/)/.test(t) && t.length >= 6 && t.length <= 200 && /\d/.test(t) && /[A-Za-z]/.test(t) && tipos(t) >= 3) return true;
  // Uma sequência comprida e embaralhada no meio de qualquer texto.
  return (t.match(/[A-Za-z0-9_+=-]{20,}/g) ?? []).some((p) => (p.match(/\d/g)?.length ?? 0) >= 3 && /[A-Za-z]/.test(p) && (tipos(p) >= 3 || /^[0-9a-f]+$/i.test(p)));
}

/** Os últimos textos copiados. Mora só aqui, na memória do programa: nada vai para o disco nem para o registro. */
export class Copiados {
  private itens: Copiado[] = [];
  private n = 0;
  constructor(private readonly mudou: () => void = () => undefined) {}
  get quantos(): number { return this.itens.length; }
  guardar(texto: string, agora: Date): boolean {
    if (!texto.trim() || texto.length > MAX_COPIADO || pareceSegredo(texto)) return false;
    this.itens = [{ id: `c${++this.n}`, texto, quando: agora.toISOString() }, ...this.itens.filter((i) => i.texto !== texto)].slice(0, MAX_COPIADOS);
    this.mudou();
    return true;
  }
  /** 1 é o mais novo. */
  pegar(numero: number): Copiado | undefined { return this.itens[numero - 1]; }
  porId(id: string): Copiado | undefined { return this.itens.find((i) => i.id === id); }
  limpar(): number { const q = this.itens.length; this.itens = []; if (q) this.mudou(); return q; }
  resumo(): ResumoCopiado[] { return this.itens.map((i) => ({ id: i.id, previa: i.texto.trim().replace(/\s+/g, ' ').slice(0, 120), letras: i.texto.length, quando: i.quando })); }
}

const LISTA = '(?:(?:o |do |meu |do meu )?historico d[eo] (?:copiar|copia|copiados|area de transferencia)|(?:a |da )?lista d[eo]s? (?:copiados|que eu copiei)|(?:tudo )?(?:o |do )?que (?:eu )?copi(?:ei|o|ar)|(?:os )?(?:textos )?copiados)';
type PedidoDeCopiado = { acao: 'ver_copiados' | 'limpar_copiados'; args: Record<string, never> } | { acao: 'copiar_de_novo'; args: { numero: number } } | { acao: 'ajustar'; args: { opcao: 'historico_do_copiar'; valor: string } };

export function interpretarCopiados(texto: string): PedidoDeCopiado | null {
  const n = normalizar(semGentileza(limparPontas(texto.normalize('NFC')), true));
  if (new RegExp(`^(?:limpa|limpe|apaga|apague|esquece|esqueca|esvazia|esvazie) ${LISTA}$`).test(n)) return { acao: 'limpar_copiados', args: {} };
  const chave = new RegExp(`^(liga|ligue|ativa|ative|desliga|desligue|desativa|desative|para|pare)(?: (?:com|de guardar))? ${LISTA}$`).exec(n);
  if (chave) return { acao: 'ajustar', args: { opcao: 'historico_do_copiar', valor: /^(?:liga|ligue|ativa|ative)$/.test(chave[1]!) ? 'sim' : 'não' } };
  if (new RegExp(`^(?:(?:mostra|mostre|abre|abra|ver|lista|liste|qual|quais|cade)(?: (?:sao|e|foi|foram))? )?${LISTA}$`).test(n)) return { acao: 'ver_copiados', args: {} };
  const outra = /^(?:copia|copie) (?:de novo |outra vez )(?:o |a )?(?:numero |item )?(\d{1,2})$|^(?:copia|copie) (?:o |a )?(?:numero |item )?(\d{1,2}) (?:de novo|outra vez)$/.exec(n);
  return outra ? { acao: 'copiar_de_novo', args: { numero: Number(outra[1] ?? outra[2]) } } : null;
}

/** A pessoa falou do que copiou. Sem isto, a IA não recebe item nenhum. */
export const falouDoCopiado = (pedido: string): boolean => /\b(?:copi(?:ei|ado|ados|ada|adas|amos|ar|a|o)|area de transferencia|clipboard|ctrl ?\+? ?c)\b/.test(normalizar(pedido));
