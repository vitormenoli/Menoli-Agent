import { fazVideo, MAX_DESCRICAO, modeloDeImagem, modeloDeVideo, type PedidoDoEstudio } from './atelie';
import type { Provedor } from './provedores/tipos';

const PRAZO_MS = 60_000;

function oQueEscrever(p: PedidoDoEstudio): string {
  if (p.fazer === 'mudar') return 'Você escreve o pedido para um modelo que muda uma imagem pronta. Diga, em inglês e em uma ou duas frases, só o que muda, e termine pedindo para manter o resto igual.';
  if (!fazVideo(p.fazer)) return `Você escreve a descrição para um modelo que cria imagens. Escreva em inglês, em um parágrafo de até ${modeloDeImagem(p.modelo)?.soIngles ? 50 : 110} palavras: o assunto primeiro, depois cenário, luz, estilo e enquadramento.`;
  const comeco = p.fazer === 'animar'
    ? 'Você escreve o pedido para um modelo que dá movimento a uma foto. Escreva em inglês, em um parágrafo de até 80 palavras: o que se mexe na foto e como, e o movimento da câmera. A foto já mostra o resto, e você não vê ela: não invente quem ou o que aparece.'
    : 'Você escreve a descrição para um modelo que cria vídeos. Escreva em inglês, em um parágrafo de até 120 palavras: o assunto e o que ele faz, na ordem em que acontece, depois o movimento da câmera, o cenário, a luz e o estilo.';
  return `${comeco} O vídeo tem ${p.segundos ?? 3} segundos e uma cena só, sem cortes: uma ação simples basta.${modeloDeVideo(p.modelo)?.som ? ' Ele sai com som: diga no fim o que se ouve. Fala, só se a pessoa pediu.' : ''}`;
}

const sistema = (p: PedidoDoEstudio): string => [
  oQueEscrever(p),
  'Fique no que a pessoa pediu: não troque o assunto, não ponha gente, marca, assinatura nem texto que ela não pediu. O que tem que aparecer escrito ou ser falado vai entre aspas, no idioma dela.',
  'Responda só com a descrição, sem título, sem aspas em volta e sem explicar.',
].join('\n');

/** Uma ida à IA em uso: o pedido curto da pessoa vira uma descrição que o modelo entende melhor. */
export async function caprichar(ia: Provedor, p: PedidoDoEstudio): Promise<string> {
  const { texto } = await ia.passo({ sistema: sistema(p), mensagens: [{ papel: 'usuario', texto: p.descricao }], ferramentas: [], semPensar: true, sinal: AbortSignal.timeout(PRAZO_MS), aoTexto: () => undefined });
  const limpo = texto.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^```\w*\n?|```$/g, '').replace(/^(?:prompt|description|descrição)\s*:\s*/i, '').trim().replace(/^"([^"]+)"$/, '$1').slice(0, MAX_DESCRICAO).trim();
  return limpo.length >= 3 ? limpo : p.descricao;
}
