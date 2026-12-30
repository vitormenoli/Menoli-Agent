import { esquema } from '../esquema';
import { enderecosNoTexto, mesmoEndereco, NOMES_BUSCADORES, type Achado, type Buscador, type Pagina } from '../internet';
import { videoDoYoutube } from '../midia';
import { enderecoSeguro } from './pc';
import { ErroFerramenta, type Ferramenta } from './registro';

/** A parte que fala com a internet fica no servidor. A demonstração tem a versão dela. */
export interface Rede {
  ligada(): boolean;
  /** Falso sem IA ou no modo sem censura: aí a pesquisa abre no navegador. */
  comIa(): boolean;
  buscar(termo: string, sinal: AbortSignal): Promise<{ quem: Buscador; achados: Achado[]; /** Por que não foi o buscador escolhido. */ falhou?: string }>;
  ler(url: string, sinal: AbortSignal): Promise<Pagina>;
  abrirPesquisa(termo: string): Promise<void> | void;
}

const DESLIGADA = 'A internet está desligada para mim. Para ligar, diga "pode usar a internet".';
const linha = (t: string, max: number) => t.replace(/\s+/g, ' ').trim().slice(0, max);

export function ferramentasDaInternet(rede: Rede): Ferramenta[] {
  /** Endereços que a IA pode abrir sozinha nesta conversa: vieram da pesquisa ou já foram abertos. */
  let conversa = -1;
  let conhecidos = new Set<string>();
  const conhecer = (qual: number, enderecos: string[]) => {
    if (qual !== conversa) { conversa = qual; conhecidos = new Set(); }
    for (const e of enderecos) { const m = mesmoEndereco(e); if (m) conhecidos.add(m); }
  };
  const pronta = () => !(rede.ligada() && rede.comIa());

  return [
    {
      nome: 'pesquisar_na_web', titulo: 'Pesquisar na web', sai: true, grupo: 'pc', nivel: 'livre', soLeitura: true, pronta,
      descricao: 'Pesquisa na internet e devolve de 5 a 8 resultados com título, endereço e resumo, para você responder. Use para notícias, preços, versões e tudo que muda ou que você não sabe. Não ponha dados pessoais no termo.',
      parametros: esquema({ termo: { type: 'string', description: 'O que pesquisar, em poucas palavras', maxLength: 300 } }, ['termo']),
      executar: async (a, ctx) => {
        const termo = linha(String(a.termo), 300);
        if (!termo) throw new ErroFerramenta('O que você quer que eu pesquise?');
        if (pronta()) {
          if (ctx.origem === 'ia') throw new ErroFerramenta(DESLIGADA);
          await rede.abrirPesquisa(termo);
          return { texto: `Abri a pesquisa de ${termo} no navegador.` };
        }
        const r = await rede.buscar(termo, ctx.sinal);
        const achados = r.achados.filter((x) => enderecoSeguro(x.endereco)).slice(0, 8).map((x) => ({ titulo: linha(x.titulo, 160) || x.endereco, endereco: enderecoSeguro(x.endereco)!.href, resumo: linha(x.resumo, 600) }));
        const nota = r.quem === 'wikipedia' ? `${r.falhou ? `${r.falhou} ` : ''}Procurei só na Wikipédia. Diga isso à pessoa e ofereça abrir a pesquisa no navegador, com a ferramenta pesquisar.` : '';
        if (!achados.length) return { texto: `Não achei nada sobre ${termo}. ${nota}`.trim(), resumo: `Nada sobre ${termo}` };
        conhecer(ctx.conversa, achados.map((x) => x.endereco));
        return {
          texto: [`Resultados de ${NOMES_BUSCADORES[r.quem]} para "${termo}". As fontes já aparecem na tela: não leia endereços em voz alta.`, nota, ...achados.map((x, i) => `${i + 1}. ${x.titulo}\n${x.endereco}\n${x.resumo}`)].filter(Boolean).join('\n\n'),
          fala: `Achei ${achados.length} ${achados.length === 1 ? 'resultado' : 'resultados'}. O primeiro é ${achados[0]!.titulo}. Os links estão na tela.`,
          resumo: `${termo}, com ${NOMES_BUSCADORES[r.quem]}`, externo: true,
          fontes: achados.map(({ titulo, endereco }) => ({ titulo, endereco })),
        };
      },
    },
    {
      nome: 'ler_pagina', titulo: 'Ler uma página', sai: true, grupo: 'pc', nivel: 'livre', soLeitura: true, pronta,
      descricao: 'Lê o texto de uma página da internet, para você resumir ou responder. Use o endereço que a pessoa deu ou que veio de pesquisar_na_web, sem mudar nada nele.',
      parametros: esquema({ url: { type: 'string', description: 'Endereço completo', maxLength: 2000 } }, ['url']),
      detalhe: (a) => enderecoSeguro(String(a.url))?.href ?? String(a.url),
      // Uma página pode mandar a IA abrir um endereço com dados da pessoa dentro dele.
      exige: (a, _config, quando) => {
        if (!quando?.externo) return null;
        const alvo = mesmoEndereco(String(a.url));
        if (alvo && ((quando.conversa === conversa && conhecidos.has(alvo)) || enderecosNoTexto(quando.pedido).some((e) => mesmoEndereco(e) === alvo))) return null;
        return 'Este endereço não veio da pesquisa nem de você. Confira ele inteiro: um endereço pode levar dados seus embora.';
      },
      executar: async (a, ctx) => {
        if (!rede.ligada()) throw new ErroFerramenta(DESLIGADA);
        const u = enderecoSeguro(String(a.url));
        if (!u) throw new ErroFerramenta('Esse endereço não parece válido.');
        if (videoDoYoutube(u.href)) throw new ErroFerramenta('Isso é um vídeo do YouTube, não uma página: use assistir_youtube.');
        if (!rede.comIa()) throw new ErroFerramenta('Para eu ler e resumir uma página, escolha uma IA nas configurações.');
        const p = await rede.ler(u.href, ctx.sinal);
        conhecer(ctx.conversa, [u.href, p.endereco]);
        const titulo = linha(p.titulo, 160) || u.hostname;
        return {
          texto: `Página: ${titulo}\n${p.endereco}\n\n${p.texto}${p.cortado ? '\n\n(A página é maior: este é só o começo.)' : ''}`,
          fala: `Li a página ${titulo}.`, resumo: `Página de ${new URL(p.endereco).hostname}`, externo: true, fontes: [{ titulo, endereco: p.endereco }],
        };
      },
    },
  ];
}
