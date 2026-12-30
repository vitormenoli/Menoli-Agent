import { limparPontas, normalizar, semGentileza } from './texto';
import type { Dados, Gravacao } from './tipos';

export const MAX_MARCAS = 500;
export const MAX_NOTA_DA_MARCA = 200;
const MAX_AVISOS = 30;
/** Ninguém grava isto tudo sem parar: foi esquecido ligado. */
export const GRAVACAO_ESQUECIDA_MS = 12 * 3_600_000;

export const gravando = (d: Pick<Readonly<Dados>, 'gravacao'>): boolean => Boolean(d.gravacao && !d.gravacao.fim);

export function tempoDaMarca(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const dois = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${dois(Math.floor(s / 60) % 60)}:${dois(s % 60)}`;
}

export const listaDeMarcas = (g: Gravacao): string => g.marcas.map((m, i) => `${i + 1}. ${tempoDaMarca(m.em)}${m.nota ? `, ${m.nota}` : ''}`).join('\n');

export function textoDoArquivo(g: Gravacao): string {
  const dura = g.fim ? new Date(g.fim).getTime() - new Date(g.inicio).getTime() : 0;
  return `Gravação de ${new Date(g.inicio).toLocaleString('pt-BR')}${dura ? `, com ${tempoDaMarca(dura)}` : ''}\nOs tempos contam desde o começo do modo gravação.\n\n${g.marcas.map((m) => `${tempoDaMarca(m.em)}${m.nota ? `  ${m.nota}` : ''}`).join('\n')}\n`;
}

export function nomeDoArquivo(g: Gravacao): string {
  const d = new Date(g.inicio);
  const dois = (n: number) => String(n).padStart(2, '0');
  return `Marcas da gravação ${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())} ${dois(d.getHours())}h${dois(d.getMinutes())}.txt`;
}

/** Guarda um aviso para o fim. Os mais velhos saem quando passa do limite. */
export function guardarAviso(d: Dados, texto: string): void {
  if (!d.gravacao || d.gravacao.fim) return;
  d.gravacao.avisos = [...d.gravacao.avisos, texto.slice(0, 300)].slice(-MAX_AVISOS);
}

/** "marca aí", "marca aqui: corta esse erro". Só faz sentido durante a gravação, então quem chama confere isso antes. */
export function lerMarca(texto: string): { nota: string } | null {
  const limpo = limparPontas(texto.normalize('NFC'));
  const m = /^(?:marca|marque|marcar) (?:ai|aqui|isso|(?:esse|este) (?:ponto|momento|trecho|erro))(?=$|[\s,.:;-])/.exec(normalizar(limpo));
  return m ? { nota: limparPontas(limpo.slice(m[0].length).replace(/^[\s,.:;-]+/, '')).slice(0, MAX_NOTA_DA_MARCA) } : null;
}

type PedidoDeGravacao = { acao: 'modo_gravacao'; args: { ligar: boolean } } | { acao: 'ver_marcas'; args: Record<string, never> } | { acao: 'salvar_marcas'; args: { pasta?: string } };
const LIGA = /^(?:(?:(?:liga|ligue|ativa|ative|entra|entre)(?: (?:o|no|em))? )?modo (?:de )?gravacao|(?:eu )?(?:comecei|vou comecar) a gravar|(?:eu )?vou gravar(?: agora)?|(?:eu )?(?:estou|to) gravando(?: agora)?)$/;
const DESLIGA = /^(?:(?:pronto )?(?:eu )?(?:terminei|acabei|parei)(?: de| a)? (?:gravar|gravacao)|(?:desliga|desligue|desativa|desative|sai|saia|encerra|encerre|para|pare|tira|tire)(?: (?:o|do|com o))? modo (?:de )?gravacao|(?:encerra|encerre) a gravacao|fim da gravacao)$/;

export function interpretarGravacao(texto: string): PedidoDeGravacao | null {
  const limpo = semGentileza(limparPontas(texto.normalize('NFC')), true);
  const n = normalizar(limpo).replace(/,/g, '');
  if (LIGA.test(n)) return { acao: 'modo_gravacao', args: { ligar: true } };
  if (DESLIGA.test(n)) return { acao: 'modo_gravacao', args: { ligar: false } };
  if (/^(?:mostra|mostre|quais(?: sao| foram)?|ver|lista|liste)(?: as)? marcas(?: da gravacao)?$/.test(n)) return { acao: 'ver_marcas', args: {} };
  const salva = /^(?:salva|salve|salvar|guarda|guarde) (?:as |essas )?marcas(?: da gravacao)?(?: (?:na|no|em)(?: pasta)?(?: d[eoa])? (?=\S))?/.exec(normalizar(limpo));
  if (!salva) return null;
  const pasta = limparPontas(limpo.slice(salva[0].length));
  return { acao: 'salvar_marcas', args: pasta ? { pasta } : {} };
}
