import { interpretarVarios } from './intencoes';
import { ehEco, limparPontas, normalizar, ordemDeFala, separarAtivacao } from './texto';

export type Decisao = 'parar' | 'esperar' | 'atender' | 'ignorar';

/** Sons e palavrinhas que a gente solta enquanto escuta, sem querer interromper. */
const RECHEIO = /^(?:h+u+m+|h+m+|a+h*a*m*|aha+m?|uh?u+m+|u+h+|o+h+|e+h*|eh+|ha+|ne|ta|sei|ok|okay|certo|isso|sim|legal|beleza|entendi|aham|(?:ha|he|hi|rs|k)+|ai|oi|opa|uai|ue|cof|tosse|risos|musica|aplausos|suspiro)$/;
/** Frases que os reconhecedores inventam quando só há ruído. */
const INVENTADAS = /^(?:(?:muito )?obrigad[oa](?: por assistir.*)?|legendas? .*|inscreva-se.*|ate (?:a proxima|o proximo video)|tchau(?: tchau)?|(?:e )?ai pessoal|.*amara\.org.*)$/;

/** Sons que não são resposta para nada. "Sim", "não", "isso" e "ok" ficam de fora, porque podem ser. */
const SEM_PALAVRA = /^(?:h+u*m+|a+h+|u+h+|o+h+|e+h+|(?:ha|he|hi|rs|k)+|ai|uai|ue|cof|tosse|tossindo|risos?|musica|aplausos?|suspiros?)$/;
const CONFIRMA = /^(?:a+h+a+m*|a+ha+m*|uh?u+m+)$/;

/** Logo depois de uma resposta o microfone fica aberto. Tosse, "hum" e frase inventada não viram pedido. */
export function ehSoBarulho(ouvido: string, eraPergunta: boolean): boolean {
  const n = limparPontas(normalizar(ouvido));
  if (INVENTADAS.test(n)) return true;
  const palavras = n.match(/[\p{L}\p{N}]+/gu) ?? [];
  return palavras.every((p) => SEM_PALAVRA.test(p) || (!eraPergunta && CONFIRMA.test(p)));
}

/**
 * Decide o que fazer com algo ouvido enquanto o assistente fala. Na dúvida, ele continua falando:
 * perder uma interrupção é menos chato do que parar por qualquer barulho.
 */
export function decidirInterrupcao(o: { ouvido: string; dito: string; nome: string; grafias?: readonly string[]; modo: 'fala' | 'nome'; baixo?: boolean; agora: Date }): Decisao {
  const { chamou, resto } = separarAtivacao(o.ouvido, o.nome, o.grafias);
  const n = limparPontas(normalizar(chamou ? resto : o.ouvido));
  if (!n) return chamou ? 'esperar' : 'ignorar';
  const ordem = ordemDeFala(n);
  if (!chamou && ehEco(o.ouvido, o.dito) && ordem !== 'parar') return 'ignorar';
  if (ordem === 'continuar') return 'ignorar';
  if (ordem) return ordem;
  if (/^nao(?:[\s,.!]+nao)*$/.test(n)) return 'parar';
  if (chamou) return 'atender';
  if (o.modo === 'nome' || INVENTADAS.test(n)) return 'ignorar';
  const palavras = (n.match(/[\p{L}\p{N}]+/gu) ?? []).filter((p) => !RECHEIO.test(p));
  if (!palavras.length) return 'ignorar';
  if (interpretarVarios(o.ouvido, o.agora)) return 'atender';
  return palavras.length >= 2 && !o.baixo ? 'atender' : 'ignorar';
}
