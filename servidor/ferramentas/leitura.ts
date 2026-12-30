import { basename, extname } from 'node:path';
import { esquema } from '../../nucleo/esquema';
import { daParaLer, LE, quantoDura } from '../../nucleo/leitura';
import { normalizar } from '../../nucleo/texto';
import { ErroFerramenta, type Ferramenta } from '../../nucleo/ferramentas/registro';
import type { DoServidor } from '../../nucleo/protocolo';
import type { Acesso, Lugares } from '../lugares';
import { guardaSegredo } from '../segredo';
import { textoDe } from '../textoDeArquivo';
import type { ListaVista } from './assunto';

type Buscar = (termo: string, pastas: string[], sinal: AbortSignal) => Promise<{ achados: string[] }>;

/** O texto vai do arquivo para a tela, que fala aos pedaços. A IA recebe só o nome. */
export function ferramentasDeLeitura(lugares: Lugares, lista: ListaVista, buscar: Buscar, emitir: (m: DoServidor) => void): Ferramenta[] {
  const serve = (c: string) => LE.includes(extname(c).toLowerCase()) && !guardaSegredo(c);
  const achar = async (nome: string, numero: number, acesso: Acesso, sinal: AbortSignal): Promise<string> => {
    if (numero) return lista.pegar(numero);
    if (!nome) { if (lista.recente && lista.quantos === 1) return lista.pegar(1); throw new ErroFerramenta('Qual arquivo? Diga o nome, como "lê o arquivo contrato.pdf".'); }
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
      throw new ErroFerramenta(`Achei mais de um:\n${vistos.map((c, i) => `${i + 1}. ${basename(c)}`).join('\n')}\nDiga "lê o 1", por exemplo.`);
    }
    return bons[0]!;
  };
  return [{
    nome: 'ler_em_voz_alta', titulo: 'Ler em voz alta', grupo: 'arquivos', nivel: 'livre', soLeitura: true,
    descricao: 'Lê um arquivo (txt, md, csv, docx ou pdf) em voz alta para a pessoa, quando ela pedir para ouvir. Você não recebe o conteúdo: para resumir ou responder sobre ele, use ler_arquivo.',
    parametros: esquema({ arquivo: { type: 'string', description: 'Nome ou caminho do arquivo', maxLength: 1000 }, numero: { type: 'number', description: 'Posição na última lista mostrada' } }, []),
    executar: async (a, { deposito, sinal }) => {
      const config = deposito.ler().config;
      if (config.voz.falar === 'desligado') throw new ErroFerramenta('A minha voz está desligada. Ligue no botão de som para eu poder ler.');
      const achado = await achar(String(a.arquivo ?? '').trim(), Number(a.numero ?? 0), config, sinal);
      // Confere de novo: a lista pode ser antiga, e a pasta pode ter saído das liberadas.
      const { caminho, existe } = await lugares.conferir(achado, config);
      if (!existe) throw new ErroFerramenta('Não achei esse arquivo.');
      if (guardaSegredo(caminho)) throw new ErroFerramenta('Esse arquivo parece guardar senha ou chave, então eu não leio.');
      if (!LE.includes(extname(caminho).toLowerCase())) throw new ErroFerramenta('Leio em voz alta só txt, md, csv, docx e pdf.');
      const texto = await textoDe(caminho);
      if (sinal.aborted) throw new ErroFerramenta('Cancelado.');
      if (!daParaLer(texto)) throw new ErroFerramenta('Não consegui tirar o texto desse arquivo. Pode estar vazio, protegido por senha ou ser um PDF digitalizado, que é só imagem.');
      emitir({ tipo: 'leitura', titulo: basename(caminho), texto });
      return { externo: true, resumo: basename(caminho), texto: `Lendo ${basename(caminho)}, uns ${quantoDura(texto.length)}. Dá para dizer "pausa", "continua", "mais devagar" ou "para".` };
    },
  }];
}
