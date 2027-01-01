import { citarCerebro, MESMA_CASA } from './ajustes';
import { normalizar } from './texto';

export interface IaPronta { id: string; nome: string }
/** `modelo` vazio é o que está nas configurações. */
export interface QualIa { cerebro: string; modelo: string }

const QUANTOS = 4;

/** Os modelos que têm todos os pedaços ditos, do nome mais curto para o mais comprido. Dito inteiro, vem só ele. */
export function modelosComo(todos: readonly string[], dito: string): string[] {
  const partes = normalizar(dito).match(/[a-z0-9]+/g) ?? [];
  if (!partes.length) return [];
  const achados = todos.filter((x) => x && partes.every((t) => normalizar(x).includes(t))).sort((a, b) => a.length - b.length);
  const inteiro = achados.find((x) => normalizar(x).replace(/[^a-z0-9]/g, '') === partes.join(''));
  return inteiro ? [inteiro] : achados;
}

const maisDeUm = (achados: readonly string[]): { porque: string } => ({ porque: `Achei mais de um: ${achados.slice(0, QUANTOS).join(', ')}${achados.length > QUANTOS ? ` e mais ${achados.length - QUANTOS}` : ''}. Escreva mais um pedaço do nome.` });

export function acharNela(ia: IaPronta, modelos: readonly string[], dito: string): QualIa | { porque: string } {
  const achados = modelosComo(modelos, dito);
  return achados.length === 1 ? { cerebro: ia.id, modelo: achados[0]! } : achados.length ? maisDeUm(achados) : { porque: `Não achei "${dito.slice(0, 60)}" em ${ia.nome}.` };
}

/** "opus", "claude opus", "ollama" ou o nome inteiro do modelo. Sem o nome da IA, a de agora vem na frente das outras. */
export async function acharIa(dito: string, agora: string, ias: readonly IaPronta[], modelos: (id: string) => Promise<string[]>): Promise<QualIa | { porque: string }> {
  if (/^(?:o |a )?(?:padrao|normal|mesm[oa]|automatic[oa])$/.test(normalizar(dito).trim())) return { cerebro: '', modelo: '' };
  // "deepseek" também é uma IA, mas quem usa o Ollama quer o modelo que já baixou.
  const daqui = ias.some((x) => x.id === agora) ? modelosComo(await modelos(agora), dito) : [];
  if (daqui.length === 1) return { cerebro: agora, modelo: daqui[0]! };
  const citada = citarCerebro(dito);
  const casa = citada ? [citada.id, MESMA_CASA[citada.id]].flatMap((id) => ias.find((x) => x.id === id) ?? []) : [];
  if (citada && casa.length) {
    if (!citada.resto) return { cerebro: casa[0]!.id, modelo: '' };
    for (const ia of casa) {
      const dela = await modelos(ia.id);
      if (ia === casa.at(-1) || modelosComo(dela, citada.resto).length) return acharNela(ia, dela, citada.resto);
    }
  }
  if (daqui.length) return maisDeUm(daqui);
  const outras = (await Promise.all(ias.filter((x) => x.id !== agora).map(async (x) => ({ x, achou: modelosComo(await modelos(x.id), dito) })))).filter((o) => o.achou.length);
  if (outras.length === 1) return outras[0]!.achou.length === 1 ? { cerebro: outras[0]!.x.id, modelo: outras[0]!.achou[0]! } : maisDeUm(outras[0]!.achou);
  if (outras.length) return { porque: `Mais de uma IA tem esse modelo: ${outras.slice(0, QUANTOS).map((o) => o.x.nome).join(', ')}. Diga o nome dela junto.` };
  return { porque: citada ? 'Essa IA ainda não está pronta para usar. Ligue ela em Configurações, na janela do Menoli.' : `Não achei a IA nem o modelo "${dito.slice(0, 60)}".` };
}
