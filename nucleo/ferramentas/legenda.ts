import { esquema } from '../esquema';
import { falouDeInterprete, lerLingua, semEssaLingua, type Interprete } from '../interprete';
import { falouDeLegenda, type Legenda } from '../legenda';
import { ErroFerramenta, type Ferramenta } from './registro';

export interface FontesDaLegenda {
  legenda: Legenda;
  /** Por que não dá para ligar agora. Vazio quando dá. */
  semPoder(): string;
  /** Falso quando já estava desligada. */
  parar(): boolean;
  interprete: Interprete;
  semInterprete(): string;
  pararInterprete(): boolean;
}

export function ferramentasDeLegenda(f: FontesDaLegenda): Ferramenta[] {
  return [{
    nome: 'legenda', titulo: 'Legenda e intérprete', grupo: 'tela', nivel: 'livre', semExterno: true,
    descricao: 'Mostra o cartão para escrever na tela, na hora, o que é falado no som do PC (vídeo, live, aula) ou no microfone, com tradução para o português se a pessoa quiser. Só a pessoa começa, com um clique. Nada é gravado e você não recebe o texto. Não cria arquivo de legenda. O intérprete traduz em voz alta a conversa de duas pessoas, cada uma na sua língua.',
    parametros: esquema({
      fazer: { type: 'string', description: 'O que fazer', enum: ['ligar', 'intérprete', 'desligar'] },
      traduzir: { type: 'boolean', description: 'Traduzir para o português' },
      ouvir: { type: 'string', description: 'Só se a pessoa disser o que ouvir', enum: ['som do PC', 'microfone'] },
      lingua: { type: 'string', description: 'A língua da outra pessoa, no intérprete' },
    }, ['fazer']),
    executar: (a, ctx) => {
      if (ctx.origem === 'ia' && !falouDeLegenda(ctx.pedido) && !falouDeInterprete(ctx.pedido)) throw new ErroFerramenta('A pessoa não falou de legenda nem de intérprete.');
      if (a.fazer === 'desligar') return { texto: f.pararInterprete() ? 'Intérprete encerrado.' : f.parar() ? 'Legenda desligada.' : 'A legenda e o intérprete já estão desligados.' };
      if (a.fazer === 'intérprete') {
        const nao = f.semInterprete();
        if (nao) throw new ErroFerramenta(nao);
        const dita = typeof a.lingua === 'string' && a.lingua.trim() ? lerLingua(a.lingua) : null;
        if (dita && 'fora' in dita) throw new ErroFerramenta(semEssaLingua());
        f.interprete.pedir(dita?.lingua ?? ctx.deposito.ler().config.legenda.outra);
        return { texto: 'Confira na tela a língua da outra pessoa e clique em Começar.', resumo: 'Cartão do intérprete aberto' };
      }
      const nao = f.semPoder();
      if (nao) throw new ErroFerramenta(nao);
      const c = ctx.deposito.ler().config.legenda;
      f.legenda.pedir({ fonte: a.ouvir === 'microfone' ? 'mic' : a.ouvir === 'som do PC' ? 'pc' : c.fonte, traduzir: a.traduzir === true || (a.traduzir === undefined && c.traduzir) });
      return { texto: 'Confira na tela o que eu vou ouvir e clique em Começar.', resumo: 'Cartão aberto' };
    },
  }];
}
