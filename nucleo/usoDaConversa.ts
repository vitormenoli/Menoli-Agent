import type { Uso } from './provedores/tipos';
import { normalizar } from './texto';

const FALA_DE_USO = /\b(?:us(?:ei|ou|amos|ad[oa]|o)|gast(?:ei|ou|amos|o)|custou|custo|ocup(?:a|ou)|cabe|tokens?)\b/;
const COMPACTA = /^(?:compact[ae]|compactar|encurt[ae]|encurtar) (?:a|ess[ae]|est[ae]|nossa) conversa$/;

/** `/uso` conta o que a conversa já ocupou e gastou. `/compactar` resume o começo dela agora, em vez de esperar encher. */
export function pedidoDeUso(texto: string): 'uso' | 'compactar' | null {
  const n = normalizar(texto).replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^menoli /, '');
  if (n === '/uso') return 'uso';
  if (n === '/compactar' || COMPACTA.test(n)) return 'compactar';
  if (n.split(' ').length > 12 || !/^(?:o )?(?:quanto|quantos tokens|qual|uso|gasto|custo)\b/.test(n) || !FALA_DE_USO.test(n) || /\b(?:tempo|horas?|minutos?)\b/.test(n)) return null;
  // "Quanto gastei na conversa com o Uber" não é sobre esta.
  return /\bconversa\b(?! (?:com|de|do|da|dos|das|entre|sobre|que|no|na)\b)/.test(n) || /^quantos tokens (?:(?:eu|ja|a gente) )*(?:usei|gastei|gastamos|usamos)(?: ate agora| aqui)?$/.test(n) ? 'uso' : null;
}

/** 45.300 vira "45 mil": o número exato não ajuda ninguém. */
export const arredondar = (n: number): string => (n < 1000 ? String(n) : n < 999_500 ? `${Math.round(n / 1000)} mil` : `${(n / 1e6).toFixed(1).replace('.', ',')} ${n < 1_950_000 ? 'milhão' : 'milhões'}`);

export interface UsoDaConversa {
  /** Os pedidos que a IA ainda recebe inteiros, e os que já viraram uma linha cada. */
  inteiros: number;
  resumidos: number;
  /** De 0 a 1, quanto do que cabe na IA a última resposta ocupou. Nulo antes da primeira. */
  cheia: number | null;
  gasto: Uso | undefined;
  ia: string;
}

export function contarUso(u: UsoDaConversa): string {
  if (!u.inteiros && !u.resumidos) return 'Esta conversa ainda não começou, então não gastou nada.';
  const cabe = u.cheia === null ? '' : `O último pedido ocupou ${Math.max(1, Math.round(u.cheia * 100))}% do que cabe em ${u.ia}. Quando encher, eu resumo o começo sozinho e continuo.`;
  const ultimos = u.inteiros === 1 ? 'o último pedido inteiro' : `os ${u.inteiros} últimos pedidos inteiros`;
  const partes = !u.resumidos ? `A IA recebe a conversa inteira, com ${u.inteiros === 1 ? '1 pedido' : `${u.inteiros} pedidos`}.`
    : `A IA recebe ${ultimos}, e ${u.resumidos === 1 ? 'o mais antigo resumido' : `os ${u.resumidos.toLocaleString('pt-BR')} mais antigos resumidos`}.`;
  const { entrada = 0, saida = 0, custoUsd } = u.gasto ?? {};
  const gasto = entrada + saida > 0
    ? `Gasto até aqui: ${arredondar(entrada)} tokens lidos e ${arredondar(saida)} escritos.${custoUsd ? ` A IA cobrou US$ ${custoUsd.toFixed(custoUsd < 0.1 ? 4 : 2).replace('.', ',')}.` : ''}`
    : '';
  return [cabe, partes, gasto].filter(Boolean).join('\n');
}
