import { MAX_DESCRICAO, modeloDeImagem, type PedidoDoEstudio } from './atelie';
import type { Provedor } from './provedores/tipos';

const PRAZO_MS = 60_000;

const sistema = (p: PedidoDoEstudio): string => [
  p.fazer === 'mudar'
    ? 'Você escreve o pedido para um modelo que muda uma imagem pronta. Diga, em inglês e em uma ou duas frases, só o que muda, e termine pedindo para manter o resto igual.'
    : `Você escreve a descrição para um modelo que cria imagens. Escreva em inglês, em um parágrafo de até ${modeloDeImagem(p.modelo)?.soIngles ? 50 : 110} palavras: o assunto primeiro, depois cenário, luz, estilo e enquadramento.`,
  'Fique no que a pessoa pediu: não troque o assunto, não ponha gente, marca, assinatura nem texto que ela não pediu. O que tem que aparecer escrito vai entre aspas, no idioma dela.',
  'Responda só com a descrição, sem título, sem aspas em volta e sem explicar.',
].join('\n');

/** Uma ida à IA em uso: o pedido curto da pessoa vira uma descrição que o modelo entende melhor. */
export async function capricharNaImagem(ia: Provedor, p: PedidoDoEstudio): Promise<string> {
  const { texto } = await ia.passo({ sistema: sistema(p), mensagens: [{ papel: 'usuario', texto: p.descricao }], ferramentas: [], semPensar: true, sinal: AbortSignal.timeout(PRAZO_MS), aoTexto: () => undefined });
  const limpo = texto.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^```\w*\n?|```$/g, '').replace(/^(?:prompt|description|descrição)\s*:\s*/i, '').trim().replace(/^"([^"]+)"$/, '$1').slice(0, MAX_DESCRICAO).trim();
  return limpo.length >= 3 ? limpo : p.descricao;
}
