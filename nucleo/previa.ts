import { limparPontas, normalizar } from './texto';

/** Uma página mostrada dentro do app: um arquivo deste PC, ou o endereço de um servidor que a pessoa roda aqui. */
export interface Previa { id: string; nome: string; /** O arquivo. Vazio quando é um endereço. */ caminho: string; endereco?: string; /** A pessoa deixou esta página buscar coisas na internet. */ internet: boolean; /** Ela é um miniapp da pessoa: guarda o que ela põe e, com um clique dela, pergunta para a IA. */ miniapp?: { id: string; nome: string; icone: string; ia: boolean } }

export const daParaVer = (caminho: string): boolean => /\.(?:html?|svg)$/i.test(caminho);

/** "localhost:5173" e "http://127.0.0.1:3000/loja". Outro computador, não. */
export function enderecoLocal(texto: string): string | null {
  const t = texto.trim();
  if (!/^(?:http:\/\/)?(?:localhost|127\.0\.0\.1)(?::\d{1,5})?(?:[/?#]|$)/i.test(t)) return null;
  try {
    const u = new URL(/^http:/i.test(t) ? t : `http://${t}`);
    return (u.hostname === 'localhost' || u.hostname === '127.0.0.1') && !u.username && !u.password ? u.href : null;
  } catch { return null; }
}

const SO_ELA = '(?:(?:a|uma) )?previa(?: aqui| de novo)?';
/** "Mostra a prévia do loja.html" e "fecha a prévia". Sem isto, "fecha a prévia" procuraria um programa com esse nome. */
export function interpretarPrevia(texto: string): { acao: 'mostrar_previa'; args: { pagina?: string } } | { acao: 'fechar_previa'; args: Record<string, never> } | null {
  const original = limparPontas(texto.normalize('NFC'));
  const n = normalizar(original);
  if (new RegExp(`^(?:fech[ae]|fechar|tir[ae]|tirar|escond[ea]|esconder) ${SO_ELA}(?: d[ao] (?:pagina|site))?$`).test(n)) return { acao: 'fechar_previa', args: {} };
  if (!/^(?:mostr[ae]|mostrar|abr[ae]|abrir|quero ver|ver|deixa eu ver) /.test(n)) return null;
  if (new RegExp(`^(?:\\w+(?: eu)?(?: ver)?) (?:${SO_ELA}|${SO_ELA} d[ao] (?:pagina|site)|(?:a |essa |esta )?pagina aqui|(?:o |esse |este )?site aqui)$`).test(n)) return { acao: 'mostrar_previa', args: {} };
  const m = /^(?:\w+(?: eu)?(?: ver)?) (?:(?:a|uma) )?previa (?:d[aeo]|em) (?:(?:pagina|site|arquivo) )?(?=\S)/.exec(n);
  if (!m || /^(?:minha |sua )?(?:camera|webcam|voz|imagem|legenda)/.test(n.slice(m[0].length))) return null;
  return { acao: 'mostrar_previa', args: { pagina: original.slice(m[0].length) } };
}
