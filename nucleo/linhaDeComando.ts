import type { TrabalhoDeAgente } from './agentes';
import type { DoServidor } from './protocolo';

/** O que o comando `menoli` manda para o app aberto. */
export type DoTerminal =
  | { tipo: 'entrar'; token: string; pasta: string; /** Volta para a última conversa desta pasta. */ continuar?: true }
  | { tipo: 'falar'; id: string; texto: string; anexos?: string[] }
  | { tipo: 'confirmar'; id: string; aceita: boolean; sempre?: true }
  | { tipo: 'nova'; temporaria?: true }
  /** A pasta em que o terminal está vira um projeto. */
  | { tipo: 'projeto' }
  | { tipo: 'agentes' };

export interface AgenteNoTerminal { nome: string; faz: string; estado: TrabalhoDeAgente['estado'] | ''; andamento: string; pedido: string }
export type ParaTerminal = DoServidor | { tipo: 'pronto'; nome: string; ia: string; projeto?: string; /** A pasta tem instruções que ninguém mandou seguir ainda. */ guia?: string; /** Nulo quando não tinha conversa para continuar. */ continua?: { titulo: string; ultima: string } | null } | { tipo: 'projeto'; texto: string } | { tipo: 'recusado'; porque: string } | { tipo: 'agentes'; agentes: AgenteNoTerminal[] };

export type Uso = { fazer: 'conversa'; continuar?: true } | { fazer: 'pedido'; texto: string; entrada: boolean; continuar?: true } | { fazer: 'agentes' | 'ajuda' | 'versao' } | { fazer: 'erro'; porque: string };

export const AJUDA = `Uso:
  menoli                     abre uma conversa neste terminal
  menoli "faz tal coisa"     faz uma vez e sai (0: deu certo, 1: não deu)
  menoli "explica isto" -    lê também o que vier por |, como em: git diff | menoli "explica" -
  menoli -c                  continua a última conversa desta pasta
  menoli -c "e agora isto"   faz mais um pedido na última conversa e sai
  menoli agentes             mostra os seus agentes e o que cada um está fazendo
  menoli --ajuda             mostra esta ajuda
  menoli --versao            mostra a versão

A pasta em que você está vira a pasta de trabalho do pedido.
O aplicativo Menoli precisa estar aberto. Na conversa: /nova, /temporaria, /planejar, /pensar, /iniciar, /revisar, /pesquisar, /desfazer, /projeto, /agentes, /ajuda e /sair.
/planejar e o pedido mostram o plano sem mexer em nada. /pensar e o pedido fazem a IA pensar com calma antes de responder.
/iniciar olha o projeto e escreve o AGENTS.md dele. /revisar procura erros no que mudou, sem mexer: aceita "/revisar o último commit" e "/revisar a branch".
/pesquisar e um assunto leem várias páginas e escrevem um relatório com as fontes.
/temporaria começa uma conversa que não entra no histórico nem usa a memória.
/desfazer volta tudo que o último pedido mudou.
/projeto faz desta pasta um projeto: as conversas dela ficam juntas, e eu sigo o AGENTS.md ou o CLAUDE.md dela.`;

export function lerArgumentos(args: readonly string[]): Uso {
  const a = args.map((x) => x.trim()).filter(Boolean);
  if (!a.length) return { fazer: 'conversa' };
  if (a.length === 1) {
    if (/^(?:--?ajuda|--?help|-h|-\?|\/\?|ajuda|help)$/i.test(a[0]!)) return { fazer: 'ajuda' };
    if (/^(?:--?vers[aã]o|--?version|-v)$/i.test(a[0]!)) return { fazer: 'versao' };
    if (/^agentes$/i.test(a[0]!)) return { fazer: 'agentes' };
  }
  if (/^(?:-c|--?continuar|--?continue)$/i.test(a[0]!)) {
    const resto = lerArgumentos(a.slice(1));
    return resto.fazer === 'conversa' || resto.fazer === 'pedido' ? { ...resto, continuar: true } : resto.fazer === 'erro' ? resto : { fazer: 'erro', porque: 'Depois de -c vem só o pedido. Use menoli --ajuda.' };
  }
  if (/^--?[a-zà-ú]/i.test(a[0]!)) return { fazer: 'erro', porque: `Não conheço a opção ${a[0]}. Use menoli --ajuda.` };
  const entrada = a.at(-1) === '-';
  const texto = (entrada ? a.slice(0, -1) : a).join(' ');
  return texto ? { fazer: 'pedido', texto, entrada } : { fazer: 'erro', porque: 'Diga o que fazer com o texto, como em: git diff | menoli "explica" -' };
}

/** Um texto da IA ou de um arquivo não pode mudar a cor, o título, a área de cópia nem apagar linhas do terminal da pessoa. */
export const semComandos = (t: string): string => t.replace(/\r\n?/g, '\n')
  .replace(/\u001b(?:\[[0-?]*[ -/]*[@-~]|[\]PX^_][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\-_a-z])?/g, '')
  .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '');

/** Só um "s" escrito vale como sim. Enter sozinho é não. */
export const disseSim = (linha: string): boolean => /^\s*(?:s|sim)\s*$/i.test(linha);
