import { contarConvertido, ErroDeConversao, FORMATOS, lerAltura, lerPedaco, lerTamanho, lerUltimos, montarConversao, tituloDaConversao, type Conversao } from '../conversao';
import { esquema, type Args } from '../esquema';
import { normalizar } from '../texto';
import type { Atelie } from './atelie';
import type { Ouvinte } from './fala';
import { ErroFerramenta, type Contexto, type Ferramenta } from './registro';

const COMECOU_MS = 20_000, CEDO_MS = 6000;
/** O que a pessoa disse, antes de saber qual é o arquivo. */
function lido(a: Args): Omit<Parameters<typeof montarConversao>[1], 'para'> & { para?: string } {
  const tamanho = String(a.tamanho ?? '').trim(), altura = String(a.altura ?? '').trim(), trecho = String(a.trecho ?? '').trim();
  const ateMb = tamanho ? lerTamanho(tamanho) : null, menor = tamanho !== '' && ateMb === null && /\b(?:menor|metade|pequen\w+|leve|comprim\w+|diminu\w+|reduz\w*)\b/.test(normalizar(tamanho)), lado = altura ? lerAltura(altura) : null, pedaco = trecho ? lerPedaco(trecho) : {};
  if (tamanho && ateMb === null && !menor) throw new ErroFerramenta('Não entendi o tamanho. Diga em MB, como "20 MB", ou "menor".');
  if (altura && lado === null) throw new ErroFerramenta('Não entendi a resolução. Diga como "720p".');
  if (!pedaco) throw new ErroFerramenta('Não entendi o trecho. Diga o começo e o fim, como "3:20 a 4:10".');
  return { ...(a.para ? { para: String(a.para) } : {}), ateMb, menor, altura: lado, semSom: a.sem_som === true, ...pedaco };
}
const conferir = (nome: string, a: Args, mais: readonly string[]): Conversao => { try { return montarConversao(nome, lido(a), mais); } catch (e) { throw e instanceof ErroDeConversao ? new ErroFerramenta(e.message) : e; } };

interface Achada { caminho: string; nome: string }
/** Um vídeo ou áudio do PC em outro formato ou tamanho, sem instalar nada. O original só é lido. */
export function ferramentaDeConversao(f: Atelie, o: Pick<Ouvinte, 'achar'> & { /** Os mais novos, do mais velho para o mais novo. */ ultimos(quantos: number, som: boolean): Promise<Achada[]> }): Ferramenta {
  const todos = async (dito: string, juntar: string): Promise<Achada[]> => {
    const u = lerUltimos(dito);
    if (!u) { const l: Achada[] = []; for (const d of [dito, ...juntar.split(/[;\n]/).map((x) => x.trim()).filter(Boolean)]) l.push(await o.achar(d, true)); return l; }
    const l = await o.ultimos(u.quantos, u.som);
    if (l.length < u.quantos) throw new ErroFerramenta(`Só achei ${l.length === 1 ? 'um' : l.length || 'zero'} nas suas pastas. Me diga os nomes.`);
    return l;
  };
  return {
    nome: 'converter_midia', titulo: 'Converter vídeo ou áudio', grupo: 'arquivos', nivel: 'livre', autonoma: 'sempre',
    descricao: 'Converte, comprime, apara ou junta vídeo ou áudio do PC, sem mudar o original. Foto é editar_imagem.',
    parametros: esquema({
      arquivo: { type: 'string', description: 'Nome, "último vídeo" ou "último áudio"', maxLength: 1000 },
      juntar: { type: 'string', description: 'Os que vêm depois dele, com ; entre eles', maxLength: 2000 },
      para: { type: 'string', description: 'Formato', enum: [...FORMATOS] },
      tamanho: { type: 'string', description: '"20 MB", "discord", "whatsapp", "email" ou "menor"', maxLength: 40 },
      altura: { type: 'string', description: '"720p"', maxLength: 20 },
      trecho: { type: 'string', description: '"0:10 a 0:30"', maxLength: 60 },
      sem_som: { type: 'boolean', description: 'Tira o som do vídeo' },
    }, ['arquivo']),
    detalhe: (a) => { const nome = String(a.arquivo ?? '').trim(), { para, ...l } = lido(a), mais = String(a.juntar ?? '').split(/[;\n]/).map((x) => x.trim()).filter(Boolean); if (lerUltimos(nome)) return `Juntar ${nome}`; return tituloDaConversao({ caminho: '', nome, ...(mais.length ? { mais: mais.map((m) => ({ caminho: '', nome: m })) } : {}), ...(para ? {} : { mesmo: true as const }), para: FORMATOS.find((x) => x === para) ?? 'mp4', ...(l.ateMb ? { ateMb: l.ateMb } : l.menor ? { menor: true as const } : {}), ...(l.altura ? { altura: l.altura } : {}), ...(l.semSom ? { semSom: true as const } : {}), ...(l.de ? { de: l.de } : {}), ...(l.ate !== undefined ? { ate: l.ate } : {}) }); },
    executar: async (a, ctx: Contexto) => {
      const dito = String(a.arquivo ?? '').trim();
      if (!dito) throw new ErroFerramenta('De qual arquivo? Me diga o nome, "último vídeo" ou "último áudio".');
      lido(a);
      const [primeiro, ...mais] = await todos(dito, String(a.juntar ?? '')), { caminho, nome } = primeiro!, conversao = { caminho, nome, ...(mais.length ? { mais } : {}), ...conferir(nome, a, mais.map((m) => m.nome)) };
      const w = f.pedir({ fazer: 'converter', modelo: 'conversor', titulo: tituloDaConversao(conversao), descricao: '', forma: 'deitada', quantas: 1, conversao });
      let ultimo = '';
      const olho = setInterval(() => { const agora = `${w.t.agora}${w.t.feito > 0 ? `, ${Math.round(w.t.feito * 100)}%` : ''}`; if (w.t.agora && agora !== ultimo) ctx.contar?.(ultimo = agora); }, 700);
      // Um vídeo de meia hora já mostra cedo que vai demorar: a pessoa não fica esperando a primeira frase.
      const acabou = await w.esperar(ctx.sinal, CEDO_MS).then((sim) => sim || (w.t.feito >= CEDO_MS / COMECOU_MS && w.esperar(ctx.sinal, COMECOU_MS - CEDO_MS))).finally(() => clearInterval(olho));
      if (w.t.estado === 'parado') throw new ErroFerramenta('Cancelado.');
      if (w.t.estado === 'erro') throw new ErroFerramenta(w.t.agora);
      if (!acabou) {
        const esperando = w.t.estado === 'esperando';
        return { texto: `${esperando ? `${w.t.agora}. Começo sozinho depois.` : mais.length ? `Estou juntando os ${mais.length + 1}.` : `Estou convertendo ${nome}.`} Aviso quando ficar pronto.`, paraIa: `${esperando ? w.t.agora : 'Ainda convertendo'}. O resultado aparece sozinho na conversa quando ficar pronto: não peça de novo nem espere.` };
      }
      const r = w.t.convertido!, texto = contarConvertido(r), fotos = (await Promise.all(w.caminhos.map((x) => f.foto(x).catch(() => null)))).filter((x) => x !== null);
      return {
        texto, fala: `${r.nome} ficou pronto.`, resumo: r.nome, paraIa: `${texto}\n\nArquivo: ${w.caminhos[0]}`, rastro: w.caminhos.map((x) => ({ fez: 'criou' as const, caminho: x })), ...(fotos.length ? { fotos } : {}),
        desfazer: async () => { await f.lixeira([...w.caminhos]); return 'Mandei o arquivo novo para a Lixeira. Os originais continuam iguais.'; },
      };
    },
  };
}
