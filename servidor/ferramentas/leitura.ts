import { basename, extname } from 'node:path';
import { esquema, type Args } from '../../nucleo/esquema';
import { daParaLer, LE, quantoDura } from '../../nucleo/leitura';
import { MAX_ROTEIRO } from '../../nucleo/teleprompter';
import { normalizar } from '../../nucleo/texto';
import { ErroFerramenta, type Contexto, type Ferramenta } from '../../nucleo/ferramentas/registro';
import type { DoServidor } from '../../nucleo/protocolo';
import type { Acesso, Lugares } from '../lugares';
import { guardaSegredo } from '../segredo';
import { textoDe } from '../textoDeArquivo';
import type { ListaVista } from './assunto';

/** Um PDF que só abre na janela, como o digitalizado: a IA em uso lê as páginas que são foto. */
export type LerPdf = (caminho: string, ctx: Pick<Contexto, 'sinal' | 'contar'>) => Promise<{ texto: string; aviso?: string }>;
/** `aviso`: o que dizer para a pessoa junto com o resultado. */
export interface TextoLido { titulo: string; texto: string; aviso?: string }
export type Buscar = (termo: string, pastas: string[], sinal: AbortSignal) => Promise<{ achados: string[] }>;

/** Acha um texto pelo nome e tira o que está escrito nele. Quem pediu não recebe nada disto: só uma página que é foto passa pela IA, para virar texto. */
export function leitorDeTextos(lugares: Lugares, lista: ListaVista, buscar: Buscar, lerPdf?: LerPdf): (a: Args, acesso: Acesso, ctx: Pick<Contexto, 'sinal' | 'contar'>, exemplo: string) => Promise<TextoLido> {
  const serve = (c: string) => LE.includes(extname(c).toLowerCase()) && !guardaSegredo(c);
  const achar = async (nome: string, numero: number, acesso: Acesso, sinal: AbortSignal, exemplo: string): Promise<string> => {
    if (numero) return lista.pegar(numero);
    if (!nome) { if (lista.recente && lista.quantos === 1) return lista.pegar(1); throw new ErroFerramenta('Qual arquivo? Diga o nome dele.'); }
    const direto = await lugares.conferir(nome, acesso).catch((e: unknown) => { if (/[\\/]/.test(nome)) throw e; return null; });
    if (direto?.existe) return direto.caminho;
    if (/[\\/]/.test(nome)) throw new ErroFerramenta('Não achei esse arquivo.');
    const achados = (await buscar(nome, lugares.raizes(acesso), sinal)).achados.filter(serve);
    const iguais = achados.filter((c) => [basename(c), basename(c, extname(c))].some((x) => normalizar(x) === normalizar(nome)));
    const bons = iguais.length ? iguais : achados;
    if (!bons.length) throw new ErroFerramenta(`Não achei "${nome.slice(0, 80)}" entre os textos e PDFs das pastas liberadas.`);
    if (bons.length > 1) {
      const vistos = bons.slice(0, 5);
      lista.guardar(vistos);
      throw new ErroFerramenta(`Achei mais de um:\n${vistos.map((c, i) => `${i + 1}. ${basename(c)}`).join('\n')}\nDiga "${exemplo} 1", por exemplo.`);
    }
    return bons[0]!;
  };
  /** Confere tudo de novo: a lista pode ser antiga, e a pasta pode ter saído das liberadas. */
  return async (a, acesso, ctx, exemplo) => {
    const { sinal } = ctx, achado = await achar(String(a.arquivo ?? '').trim(), Number(a.numero ?? 0), acesso, sinal, exemplo);
    const { caminho, existe } = await lugares.conferir(achado, acesso);
    if (!existe) throw new ErroFerramenta('Não achei esse arquivo.');
    if (guardaSegredo(caminho)) throw new ErroFerramenta('Esse arquivo parece guardar senha ou chave, então eu não leio.');
    if (!LE.includes(extname(caminho).toLowerCase())) throw new ErroFerramenta('Aqui eu uso só txt, md, csv, docx, pptx e pdf.');
    const titulo = basename(caminho), texto = await textoDe(caminho);
    if (sinal.aborted) throw new ErroFerramenta('Cancelado.');
    if (daParaLer(texto)) return { titulo, texto };
    if (lerPdf && /\.pdf$/i.test(caminho)) {
      const r = await lerPdf(caminho, ctx);
      if (daParaLer(r.texto)) return { titulo, ...r };
    }
    throw new ErroFerramenta('Não consegui tirar o texto desse arquivo. Pode estar vazio ou protegido por senha.');
  };
}

/** O texto vai do arquivo para a tela, que fala aos pedaços. A IA recebe só o nome. */
export function ferramentasDeLeitura(lugares: Lugares, lista: ListaVista, buscar: Buscar, emitir: (m: DoServidor) => void, lerPdf?: LerPdf): Ferramenta[] {
  const pegar = leitorDeTextos(lugares, lista, buscar, lerPdf);
  const qual = { arquivo: { type: 'string', description: 'Nome ou caminho do arquivo', maxLength: 1000 }, numero: { type: 'number', description: 'Posição na última lista mostrada' } } as const;
  return [{
    nome: 'abrir_teleprompter', titulo: 'Abrir o teleprompter', grupo: 'arquivos', nivel: 'livre', soLeitura: true,
    descricao: 'Abre o teleprompter em tela cheia com um roteiro (txt, md, csv, docx, pptx ou pdf). Sem arquivo, a tela pede para a pessoa colar o texto. Você não recebe o conteúdo.',
    parametros: esquema(qual, []),
    executar: async (a, ctx) => {
      if (!String(a.arquivo ?? '').trim() && !Number(a.numero ?? 0)) {
        emitir({ tipo: 'teleprompter', titulo: '', texto: '' });
        return { texto: 'Abri o teleprompter. Cole o roteiro nele, ou diga "abre o teleprompter com o roteiro" e o nome do arquivo.', fala: 'Cole o roteiro na tela.' };
      }
      const { titulo, texto, aviso } = await pegar(a, ctx.deposito.ler().config, ctx, 'abre o teleprompter com o');
      emitir({ tipo: 'teleprompter', titulo, texto });
      return { resumo: titulo, fala: 'Pronto.', texto: `Teleprompter aberto com ${titulo}${texto.length > MAX_ROTEIRO ? ', só com o começo, porque ele é muito grande' : ''}. Espaço rola e pausa, as setas mudam a velocidade e Esc fecha.${aviso ? ` ${aviso}` : ''}` };
    },
  }, {
    nome: 'ler_em_voz_alta', titulo: 'Ler em voz alta', grupo: 'arquivos', nivel: 'livre', soLeitura: true,
    descricao: 'Lê um arquivo (txt, md, csv, docx, pptx ou pdf) em voz alta para a pessoa, quando ela pedir para ouvir. Você não recebe o conteúdo: para resumir ou responder sobre ele, use ler_arquivo.',
    parametros: esquema(qual, []),
    executar: async (a, ctx) => {
      const config = ctx.deposito.ler().config;
      if (config.voz.falar === 'desligado') throw new ErroFerramenta('A minha voz está desligada. Ligue no botão de som para eu poder ler.');
      const { titulo, texto, aviso } = await pegar(a, config, ctx, 'lê o');
      emitir({ tipo: 'leitura', titulo, texto });
      return { externo: true, resumo: titulo, texto: `Lendo ${titulo}, cerca de ${quantoDura(texto.length)}. Dá para dizer "pausa", "continua", "mais devagar" ou "para".${aviso ? ` ${aviso}` : ''}` };
    },
  }];
}
