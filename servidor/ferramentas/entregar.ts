import { stat } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';
import { esquema } from '../../nucleo/esquema';
import { ErroFerramenta, type Ferramenta } from '../../nucleo/ferramentas/registro';
import type { Lugares } from '../lugares';
import { guardaSegredo } from '../segredo';

/** Só na nuvem: o que ele cria com as próprias ferramentas já ganha o botão sozinho, e o resto vem por aqui. */
export const ferramentaDeEntregar = (p: { lugares: Lugares; criados: (busca: string) => string[] }): Ferramenta => ({
  nome: 'entregar_arquivo', titulo: 'Deixar para baixar', grupo: 'arquivos', nivel: 'livre', soLeitura: true,
  descricao: 'Põe na conversa um botão para a pessoa baixar um arquivo ou uma pasta inteira (em zip) deste servidor. Use para "me manda o arquivo", "quero baixar o projeto", e quando um comando gerar um arquivo que ela pediu. O que você cria com criar_arquivo já ganha o botão sozinho.',
  parametros: esquema({ caminho: { type: 'string', description: 'O caminho ou o nome do arquivo ou da pasta. Vazio é o último que você criou', maxLength: 1000 } }),
  frases: ['me manda o arquivo', 'quero baixar o arquivo', 'deixa eu baixar o arquivo'],
  executar: async ({ caminho = '' }, { deposito, pasta }) => {
    const pedido = String(caminho).trim().replace(/^["']|["']$/g, ''), acesso = deposito.ler().config;
    const aqui = async (c: string): Promise<string | null> => { const r = await p.lugares.conferir(c, acesso); return r.existe ? r.caminho : null; };
    let achado = pasta && pedido && !isAbsolute(pedido) ? await aqui(join(pasta, pedido)).catch(() => null) : null;
    if (!achado && /[\\/]/.test(pedido)) achado = await aqui(pedido);
    if (!achado) for (const c of p.criados(pedido)) { achado = await aqui(c).catch(() => null); if (achado) break; }
    if (!achado && pedido) achado = await p.lugares.pastaPeloNome(pedido, acesso) ?? await aqui(pedido).catch(() => null);
    if (!achado) throw new ErroFerramenta(pedido ? `Não achei "${pedido.slice(0, 80)}" aqui. Diga o caminho.` : 'Ainda não criei nenhum arquivo que continue no lugar. Diga qual você quer.');
    if (guardaSegredo(achado)) throw new ErroFerramenta('Esse arquivo parece guardar senha ou chave, então eu não entrego por aqui.');
    const ehPasta = (await stat(achado)).isDirectory(), nome = basename(achado);
    return {
      texto: ehPasta ? `A pasta ${nome} está pronta para baixar, em um zip.` : `${nome} está pronto para baixar.`, resumo: nome,
      paraIa: `O botão de baixar ${nome} já apareceu na conversa.${ehPasta ? ' O zip vai sem node_modules, sem .git e sem arquivos de senha. Diga isso se fizer falta.' : ''} Não invente um link.`,
      entregas: [{ caminho: achado, nome, ...(ehPasta ? { pasta: true as const } : {}) }],
    };
  },
});
