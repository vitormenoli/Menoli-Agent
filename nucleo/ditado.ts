import { normalizar, semGentileza } from './texto';

/** O que a tela sabe do ditado. O texto ditado nunca vem para cá. */
export interface EstadoDitado {
  /** Falso onde não dá para ditar: fora do Windows ou sem a escuta do aplicativo. */
  pode: boolean;
  ligado: boolean;
  /** Nome do programa em foco, sem o título da janela. */
  programa: string;
  aviso: string;
}
export const SEM_DITADO: EstadoDitado = { pode: false, ligado: false, programa: '', aviso: '' };

export type OrdemDoDitado = { tipo: 'desligar' } | { tipo: 'apagar' } | { tipo: 'linha'; quantas: 1 | 2 } | { tipo: 'sinal'; sinal: string } | { tipo: 'texto'; texto: string };

const MAX_TRECHO = 2000;
const so = (texto: string) => (normalizar(texto.normalize('NFC')).match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');

const LIGA = /^(?:(?:(?:comec|inici|lig|ativ|abr)(?:a|e|ar|ir)|(?:entr|volt)(?:a|e|ar)(?: n?o| a| em| para)?) )?(?:o |no |ao )?(?:modo )?(?:de )?ditado$|^(?:(?:eu )?(?:vou|quero) ditar|(?:me )?deixa eu ditar)$|^(?:escrev(?:e|a|er)|digit(?:a|e|ar)) (?:tudo )?o que eu (?:falar|disser|ditar|for falando|estou falando|to falando|falo)$/;
const DESLIGA = /^(?:pronto )?(?:(?:(?:pode )?(?:par|encerr|termin|deslig|desativ|fech|acab)(?:a|e|ar)|desligue|encerre|sai|saia|sair)(?: com)?(?: o| do| de)?(?: modo)?(?: de)? ditado|(?:eu )?(?:terminei|acabei|parei)(?: de ditar| o ditado| com o ditado)|(?:par|pod)(?:a|e|e parar) de (?:ditar|escrever o que eu (?:falo|falar|estou falando|to falando))|fim d[oe] ditado)$/;

/** Só a frase inteira conta: "me fala sobre o ditado popular" não liga nada. */
export function interpretarDitado(texto: string): { acao: 'ajustar'; args: { opcao: 'ditado'; valor: 'ligar' | 'desligar' } } | null {
  const n = so(semGentileza(texto, true));
  const valor = DESLIGA.test(n) ? 'desligar' : LIGA.test(n) ? 'ligar' : null;
  return valor && { acao: 'ajustar', args: { opcao: 'ditado', valor } };
}

/** O pedido saiu da boca da pessoa? O nome de uma rotina marcada não conta. */
export const falouDeDitar = (pedido: string): boolean => !/^rotina:/i.test(pedido) && /\bdita(?:do|r)\b|\bo que eu (?:for |estou |to )?(?:fal|diss)/.test(normalizar(pedido));

const SINAIS: Readonly<Record<string, string>> = {
  virgula: ',', ponto: '.', 'ponto final': '.', interrogacao: '?', 'ponto de interrogacao': '?', exclamacao: '!', 'ponto de exclamacao': '!',
};

/** Uma quebra de linha ou um caractere invisível no meio do texto poderia mandar uma mensagem sem a pessoa pedir. */
export const limparDitado = (texto: string): string => texto.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\s]+/gu, ' ').trim().slice(0, MAX_TRECHO).replace(/[\ud800-\udbff]$/, '');

/** Ordens curtas só valem ditas sozinhas. No meio de uma frase, são texto. */
export function ordemDoDitado(texto: string): OrdemDoDitado | null {
  const limpo = limparDitado(texto);
  const n = so(limpo);
  if (!n) return null;
  if (interpretarDitado(limpo)?.args.valor === 'desligar') return { tipo: 'desligar' };
  if (/^(?:apaga|apague|apagar) (?:isso|isto|essa|esse trecho|a ultima frase)$/.test(n)) return { tipo: 'apagar' };
  if (/^(?:nova|proxima|pula|pular)(?: a| uma)? linha$/.test(n)) return { tipo: 'linha', quantas: 1 };
  if (/^(?:novo|proximo) paragrafo$/.test(n)) return { tipo: 'linha', quantas: 2 };
  if (Object.hasOwn(SINAIS, n)) return { tipo: 'sinal', sinal: SINAIS[n]! };
  return { tipo: 'texto', texto: limpo };
}
