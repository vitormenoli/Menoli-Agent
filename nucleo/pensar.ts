import { normalizar } from './texto';

/** Quanto a IA raciocina antes de responder. "normal" não manda nada: vale o que cada modelo já faz. */
export type Pensar = 'rapido' | 'normal' | 'muito';
export const PENSARES: readonly Pensar[] = ['rapido', 'normal', 'muito'];

const VERBO = '(?:pens[ae]|reflete|reflita|raciocin[ae]|analis[ae])';
const COMO = '(?:(?:muito|mais|bem) )?(?:bem|bastante|muito|mais|melhor|direito|a fundo|com (?:muita |mais )?(?:calma|cuidado|atencao)|profundamente|passo a passo)';
const ANTES = '(?: (?:antes(?: de (?:me )?(?:responder|falar|fazer|comecar|decidir))?|nisso|nessa|nesse|nesta|neste|no que (?:eu )?(?:disse|falei|pedi)))?';
/** Com o verbo no começo ou no fim. No meio, "ela pensa bem antes de falar" é assunto, e não pedido. */
const PEDE = new RegExp(`^(?:por favor )?(?:agora )?${VERBO} ${COMO}(?: (?:em|sobre|se|no|na|e|como|qual|quais|que|o que|quanto|onde|quando|quem|por que|porque)\\b|${ANTES}(?:$|[,:.;!?]))|[,:.;!?] ?(?:e |mas |so )?${VERBO} ${COMO}${ANTES}$`);

/** "/pensar qual dos dois eu compro" e "pensa com calma: qual dos dois eu compro?". Devolve o pedido, ou nulo quando é um pedido comum. */
export function pedidoDePensar(texto: string): string | null {
  const barra = /^\s*\/pensar(?:\s+([\s\S]*))?$/i.exec(texto);
  if (barra) return barra[1]?.trim() ?? '';
  // Basta olhar as pontas: um texto colado no meio não decide nada.
  const n = normalizar(texto).replace(/\s+/g, ' ').replace(/[.!?\s]+$/, '').trim();
  return PEDE.test(n.length > 600 ? `${n.slice(0, 300)} ~ ${n.slice(-300)}` : n) ? texto.trim() : null;
}

export const PENSE = 'A pessoa quer que você pense com calma neste pedido. Antes de responder, confira os fatos e as contas, compare mais de um caminho e procure o que pode dar errado. Se uma ferramenta resolver a dúvida, use em vez de supor. Na resposta, mostre a conclusão e o porquê, sem narrar todo o raciocínio.';

export function lerPensar(valor: string, atual: Pensar): Pensar | null {
  const n = normalizar(valor);
  if (/\b(?:normal|padrao|automatico|nao)\b/.test(n)) return 'normal';
  if (/\b(?:rapid\w*|pouco|menos|minimo|depressa)\b/.test(n)) return atual === 'muito' && /\bmenos\b/.test(n) ? 'normal' : 'rapido';
  if (/\b(?:muito|mais|bastante|bem|maximo|calma|sempre|sim|fundo)\b/.test(n)) return atual === 'rapido' && /\bmais\b/.test(n) && !/\bsempre\b/.test(n) ? 'normal' : 'muito';
  return null;
}

/** O que cada modelo aceitou, para não errar de novo a cada pedido. Vive enquanto o app estiver aberto. */
const aceitou = new Map<string, number>();
export const esquecerAceitos = (): void => aceitou.clear();

/**
 * Tenta os jeitos de pedir mais ou menos raciocínio, do melhor para nenhum. Cada serviço tem o seu, a lista muda toda semana,
 * e quem não conhece recusa o pedido inteiro: `recusou` diz se o erro pode ser esse.
 */
export async function comEsforco<J, R>(quem: string, jeitos: readonly J[], fazer: (jeito: J) => Promise<R>, recusou: (e: unknown) => boolean): Promise<R> {
  const de = Math.min(aceitou.get(quem) ?? 0, jeitos.length - 1);
  for (let i = de; ; i++) {
    try {
      const r = await fazer(jeitos[i]!);
      if (i > de) aceitou.set(quem, i);
      return r;
    } catch (e) {
      if (i >= jeitos.length - 1 || !recusou(e)) throw e;
    }
  }
}
