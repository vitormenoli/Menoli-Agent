import { normalizar } from './texto';

/** O que a pessoa acrescenta enquanto ele trabalha, sem parar o que já andou. */
export const MAX_RECADO = 4000;
export const MAX_RECADOS = 8;

const PEDE = /^\s*(?:\+\s*|(?:junt[ae]|acrescent[ae]|soma|some) (?:isso|isto|a[ií]|no pedido|a[io] pedido|ao que (?:voc[eê]|vc) (?:est[aá]|t[aá]) fazendo)(?: tamb[eé]m)?\s*[:,]\s*)(?=\S)/i;
/** Começo de quem corrige ou completa o que acabou de pedir. "Mas" e "e" sozinhos começam pergunta nova, então pedem mais uma palavra. */
const CORRIGE = new RegExp(`^(?:(?:ah|opa|ei|ops|perai|pera ai|espera ai|nao),? )*(?:${[
  'alias', 'na verdade', 'corrigindo', 'correcao', 'quer dizer', 'melhor (?:em|com|sem|fazer|usar|deixar|colocar|botar|por)', 'aproveita', 'aproveitando',
  'nao (?:se )?esquec\\w+', 'lembrando (?:de|que)', 'so (?:que|nao|um detalhe)', 'um detalhe', 'detalhe', 'faltou (?:dizer|falar|pedir)', 'esqueci de (?:dizer|falar|pedir)',
  'em vez d\\w+', 'ao inves d\\w+', 'mas (?:faz|faca|deixa|deixe|coloca|coloque|poe|ponha|usa|use|sem|com|em|nao|so|tem que)', 'e (?:tambem|com|sem|em|nao|deixa|faz|coloca|poe|usa)', 'tambem',
].join('|')})\\b`);

/** O texto do recado, quando é claramente sobre o que ele está fazendo agora. Nulo: é outro pedido, e espera a vez. */
export function lerRecado(texto: string): string | null {
  const limpo = texto.trim();
  if (!limpo || limpo.startsWith('/')) return null;
  const pede = PEDE.exec(limpo);
  if (pede) return limpo.slice(pede[0].length).trim();
  // Uma pergunta que começa assim quer resposta, e não mudar o trabalho.
  return limpo.length <= 600 && !/\?\s*$/.test(limpo) && CORRIGE.test(normalizar(limpo)) ? limpo : null;
}

/** "Na verdade, faz em inglês": a resposta que já saiu não vale mais. "E coloca o telefone também" só completa. */
const REFAZ = /^(?:(?:ah|opa|ei|ops|perai|pera ai|espera ai|nao),? )*(?:na verdade|corrigindo|correcao|quer dizer|melhor|em vez d\w+|ao inves d\w+|mas (?:faz|faca|usa|use|sem|em|nao|so|tem que))\b/;
export const refaz = (recado: string): boolean => REFAZ.test(normalizar(recado.trim()));

/** Respondeu só "troquei", e a pessoa ficaria com o texto velho. */
export const INTEIRA = '(Aviso do app, que a pessoa não vê: a resposta de antes saiu da tela, e ela só vê a última. Escreva a resposta inteira de novo, já com a mudança, sem comentar. Se a última já é a resposta inteira, repita ela.)';

/** Como a IA lê. */
export const contarRecados = (recados: readonly string[]): string => `(Enquanto você trabalhava, a pessoa escreveu o que vem abaixo. Vale para este mesmo pedido, e passa na frente do que ela disse antes. Siga daqui: não recomece o que já ficou pronto, a não ser que isto mude.)\n\n${recados.join('\n\n')}`;
