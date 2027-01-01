import { normalizar } from './texto';

const PLANEJA = 'planej(?:a|e|ar)|(?:faz|faca|fazer|mont[ae]|montar|escrev[ae]|escrever|me (?:da|de|mostra|mostre)) (?:so )?(?:o|um) plano';
const SO = new RegExp(`^(?:por favor )?(?:so|somente|apenas) (?:me )?(?:${PLANEJA})(?= |$)`);
const NADA = '(?:sem (?:fazer|mexer em|mudar|executar|alterar) nada|(?:mas |e )?nao (?:faz|faca|mexe|mexa|mude|muda|execut[ae]|alter[ae]) (?:em )?nada|antes de (?:fazer|mexer|mudar|executar|comecar)(?: (?:em )?(?:qualquer coisa|algo|nada))?)(?: ainda| por enquanto)?';
const SEM_FAZER = new RegExp(`^(?:por favor )?(?:me )?(?:${PLANEJA}) .*[ ,]${NADA}$|^${NADA},? (?:me )?(?:${PLANEJA}) `);

/** "/planejar o site novo", "só planeja como arrumar isso" e "faz um plano da faxina, sem mexer em nada". Devolve o pedido, ou nulo quando é para fazer. */
export function pedidoDePlano(texto: string): string | null {
  const barra = /^\s*\/(?:planejar?|plano)(?:\s+([\s\S]*))?$/i.exec(texto);
  if (barra) return barra[1]?.trim() ?? '';
  const n = normalizar(texto).replace(/\s+/g, ' ').replace(/[.!?\s]+$/, '').trim();
  return n.length <= 2000 && (SO.test(n) || SEM_FAZER.test(n)) ? texto.trim() : null;
}

export const MODO_PLANO = 'A pessoa quer só o plano. Neste pedido você não muda nada: pode ler, procurar e pesquisar o que precisar, e o app recusa o resto. Olhe o que existe antes de propor. Se uma escolha dela muda o plano inteiro, pergunte antes, com perguntar_com_opcoes. Responda com o plano: em uma frase, o que vai mudar; depois os passos numerados, cada um com o arquivo, o programa ou o lugar em que mexe; no fim, só se houver, o que pode dar errado e o que você precisa que ela decida. Não diga que já fez, e não pergunte se pode começar: o app mostra um botão para isso.';
/** Quando ela tenta abrir uma ferramenta que muda coisas. Sem isto, modelo pequeno procura outra até cansar. */
export const SO_PLANEJE = 'Neste pedido você só planeja, e o que muda coisas fica para depois do sim da pessoa. Não procure outra ferramenta: escreva agora o plano, em passos numerados.';
export const APROVEI = 'Pode fazer o que você planejou.';
