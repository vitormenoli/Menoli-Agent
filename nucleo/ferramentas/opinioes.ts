import { esquema } from '../esquema';
import { falouDeOpiniao } from '../opinioes';
import { ErroFerramenta, type Ferramenta } from './registro';

/** O trabalho é do assistente, que tem a conversa e as IAs. Aqui ficam só a entrada e a regra de quem pode chamar. */
export const ferramentaDeOpiniao: Ferramenta = {
  nome: 'segunda_opiniao', titulo: 'Pedir uma segunda opinião', grupo: 'agentes', nivel: 'livre', soLeitura: true, sai: true,
  descricao: 'Faz a mesma pergunta para outra IA que a pessoa configurou e compara as duas respostas. Só quando a pessoa pedir segunda opinião, pedir para perguntar a outra IA ou pedir para comparar IAs. Sem pergunta, repete a última da conversa. Gasta do plano da pessoa nas duas IAs.',
  parametros: esquema({
    pergunta: { type: 'string', description: 'A pergunta completa, que faça sentido sozinha. Vazio para usar a última pergunta da conversa.', maxLength: 8000 },
    cerebro: { type: 'string', description: 'Nome da outra IA, como "gemini". Duas, como "claude e gemini", para comparar essas duas. Vazio para usar a escolhida nas configurações.', maxLength: 60 },
  }),
  executar(args, ctx) {
    if (!ctx.opinar) throw new ErroFerramenta('Aqui não dá para pedir uma segunda opinião.');
    if (ctx.origem === 'ia' && !falouDeOpiniao(ctx.pedido)) throw new ErroFerramenta('A pessoa não pediu uma segunda opinião. Se achar útil, ofereça e espere a resposta.');
    const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
    const [pergunta, cerebro] = [texto(args.pergunta), texto(args.cerebro)];
    return ctx.opinar({ ...(pergunta ? { pergunta } : {}), ...(cerebro ? { cerebro } : {}) });
  },
};
