import type { RecursoAchado } from './conectores/recursos';
import type { RespostaDada } from './perguntas';
import type { TrabalhoDeAgente } from './agentes';
import type { ResumoDeConversa } from './conversas';
import type { Diferenca } from './diferenca';
import type { DoServidor } from './protocolo';
import type { IaPronta } from './qualIa';
import { normalizar, separarLinhas } from './texto';

/** O que o comando `menoli` manda para o app aberto. */
export type DoTerminal =
  | { tipo: 'entrar'; token: string; pasta: string; /** Volta para a última conversa desta pasta. */ continuar?: true; /** A IA ou o modelo só deste terminal, como a pessoa escreveu. */ modelo?: string }
  | { tipo: 'falar'; id: string; texto: string; anexos?: string[]; /** Os números das imagens que vão junto, na ordem. */ imagens?: number[] }
  /** Guarda a imagem que está copiada, ou a deste arquivo, com o número que a linha mostra. */
  | { tipo: 'ver_imagem'; n: number; caminho?: string }
  | ({ tipo: 'confirmar'; id: string; aceita: boolean; sempre?: true } & RespostaDada)
  /** Entra no pedido em andamento, sem parar. */
  | { tipo: 'juntar'; vez: number; texto: string }
  /** Ctrl+C ou Esc no meio de um pedido. */
  | { tipo: 'parar' }
  /** Uma pergunta ao lado da conversa, que não para o pedido em andamento. */
  | { tipo: 'rapida'; id: string; texto: string }
  | { tipo: 'parar_rapida' }
  | { tipo: 'nova'; temporaria?: true }
  /** A pasta em que o terminal está vira um projeto. */
  | { tipo: 'projeto' }
  /** Sem busca, as desta pasta, ou todas quando ela não tem nenhuma. */
  | { tipo: 'conversas'; busca?: string; todas?: true }
  | { tipo: 'abrir'; id: string }
  /** Linha por linha, o que aquele pedido mudou. */
  | { tipo: 'mudancas'; id: string }
  /** Sem `id`, mostra os pedidos desta conversa. Com ele, volta para antes daquele. `desfazer`: também o que foi feito dali em diante. */
  | { tipo: 'voltar'; id?: string; desfazer?: true }
  /** Sem nada, as IAs prontas. Com `ia`, os modelos dela. Com `modelo`, ou com um nome em `dito`, troca só neste terminal. */
  | { tipo: 'modelo'; dito?: string; ia?: string; modelo?: string }
  | { tipo: 'agentes' }
  /** O que os conectores têm para citar com @. */
  | { tipo: 'citaveis'; busca: string }
  /** Um quadro pronto, sem gastar nada da IA. `busca` só vale para a memória. */
  | { tipo: 'mostrar'; quadro: Quadro; busca?: string }
  /** A última resposta vai para a área de transferência. */
  | { tipo: 'copiar' }
  /** A conversa em texto, para o terminal salvar em um arquivo. */
  | { tipo: 'inteira' };

export type Quadro = 'permissoes' | 'conectores' | 'memoria' | 'ajustes' | 'estado' | 'diagnostico';

/** O resumo do que um pedido mudou em um arquivo. */
export type ArquivoMudado = Pick<Diferenca, 'caminho' | 'mais' | 'menos' | 'novo'>;

/** De onde continuar, e o fim do que já foi dito. */
export interface Continua { titulo: string; ultima: string }

export interface AgenteNoTerminal { nome: string; faz: string; estado: TrabalhoDeAgente['estado'] | ''; andamento: string; pedido: string }
/** Um pedido desta conversa. `desfaz`: dá para desfazer algo que ele fez. */
export interface PedidoFeito { id: string; texto: string; desfaz?: true }
export type ParaTerminal = DoServidor | { tipo: 'citaveis'; busca: string; recursos: RecursoAchado[] } | { tipo: 'mostrou'; texto: string } | /** Com `porque`, não deu para pegar. */ { tipo: 'imagem'; n: number; porque?: string } | /** Vazio quando ninguém disse nada ainda. */ { tipo: 'inteira'; arquivo: string; texto: string } | { tipo: 'ias'; agora: string; ias: IaPronta[] } | { tipo: 'modelos_da_ia'; ia: IaPronta; modelos: string[] } | { tipo: 'trocou_ia'; texto: string } | /** Do mais novo para o mais antigo. */ { tipo: 'pedidos'; pedidos: PedidoFeito[] } | /** `pedido` é o que saiu da conversa, para a pessoa copiar. */ { tipo: 'voltou'; texto: string; pedido?: string } | /** Vem antes da resposta, e só quando algum arquivo de texto mudou. */ { tipo: 'mudou'; id: string; arquivos: ArquivoMudado[] } | { tipo: 'pronto'; nome: string; ia: string; /** Os comandos que os conectores trazem. `falta`: precisa de algo escrito junto. */ barras?: Array<{ barra: string; faz: string; falta: boolean }>; projeto?: string; /** A pasta tem instruções que ninguém mandou seguir ainda. */ guia?: string; /** Nulo quando não tinha conversa para continuar. */ continua?: Continua | null } | { tipo: 'achadas'; conversas: ResumoDeConversa[]; /** São todas, e não só as desta pasta. */ todas?: true } | { tipo: 'aberta'; continua: Continua | null } | { tipo: 'projeto'; texto: string } | { tipo: 'recusado'; porque: string } | { tipo: 'agentes'; agentes: AgenteNoTerminal[] };

export type Uso = ({ fazer: 'conversa'; continuar?: true } | { fazer: 'pedido'; texto: string; entrada: boolean; continuar?: true } | { fazer: 'agentes' | 'conversas' | 'ajuda' | 'versao' } | { fazer: 'erro'; porque: string }) & { /** A IA ou o modelo só para esta vez. */ modelo?: string; /** Para outro programa ler: uma linha de JSON e mais nada. */ json?: true };

/** O que o Tab completa depois da barra. */
export const COMANDOS = ['nova', 'conversas', 'temporaria', 'planejar', 'pensar', 'meta', 'iniciar', 'revisar', 'commit', 'pr', 'pesquisar', 'rapida', 'imagem', 'mudancas', 'desfazer', 'voltar', 'modelo', 'uso', 'compactar', 'projeto', 'agentes', 'permissoes', 'conectores', 'memoria', 'ajustes', 'estado', 'diagnostico', 'copiar', 'salvar', 'ajuda', 'sair'] as const;

export const AJUDA = `Uso:
  menoli                     abre uma conversa neste terminal
  menoli "faz tal coisa"     faz uma vez e sai (0: deu certo, 1: não deu)
  menoli "explica isto" -    lê também o que vier por |, como em: git diff | menoli "explica" -
  menoli -c                  continua a última conversa desta pasta
  menoli -c "e agora isto"   faz mais um pedido na última conversa e sai
  menoli --modelo opus       usa outra IA ou outro modelo só neste terminal, e aceita o pedido junto
  menoli conversas           mostra as conversas desta pasta e abre a que você escolher
  menoli agentes             mostra os seus agentes e o que cada um está fazendo
  menoli --json "conta algo" responde em uma linha de JSON, para usar em um script
  menoli --ajuda             mostra esta ajuda
  menoli --versao            mostra a versão

A pasta em que você está vira a pasta de trabalho do pedido.
O aplicativo Menoli precisa estar aberto. Na conversa: ${COMANDOS.slice(0, -1).map((c) => `/${c}`).join(', ')} e /sair.
@ e o nome citam um arquivo desta pasta, como em: resume @notas/reunião.md. O Tab completa o nome, o que os seus conectores têm para ler e também os comandos.
As setas para cima e para baixo trazem os pedidos antigos. Ctrl+J pula linha, e dá para colar um texto com várias linhas.
Ctrl+V ou Alt+V colam a imagem que está copiada, como um print. /imagem foto.png manda a de um arquivo.
Enquanto eu trabalho, você já pode escrever o próximo pedido. Com + na frente, ele entra no que eu estou fazendo: + faz em azul. Ctrl+C ou Esc param o que estou fazendo, e Ctrl+C duas vezes sai.
/planejar e o pedido mostram o plano sem mexer em nada. /pensar e o pedido fazem a IA pensar com calma antes de responder.
/meta e o que você quer fazem ele trabalhar até conseguir, conferindo a cada volta: /meta os testes passando, por até 2 horas.
/iniciar olha o projeto e escreve o AGENTS.md dele. /revisar procura erros no que mudou, sem mexer: aceita "/revisar o último commit" e "/revisar a branch".
/commit escreve a mensagem e grava o que mudou, depois do seu sim. Aceita o que você quiser dizer junto: /commit só a página de contato.
/pr envia a branch e abre o pull request no GitHub, depois do seu sim. Com um já aberto, envia os commits novos. "/pr como está" mostra os testes e os comentários.
/pesquisar e um assunto leem várias páginas e escrevem um relatório com as fontes.
/rapida e uma pergunta respondem ao lado, sem parar o que estou fazendo e sem entrar na conversa: /rapida o que é esse erro?
/conversas mostra as desta pasta. "/conversas todas" e "/conversas nota fiscal" procuram em todas. Depois é só escrever o número.
/temporaria começa uma conversa que não entra no histórico nem usa a memória.
/mudancas mostra, linha por linha, o que o último pedido mudou nos arquivos. /desfazer volta tudo.
/voltar mostra os seus pedidos e volta para antes do que você escolher, com ou sem o que eu mudei depois. A conversa inteira continua no histórico.
/modelo mostra as IAs prontas e troca só neste terminal: "/modelo opus", "/modelo ollama" ou "/modelo padrão" para voltar à do aplicativo.
/uso mostra quanto desta conversa já foi usado e o que ela gastou. /compactar resume o começo dela, para responder mais rápido.
/permissoes, /conectores, /memoria, /ajustes e /estado mostram como está, sem gastar nada. "/memoria café" procura. Para mudar, é só pedir.
/diagnostico confere se a IA, a voz, as pastas, os conectores e o backup estão funcionando, e diz como arrumar o que não estiver.
/copiar leva a última resposta para a área de transferência. /salvar grava a conversa nesta pasta, e aceita o nome: /salvar reunião.md.
!comando roda aqui mesmo, sem passar por mim, como em: !npm test. Eu leio o que apareceu no seu próximo pedido.
/projeto faz desta pasta um projeto: as conversas dela ficam juntas, e eu sigo o AGENTS.md ou o CLAUDE.md dela.`;

export function lerArgumentos(args: readonly string[]): Uso {
  const a = args.map((x) => x.trim()).filter(Boolean);
  if (!a.length) return { fazer: 'conversa' };
  if (a.length === 1) {
    if (/^(?:--?ajuda|--?help|-h|-\?|\/\?|ajuda|help)$/i.test(a[0]!)) return { fazer: 'ajuda' };
    if (/^(?:--?vers[aã]o|--?version|-v)$/i.test(a[0]!)) return { fazer: 'versao' };
    if (/^agentes$/i.test(a[0]!)) return { fazer: 'agentes' };
    if (/^conversas$/i.test(a[0]!)) return { fazer: 'conversas' };
  }
  // No fim, só depois de um pedido entre aspas: em "roda npm audit --json" a opção é do outro comando.
  const noFim = /^--json$/i.test(a.at(-1)!) && !a[0]!.startsWith('-') && (a.length === 2 || (a.length === 3 && a[1] === '-'));
  if (noFim || /^--json$/i.test(a[0]!)) {
    const resto = lerArgumentos(noFim ? a.slice(0, -1) : a.slice(1));
    return resto.fazer === 'conversa' ? { fazer: 'erro', porque: 'Diga o pedido depois de --json, como em: menoli --json "quantos arquivos tem aqui"', json: true } : { ...resto, json: true };
  }
  if (/^(?:-c|--?continuar|--?continue)$/i.test(a[0]!)) {
    const resto = lerArgumentos(a.slice(1));
    return resto.fazer === 'conversa' || resto.fazer === 'pedido' ? { ...resto, continuar: true } : resto.fazer === 'erro' ? resto : { fazer: 'erro', porque: 'Depois de -c vem só o pedido. Use menoli --ajuda.' };
  }
  const modelo = /^(?:-m|--?model[oe]?)(?:=(.*))?$/i.exec(a[0]!);
  if (modelo) {
    const qual = (modelo[1] ?? a[1] ?? '').trim();
    if (!qual || qual.startsWith('-')) return { fazer: 'erro', porque: 'Diga qual modelo, como em: menoli --modelo opus "revisa este texto"' };
    const resto = lerArgumentos(a.slice(modelo[1] === undefined ? 2 : 1));
    return resto.fazer === 'conversa' || resto.fazer === 'pedido' ? { ...resto, modelo: qual.slice(0, 100) } : resto.fazer === 'erro' ? resto : { fazer: 'erro', porque: 'Depois do modelo vem só o pedido. Use menoli --ajuda.' };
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

/** O que `menoli --json` escreve. Só com letras simples, porque o PowerShell 5 troca os acentos do que passa por ele. */
export interface EmJson { ok: boolean; resposta: string; /** Por que não deu, quando nem chegou a responder. */ erro?: string; /** A IA que respondeu. */ por?: string; passos?: string[]; /** Os arquivos de texto que mudaram. */ mudou?: ArquivoMudado[]; /** O que ficou sem fazer porque pedia a sua autorização. */ negados?: string[]; uso?: { entrada: number; saida: number; custoUsd?: number } }
export const emJson = (v: unknown): string => JSON.stringify(v).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** O que veio depois de /conversas. */
export function buscaDeConversas(linha: string): { busca?: string; todas?: true } | null {
  const m = /^\/conversas?(?:\s+(.*))?$/i.exec(linha.trim());
  if (!m) return null;
  const busca = m[1]?.trim() ?? '';
  return !busca ? {} : /^(?:todas|tudo)$/.test(normalizar(busca)) ? { todas: true } : { busca: busca.slice(0, 200) };
}

/** "/permissões", "/memoria café". Nulo quando não é um destes. */
export function pedidoDeQuadro(linha: string): { quadro: Quadro; busca?: string } | null {
  const m = /^\/(permiss(?:ao|ão|oes|ões)|permissions|conector(?:es)?|mcp|mem[oó]ria|memory|ajustes?|configura(?:cao|ção|coes|ções)|config|estado|status|diagn[oó]stico|doctor)(?:\s+(.+))?$/i.exec(linha.trim());
  if (!m) return null;
  const qual = m[1]!.toLowerCase();
  const quadro: Quadro = /^perm/.test(qual) ? 'permissoes' : /^(?:conec|mcp)/.test(qual) ? 'conectores' : /^mem/.test(qual) ? 'memoria' : /^(?:estado|status)/.test(qual) ? 'estado' : /^(?:diag|doc)/.test(qual) ? 'diagnostico' : 'ajustes';
  const busca = m[2]?.trim().slice(0, 200);
  // Com algo junto, só a memória sabe procurar. O resto é um pedido.
  return busca && quadro !== 'memoria' ? null : { quadro, ...(busca ? { busca } : {}) };
}

/** Quantas palavras o nome de um arquivo pode ter. */
const PALAVRAS = 12;
/**
 * Cada @arquivo que existe vira o caminho inteiro, entre aspas, como no campo da janela. O nome pode ter espaço: vale o
 * mais comprido que existir. O que não é arquivo fica como a pessoa escreveu.
 */
export function comArquivos(texto: string, achar: (nome: string) => string | null): string {
  let saida = '', de = 0;
  for (const m of texto.matchAll(/(?<=^|[\s(])@(?=\S)/g)) {
    if (m.index < de) continue;
    const resto = texto.slice(m.index + 1).split('\n', 1)[0]!;
    const aspas = /^"([^"]+)"/.exec(resto);
    let achou: { nome: string; caminho: string; linhas: string } | null = null;
    /** Um arquivo pode mesmo se chamar "nota#2": as linhas só saem do nome quando ele não existe inteiro. */
    const ver = (dito: string): { caminho: string; linhas: string } | null => {
      const inteiro = achar(dito);
      if (inteiro) return { caminho: inteiro, linhas: '' };
      const { nome, linhas } = separarLinhas(dito), caminho = linhas && achar(nome);
      return caminho ? { caminho, linhas } : null;
    };
    if (aspas) {
      const fim = /^#L?\d+(?:-L?\d+)?/i.exec(resto.slice(aspas[0].length))?.[0] ?? '', r = ver(aspas[1]! + fim);
      if (r) achou = { nome: aspas[0] + (r.linhas ? fim : ''), ...r };
    }
    const fins = aspas ? [] : [...resto.matchAll(/\S(?=\s|$)/g)].slice(0, PALAVRAS).map((x) => x.index + 1).reverse();
    for (const fim of fins) {
      const inteiro = resto.slice(0, fim), semPonto = inteiro.replace(/[.,;:!?)]+$/, '');
      for (const nome of new Set([inteiro, semPonto])) { const r = nome && ver(nome); if (r) { achou = { nome, ...r }; break; } }
      if (achou) break;
    }
    if (!achou) continue;
    saida += `${texto.slice(de, m.index)}"${achou.caminho}"${achou.linhas && ` ${achou.linhas}`}`;
    de = m.index + 1 + achou.nome.length;
  }
  return saida + texto.slice(de);
}

/** Só um "s" escrito vale como sim. Enter sozinho é não. */
export const disseSim = (linha: string): boolean => /^\s*(?:s|sim)\s*$/i.test(linha);
