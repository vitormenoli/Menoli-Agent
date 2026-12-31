/** A lista do que falta em um pedido comprido: a IA escreve e risca, e a pessoa acompanha. */
export type EstadoDaEtapa = 'feita' | 'agora' | 'falta';
export interface Etapa { texto: string; estado: EstadoDaEtapa }

export const MARCAR_ETAPAS = 'marcar_etapas';
export const MAX_ETAPAS = 20;
const MAX_TEXTO = 160;

const SINAL: Record<EstadoDaEtapa, string> = { feita: '[x]', agora: '[>]', falta: '[ ]' };
const COMECO = /^\s*(?:[-*•]\s+|\d{1,2}[.)]\s+)?(?:(\[[ xX>~✓✔-]?\]|[✓✔☑✅▶☐○])\s*)?(.*)$/u;

function estadoDe(sinal: string | undefined): EstadoDaEtapa {
  if (!sinal) return 'falta';
  if (/[xX✓✔☑✅]/u.test(sinal)) return 'feita';
  return /[>~▶-]/u.test(sinal) ? 'agora' : 'falta';
}

/** Cada modelo escreve de um jeito: uma por linha, tudo em uma linha só, com número, com ✓. */
export function lerEtapas(cru: string): Etapa[] {
  let linhas = cru.replace(/\\n/g, '\n').split('\n').filter((l) => l.trim());
  // Só uma linha, com um sinal antes de cada etapa.
  if (linhas.length === 1 && /^\s*(?:[-*]\s+|1[.)]\s+)?\[/.test(linhas[0]!)) linhas = linhas[0]!.split(/\s+(?=(?:[-*]\s+|\d{1,2}[.)]\s+)?\[[ xX>~-]?\]\s)/);
  return linhas.flatMap((l): Etapa[] => {
    const [, sinal, resto] = COMECO.exec(l)!;
    const texto = resto!.replace(/\*\*|`/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXTO);
    return texto ? [{ texto, estado: estadoDe(sinal) }] : [];
  }).slice(0, MAX_ETAPAS);
}

/** O que veio de um arquivo guardado, que a pessoa pode ter mexido. */
export function conferirEtapas(v: unknown): Etapa[] {
  return (Array.isArray(v) ? v : []).slice(0, MAX_ETAPAS).flatMap((e: Partial<Etapa> | null): Etapa[] => (typeof e?.texto === 'string' && e.texto.trim() && (e.estado === 'feita' || e.estado === 'agora' || e.estado === 'falta') ? [{ texto: e.texto.slice(0, MAX_TEXTO), estado: e.estado }] : []));
}

export const emLinhas = (es: readonly Etapa[]): string => es.map((e) => `${SINAL[e.estado]} ${e.texto}`).join('\n');
export const porFazer = (es: readonly Etapa[]): Etapa[] => es.filter((e) => e.estado !== 'feita');
export const andamento = (es: readonly Etapa[]): string => `${es.length - porFazer(es).length} de ${es.length}`;

/** A IA parou de trabalhar com a lista aberta. Vale uma vez por pedido. */
export const cobrar = (es: readonly Etapa[]): string => `(Do app: a sua lista ainda tem etapas sem terminar:\n${emLinhas(porFazer(es))}\nSe dá para continuar agora, continue. Se já terminou, marque com ${MARCAR_ETAPAS}. Se depende da pessoa, deixe como está e diga em uma frase o que falta. Não repita o que já disse.)`;
