import { esquema, type Args } from '../esquema';
import type { Ferramenta, Quando, Resultado } from '../ferramentas/registro';
import { limparInvisiveis } from '../habilidades';
import { normalizar } from '../texto';
import type { AcaoDoConector } from './cliente';
import type { Conector } from './ligacao';

const MAX_DETALHE = 3000;

/** "create_payment", "sendInvoice" e "Fazer Pix" viram palavras soltas. */
const palavras = (a: Pick<AcaoDoConector, 'nome' | 'titulo'>): string => normalizar(`${a.nome} ${a.titulo}`.replace(/([a-z0-9])([A-Z])/g, '$1 $2')).replace(/[^a-z0-9]+/g, ' ');
const DINHEIRO = /\b(?:pay|payments?|payouts?|purchas\w*|buy|checkout|charges?|refunds?|transfers?|withdraw\w*|deposits?|subscrib\w*|invoices?|orders?|trades?|swap|billing|pagar|pagamentos?|compr\w+|cobr\w+|estorn\w+|reembols\w+|transferencias?|transferir|pix|boletos?|assinar|assinaturas?|fatur\w+)\b/;
const APAGA = /\b(?:delet\w*|remov\w*|destroy\w*|drop|purge\w*|wipe\w*|erase\w*|truncate|uninstall|apag\w+|exclu\w+|remover)\b/;

/** Pelo nome dá para saber que pode custar dinheiro. O que só consulta não custa. */
export const mexeComDinheiro = (a: Pick<AcaoDoConector, 'nome' | 'titulo' | 'soLe'>): boolean => !a.soLe && DINHEIRO.test(palavras(a));
export const apagaAlgo = (a: Pick<AcaoDoConector, 'nome' | 'titulo' | 'soLe'>): boolean => !a.soLe && APAGA.test(palavras(a));

/** Tudo que vai para o conector, do jeito que uma pessoa lê. */
export function mostrarArgs(dados: Record<string, unknown>): string {
  const linhas = Object.entries(dados).map(([n, v]) => `${n}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
  const tudo = limparInvisiveis(linhas.join('\n'));
  return tudo.length <= MAX_DETALHE ? tudo : `${tudo.slice(0, MAX_DETALHE)}…\n(e mais ${tudo.length - MAX_DETALHE} letras)`;
}
export const lerDados = (a: Args): Record<string, unknown> => JSON.parse(String(a.dados ?? '{}')) as Record<string, unknown>;

/**
 * Uma ação de um conector, com as mesmas travas das outras ferramentas.
 * O nome, a descrição e o que ela diz de si vieram de fora: nada disso solta uma permissão sozinho.
 */
export function montarFerramenta(c: Readonly<Conector>, a: AcaoDoConector, nome: string, d: {
  usar(args: Record<string, unknown>, sinal: AbortSignal): Promise<Resultado>;
  /** Em que conversa a pessoa já deixou cada conector agir depois de ler algo de fora. */
  deixou: Map<string, number>;
}): Ferramenta {
  const livre = c.consultas && a.soLe;
  const dinheiro = mexeComDinheiro(a) ? 'Pelo nome, esta ação pode mexer com dinheiro.' : null;
  const apaga = apagaAlgo(a) ? 'Pelo nome, esta ação apaga algo, e pode não ter volta.' : null;
  const deFora = (q: Quando): string | null => (q.externo && !a.soLe && d.deixou.get(c.id) !== q.conversa
    ? `Esta conversa tem conteúdo de fora, e isto manda algo para o conector ${c.nome}. Foi você que pediu? Depois do sim, ele não pergunta mais nesta conversa.` : null);
  return {
    nome, titulo: `${c.nome}: ${a.titulo}`.slice(0, 90), descricao: `[${c.nome}] ${a.descricao || a.titulo}`,
    parametros: esquema({ dados: { type: 'string', description: 'JSON' } }), deFora: a.esquema,
    grupo: 'conectores', conector: { id: c.id, nome: c.nome, ...(a.soLe ? { le: true as const } : {}), ...(apaga ? { apaga: true as const } : {}), ...(dinheiro ? { paga: true as const } : {}) }, nivel: livre ? 'livre' : 'confirmar', ...(livre ? { soLeitura: true } : {}), sai: true,
    detalhe: (args) => {
      const texto = mostrarArgs(lerDados(args));
      return `Conector: ${c.nome} (${c.resumo})\nAção: ${a.nome}${a.apaga ? '\nEle avisa que esta ação pode mudar ou apagar algo que já existe.' : ''}${texto ? `\n\n${texto}` : ''}`;
    },
    exigeSempre: (_a, _c, q) => dinheiro ?? apaga ?? deFora(q),
    freio: () => dinheiro,
    executar: async (args, ctx) => {
      if (ctx.externo) d.deixou.set(c.id, ctx.conversa);
      return d.usar(lerDados(args), ctx.sinal);
    },
  };
}
