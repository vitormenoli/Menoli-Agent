import { normalizar } from './texto';

export type Grupo = 'repetidos' | 'instaladores' | 'maiores' | 'vazias';
export interface Escolha { grupos: Grupo[]; numeros: number[]; menos: number[] }

const PALAVRAS: Array<[RegExp, Grupo]> = [
  [/^(?:repetid|duplicad)[oa]s?$/, 'repetidos'], [/^(?:instalador(?:es)?|compactad[oa]s?|zips?)$/, 'instaladores'],
  [/^(?:maior(?:es)?|grandes?)$/, 'maiores'], [/^vazi[oa]s?$/, 'vazias'],
];
const SOLTAS = new Set('o a os as e de do da dos das ate pra para numero numeros item itens arquivo arquivos pasta pastas grupo grupos lixeira'.split(' '));

/** "os repetidos e o 7, menos o 3". Qualquer palavra fora disso devolve nulo: apagar não é lugar para adivinhar. */
export function lerEscolha(texto: string): Escolha | null {
  const [sim = '', nao, ...resto] = normalizar(texto).replace(/[,;.!?]+/g, ' ').split(/\b(?:menos|exceto|tirando)\b/);
  if (resto.length) return null;
  const e: Escolha = { grupos: [], numeros: [], menos: [] };
  const ler = (parte: string, numeros: number[], comGrupos: boolean): boolean => {
    const palavras = parte.split(/\s+/).filter(Boolean);
    for (let i = 0; i < palavras.length; i++) {
      const p = palavras[i]!;
      if (/^\d{1,3}$/.test(p)) {
        const faixa = /^(?:a|ao|ate)$/.test(palavras[i + 1] ?? '') && /^\d{1,3}$/.test(palavras[i + 2] ?? '');
        const ate = faixa ? Number(palavras[i + 2]) : Number(p);
        if (ate < Number(p)) return false;
        for (let n = Number(p); n <= ate; n++) numeros.push(n);
        if (faixa) i += 2;
        continue;
      }
      const grupo = PALAVRAS.find(([re]) => re.test(p))?.[1];
      if (grupo && comGrupos) e.grupos.push(grupo);
      else if (!SOLTAS.has(p)) return false;
    }
    return true;
  };
  if (!ler(sim, e.numeros, true) || (nao !== undefined && (!ler(nao, e.menos, false) || !e.menos.length))) return null;
  return e.grupos.length || e.numeros.length ? { grupos: [...new Set(e.grupos)], numeros: [...new Set(e.numeros)], menos: e.menos } : null;
}

/** Frases da faxina que valem sem IA. Recebe o texto já normalizado. */
export function interpretarFaxina(n: string): { acao: string; args: Record<string, string> } | null {
  const pc = '(?: (?:n[oa]|d[oa]) (?:meu |minha )?(?:pc|computador|disco|hd|ssd|maquina))?';
  if (new RegExp(`^(?:(?:faz|faca|fazer) (?:uma |a )?(?:faxina|limpeza)${pc}|o que (?:esta|ta) (?:ocupando|enchendo|tomando|comendo)(?: (?:o |todo o |tanto |mais )?(?:meu )?(?:espaco|disco|hd|ssd))${pc})$`).test(n)) return { acao: 'analisar_espaco', args: {} };
  if (/^(?:abr[ae]|mostra|esvazi[ae]|limp[ae]) (?:a |minha )?lixeira$/.test(n)) return { acao: 'abrir_lixeira', args: {} };
  if (/^(?:qual (?:e )?o tamanho da|quanto (?:tem|ocupa) (?:n?a)) (?:minha )?lixeira$/.test(n)) return { acao: 'ver_lixeira', args: {} };
  const m = /^(?:limp[ae]|apag[ae]|exclu[ai]|mand[ae]|jog[ae]|tir[ae]|remov[ae]) (.+)$/.exec(n);
  // Um número sozinho pode ser de outra lista, então precisa da palavra "limpa" ou do nome de um grupo.
  const e = m && lerEscolha(m[1]!);
  return e && (e.grupos.length || /^limp/.test(n)) ? { acao: 'limpar_faxina', args: { escolha: m![1]! } } : null;
}
