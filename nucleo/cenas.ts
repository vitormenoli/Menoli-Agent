import { MAX_DESCRICAO, type Forma } from './atelie';
import { MAX_FUNDOS } from './filmagem';
import type { Pronto, Trecho } from './narracao';
import type { Provedor } from './provedores/tipos';
import { normalizar } from './texto';

/** Uma história em vídeo: cada parte do texto ganha uma imagem, que entra quando a parte começa a ser dita. */
export const MAX_ESTILO = 600;
/** Uma imagem parada por mais tempo do que isto cansa. Mais do que oito de uma vez, só se a pessoa pedir: cada uma leva minutos. */
const SEGUNDOS_POR_CENA = 9, LETRAS_POR_SEGUNDO = 15, DE_COSTUME = 8;
const PRAZO_MS = 120_000;

const letras = (t: readonly Trecho[]): number => t.reduce((n, x) => n + x.texto.length, 0);
/** O quanto o texto deve durar dito, em segundos. */
export const duraUns = (t: readonly Trecho[]): number => letras(t) / LETRAS_POR_SEGUNDO;
/** Quantas imagens o texto pede. */
export function quantasCenas(t: readonly Trecho[], pedidas?: number): number {
  const n = pedidas ? Math.min(MAX_FUNDOS, Math.round(pedidas)) : Math.min(DE_COSTUME, Math.round(duraUns(t) / SEGUNDOS_POR_CENA));
  return Math.max(1, Math.min(n, t.length));
}

/** Trocar de imagem entre parágrafos é de graça. No meio de uma frase, quase nunca. */
const custoDoCorte = (espera: number): number => (espera >= 500 ? 0 : espera >= 300 ? 0.05 : espera >= 200 ? 0.15 : 2);
/** Em que trecho cada imagem entra: partes de tamanho parecido, que começam onde o texto já faz uma pausa. */
export function partir(t: readonly Trecho[], quantas: number): number[] {
  const n = Math.min(quantas, t.length);
  if (n < 1) return [];
  // Uma imagem para cada parágrafo é o que a pessoa espera, mesmo que um seja bem maior do que o outro.
  const paragrafos = t.flatMap((x, i) => (!i || x.espera >= 500 ? i : []));
  if (paragrafos.length === n) return paragrafos;
  const soma = [0];
  for (const x of t) soma.push(soma.at(-1)! + x.texto.length);
  const ideal = Math.max(1, soma.at(-1)! / n), tamanho = (de: number, ate: number): number => ((soma[ate]! - soma[de]! - ideal) / ideal) ** 2;
  // `melhor[i]`: o menor custo para dividir os primeiros i trechos no número de partes da vez.
  let melhor = t.map((_, i) => tamanho(0, i + 1));
  const veio: number[][] = [];
  for (let k = 2; k <= n; k++) {
    const de = new Array<number>(t.length).fill(0);
    melhor = t.map((_, i) => {
      let menor = Infinity;
      for (let c = k - 1; c <= i; c++) {
        const x = melhor[c - 1]! + custoDoCorte(t[c]!.espera) + tamanho(c, i + 1);
        if (x < menor) { menor = x; de[i] = c; }
      }
      return menor;
    });
    veio.push(de);
  }
  const cortes: number[] = [];
  let i = t.length - 1;
  for (const de of veio.reverse()) { cortes.unshift(de[i]!); i = de[i]! - 1; }
  return [0, ...cortes];
}
/** O que é dito em cada parte. */
export const partesDe = (t: readonly Trecho[], cortes: readonly number[]): string[] => cortes.map((de, i) => t.slice(de, cortes[i + 1]).map((x) => x.texto).join(' '));
/** Quando cada imagem entra, um instante antes da fala dela. */
export const trocasDosCortes = (cortes: readonly number[], p: Pronto): number[] => cortes.map((c, i) => (i ? Math.max(0, (p.tempos.find((t) => t.trecho >= c)?.de ?? p.tempos.at(-1)?.ate ?? 0) - 0.15) : 0));

/** "criar", "criar 6", "imagens novas": é para desenhar, e não para procurar um arquivo. */
export function pedeCenas(fundo: string): { quantas?: number } | null {
  const n = normalizar(fundo).replace(/["'.]/g, '').trim();
  const m = /^(?:cri[ae]r?|desenh[ae]r?|ger[ae]r?|fazer|faz|faca|auto|automaticas?)(?: (?:as|umas|uma))?(?: (\d{1,2}))?(?: (?:imagens|imagem|cenas?|fundos?|desenhos?))?(?: novas?)?$|^(?:(\d{1,2}) )?(?:imagens|imagem|cenas?) (?:novas?|criadas?)$/.exec(n);
  if (!m) return null;
  const quantas = Number(m[1] ?? m[2]);
  return quantas ? { quantas } : {};
}

const DEITADA: Readonly<Record<Forma, string>> = { em_pe: 'em pé, de celular', deitada: 'deitada, de cinema', quadrada: 'quadrada' };
const sistema = (quantas: number, forma: Forma, estilo: string, palavras: number): string => [
  `Você é quem desenha as cenas de um vídeo narrado. O texto vem dividido em ${quantas} ${quantas === 1 ? 'parte' : 'partes'}, e cada uma ganha uma imagem ${DEITADA[forma]}, que fica na tela enquanto ela é dita.`,
  'Escreva em inglês, para um modelo que cria uma imagem de cada vez e não lembra da anterior.',
  estilo ? `A pessoa pediu assim: ${estilo}` : 'Escolha um estilo visual só, que combine com o texto.',
  'A primeira linha é "STYLE:" e o estilo em poucas palavras: técnica, paleta e luz. Ela vale para todas.',
  `Depois, uma linha para cada parte, com o número dela e um ponto. Em até ${palavras} palavras: quem aparece, o que faz, onde, e o enquadramento. Uma cena concreta, que mostra o momento mais forte da parte, e não um símbolo.`,
  'Quem aparece em mais de uma parte é descrito inteiro, com as mesmas palavras, em todas elas: idade, cabelo, roupa e cores. Nunca escreva "the same boy" nem só o nome.',
  'Nada escrito na imagem: sem letras, placa, legenda, marca nem logotipo. As palavras do texto já aparecem por cima, no meio da tela.',
  'Responda só com essas linhas.',
].join('\n');

/** Lê "STYLE: ..." e "1. ...". O que a IA pulou fica vazio. */
export function lerCenas(texto: string, quantas: number): string[] {
  const limpo = texto.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '').replace(/\*\*|__|^```\w*$/gm, ''), cenas = new Array<string>(quantas).fill('');
  const estilo = /^\s*(?:style|estilo)\s*[:-]\s*(.+)$/im.exec(limpo)?.[1]?.trim().replace(/[.;,]+$/, '') ?? '';
  for (const l of limpo.split('\n')) {
    const m = /^\s*(?:(?:scene|part|parte|cena|image|imagem)\s*)?(\d{1,2})\s*[.):-]\s*(?:(?:scene|image)\s*[:-]\s*)?(\S.*)$/i.exec(l), i = Number(m?.[1]) - 1;
    if (m && i >= 0 && i < quantas && !cenas[i]) cenas[i] = m[2]!.trim();
  }
  return cenas.map((c) => (c ? `${c.replace(/[.\s]+$/, '')}.${estilo ? ` ${estilo}.` : ''} No text.`.slice(0, MAX_DESCRICAO) : ''));
}

/** Uma ida à IA em uso: cada parte do texto vira a descrição de uma imagem. A parte que ela pular vai do jeito que está escrita. */
export async function escreverCenas(ia: Provedor, partes: readonly string[], { forma, estilo, soIngles }: { forma: Forma; estilo: string; soIngles?: boolean }, sinal: AbortSignal): Promise<string[]> {
  const { texto } = await ia.passo({ sistema: sistema(partes.length, forma, estilo.slice(0, MAX_ESTILO), soIngles ? 40 : 70), mensagens: [{ papel: 'usuario', texto: partes.map((p, i) => `${i + 1}. ${p}`).join('\n\n') }], ferramentas: [], semPensar: true, sinal: AbortSignal.any([sinal, AbortSignal.timeout(PRAZO_MS)]), aoTexto: () => undefined });
  const cenas = lerCenas(texto, partes.length);
  if (!cenas.some(Boolean)) throw new Error('sem cenas');
  return cenas.map((c, i) => c || `${estilo ? `${estilo}. ` : ''}${partes[i]!}`.slice(0, MAX_DESCRICAO));
}
