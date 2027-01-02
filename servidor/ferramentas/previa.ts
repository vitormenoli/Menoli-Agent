import { stat } from 'node:fs/promises';
import { basename, extname, isAbsolute, join } from 'node:path';
import { esquema } from '../../nucleo/esquema';
import { ErroFerramenta, type Ferramenta } from '../../nucleo/ferramentas/registro';
import { daParaVer, enderecoLocal, type Previa } from '../../nucleo/previa';
import type { DoServidor } from '../../nucleo/protocolo';
import type { Acesso, Lugares } from '../lugares';
import type { Previas } from '../previa';

/** Acha uma página pelo caminho, pela pasta de trabalho ou pelo que ele já criou. */
export function acharPaginas({ lugares, criados }: { lugares: Lugares; criados: (busca: string) => string[] }) {
  const aqui = async (c: string, acesso: Acesso): Promise<string | null> => {
    const { caminho, existe } = await lugares.conferir(c, acesso);
    if (!existe) return null;
    if (!(await stat(caminho)).isDirectory()) return caminho;
    return aqui(join(caminho, 'index.html'), acesso);
  };
  return async (pedido: string, acesso: Acesso, pasta: string | undefined): Promise<string> => {
    const dela = pasta && !isAbsolute(pedido) ? await aqui(join(pasta, pedido || 'index.html'), acesso).catch(() => null) : null;
    if (dela) return dela;
    if (/[\\/]/.test(pedido)) { const c = await aqui(pedido, acesso); if (c) return c; }
    // Quem disse o nome do arquivo quer aquele, e não outro parecido que eu criei.
    const nome = extname(pedido) && !/[\\/]/.test(pedido) ? pedido.toLowerCase() : '';
    for (const c of criados(pedido)) {
      if (!daParaVer(c) || (nome && basename(c).toLowerCase() !== nome)) continue;
      const vale = await aqui(c, acesso).catch(() => null);
      if (vale) return vale;
    }
    const solto = pedido && extname(pedido) ? await aqui(pedido, acesso).catch(() => null) : null;
    if (solto) return solto;
    throw new ErroFerramenta(pedido ? `Não achei a página "${pedido.slice(0, 80)}". Diga o caminho dela.` : 'Ainda não criei nenhuma página que continue no lugar. Diga qual arquivo HTML você quer ver.');
  };
}

export function ferramentasDePrevia(p: { previas: Previas; lugares: Lugares; criados: (busca: string) => string[]; emitir: (m: DoServidor) => void; /** As portas do próprio Menoli. */ minhas: () => number[]; nuvem?: boolean }): Ferramenta[] {
  const { previas } = p, achar = acharPaginas(p);
  return [
    {
      nome: 'mostrar_previa', titulo: 'Ver a página aqui', grupo: 'arquivos', nivel: 'livre', soLeitura: true,
      descricao: 'Mostra uma página HTML ou um SVG dentro da janela do Menoli, ao lado da conversa, e atualiza sozinha quando o arquivo muda. Também mostra um servidor local que já está rodando, como http://localhost:5173. Use para "mostra aqui", "deixa eu ver a página" e depois de rodar um projeto web. Para abrir no navegador, use abrir_arquivo.',
      parametros: esquema({ pagina: { type: 'string', description: 'O caminho ou o nome do arquivo, ou o endereço local. Vazio mostra a última página que você criou', maxLength: 1000 } }),
      // Um servidor local pode fazer algo só por alguém abrir um endereço dele. A primeira página, não.
      exige: ({ pagina = '' }, _config, quando) => {
        const local = enderecoLocal(String(pagina));
        return local && quando?.ia && !/^http:\/\/[^/]+\/$/.test(local) && !quando.pedido.includes(String(pagina).trim()) ? 'Você não disse este endereço. Confira antes de abrir.' : null;
      },
      executar: async ({ pagina = '' }, { deposito, pasta, deLonge, origem }) => {
        if (deLonge) throw new ErroFerramenta('A prévia aparece na janela do Menoli, no PC. Daqui você não ia ver.');
        const pedido = String(pagina).trim().replace(/^["']|["']$/g, '');
        const local = enderecoLocal(pedido);
        let previa: Previa;
        if (local) {
          if (p.nuvem) throw new ErroFerramenta('Esse endereço só existe dentro do servidor, então a página da pessoa não chega nele. Daqui eu mostro arquivos HTML e SVG.');
          if (p.minhas().includes(Number(new URL(local).port || 80))) throw new ErroFerramenta('Esse endereço é do próprio Menoli.');
          const responde = await fetch(local, { signal: AbortSignal.timeout(4000), redirect: 'manual' }).then(() => true, () => false);
          if (!responde) throw new ErroFerramenta(`Nada respondeu em ${local}. O servidor do projeto precisa estar rodando.`);
          previa = previas.endereco(local);
        } else {
          if (/^[a-z]+:\/\//i.test(pedido)) throw new ErroFerramenta('A prévia só mostra arquivos e servidores deste PC. Um site da internet eu abro no navegador.');
          // "visitas.pdf, 9" vinha de uma IA que queria ler, e "não achei" fazia ela tentar de novo.
          if (origem === 'ia' && /\.(?:pdf|docx?|xlsx?|pptx?|txt|csv)(?![\\/.\w])/i.test(pedido)) throw new ErroFerramenta('Só mostro páginas HTML e SVG. Para saber o que está em um PDF, documento ou texto, use ler_arquivo.');
          const caminho = await achar(pedido, deposito.ler().config, pasta);
          if (!daParaVer(caminho)) throw new ErroFerramenta(`Só mostro páginas HTML e SVG. ${basename(caminho)} eu posso abrir no programa dele.`);
          previa = await previas.abrir(caminho);
        }
        p.emitir({ tipo: 'previa', id: '', previa, abrir: true });
        return { texto: `Aqui está ${previa.nome}.`, paraIa: `A pessoa está vendo ${previa.nome} na janela. Se a página der erro, o app mostra para ela, e ela pode te mandar.`, resumo: previa.nome };
      },
    },
    {
      nome: 'fechar_previa', titulo: 'Fechar a prévia', grupo: 'arquivos', nivel: 'livre', soLeitura: true, descricao: 'Fecha a página que está aparecendo ao lado da conversa.', parametros: esquema(),
      executar: () => { p.emitir({ tipo: 'previa_fim' }); return { texto: 'Fechei a prévia.' }; },
    },
  ];
}
