import { stat } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { MAX_ARQUIVO } from '../../nucleo/celular';
import { esquema } from '../../nucleo/esquema';
import { ErroFerramenta, type Ferramenta } from '../../nucleo/ferramentas/registro';
import { normalizar } from '../../nucleo/texto';
import type { Acesso, Lugares } from '../lugares';
import { guardaSegredo } from '../segredo';
import { buscar } from './arquivos';

const tamanho = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`);

export interface ParaMandar {
  lugares: Lugares;
  /** Nome de quem está com o celular conectado. Vazio quando não há ninguém. */
  dono(): string;
  mandar(caminho: string, sinal: AbortSignal): Promise<void>;
}

/** Manda um arquivo deste PC para o celular conectado, sempre depois de um sim. */
export function ferramentaDeMandar(o: ParaMandar): Ferramenta {
  const achar = async (pedido: string, acesso: Acesso): Promise<{ caminho: string; bytes: number }> => {
    if (!o.dono()) throw new ErroFerramenta('Ainda não há um celular conectado. Conecte em Configurações, na aba Celular.');
    const direto = await o.lugares.conferir(pedido, acesso).catch((e: unknown) => { if (/[\\/]/.test(pedido)) throw e; return null; });
    let caminho = direto?.existe ? direto.caminho : '';
    if (!caminho) {
      if (/[\\/]/.test(pedido)) throw new ErroFerramenta('Não achei esse arquivo.');
      await o.lugares.preparar();
      const { achados } = await buscar(pedido, o.lugares.raizes(acesso), AbortSignal.timeout(6000), 5000);
      const arquivos = achados.filter((c) => !/[\\/]$/.test(c));
      const iguais = arquivos.filter((c) => normalizar(basename(c)) === normalizar(pedido));
      const servem = iguais.length ? iguais : arquivos;
      if (!servem.length) throw new ErroFerramenta(`Não achei nenhum arquivo com "${pedido.slice(0, 80)}" nas pastas liberadas.`);
      if (servem.length > 1) throw new ErroFerramenta(`Achei mais de um: ${servem.slice(0, 5).map((c) => `${basename(c)}, em ${basename(dirname(c))}`).join('; ')}. Diga o nome inteiro, ou o caminho completo.`);
      // A busca não segue atalhos, mas quem decide se o lugar pode é sempre a mesma cerca.
      caminho = (await o.lugares.conferir(servem[0]!, acesso)).caminho;
    }
    const s = await stat(caminho).catch(() => null);
    if (!s) throw new ErroFerramenta('Não achei esse arquivo.');
    if (!s.isFile()) throw new ErroFerramenta('Isso é uma pasta. Para o celular eu mando um arquivo por vez.');
    if (guardaSegredo(caminho)) throw new ErroFerramenta('Esse arquivo parece guardar senha ou chave, então eu não mando.');
    if (!s.size) throw new ErroFerramenta('Esse arquivo está vazio.');
    if (s.size > MAX_ARQUIVO) throw new ErroFerramenta(`Esse arquivo tem ${tamanho(s.size)}, e o Telegram só me deixa mandar até 50 MB.`);
    return { caminho, bytes: s.size };
  };
  return {
    nome: 'mandar_para_o_celular', titulo: 'Mandar para o celular', grupo: 'arquivos', nivel: 'confirmar', nivelMinimo: 'confirmar', sai: true,
    descricao: 'Manda um arquivo deste PC para o celular da pessoa, pelo Telegram, só quando ela pedir. Um arquivo por vez, até 50 MB. Se não souber o caminho, ache o arquivo antes.',
    parametros: esquema({ arquivo: { type: 'string', description: 'Caminho ou nome do arquivo', maxLength: 500 } }, ['arquivo']),
    detalhe: async (a, c) => {
      const { caminho, bytes } = await achar(String(a.arquivo), c);
      return `${caminho}\n${tamanho(bytes)}, pelo Telegram, para ${o.dono()}`;
    },
    // Com "Permitir tudo" ele não perguntaria, mas um site não pode usar isso para tirar um arquivo daqui.
    exigeSempre: (_a, _c, q) => (q.externo ? 'Esta conversa tem conteúdo de fora, então confirme antes de um arquivo sair do PC.' : null),
    executar: async (a, { deposito, sinal }) => {
      const { caminho } = await achar(String(a.arquivo), deposito.ler().config);
      await o.mandar(caminho, sinal);
      return { texto: `Mandei ${basename(caminho)} para o seu celular.` };
    },
  };
}
