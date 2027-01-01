/** No aplicativo, a janela escondida segue rodando para ouvir o nome, então ela não conta como página oculta. */
let janela = true;
let longe = false;
/** Faz tempo que ninguém toca no computador, ou ele está bloqueado. */
export const ninguemPorPerto = (): boolean => longe;
/** A janela está à vista, mas a pessoa está trabalhando em outro programa. */
export const emOutroPrograma = (): boolean => !document.hasFocus();
const avisar = new Set<() => void>();

export const telaVisivel = (): boolean => janela && !document.hidden;

/** Avisa quando a tela some ou volta. Devolve como parar de avisar. */
export function aoMudarTela(f: () => void): () => void {
  avisar.add(f);
  document.addEventListener('visibilitychange', f);
  return () => { avisar.delete(f); document.removeEventListener('visibilitychange', f); };
}

if (typeof window !== 'undefined') window.menoliApp?.aoFicarLonge?.((v) => { longe = v; });
if (typeof window !== 'undefined') window.menoliApp?.aoMudarJanela((v) => { janela = v; avisar.forEach((f) => f()); });
