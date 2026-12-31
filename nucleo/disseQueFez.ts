import { normalizar } from './texto';

/** "Abri", "salvei", "mudei". Ficam de fora os que também são outra coisa, como "inclui" e "diminui". */
const FEITOS = 'mudei|troquei|ajustei|alterei|configurei|coloquei|botei|abri|fechei|criei|salvei|apaguei|removi|tirei|anotei|guardei|memorizei|registrei|marquei|agendei|adicionei|liguei|desliguei|ativei|desativei|aumentei|abaixei|movi|minimizei|maximizei|renomeei|copiei|enviei|mandei|cancelei|pausei';
const CORES = 'verde|azul|rox[oa]|violeta|vermelh[oa]|laranja|rosa|amarel[oa]|branc[oa]|ciano|dourad[oa]';
const ACAO = new RegExp(`(?<!\\b(?:nao|nem|nunca) (?:\\w+ )?)\\b(?:${FEITOS})\\b`);
const JEITO = new RegExp(`\\b(?:fiquei|agora (?:eu )?(?:estou|to|sou)|(?:estou|to|sou) agora)\\b[^.!?]{0,30}\\b(?:${CORES}|cor|voz|tom|modo|volume)\\b|\\b(?:estou|to)\\b[^.!?]{0,30}\\b(?:${CORES})\\b[^.!?]{0,12}\\bagora\\b`);
/** Perguntou sobre o que já aconteceu ou sobre como ele está: contar não é dizer que fez agora. */
const SOBRE_ANTES = /\b(?:voce|vc|ja|que|quando|onde|quem)\b[^.!]*\b(?:fez|mudou|trocou|ajustou|alterou|colocou|abriu|fechou|criou|salvou|apagou|removeu|tirou|anotou|guardou|marcou|agendou|adicionou|ligou|desligou|ativou|desativou|moveu|mexeu|mandou|enviou|copiou)\b|\b(?:qual|que) (?:e |a |sua |cor )/;
/** Uma resposta comprida conta outra coisa, como uma história em que alguém abriu a porta. */
const CURTA = 280;

/** A resposta diz que uma ação foi feita agora? Só faz sentido perguntar quando nenhuma ferramenta foi usada. */
export function disseQueFez(resposta: string, pedido: string): boolean {
  const r = normalizar(resposta).trim();
  if (!r || r.length > CURTA || r.includes('```') || SOBRE_ANTES.test(normalizar(pedido))) return false;
  return ACAO.test(r) || JEITO.test(r) || (/^(?:pronto|prontinho|feito)\b(?! pr?a)/.test(r) && !/[:"“?]|\baqui\b/.test(r));
}

/** Vai como fala da pessoa, porque é ela que os modelos seguem. */
export const NADA_FEITO = '(Aviso do app, que a pessoa não vê: nenhuma ferramenta foi usada neste pedido, então nada mudou de verdade. Se ela pediu uma ação, use agora a ferramenta certa. Se nenhuma serve, diga em uma frase que não deu para fazer. Se a sua resposta não contava uma ação feita, responda só OK.)';
export const NAO_FIZ = 'Corrigindo: eu ainda não fiz isso. Peça de novo, dizendo só o que mudar.';

/** O que ainda falta dizer depois da conferência. Vazio quando a primeira resposta já ficou certa. */
export function depoisDeConferir(segunda: string, pedido: string, agiu: boolean, falhou: boolean): string {
  const t = segunda.trim();
  if (agiu && falhou) return t || NAO_FIZ;
  if (agiu) return !t || disseQueFez(t, pedido) ? '' : t;
  if (/^\(?ok\b[.!)]*$/i.test(t)) return '';
  return !t || disseQueFez(t, pedido) ? NAO_FIZ : t;
}
