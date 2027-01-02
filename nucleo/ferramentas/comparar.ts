import { conferirOpcao, contarComparacao, lerEscolha, lerOpcoes, lojaDe, MAX_OPCOES, MIN_OPCOES, nomeNaPagina, repetidas, soOQueLeu, type Comparacao, type OpcaoComparada } from '../comparar';
import { esquema } from '../esquema';
import { enderecosNoTexto, mesmoEndereco } from '../internet';
import type { Leitura } from '../paginasVigiadas';
import { ENDERECO_ESTRANHO, enderecoSeguro } from './pc';
import { ErroFerramenta, type Ferramenta } from './registro';

const JUNTAS = 4, ESPERA_MS = 15_000;
export interface PartesDaComparacao { ligada(): boolean; /** Só lê, sem nada da pessoa junto. */ ler(url: string, sinal: AbortSignal): Promise<Leitura>; agora?: () => Date }

/** A IA pesquisa e escreve os pontos de cada opção. O preço quem lê é o aplicativo, na página de cada loja. */
export function ferramentaDeComparar(p: PartesDaComparacao): Ferramenta {
  return {
    nome: 'comparar_compra', titulo: 'Comparar antes de comprar', sai: true, grupo: 'pc', nivel: 'livre', soLeitura: true, pronta: () => p.ligada(),
    descricao: 'Compara produtos ou planos lado a lado e confere o preço em cada loja. Pesquise as opções antes. Não compra.',
    parametros: esquema({
      titulo: { type: 'string', description: 'O que a pessoa quer comprar, como "Fone sem fio até R$ 300"', maxLength: 90 },
      opcoes: { type: 'string', description: `De ${MIN_OPCOES} a ${MAX_OPCOES}, uma por linha: Nome | endereço da página do produto na loja | preço: 199 | bom: ponto; ponto | ruim: ponto. Cada uma com a sua página, e não a de uma matéria ou busca. Pontos curtos, só o que você leu`, maxLength: 12_000 },
      escolha: { type: 'string', description: 'O nome da que você recomenda', maxLength: 300 },
    }, ['titulo', 'opcoes']),
    detalhe: (a) => lerOpcoes(String(a.opcoes)).map((o) => `${o.nome && `${o.nome}\n`}${enderecoSeguro(o.url)?.href ?? o.url}`).join('\n\n'),
    // Um endereço pode levar dados da pessoa embora: o que não veio da pesquisa nem dela, ela confere.
    exigeSempre: (a, _config, quando) => {
      if (!quando.externo) return null;
      const dela = new Set(enderecosNoTexto(quando.pedido).map(mesmoEndereco));
      return lerOpcoes(String(a.opcoes)).every((o) => { const e = mesmoEndereco(o.url); return e !== null && (quando.vistos.has(e) || dela.has(e)); }) ? null : ENDERECO_ESTRANHO;
    },
    executar: async (a, ctx) => {
      const pedidas = lerOpcoes(String(a.opcoes)).flatMap((o) => { const u = enderecoSeguro(o.url); return u ? [{ ...o, url: u.href }] : []; });
      if (pedidas.length < MIN_OPCOES) throw new ErroFerramenta(`Preciso de pelo menos ${MIN_OPCOES} opções, uma por linha: Nome | endereço da página na loja | bom: ... | ruim: ...`);
      const iguais = repetidas(pedidas), todas: OpcaoComparada[] = [];
      let feitas = 0, proxima = 0;
      const lojas = [...new Set(pedidas.map((o) => lojaDe(o.url)))].length;
      ctx.contar?.(`Conferindo o preço em ${lojas} ${lojas === 1 ? 'loja' : 'lojas'}`);
      const trabalhar = async (): Promise<void> => {
        for (let i = proxima++; i < pedidas.length; i = proxima++) {
          const o = pedidas[i]!;
          const l = iguais[i] || ctx.sinal.aborted ? null : await p.ler(o.url, AbortSignal.any([ctx.sinal, AbortSignal.timeout(ESPERA_MS)])).catch(() => null);
          todas[i] = conferirOpcao(o.nome || !l ? o : { ...o, nome: nomeNaPagina(l.titulo) }, l, iguais[i]!);
          ctx.contar?.(`Conferindo os preços: ${++feitas} de ${pedidas.length}`);
        }
      };
      await Promise.all(Array.from({ length: Math.min(JUNTAS, pedidas.length) }, trabalhar));
      if (ctx.sinal.aborted) throw new ErroFerramenta('Cancelado.');
      const { opcoes, fora } = ctx.leu ? soOQueLeu(todas.filter((o) => o.nome), ctx.leu()) : { opcoes: todas.filter((o) => o.nome), fora: 0 };
      if (fora && opcoes.length < MIN_OPCOES) throw new ErroFerramenta('Esses endereços não apareceram em nada do que você leu, e as páginas não abriram. Use só páginas de produto que a pesquisa trouxe, com o endereço como veio. Se ela não trouxe, diga isso para a pessoa, sem inventar produto nem preço.');
      if (opcoes.length < MIN_OPCOES) throw new ErroFerramenta('Faltou o nome de cada produto. Mande de novo, uma por linha: Nome do produto | endereço da página na loja | bom: ... | ruim: ...');
      const escolha = lerEscolha(String(a.escolha ?? ''), opcoes);
      const comparacao: Comparacao = { titulo: String(a.titulo).replace(/\s+/g, ' ').trim().slice(0, 90), quando: (p.agora?.() ?? new Date()).toISOString(), opcoes, ...(escolha ? { escolha } : {}) };
      return { ...contarComparacao(comparacao, ctx.deLonge, fora), resumo: comparacao.titulo, externo: true, comparacao };
    },
  };
}
