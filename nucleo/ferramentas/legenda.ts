import { esquema } from '../esquema';
import { falouDeLegenda, type Legenda } from '../legenda';
import { ErroFerramenta, type Ferramenta } from './registro';

export interface FontesDaLegenda {
  legenda: Legenda;
  /** Por que não dá para ligar agora. Vazio quando dá. */
  semPoder(): string;
  /** Falso quando já estava desligada. */
  parar(): boolean;
}

export function ferramentasDeLegenda(f: FontesDaLegenda): Ferramenta[] {
  return [{
    nome: 'legenda', titulo: 'Legenda ao vivo', grupo: 'tela', nivel: 'livre', semExterno: true,
    descricao: 'Mostra o cartão para escrever na tela, na hora, o que é falado no som do PC (vídeo, live, aula) ou no microfone, com tradução para o português se a pessoa quiser. Só a pessoa começa, com um clique. Nada é gravado e você não recebe o texto. Não cria arquivo de legenda.',
    parametros: esquema({
      fazer: { type: 'string', description: 'O que fazer', enum: ['ligar', 'desligar'] },
      traduzir: { type: 'boolean', description: 'Traduzir para o português' },
      ouvir: { type: 'string', description: 'Só se a pessoa disser o que ouvir', enum: ['som do PC', 'microfone'] },
    }, ['fazer']),
    executar: (a, ctx) => {
      if (ctx.origem === 'ia' && !falouDeLegenda(ctx.pedido)) throw new ErroFerramenta('A pessoa não falou de legenda.');
      if (a.fazer === 'desligar') return { texto: f.parar() ? 'Legenda desligada.' : 'A legenda já está desligada.' };
      const nao = f.semPoder();
      if (nao) throw new ErroFerramenta(nao);
      const c = ctx.deposito.ler().config.legenda;
      f.legenda.pedir({ fonte: a.ouvir === 'microfone' ? 'mic' : a.ouvir === 'som do PC' ? 'pc' : c.fonte, traduzir: a.traduzir === true || (a.traduzir === undefined && c.traduzir) });
      return { texto: 'Confira na tela o que eu vou ouvir e clique em Começar.', resumo: 'Cartão aberto' };
    },
  }];
}
