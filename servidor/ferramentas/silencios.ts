import { readdir, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, parse } from 'node:path';
import { esquema, type Args } from '../../nucleo/esquema';
import { ErroFerramenta, type Ferramenta } from '../../nucleo/ferramentas/registro';
import { SONS, VIDEOS } from '../../nucleo/midia';
import { PAUSA_PADRAO, pedeOUltimo, RESPIRO_PADRAO, xmlParaEditor, type ComoCortar } from '../../nucleo/silencios';
import { normalizar } from '../../nucleo/texto';
import { soPastas, type Acesso, type Lugares } from '../lugares';
import type { Analise, CortadorDeSilencios } from '../silencios';
import { buscar } from './arquivos';
import { nomeLivre } from './mexer';

const MIDIA = new Set([...VIDEOS, ...SONS]);
const ehMidia = (c: string) => MIDIA.has(extname(c).toLowerCase());
const numero = (v: unknown, min: number, max: number, padrao: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : padrao);
const como = (a: Args): ComoCortar => ({ pausa: numero(a.pausa, 0.2, 10, PAUSA_PADRAO), respiro: numero(a.respiro, 0, 2, RESPIRO_PADRAO) });

export function duracaoFalada(s: number): string {
  const t = Math.max(1, Math.round(s));
  const [h, m, r] = [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60];
  return [h && `${h} h`, m && `${m} min`, (r || t < 60) && `${r} s`].filter(Boolean).join(' ');
}
const contar = (a: Analise): string => `${a.cortes === 1 ? '1 corte' : `${a.cortes} cortes`}, ${duracaoFalada(a.duracao - a.fica)} de silêncio. De ${duracaoFalada(a.duracao)} fica com ${duracaoFalada(a.fica)}.`;

export function ferramentasDeSilencio(lugares: Lugares, cortador: CortadorDeSilencios, ocupado: () => string | null): Ferramenta[] {
  /** O vídeo mais novo da pasta Vídeos e das pastas dentro dela. */
  const maisNovo = async (acesso: Acesso): Promise<string> => {
    const costume = await lugares.deCostume();
    const raizes = soPastas(acesso) ? lugares.raizes(acesso) : costume.filter((p) => ['Vídeos', 'Downloads', 'Área de Trabalho'].includes(p.nome)).map((p) => p.caminho);
    let melhor = { caminho: '', quando: 0 };
    for (const raiz of raizes) {
      const itens = await readdir(raiz, { withFileTypes: true }).catch(() => []);
      const dentro = await Promise.all(itens.filter((i) => i.isDirectory()).slice(0, 200).map(async (d) => (await readdir(join(raiz, d.name), { withFileTypes: true }).catch(() => [])).filter((f) => f.isFile()).map((f) => join(raiz, d.name, f.name))));
      for (const c of [...itens.filter((i) => i.isFile()).map((i) => join(raiz, i.name)), ...dentro.flat()].filter((x) => VIDEOS.includes(extname(x).toLowerCase()))) {
        const quando = await stat(c).then((s) => s.mtimeMs, () => 0);
        if (quando > melhor.quando) melhor = { caminho: c, quando };
      }
    }
    if (!melhor.caminho) throw new ErroFerramenta('Não achei nenhum vídeo. Me diga o nome ou a pasta dele.');
    return melhor.caminho;
  };
  const achar = async (a: Args, acesso: Acesso): Promise<string> => {
    const pedido = String(a.arquivo).trim();
    let caminho = '';
    if (pedeOUltimo(pedido)) caminho = await maisNovo(acesso);
    else {
      const r = await lugares.conferir(pedido, acesso).catch((e: unknown) => { if (/[\\/]/.test(pedido)) throw e; return null; });
      if (r?.existe) caminho = r.caminho;
      else if (!/[\\/]/.test(pedido)) {
        const onde = soPastas(acesso) ? lugares.raizes(acesso) : (await lugares.deCostume()).map((p) => p.caminho);
        const achados = (await buscar(pedido, onde, AbortSignal.timeout(5000), 4000)).achados.filter(ehMidia);
        const iguais = achados.filter((c) => [basename(c), parse(c).name].some((n) => normalizar(n) === normalizar(pedido)));
        const bons = iguais.length ? iguais : achados;
        if (bons.length > 1) throw new ErroFerramenta(`Achei mais de um: ${bons.slice(0, 4).join(', ')}. Me diga qual, com a pasta.`);
        caminho = bons[0] ?? '';
      }
    }
    if (!caminho) throw new ErroFerramenta('Não achei esse arquivo.');
    // O que a busca trouxe passa pela mesma conferência de um caminho escrito.
    const real = (await lugares.conferir(caminho, acesso)).caminho;
    if (!ehMidia(real)) throw new ErroFerramenta('Isso não é um vídeo nem um áudio que eu saiba cortar.');
    return real;
  };
  const destino = async (origem: string, para: unknown, acesso: Acesso): Promise<string> => {
    const fim = para === 'editor' ? '.xml' : VIDEOS.includes(extname(origem).toLowerCase()) ? '.mp4' : '.m4a';
    return nomeLivre((await lugares.conferir(join(dirname(origem), `${parse(origem).name} sem silêncios${fim}`), acesso)).caminho);
  };
  const arquivo = { type: 'string' as const, description: 'Nome ou caminho do vídeo ou áudio, como a pessoa disse. "último vídeo" pega o mais novo', maxLength: 1000 };
  const pausa = { type: 'number' as const, description: `Só corta silêncios maiores que isto, em segundos. Sem dizer, ${PAUSA_PADRAO}` };
  const respiro = { type: 'number' as const, description: `Quanto de silêncio sobra em cada corte, em segundos. Sem dizer, ${RESPIRO_PADRAO}` };
  return [
    {
      nome: 'medir_silencios', titulo: 'Medir os silêncios de um vídeo', grupo: 'arquivos', nivel: 'livre', soLeitura: true,
      descricao: 'Diz quanto silêncio tem em um vídeo ou áudio do PC e como ele ficaria sem as pausas. Não cria nada.',
      parametros: esquema({ arquivo, pausa, respiro }, ['arquivo']),
      executar: async (a, { deposito, sinal }) => {
        const real = await achar(a, deposito.ler().config);
        return { resumo: basename(real), texto: `${basename(real)}: ${contar(await cortador.analisar(real, como(a), sinal))} Para cortar, diga "corta os silêncios do vídeo ${parse(real).name}".` };
      },
    },
    {
      nome: 'cortar_silencios', titulo: 'Cortar os silêncios', grupo: 'arquivos', nivel: 'confirmar', autonoma: 'sempre',
      descricao: 'Tira as pausas de um vídeo ou áudio do PC e salva em um arquivo novo, na mesma pasta. O original não muda. Com para "editor", cria a linha do tempo cortada para abrir no Premiere ou no DaVinci Resolve. Roda em segundo plano e avisa no fim.',
      parametros: esquema({ arquivo, pausa, respiro, para: { type: 'string', description: 'video cria o vídeo pronto; editor cria o XML', enum: ['video', 'editor'] } }, ['arquivo']),
      detalhe: async (a, c) => { const de = await achar(a, c); return `${de}\nCria: ${await destino(de, a.para, c)}\nO original não muda.`; },
      executar: async (a, { deposito, sinal }) => {
        const motivo = a.para === 'editor' ? null : ocupado();
        if (motivo) throw new ErroFerramenta(motivo);
        const { config } = deposito.ler();
        const de = await achar(a, config);
        const analise = await cortador.analisar(de, como(a), sinal);
        if (!analise.cortes) return { texto: `${basename(de)} não tem pausas maiores que ${String(como(a).pausa).replace('.', ',')} segundo. Não criei nada.` };
        const para = await destino(de, a.para, config);
        sinal.throwIfAborted();
        if (a.para === 'editor') {
          const xml = xmlParaEditor({ caminho: de, nome: basename(de), taxa: analise.taxa, largura: analise.largura, altura: analise.altura, canais: analise.canais, total: Math.floor((analise.duracao * analise.taxa.num) / analise.taxa.den) }, analise.quadros);
          await writeFile(para, xml, { flag: 'wx' });
          return { texto: `Criei ${para}. ${contar(analise)} No Premiere ou no DaVinci Resolve, importe esse arquivo.`, resumo: basename(para), fala: `Pronto, ${analise.cortes === 1 ? '1 corte' : `${analise.cortes} cortes`}. É só importar o arquivo no editor.`, rastro: [{ fez: 'criou', caminho: para }] };
        }
        cortador.comecar(analise, para);
        return { texto: `Cortando ${basename(de)}: ${contar(analise)} Aviso quando terminar.`, resumo: basename(de), fala: `Achei ${duracaoFalada(analise.duracao - analise.fica)} de silêncio. Estou cortando e aviso quando terminar.` };
      },
    },
    {
      nome: 'parar_corte', titulo: 'Parar o corte de silêncios', grupo: 'arquivos', nivel: 'livre',
      descricao: 'Para o corte de silêncios que está rodando e apaga só o arquivo novo que ficou pela metade.', parametros: esquema(),
      executar: async () => { const nome = await cortador.parar(); return { texto: nome ? `Parei de cortar ${nome}. O original está como sempre esteve.` : 'Não estou cortando nenhum vídeo.' }; },
    },
  ];
}
