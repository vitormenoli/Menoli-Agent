import { normalizar } from './texto';

/**
 * Falar com ele de longe, por um bot do Telegram que a própria pessoa cria.
 * O PC é quem busca as mensagens, então nenhuma porta fica aberta e não existe servidor no meio além do Telegram.
 */
export interface ConfigCelular {
  ligado: boolean;
  /** Lembretes e avisos que ele falaria em voz alta também vão para lá. */
  avisos: boolean;
  /** Deixa pedir arquivos deste PC pelo celular. */
  arquivos: boolean;
}

export type SituacaoCelular = 'sem_bot' | 'sem_celular' | 'desligado' | 'conectando' | 'ligado' | 'sem_rede' | 'recusado' | 'ocupado';

export interface EstadoCelular {
  situacao: SituacaoCelular;
  /** O @ do bot, quando já se sabe. */
  bot: string;
  /** Nome de quem está conectado. */
  dono: string;
  /** Código para mandar ao bot, enquanto espera o celular. */
  codigo: string;
  ate: number;
  /** Alguém mandou o código certo e espera o clique no PC. */
  pedido: string;
  /** O que deu errado na última tentativa. */
  erro: string;
}

export const SEM_CELULAR: EstadoCelular = { situacao: 'sem_bot', bot: '', dono: '', codigo: '', ate: 0, pedido: '', erro: '' };

export const CODIGO_VALE_MS = 10 * 60_000;
export const MAX_ERROS_DO_CODIGO = 5;
/** Mensagem mais velha que isto chegou com o PC desligado: ele conta em vez de fazer. */
export const MENSAGEM_VELHA_MS = 10 * 60_000;
/** O Telegram aceita 4096 por mensagem. */
export const MAX_MENSAGEM = 4000;
const MAX_PARTES = 4;
export const MAX_SEGUNDOS_DE_AUDIO = 120;
/** Um bot só consegue mandar até 50 MB. */
export const MAX_ARQUIVO = 49 * 1024 * 1024;

/** O formato que o BotFather entrega: número, dois pontos e um código comprido. */
export const pareceToken = (t: string): boolean => /^\d{6,12}:[A-Za-z0-9_-]{30,60}$/.test(t);
export const codigoBonito = (c: string): string => c.replace(/^(\d{4})(\d{4})$/, '$1 $2');

/** Tudo que o celular pode usar. Ferramenta nova, plugin e o que mexe no PC ficam de fora até alguém pôr aqui. */
export const DO_CELULAR: ReadonlySet<string> = new Set([
  'quem_me_criou', 'video_do_criador',
  'que_horas', 'meu_dia', 'bom_dia', 'criar_tarefa', 'listar_tarefas', 'concluir_tarefa', 'apagar_tarefa', 'criar_lembrete', 'foco', 'listar_lembretes', 'cancelar_lembrete', 'criar_compromisso', 'cancelar_compromisso', 'remarcar', 'calendario', 'sortear', 'listar_rotinas', 'criar_objetivo', 'ver_objetivos', 'mudar_objetivo', 'ronda', 'o_que_aconteceu', 'adiantar_tarefa', 'trabalho_sozinho', 'anotar_valor', 'caderno', 'painel',
  'anotar', 'ler_notas', 'lembrar_fato', 'buscar_memoria', 'ver_criados', 'esquecer_fato', 'o_que_eu_fiz', 'onde_parei',
  'estado_pc', 'medico_pc', 'diagnostico_menoli', 'analisar_espaco', 'ver_lixeira', 'vigiar', 'ver_vigias', 'parar_de_vigiar',
  'regras', 'pessoa', 'criar_cartoes', 'estudar', 'chat_da_live', 'miniapp', 'pesquisar_na_web', 'pesquisar_a_fundo', 'ler_pagina', 'comparar_compra', 'previsao_do_tempo', 'cotacao', 'segunda_opiniao', 'ver_escritorio', 'usar_habilidade', 'parar_habilidade', 'ver_habilidades', 'perguntar_com_opcoes',
]);
const DE_ARQUIVO = new Set(['buscar_arquivos', 'achar_por_assunto', 'ler_arquivo', 'mandar_para_o_celular']);

export const podeNoCelular = (nome: string, c: Pick<ConfigCelular, 'arquivos'>): boolean => DO_CELULAR.has(nome) || (c.arquivos && DE_ARQUIVO.has(nome));

export const AJUDA_NO_CELULAR = 'Daqui do celular eu cuido de tarefas, lembretes, agenda, notas e memória, pesquiso na internet, conto como está o PC e aviso quando um render ou download terminar. Aceito texto, áudio e foto. Para abrir programas, mexer em janelas, ver a tela ou mudar meus ajustes, você precisa estar no PC. Mande /parar para eu parar e /nova para começar outra conversa.';

export function naoTemNoCelular(nome: string): string {
  return DE_ARQUIVO.has(nome)
    ? 'Pedir arquivos pelo celular está desligado. Para ligar, no PC, abra Configurações, aba Celular.'
    : 'Isso eu só faço com você no PC. Mande /ajuda para ver o que dá para pedir daqui.';
}

export function instrucaoDoCelular(c: ConfigCelular): string {
  return [
    'Esta conversa é pelo Telegram, no celular da pessoa, que está longe do computador: ela lê a resposta, não ouve. Escreva curto, sem markdown e sem diagrama: um desenho só aparece na janela do Menoli.',
    'Daqui você só tem as ferramentas desta conversa. Se ela pedir para abrir programa, mexer em janela, ver a tela, criar ou apagar arquivo ou mudar um ajuste seu, diga que isso só dá para fazer com ela no PC, e não prometa fazer depois.',
    c.avisos ? '' : 'Os avisos no celular estão desligados: lembretes e "me avisa quando terminar" só aparecem no PC. Diga isso quando criar um.',
  ].filter(Boolean).join(' ');
}

/** Corta em pedaços que o Telegram aceita, de preferência no fim de um parágrafo ou de uma frase. */
export function partirTexto(texto: string): string[] {
  const partes: string[] = [];
  let resto = texto.trim();
  while (resto.length > MAX_MENSAGEM && partes.length < MAX_PARTES - 1) {
    const janela = resto.slice(0, MAX_MENSAGEM);
    const corte = [janela.lastIndexOf('\n\n'), janela.lastIndexOf('\n'), janela.lastIndexOf('. ') + 1, janela.lastIndexOf(' ')].find((i) => i > MAX_MENSAGEM / 2) ?? MAX_MENSAGEM;
    // Não separa as duas metades de um emoji.
    const onde = /[\ud800-\udbff]/.test(resto[corte - 1] ?? '') ? corte - 1 : corte;
    partes.push(resto.slice(0, onde).trimEnd());
    resto = resto.slice(onde).trimStart();
  }
  if (resto) partes.push(resto.length > MAX_MENSAGEM ? `${resto.slice(0, MAX_MENSAGEM - 60).trimEnd()}…\n(cortei aqui, o resto está no PC)` : resto);
  return partes;
}

type Pedido = { acao: string; args: Record<string, string> };
const CELULAR = '(?:celular|telefone|telegram)';

/** "liga o celular", "para de me avisar no telegram", "manda o contrato.pdf pro meu celular". */
export function interpretarCelular(original: string): Pedido | null {
  const texto = original.normalize('NFC').trim().replace(/[.!?]+$/, '');
  const n = normalizar(texto);
  if (!new RegExp(`\\b${CELULAR}\\b`).test(n)) return null;
  const ajuste = (opcao: string, valor: string): Pedido => ({ acao: 'ajustar', args: { opcao, valor } });
  const avisos = new RegExp(`^(?:(nao|para de|pare de|deixa de) )?(?:me )?(?:manda|mande|mandar|avisa|avise|avisar) (?:(?:os |meus |seus )?(?:avisos|lembretes)(?: e (?:os )?(?:avisos|lembretes))? )?(?:tambem )?(?:no|pelo|pro|para o|pra o) (?:meu )?${CELULAR}(?: tambem)?$`).exec(n);
  if (avisos) return ajuste('avisos_no_celular', avisos[1] ? 'não' : 'sim');
  const tela = /^(?:me )?(deixa|deixe|libera|libere|liga|ligue|desliga|desligue|bloqueia|bloqueie) (?:eu )?(?:ver |mexer n?)?(?:a )?tela (?:do|deste|desse) (?:meu )?(?:pc|computador) (?:pelo|no) (?:meu )?(?:celular|telefone)$/.exec(n);
  if (tela) return ajuste('tela_pelo_celular', /^(?:desl|bloq)/.test(tela[1]!) ? 'não' : 'sim');
  const chave = new RegExp(`^(\\p{L}+) (?:(o|os|a) )?(?:(avisos|lembretes|arquivos)(?: (?:no|do|pelo|para o|pro))? |(?:conversa|acesso)(?: (?:no|do|pelo))? )?(?:o )?(?:meu )?${CELULAR}$`, 'u').exec(n);
  const liga = chave && (/^(?:liga|ligue|ligar|ativa|ative|ativar)$/.test(chave[1]!) ? 'sim' : /^(?:desliga|desligue|desligar|desativa|desative|desativar|desconecta|desconecte|desconectar)$/.test(chave[1]!) ? 'não' : null);
  if (liga) return ajuste(chave[3] === 'arquivos' ? 'arquivos_no_celular' : chave[3] ? 'avisos_no_celular' : 'celular', liga);
  const arquivo = new RegExp(`^(?:me )?(?:manda|mande|mandar|envia|envie|enviar|passa) (?:(?:o|a|um|uma|esse|essa) )?(?:(?:arquivo|documento|pdf|foto|imagem|video) )?(.+?) (?:no|pelo|pro|para o|pra o) (?:meu )?${CELULAR}$`).exec(n);
  if (!arquivo) return null;
  // "manda isso pro meu celular": só a conversa sabe o que é.
  if (/^(?:isso|isto|ele|ela|tudo|mensagem|aviso|que|quando)\b/.test(arquivo[1]!)) return null;
  const i = n.indexOf(arquivo[1]!);
  return { acao: 'mandar_para_o_celular', args: { arquivo: texto.slice(i, i + arquivo[1]!.length).trim() } };
}
