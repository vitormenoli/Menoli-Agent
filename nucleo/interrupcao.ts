import { interpretarVarios } from './intencoes';
import { ehEco, limparPontas, normalizar, pedeSilencio, separarAtivacao } from './texto';

export type Decisao = 'parar' | 'esperar' | 'atender' | 'ignorar';

/** Sons e palavrinhas que a gente solta enquanto escuta, sem querer interromper. */
const RECHEIO = /^(?:h+u+m+|h+m+|a+h*a*m*|aha+m?|uh?u+m+|u+h+|o+h+|e+h*|eh+|ha+|ne|ta|sei|ok|okay|certo|isso|sim|legal|beleza|entendi|aham|(?:ha|he|hi|rs|k)+|ai|oi|opa|uai|ue|cof|tosse|risos|musica|aplausos|suspiro)$/;
/** Frases que os reconhecedores inventam quando só há ruído. */
const INVENTADAS = /^(?:(?:muito )?obrigad[oa](?: por assistir.*)?|legendas? .*|inscreva-se.*|ate (?:a proxima|o proximo video)|tchau(?: tchau)?|(?:e )?ai pessoal|.*amara\.org.*)$/;

/**
 * Decide o que fazer com algo ouvido enquanto o assistente fala. Na dúvida, ele continua falando:
 * perder uma interrupção é menos chato do que parar por qualquer barulho.
 */
export function decidirInterrupcao(o: { ouvido: string; dito: string; nome: string; grafias?: readonly string[]; modo: 'fala' | 'nome'; baixo?: boolean; agora: Date }): Decisao {
  const { chamou, resto } = separarAtivacao(o.ouvido, o.nome, o.grafias);
  const n = limparPontas(normalizar(chamou ? resto : o.ouvido));
  if (!n) return chamou ? 'esperar' : 'ignorar';
  if (!chamou && ehEco(o.ouvido, o.dito) && !pedeSilencio(n)) return 'ignorar';
  const vezes = n.split(/[\s,.!]+/);
  if (pedeSilencio(n) || vezes.every((p) => /^(?:para|pare|chega|nao|silencio)$/.test(p))) return 'parar';
  if (/^(?:espera|pera|perai|calma)(?:[\s,]+(?:ai|la|um pouco|um pouquinho|um momento|um minuto|espera|calma))*$/.test(n)) return 'esperar';
  if (chamou) return 'atender';
  if (o.modo === 'nome' || INVENTADAS.test(n)) return 'ignorar';
  const palavras = (n.match(/[\p{L}\p{N}]+/gu) ?? []).filter((p) => !RECHEIO.test(p));
  if (!palavras.length) return 'ignorar';
  if (interpretarVarios(o.ouvido, o.agora)) return 'atender';
  return palavras.length >= 2 && !o.baixo ? 'atender' : 'ignorar';
}
