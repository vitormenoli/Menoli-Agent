import { FORMAS_DE_IMAGEM, type TrabalhoDoEstudio } from '../atelie';
import { CORTES_DE_COSTUME, lerQuadro, lerTrecho, MAX_CORTES, MAX_TRECHO_S, QUADROS, type PedidoDeCortes } from '../cortes';
import { esquema, type Args } from '../esquema';
import { relogio } from '../midia';
import type { Atelie } from './atelie';
import { ErroFerramenta, type Contexto, type Ferramenta } from './registro';

export interface Cortador {
  /** O vídeo que a pessoa disse, já conferido. */
  achar(dito: string): Promise<{ caminho: string; nome: string }>;
  /** Sem a escuta do PC não dá para achar os momentos, só para cortar o trecho que ela disser. */
  temEscuta(): boolean;
}
/** Um vídeo comprido leva minutos. Só dá tempo de saber se começou bem. */
const COMECOU_MS = 20_000;

/** "1. Título (de 3:20 a 4:05, 42 segundos)", com a descrição embaixo. */
export const contarCortes = (t: Readonly<Pick<TrabalhoDoEstudio, 'cortes'>>): string => (t.cortes ?? []).map((c, i, todos) => `${todos.length > 1 ? `${i + 1}. ` : ''}${c.titulo ? `**${c.titulo}** ` : ''}(de ${relogio(c.de)} a ${relogio(c.ate)}, fica com ${Math.round(c.dura)} s)${c.descricao ? `\n${c.descricao}` : ''}`).join('\n\n');
export const quantosCortes = (n: number): string => (n === 1 ? 'O corte ficou pronto' : `Os ${n} cortes ficaram prontos`);

/** O trecho que a pessoa disse. Nulo: é para achar os melhores. */
function trechoDe(a: Args): { de: number; ate: number } | null {
  const dito = String(a.trecho ?? '').trim();
  if (!dito) return null;
  const t = lerTrecho(dito);
  if (!t) throw new ErroFerramenta(`Não entendi o trecho "${dito}". Diga como "3:20 a 4:10".`);
  if (t.ate <= t.de) throw new ErroFerramenta('O fim do trecho precisa vir depois do começo.');
  if (t.ate - t.de > MAX_TRECHO_S) throw new ErroFerramenta(`Um corte vai até ${MAX_TRECHO_S / 60} minutos, e esse trecho tem ${relogio(t.ate - t.de)}.`);
  return t;
}

/** Um vídeo comprido vira vídeos curtos, na mesma fila do Estúdio. O original só é lido. */
export function ferramentaDeCortes(f: Atelie, c: Cortador): Ferramenta {
  const quantosDe = (a: Args): number => Math.min(MAX_CORTES, Math.max(1, Math.round(Number(a.quantos) || CORTES_DE_COSTUME)));
  return {
    nome: 'fazer_cortes', titulo: 'Fazer cortes de um vídeo', grupo: 'arquivos', nivel: 'livre', autonoma: 'sempre',
    descricao: 'Tira cortes de um vídeo longo do PC, como live ou aula, para Shorts e TikTok: acha os melhores momentos, com legenda e título. Só tirar as pausas: cortar_silencios.',
    parametros: esquema({
      arquivo: { type: 'string', description: 'Nome, caminho ou "último vídeo"', maxLength: 1000 },
      quantos: { type: 'number', description: `Até ${MAX_CORTES}. Padrão: ${CORTES_DE_COSTUME}` },
      assunto: { type: 'string', description: 'O que procurar, se ela disser', maxLength: 500 },
      trecho: { type: 'string', description: 'Se ela disser qual: "3:20 a 4:10"', maxLength: 60 },
      forma: { type: 'string', description: 'Padrão: em_pe', enum: FORMAS_DE_IMAGEM.map((x) => x.id) },
      quadro: { type: 'string', description: 'Padrão: inteiro. Os outros enchem a tela', enum: QUADROS.map(([q]) => q) },
      pausas: { type: 'string', description: 'Padrão: tirar, menos em um trecho dito', enum: ['tirar', 'manter'] },
    }, ['arquivo']),
    detalhe: (a) => { const t = trechoDe(a); return `Cortar ${String(a.arquivo)}${t ? ` de ${relogio(t.de)} a ${relogio(t.ate)}` : `: ${quantosDe(a) === 1 ? 'o melhor momento' : `os ${quantosDe(a)} melhores momentos`}`}${a.assunto ? `\n${String(a.assunto).slice(0, 300)}` : ''}`; },
    executar: async (a, ctx: Contexto) => {
      const trecho = trechoDe(a), assunto = String(a.assunto ?? '').trim();
      if (!trecho && !c.temEscuta()) return { texto: 'Para achar os melhores momentos eu preciso ouvir o vídeo, e a escuta ainda não foi baixada. Baixe em Configurações, na aba Voz, ou me diga o trecho, como "de 3:20 a 4:10".', paraIa: 'Nada foi cortado: falta a escuta, e baixar é só com um clique da pessoa em Configurações, na aba Voz. Dizendo o trecho, dá para cortar sem ela. Não tente de novo agora.' };
      if (!trecho && f.semIa()) throw new ErroFerramenta('Para escolher os melhores momentos eu preciso de uma IA ligada. Sem ela, me diga o trecho, como "de 3:20 a 4:10".');
      const { caminho, nome } = await c.achar(String(a.arquivo));
      const cortes: PedidoDeCortes = { caminho, quantos: trecho ? 1 : quantosDe(a), quadro: lerQuadro(a.quadro), ...trecho, ...(assunto ? { assunto } : {}), ...((a.pausas ? a.pausas === 'manter' : trecho !== null) ? { comPausas: true as const } : {}) };
      const w = f.pedir({ fazer: 'cortes', modelo: 'escuta', titulo: `${cortes.quantos === 1 ? 'Corte' : `${cortes.quantos} cortes`} de ${nome}`, descricao: '', forma: FORMAS_DE_IMAGEM.find((x) => x.id === a.forma)?.id ?? 'em_pe', quantas: 1, cortes });
      let dito = '';
      const olho = setInterval(() => { const agora = `${w.t.agora}${w.t.feito > 0 ? `, ${Math.round(w.t.feito * 100)}%` : ''}`; if (w.t.agora && agora !== dito) ctx.contar?.(dito = agora); }, 700);
      const acabou = await w.esperar(ctx.sinal, COMECOU_MS).finally(() => clearInterval(olho));
      if (w.t.estado === 'parado') throw new ErroFerramenta('Cancelado.');
      if (w.t.estado === 'erro') throw new ErroFerramenta(w.t.agora);
      if (!acabou) {
        const esperando = w.t.estado === 'esperando';
        return { texto: `${esperando ? `${w.t.agora}. Começo sozinho depois.` : trecho ? `Estou montando o corte de ${nome}.` : `Estou ouvindo ${nome} para escolher ${cortes.quantos === 1 ? 'o melhor momento' : `os ${cortes.quantos} melhores momentos`}.`} Aviso quando ficar pronto.`, paraIa: `${esperando ? w.t.agora : 'Ainda trabalhando'}. Os cortes aparecem sozinhos na conversa quando ficarem prontos, com o título e a descrição de cada um: não peça de novo nem espere.` };
      }
      const n = w.caminhos.length, fim = w.t.agora ? `\n\n${w.t.agora}` : '', lista = contarCortes(w.t), fotos = (await Promise.all(w.caminhos.map((x) => f.foto(x).catch(() => null)))).filter((x) => x !== null);
      return {
        texto: `${quantosCortes(n)}, na pasta Menoli, dentro de Vídeos.\n\n${lista}${fim}`, fala: `${quantosCortes(n)}.`,
        paraIa: `${quantosCortes(n)}, e a pessoa já vê na conversa, com o título, a descrição e os botões de abrir: não repita a lista. Você não assistiu: não diga como ficou a imagem. O original não mudou.\n${lista}${fim}\nArquivos:\n${w.caminhos.join('\n')}`,
        ...(ctx.origem === 'ia' && w.t.cortes?.some((x) => x.titulo || x.descricao) ? { naTela: lista } : {}),
        resumo: w.t.imagens.map((i) => i.nome).join(', '), rastro: w.caminhos.map((x) => ({ fez: 'criou' as const, caminho: x })), ...(fotos.length ? { fotos } : {}),
        desfazer: async () => { await f.lixeira([...w.caminhos]); return n === 1 ? 'Mandei o corte para a Lixeira. O vídeo original continua igual.' : 'Mandei os cortes para a Lixeira. O vídeo original continua igual.'; },
      };
    },
  };
}
