import { AVISO_IMAGEM } from '../anexos';
import { LEGENDA_DA_REGUA, pediuEdicao } from '../edicao';
import { esquema, type Args } from '../esquema';
import { contarVisto, emSegundos, LEGENDA_VIDEO, SONS, videoDoYoutube, VIDEOS, type Visto } from '../midia';
import type { Config } from '../tipos';
import { ErroFerramenta, type Contexto, type Ferramenta } from './registro';

export interface OlhosDeArquivo {
  /** Caminho de verdade, já conferido. Erro se for de um tipo que não dá para ver. */
  achar(pedido: string, especie: 'imagem' | 'video' | 'pdf', config: Readonly<Config>): Promise<string>;
  ver(caminho: string, especie: 'imagem' | 'video', pedaco: { inicio?: number; fim?: number; /** Só para imagem. */ regua?: true }, sinal: AbortSignal): Promise<Visto>;
  /** Páginas de um PDF, uma imagem para cada, desenhadas como aparecem. */
  paginas(caminho: string, quais: { de: number; quantas: number; lado: number }, sinal: AbortSignal): Promise<Visto>;
  /** Pergunta sobre um vídeo público do YouTube, sem baixar nada. */
  youtube(codigo: string, pergunta: string, pedaco: { inicio?: number; fim?: number }, sinal: AbortSignal): Promise<string>;
}

const ehPdf = (caminho: string): boolean => /\.pdf$/i.test(caminho);
/** Letra miúda de contrato ainda dá para ler. */
const LADO_DA_PAGINA = 1600;
const nomeDe = (caminho: string) => caminho.split(/[\\/]/).at(-1)!;
const tempo = (description: string) => ({ type: 'string' as const, description, maxLength: 9 });

/** Sem IA ninguém entenderia a imagem, e o OpenCode só recebe texto. */
function conferirIa({ deposito, origem }: Contexto): void {
  if (origem !== 'ia') throw new ErroFerramenta('Para eu ver arquivos, escolha uma IA em Configurações, na aba Cérebro.');
  if (deposito.ler().config.cerebro === 'opencode') throw new ErroFerramenta('O OpenCode não recebe imagens por aqui. Escolha outra IA em Configurações, na aba Cérebro.');
}

/** Lembra o que esta IA já viu e qual foi a última imagem salva. */
export interface ImagensVistas { viu(c: Pick<Contexto, 'conversa' | 'deposito'>, caminho: string): void; ultima(config: Readonly<Config>): Promise<string> }

export function ferramentasDeMidia(olhos: OlhosDeArquivo, imagens?: ImagensVistas): Ferramenta[] {
  const qualImagem = async (a: Args, c: Readonly<Config>): Promise<string> => {
    const pedida = String(a.caminho ?? '').trim();
    if (!pedida && !imagens) throw new ErroFerramenta('Faltou dizer qual imagem.');
    return pedida ? olhos.achar(pedida, ehPdf(pedida) ? 'pdf' : 'imagem', c) : imagens!.ultima(c);
  };
  // Igual a ler um arquivo: o conteúdo vai para a IA, então a pessoa diz sim antes.
  const base = { grupo: 'arquivos' as const, nivel: 'confirmar' as const, nivelMinimo: 'confirmar' as const, soLeitura: true, sigilosa: true, autonoma: 'sempre' as const };
  const caminho = { type: 'string' as const, description: 'Caminho do arquivo, como a pessoa disse ou como veio da busca', maxLength: 1000 };
  const inicio = tempo('De onde começar, como 1:30. Sem isto, do começo');
  const fim = tempo('Até onde ir, como 2:00. Sem isto, até o final');
  return [
    {
      ...base, soImagem: true, nome: 'ver_imagem', titulo: 'Ver uma imagem',
      descricao: 'Abre uma foto, print ou página de PDF do PC e mostra para você.',
      parametros: esquema({ caminho: { ...caminho, description: `${caminho.description}. Vazio: o último print que você salvou` }, pagina: { type: 'number', description: 'Página do PDF' } }),
      detalhe: qualImagem,
      executar: async (a, ctx) => {
        conferirIa(ctx);
        const real = await qualImagem(a, ctx.deposito.ler().config);
        if (ehPdf(real)) {
          const pagina = Math.max(1, Math.round(Number(a.pagina ?? 1))), nome = nomeDe(real), { imagens: [vista], paginas: tem } = await olhos.paginas(real, { de: pagina, quantas: 1, lado: LADO_DA_PAGINA }, ctx.sinal);
          if (tem && pagina > tem.total) throw new ErroFerramenta(`Esse PDF tem ${tem.total} ${tem.total === 1 ? 'página' : 'páginas'}.`);
          if (!vista || !tem) throw new ErroFerramenta('Não consegui desenhar essa página.');
          return { externo: true, imagens: [vista], legenda: `Página ${pagina} de ${nome}. ${AVISO_IMAGEM}`, resumo: `${nome}, página ${pagina}`, texto: `Página ${pagina} de ${tem.total} de ${nome}. Ela vem na próxima mensagem.` };
        }
        const regua = pediuEdicao(ctx.pedido);
        const v = await olhos.ver(real, 'imagem', regua ? { regua } : {}, ctx.sinal);
        imagens?.viu(ctx, real);
        return { externo: true, imagens: v.imagens, legenda: `Imagem ${nomeDe(real)}.${regua ? ` ${LEGENDA_DA_REGUA}` : ''} ${AVISO_IMAGEM}`, resumo: nomeDe(real), texto: `Imagem ${nomeDe(real)}, ${v.largura}x${v.altura}. Ela vem na próxima mensagem.` };
      },
    },
    {
      ...base, nome: 'assistir_video', titulo: 'Assistir a um vídeo',
      descricao: `Assiste a um vídeo do PC (${VIDEOS.join(' ')}) ou ouve um áudio (${SONS.join(' ')}): você recebe quadros com o tempo de cada um e a transcrição do que se fala. Para olhar melhor um momento, peça de novo com inicio e fim.`,
      parametros: esquema({ caminho, inicio, fim }, ['caminho']),
      detalhe: async (a, c) => {
        if (videoDoYoutube(String(a.caminho))) throw new ErroFerramenta('Isso é um vídeo do YouTube, não um arquivo do PC: use assistir_youtube.');
        return `${await olhos.achar(String(a.caminho), 'video', c)}\nEle é aberto neste PC. Para a IA vão alguns quadros e o texto do que se fala.`;
      },
      executar: async (a, ctx) => {
        conferirIa(ctx);
        const real = await olhos.achar(String(a.caminho), 'video', ctx.deposito.ler().config);
        const v = await olhos.ver(real, 'video', { inicio: emSegundos(a.inicio), fim: emSegundos(a.fim) }, ctx.sinal);
        return { externo: true, ...(v.imagens.length ? { imagens: v.imagens, legenda: LEGENDA_VIDEO } : {}), resumo: nomeDe(real), texto: contarVisto(nomeDe(real), v) };
      },
    },
    {
      nome: 'assistir_youtube', titulo: 'Assistir a um vídeo do YouTube', grupo: 'pc', nivel: 'livre', soLeitura: true, sai: true,
      descricao: 'Assiste a um vídeo público do YouTube pelo link, com imagem e som, e responde a uma pergunta sobre ele. Se a pessoa só quiser abrir o vídeo, use abrir_site.',
      parametros: esquema({ link: { type: 'string', description: 'Link do vídeo', maxLength: 300 }, pergunta: { type: 'string', description: 'O que a pessoa quer saber. Sem isto, um resumo com os tempos', maxLength: 1000 }, inicio, fim }, ['link']),
      executar: async (a, { sinal }) => {
        const codigo = videoDoYoutube(String(a.link));
        if (!codigo) throw new ErroFerramenta('Esse link não é de um vídeo do YouTube. Outros sites eu ainda não assisto: se o vídeo estiver no PC, me diga onde.');
        const texto = await olhos.youtube(codigo, String(a.pergunta ?? '').trim(), { inicio: emSegundos(a.inicio), fim: emSegundos(a.fim) }, sinal);
        return { externo: true, resumo: `youtu.be/${codigo}`, texto };
      },
    },
  ];
}
