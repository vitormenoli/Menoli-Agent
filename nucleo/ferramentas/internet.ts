import { pesquisarAFundo } from '../aFundo';
import { doQueProcura, escreverOpcoes, listasDeLoja, lojaDe, MIN_OPCOES, produtosDe, querComparar } from '../comparar';
import { esquema } from '../esquema';
import { enderecosNoTexto, mesmoEndereco, NOMES_BUSCADORES, type Achado, type Buscador, type Fonte, type Pagina } from '../internet';
import { videoDoYoutube } from '../midia';
import { provedorPorId } from '../provedores/catalogo';
import type { Uso } from '../provedores/tipos';
import { ENDERECO_ESTRANHO, enderecoSeguro } from './pc';
import { ErroFerramenta, type Ferramenta } from './registro';

/** A parte que fala com a internet fica no servidor. A demonstração tem a versão dela. */
export interface Rede {
  ligada(): boolean;
  /** Falso sem IA ou no modo sem censura: aí a pesquisa abre no navegador. */
  comIa(): boolean;
  buscar(termo: string, sinal: AbortSignal): Promise<{ quem: Buscador; achados: Achado[]; /** Por que não foi o buscador escolhido. */ falhou?: string }>;
  /** `max` é quanto do texto trazer, quando não basta o que cabe em uma resposta. */
  ler(url: string, sinal: AbortSignal, max?: number): Promise<Pagina>;
  /** Os links de uma página. Sem isto, fico só com o que a pesquisa trouxe. */
  links?(url: string, sinal: AbortSignal): Promise<Fonte[]>;
  abrirPesquisa(termo: string): Promise<void> | void;
}

const DESLIGADA = 'A internet está desligada para mim. Para ligar, diga "pode usar a internet".';
const TIPOS: Record<string, string> = { word: '.docx', pdf: '.pdf', markdown: '.md' };
/** O que o Windows não aceita em nome de arquivo sai. */
const nomeDoArquivo = (titulo: string): string => titulo.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '') || 'Pesquisa';
const linha = (t: string, max: number) => t.replace(/\s+/g, ' ').trim().slice(0, max);

/** Um modelo pequeno fica pesquisando de novo no lugar de montar a comparação. */
const COMPARE = 'A pessoa quer comparar para comprar. Com duas ou mais páginas de produto abaixo, chame comparar_compra agora: ela lê o preço em cada loja e mostra a tabela, e você não precisa abrir as lojas. O que a pessoa não disse, como o orçamento, pergunte depois da tabela. Só pesquise de novo se abaixo não houver dois produtos.';

/** Dito do jeito que a pessoa pode ouvir: modelo pequeno repete a nota na resposta. */
const SO_WIKIPEDIA = 'Procurei só na Wikipédia, que não tem notícias nem preços. Posso abrir essa pesquisa no seu navegador, é só pedir.';
const SEM_LOJAS = 'A pessoa quer comparar para comprar, e a Wikipédia não tem loja nem preço. Não pesquise de novo e não invente preço. Conte isso a ela em uma ou duas frases, com o que fazer: abrir a pesquisa no navegador dela, ou colar uma chave grátis do Tavily em Configurações, na aba Permissões, para eu pesquisar na internet toda.';
/** Com menos produtos que isto, olho dentro das listas das lojas. */
const POUCOS = 4, LISTAS = 3, DE_CADA = 4, MAX_ACHADOS = 12;

/** Depois de tantas pesquisas para comparar, com produtos na mão, pesquisar mais é dar voltas. */
const PESQUISAS_PARA_COMPARAR = { local: 2, nuvem: 6 };

export function ferramentasDaInternet(rede: Rede): Ferramenta[] {
  let compra: { de: string; vezes: number; achados: Fonte[]; /** As listas de loja em que eu já olhei. */ olhadas: string[] } = { de: '', vezes: 0, achados: [], olhadas: [] };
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
      descricao: 'Pesquisa na internet e devolve de 5 a 8 resultados com título, endereço e resumo. Use para notícias, preços, versões e tudo que muda ou que você não sabe. Não ponha dados pessoais no termo.',
      parametros: esquema({ termo: { type: 'string', description: 'O que pesquisar, em poucas palavras', maxLength: 300 } }, ['termo']),
      executar: async (a, ctx) => {
        const termo = linha(String(a.termo), 300);
        if (!termo) throw new ErroFerramenta('O que você quer que eu pesquise?');
        if (pronta()) {
          if (ctx.origem === 'ia') throw new ErroFerramenta(DESLIGADA);
          await rede.abrirPesquisa(termo);
          return { texto: `Abri a pesquisa de ${termo} no navegador.` };
        }
        const comparando = ctx.origem === 'ia' && querComparar(ctx.pedido);
        if (comparando) {
          const de = `${ctx.conversa}|${ctx.pedido}`, produtos = compra.de === de ? produtosDe(compra.achados) : [];
          if (compra.de !== de) compra = { de, vezes: 0, achados: [], olhadas: [] };
          const local = provedorPorId(ctx.deposito.ler().config.cerebro)?.grupo === 'local';
          const limite = PESQUISAS_PARA_COMPARAR[local ? 'local' : 'nuvem'];
          if (++compra.vezes > limite * 3) throw new ErroFerramenta('Você já pesquisou demais para esta comparação. Responda agora com o que achou, e diga o que faltou.');
          if (compra.vezes > limite && produtos.length >= MIN_OPCOES) throw new ErroFerramenta(`Você já pesquisou o bastante para comparar. Chame comparar_compra agora, com estas opções, e escreva bom: e ruim: no fim de cada linha com o que você leu:\n${escreverOpcoes(produtos)}`);
        }
        const r = await rede.buscar(termo, ctx.sinal);
        const achados = r.achados.filter((x) => enderecoSeguro(x.endereco)).slice(0, 8).map((x) => ({ titulo: linha(x.titulo, 160) || x.endereco, endereco: enderecoSeguro(x.endereco)!.href, resumo: linha(x.resumo, 600) }));
        const nota = r.quem === 'wikipedia' ? `${r.falhou ? `${r.falhou} ` : ''}${SO_WIKIPEDIA}` : '';
        if (comparando && r.quem === 'wikipedia') return { texto: nota, notaDoApp: SEM_LOJAS, resumo: 'Sem lojas nesta pesquisa' };
        if (comparando && rede.links && produtosDe([...compra.achados, ...achados]).length < POUCOS) {
          const listas = listasDeLoja(achados).filter((l) => !compra.olhadas.includes(l)).slice(0, LISTAS);
          compra.olhadas.push(...listas);
          if (listas.length) ctx.contar?.(`Olhando os produtos em ${listas.map(lojaDe).join(', ')}`);
          const cada = await Promise.all(listas.map((l) => rede.links!(l, AbortSignal.any([ctx.sinal, AbortSignal.timeout(25_000)])).catch(() => [])));
          if (ctx.sinal.aborted) throw new ErroFerramenta('Cancelado.');
          const ja = new Set(achados.map((x) => mesmoEndereco(x.endereco)));
          const deles = cada.flatMap((l) => doQueProcura(termo, produtosDe(l.filter((x) => enderecoSeguro(x.endereco)))).slice(0, DE_CADA)).filter((o) => !ja.has(mesmoEndereco(o.url)));
          achados.unshift(...deles.map((o) => ({ titulo: o.nome, endereco: o.url, resumo: `Produto à venda em ${lojaDe(o.url)}` })));
          achados.length = Math.min(achados.length, MAX_ACHADOS);
        }
        if (!achados.length) return { texto: `Não achei nada sobre ${termo}. ${nota}`.trim(), resumo: `Nada sobre ${termo}` };
        conhecer(ctx.conversa, achados.map((x) => x.endereco));
        if (comparando) compra.achados.push(...achados);
        return {
          texto: [`Resultados de ${NOMES_BUSCADORES[r.quem]} para "${termo}". As fontes já aparecem na tela: não leia endereços em voz alta.`, nota, ...achados.map((x, i) => `${i + 1}. ${x.titulo}\n${x.endereco}\n${x.resumo}`)].filter(Boolean).join('\n\n'),
          fala: `Achei ${achados.length} ${achados.length === 1 ? 'resultado' : 'resultados'}. O primeiro é ${achados[0]!.titulo}. Os links estão na tela.`,
          resumo: `${termo}, com ${NOMES_BUSCADORES[r.quem]}`, externo: true,
          ...(comparando ? { notaDoApp: COMPARE } : {}),
          fontes: achados.map(({ titulo, endereco }) => ({ titulo, endereco })),
        };
      },
    },
    {
      nome: 'pesquisar_a_fundo', titulo: 'Pesquisa a fundo', sai: true, grupo: 'pc', nivel: 'livre', soLeitura: true,
      descricao: 'Pesquisa a fundo um assunto: divide em perguntas, lê várias páginas da internet e escreve um relatório com as fontes. Leva de um a cinco minutos. Use quando a pessoa pedir pesquisa a fundo, completa ou detalhada, relatório da internet ou comparação de opções com várias fontes. Para uma pergunta simples, use pesquisar_na_web. O relatório já aparece inteiro na tela.',
      parametros: esquema({
        assunto: { type: 'string', description: 'O que a pessoa quer saber, completo, com o que ela disse que importa. Sem dados pessoais.', maxLength: 600 },
        salvar: { type: 'string', enum: ['word', 'pdf', 'markdown'], description: 'Só se a pessoa pediu para salvar em um arquivo' },
        pasta: { type: 'string', description: 'Onde salvar, se a pessoa disse. Vazio para Documentos.', maxLength: 400 },
      }, ['assunto']),
      executar: async (a, ctx) => {
        if (!rede.ligada()) throw new ErroFerramenta(DESLIGADA);
        const { pensar } = ctx;
        if (!rede.comIa() || !pensar) throw new ErroFerramenta('Para uma pesquisa a fundo eu preciso de uma IA. Escolha uma em Configurações, na aba Cérebro.');
        const assunto = linha(String(a.assunto), 600);
        if (!assunto) throw new ErroFerramenta('Sobre o que é a pesquisa?');
        const uso: Uso = { entrada: 0, saida: 0 };
        const r = await pesquisarAFundo(assunto, {
          buscar: (termo) => rede.buscar(termo, ctx.sinal), ler: (url, max) => rede.ler(url, ctx.sinal, max), seguro: (e) => enderecoSeguro(e)?.href ?? null,
          pensar: async (sistema, texto) => {
            const { passo } = await pensar({ sistema, mensagens: [{ papel: 'usuario', texto }], ferramentas: [], semPensar: true });
            uso.entrada += passo.uso?.entrada ?? 0;
            uso.saida += passo.uso?.saida ?? 0;
            if (passo.uso?.custoUsd) uso.custoUsd = (uso.custoUsd ?? 0) + passo.uso.custoUsd;
            return passo.texto;
          },
          mostrar: (e) => ctx.andar?.(e), contar: (t) => ctx.contar?.(t),
          local: provedorPorId(ctx.deposito.ler().config.cerebro)?.grupo === 'local', hoje: ctx.agora().toLocaleDateString('pt-BR', { dateStyle: 'full' }), sinal: ctx.sinal,
        });
        conhecer(ctx.conversa, r.fontes.map((f) => f.endereco));
        const fim = TIPOS[String(a.salvar ?? '')];
        let salvou = '';
        if (fim) {
          const pasta = String(a.pasta ?? '').trim().replace(/[\\/]+$/, '');
          const s = await ctx.chamar?.('criar_arquivo', { caminho: `${pasta ? `${pasta}/` : ''}${nomeDoArquivo(r.titulo)}${fim}`, conteudo: r.texto });
          salvou = s && !s.erro ? s.texto : `Não salvei o arquivo${s ? `: ${s.texto}` : '.'}`;
        }
        const quantas = `${r.fontes.length} ${r.fontes.length === 1 ? 'fonte' : 'fontes'}`;
        const texto = [r.texto, salvou].filter(Boolean).join('\n\n');
        return {
          texto, uso, externo: true, fontes: r.fontes, resumo: `${r.titulo}, com ${quantas}${salvou ? `. ${salvou}` : ''}`,
          fala: [r.resumo, salvou, `O relatório completo está na tela, com ${quantas}.`].filter(Boolean).join(' '),
          ...(ctx.origem === 'ia' ? { naTela: r.texto, paraIa: `O relatório abaixo já aparece inteiro para a pessoa, junto da sua resposta. Não repita nem resuma tudo: diga a conclusão em uma ou duas frases. Se ela pediu mais alguma coisa, faça agora.${salvou ? ` ${salvou}` : ''}\n\n${r.texto}` } : {}),
        };
      },
    },
    {
      nome: 'ler_pagina', titulo: 'Ler uma página', sai: true, grupo: 'pc', nivel: 'livre', soLeitura: true, pronta,
      descricao: 'Lê o texto de uma página da internet, para você resumir ou responder. Use o endereço que a pessoa deu ou que veio de pesquisar_na_web, sem mudar nada nele.',
      parametros: esquema({ url: { type: 'string', description: 'Endereço completo', maxLength: 2000 } }, ['url']),
      detalhe: (a) => enderecoSeguro(String(a.url))?.href ?? String(a.url),
      // Uma página pode mandar a IA abrir um endereço com dados da pessoa dentro dele.
      exigeSempre: (a, _config, quando) => {
        if (!quando.externo) return null;
        const alvo = mesmoEndereco(String(a.url));
        if (alvo && ((quando.conversa === conversa && conhecidos.has(alvo)) || enderecosNoTexto(quando.pedido).some((e) => mesmoEndereco(e) === alvo))) return null;
        return ENDERECO_ESTRANHO;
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
