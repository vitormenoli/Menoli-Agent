import { limparPontas, normalizar, ordemDeFala, paraFalar, emFrases, semGentileza } from './texto';

export const LE = ['.txt', '.md', '.csv', '.docx', '.pptx', '.pdf'];
/** Mais que isto são muitas horas de fala. */
export const MAX_LEITURA = 400_000;
const LETRAS_POR_MINUTO = 900;

export const quantoDura = (letras: number): string => {
  const m = Math.max(1, Math.round(letras / LETRAS_POR_MINUTO));
  return m < 60 ? `${m} ${m === 1 ? 'minuto' : 'minutos'}` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
};

/** Desfaz a quebra de linha do PDF e separa em frases curtas. O que não tem palavra, como uma linha de traços, sai. */
export function partesDaLeitura(texto: string): string[] {
  const partes: string[] = [];
  for (const bloco of texto.slice(0, MAX_LEITURA).replace(/\r\n?/g, '\n').replace(/\u00ad/g, '').split(/\n[^\S\n]*\n/)) {
    const linhas = bloco.replace(/(\p{L})-\n(?=\p{Ll})/gu, '$1').split('\n').map((l) => l.trim());
    let junto = '';
    const soltar = () => { if (junto) partes.push(...emFrases(paraFalar(junto))); junto = ''; };
    for (const l of linhas) {
      if (!/[\p{L}\p{N}]/u.test(l)) { soltar(); continue; }
      if (/^(?:[-•*]|\d+[.)])\s/.test(l)) soltar();
      const semEnormes = l.replace(/\S{60,}/g, (t) => (/^https?:/i.test(t) ? t : ' '));
      junto = junto ? `${junto} ${semEnormes}` : semEnormes;
      // Linha curta no meio do texto costuma ser título ou item. Linha cheia foi só quebrada na margem.
      if (l.length < 45 || /[.!?…:]$/.test(l)) soltar();
    }
    soltar();
  }
  return partes.filter((p) => /[\p{L}\p{N}]/u.test(p));
}

/** Alguns PDFs guardam as letras de um jeito que vira sopa. Melhor avisar do que ler isso em voz alta. */
export function daParaLer(texto: string): boolean {
  const amostra = texto.slice(0, 6000).replace(/\s+/g, '');
  if (amostra.length < 2) return false;
  const boas = amostra.match(/[\p{Script=Latin}\p{N}.,;:!?()"'“”%$/-]/gu)?.length ?? 0;
  const palavras = texto.slice(0, 6000).match(/\p{L}{2,}/gu) ?? [];
  const comVogal = palavras.filter((p) => /[aeiouyà-ü]/i.test(p)).length;
  return boas / amostra.length > 0.7 && palavras.length > 0 && comVogal / palavras.length > 0.5;
}

const LER = '(?:(?:voce )?(?:pode|consegue) )?(?:le|leia|ler|leem)(?: ai)?(?: (?:pra|para) (?:mim|gente|nos))?(?: em voz alta)?';
const COLADO = /^(?:(?:(?:o|esse|este) )?(?:texto )?(?:que|q) (?:eu )?(?:acabei de colar|colei)|(?:o|esse|este) (?:texto )?colado|(?:o|esse|este) anexo)$/;
const DEPOIS = /\b(?:e|depois|ai) (?:me )?(?:resum|diz|diga|explic|cont[ae]|traduz|fal[ae]|manda|cri[ae]|abr[ae]|v[ae] se)/;
const semFim = (t: string) => semGentileza(t, true).replace(/[\s,]+(?:em voz alta|(?:pra|para) mim)$/i, '').replace(/[\s,]+(?:em voz alta|(?:pra|para) mim)$/i, '');

/** "lê o que eu colei". `isso` só vale quando há um texto colado na frente da pessoa. */
export function pedeColado(texto: string, temColado: boolean): boolean {
  const n = normalizar(semFim(limparPontas(texto)));
  const m = new RegExp(`^${LER}(?: |$)`).exec(n);
  if (!m) return false;
  const alvo = n.slice(m[0].length);
  return COLADO.test(alvo) || (temColado && /^(?:|isso(?: aqui| ai)?|isto|(?:o|esse|este) texto|tudo)$/.test(alvo));
}

/** "lê o arquivo contrato.pdf pra mim" ou "lê o 2". Pedir para ler e resumir continua com a IA. */
export function interpretarLeitura(texto: string): { acao: 'ler_em_voz_alta'; args: { arquivo: string } | { numero: number } } | null {
  const limpo = semFim(limparPontas(texto.normalize('NFC')));
  const n = normalizar(limpo);
  const m = new RegExp(`^${LER} `).exec(n);
  if (!m || DEPOIS.test(n) || /:\/\/|\bwww\./.test(n)) return null;
  const alvo = limpo.slice(m[0].length).trim();
  const a = n.slice(m[0].length).trim();
  const numero = /^(?:o |a )?(?:numero |arquivo )?(\d{1,2})(?: da lista)?$/.exec(a);
  if (numero) return { acao: 'ler_em_voz_alta', args: { numero: Number(numero[1]) } };
  if (/^(?:o|esse|este) (?:arquivo|documento|pdf)(?: aqui| ai)?$/.test(a)) return { acao: 'ler_em_voz_alta', args: { arquivo: '' } };
  const nome = /^(?:(?:o|a|esse|este|meu|minha) )?(?:arquivo|documento|pdf)(?: (?:chamado|de nome))? (?=\S)/.exec(a);
  if (nome) return { acao: 'ler_em_voz_alta', args: { arquivo: alvo.slice(nome[0].length) } };
  return /\.(?:txt|md|csv|docx|pptx|pdf)$/.test(a) ? { acao: 'ler_em_voz_alta', args: { arquivo: alvo.replace(/^(?:o|a) /i, '') } } : null;
}

export type OrdemDeLeitura = 'pausar' | 'continuar' | 'parar' | 'devagar' | 'rapido' | 'voltar';
const LEITURA = '(?: (?:a |de )?(?:leitura|ler|lendo))?';
const ORDENS: ReadonlyArray<readonly [OrdemDeLeitura, RegExp]> = [
  ['pausar', new RegExp(`^(?:pausa|pause|pausar|da uma pausa|faz uma pausa)${LEITURA}$`)],
  ['continuar', new RegExp(`^(?:pode )?(?:continua|continue|continuar|retoma|retome|segue|volta a ler)${LEITURA}(?: de onde parou)?$`)],
  ['parar', /^(?:para|pare|parar|pode parar|encerra|termina|cancela)(?: de ler| (?:com )?a leitura)$/],
  ['devagar', /^(?:(?:le|leia|ler|fala|fale|vai) )?(?:um pouco |um pouquinho |bem )?mais (?:devagar|lent[oa]|calma)$/],
  ['rapido', /^(?:(?:le|leia|ler|fala|fale|vai) )?(?:um pouco |um pouquinho |bem )?mais (?:rapid[oa]|depressa)$/],
  ['voltar', /^(?:volta|volte) (?:um pouco|um pouquinho|uma frase|a frase)$|^(?:repete|repita)(?: (?:isso|essa parte|a ultima frase|a frase))?$/],
];

/** Só vale enquanto há uma leitura aberta. Qualquer outra coisa é um pedido comum. */
export function ordemDeLeitura(texto: string): OrdemDeLeitura | null {
  const n = normalizar(semGentileza(limparPontas(texto), true));
  const achada = ORDENS.find(([, re]) => re.test(n))?.[0];
  if (achada) return achada;
  const geral = ordemDeFala(n);
  return geral === 'esperar' ? 'pausar' : geral;
}
