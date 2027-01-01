import type { Imagem, Provedor } from './provedores/tipos';

/** Uma pergunta só para a IA, sem conversa e sem ferramentas: resumir, traduzir, escolher trechos. */
export const PRAZO_DA_RESPOSTA_MS = 180_000;
/** Nenhum desses trabalhos pede mais do que isto de uma vez. */
const MAX_LETRAS = 14_000;
const semPensamento = (t: string): string => t.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '');

/** Modelo pequeno se perde e repete a mesma coisa até o prazo acabar: "#820 #821 #822", ou a mesma frase de novo e de novo. */
/** `comNumeros`: as linhas de uma tabela podem mudar só no número. */
export function estaEmVolta(texto: string, comNumeros = false): boolean {
  const fim = comNumeros ? texto.slice(-600) : texto.slice(-600).replace(/\d/g, '0').replace(/0+/g, '0');
  if (fim.length < 300) return false;
  const cauda = fim.slice(-300);
  for (let p = 1; p <= 90; p++) { let i = p; while (i < cauda.length && cauda[i] === cauda[i - p]) i++; if (i === cauda.length) return true; }
  return false;
}

/** O que ela respondeu, sem o raciocínio. Quando ela se perde, volta o que já tinha chegado. */
export async function perguntarIa(ia: Provedor, sistema: string, texto: string, sinal: AbortSignal, prazo = PRAZO_DA_RESPOSTA_MS, { imagens, copia = false }: { imagens?: Imagem[]; /** A resposta é uma cópia: linhas parecidas são de verdade. */ copia?: boolean } = {}): Promise<string> {
  const chega = new AbortController();
  let veio = '', olhado = 0;
  try {
    const r = await ia.passo({
      sistema, mensagens: [{ papel: 'usuario', texto, ...(imagens?.length ? { imagens } : {}) }], ferramentas: [], semPensar: true, sinal: AbortSignal.any([sinal, chega.signal, AbortSignal.timeout(prazo)]),
      aoTexto: (t) => {
        veio += t;
        if (veio.length - olhado < 200) return;
        olhado = veio.length;
        if (estaEmVolta(veio, copia) || semPensamento(veio).length > MAX_LETRAS) chega.abort();
      },
    });
    return semPensamento(r.texto);
  } catch (e) {
    if (!chega.signal.aborted || sinal.aborted) throw e;
    return semPensamento(veio);
  }
}
