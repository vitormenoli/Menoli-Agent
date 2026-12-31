import { normalizar } from './texto';
import { esquema } from './esquema';
import { ErroFerramenta, type Ferramenta } from './ferramentas/registro';

/** Uma IA "sorteia" sempre os mesmos números. Aqui o acaso é de verdade. */
export function sortearAte(n: number, fonte: () => number = () => crypto.getRandomValues(new Uint32Array(1))[0]!): number {
  // Sem jogar fora a sobra, os primeiros números sairiam um pouco mais.
  const teto = Math.floor(2 ** 32 / n) * n;
  for (;;) { const x = fonte(); if (x < teto) return x % n; }
}

const MAXIMO = 1_000_000_000;

export function interpretarSorteio(texto: string): { acao: 'sortear'; args: Record<string, string | number> } | null {
  const n = normalizar(texto).replace(/[?.! ]+$/, '').replace(/^(?:me |ai |entao )?/, '').replace(/ (?:pra|para) mim$| por favor$| ai$/, '');
  if (/^(?:jog[ae]|tir[ae]|lanc[ae])(?: (?:uma|a))? moeda(?: (?:pro|para o|pra) alto)?$|^cara ou coroa$/.test(n)) return { acao: 'sortear', args: { opcoes: 'cara, coroa' } };
  const dado = /^(?:jog[ae]|lanc[ae]|rol[ae])(?: (?:um|o))? dado(?: de (\d{1,3})(?: lados)?)?$/.exec(n);
  if (dado) return { acao: 'sortear', args: { de: 1, ate: Number(dado[1] ?? 6) } };
  const numero = /^(?:sortei[ae]|sorteie|escolh[ae]|diz|fala|me da)(?: ai)?(?: (?:um|1))? numero (?:aleatorio )?(?:de|entre) (\d{1,9}) (?:a|ate|e) (\d{1,9})$/.exec(n);
  if (numero) return { acao: 'sortear', args: { de: Number(numero[1]), ate: Number(numero[2]) } };
  const m = /^\s*(?:sorteia|sorteie)\s+(?:um\s+(?:nome\s+)?|algu[eé]m\s+)?entre\s+(.+?)[?.!\s]*$/i.exec(texto);
  return m && /,| e | ou /i.test(m[1]!) && !/^\d+\s+e\s+\d+$/.test(m[1]!) ? { acao: 'sortear', args: { opcoes: m[1]! } } : null;
}

export function ferramentaDeSorteio(sortear = sortearAte): Ferramenta {
  return {
    nome: 'sortear', titulo: 'Sortear', grupo: 'dia', nivel: 'livre', soLeitura: true,
    descricao: 'Sorteia um número ou um nome, joga moeda ou dado.',
    parametros: esquema({
      de: { type: 'number', description: 'Menor número' }, ate: { type: 'number', description: 'Maior número' },
      opcoes: { type: 'string', description: 'Ou as opções, separadas por vírgula', maxLength: 4000 },
    }),
    executar: (a) => {
      if (a.opcoes) {
        const l = String(a.opcoes).split(/\s*[,;\n]\s*|\s+(?:e|ou)\s+/i).map((x) => x.trim()).filter(Boolean);
        if (l.length < 2) throw new ErroFerramenta('Preciso de pelo menos duas opções para sortear.');
        return { texto: `Deu ${l[sortear(l.length)]!}.` };
      }
      if (a.de === undefined || a.ate === undefined) throw new ErroFerramenta('Diga entre quais números, ou os nomes.');
      if (![a.de, a.ate].every((x) => Number.isInteger(x) && Math.abs(Number(x)) <= MAXIMO)) throw new ErroFerramenta('Só sorteio números inteiros, até um bilhão.');
      const [de, ate] = [Math.min(Number(a.de), Number(a.ate)), Math.max(Number(a.de), Number(a.ate))];
      return { texto: `Deu ${(de + sortear(ate - de + 1)).toLocaleString('pt-BR')}.` };
    },
  };
}
