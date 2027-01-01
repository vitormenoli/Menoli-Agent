import type { FalaDaChamada, RespostaDaChamada } from './chamada';
import type { PaginaDeAcoes, PedidoDeAcoes } from './acoesFeitas';
import type { PaginaNaTela } from './ferramentas/paginasVigiadas';
import type { ParaEscolher, Pergunta, RespostaDada } from './perguntas';
import type { VersaoNova } from './versao';
import type { Achado } from './atalhos';
import type { EstadoDasTeclas } from './teclas';
import type { Agente, TrabalhoDeAgente } from './agentes';
import type { Objetivo } from './objetivos';
import type { ResumoDoBaralho } from './cartoes';
import type { CartaoNaLista, EstudoNaTela } from './estudo';
import type { Pessoa } from './pessoas';
import type { Regra, TipoDeRegra } from './regras';
import type { Repetido } from './repete';
import type { FocoNaTela } from './foco';
import type { Ronda } from './ronda';
import type { Espera, Sozinho } from './sozinho';
import type { PaineisNaTela, PainelVisto } from './paineis';
import type { ConversaDeFundo } from './palco';
import type { EstadoDoAndamento } from './andamento';
import type { Mexida, NavegadorAoVivo, ResumoDoNavegador } from './navegador';
import type { GuiaDaPasta, Projeto } from './projetos';
import type { FalaGuardada, ResumoDeConversa } from './conversas';
import type { EstadoGravador } from './captura';
import type { Conversao } from './conversao';
import type { Recorte } from './cortes';
import type { Edicao } from './edicao';
import type { Foto } from './midia';
import type { PedidoDaMini } from './mini';
import type { EstadoAprender } from './aprender';
import type { ResumoCopiado } from './copiados';
import type { ResumoDiario } from './diario';
import type { ComandoDoProjeto } from './comandosDoProjeto';
import type { HabilidadesNaTela } from './habilidades';
import type { EstadoCelular } from './celular';
import type { EstadoDoMeuPc, EstadoElo } from './elo';
import type { EstadoJogo } from './jogo';
import type { CodigoDeLingua, EstadoDoInterprete, FalaTraduzida } from './interprete';
import type { EstadoLegenda, FonteDaLegenda, TextoDaLegenda } from './legenda';
import type { ResumoDoGasto } from './gastoComIa';
import type { Limite } from './limites';
import type { EstadoMao } from './mao';
import type { EstadoReuniao } from './reuniao';
import type { EstadoDaCamera } from './ferramentas/camera';
import type { EstadoTela } from './ferramentas/tela';
import type { EstadoBusca, Fonte } from './internet';
import type { PacoteId } from './vozes';
import type { EstadoDoEstudio, ModeloDoEstudioId, PedidoDaTela } from './atelie';
import type { EstadoDaLive } from './live';
import type { EstadoDitado } from './ditado';
import type { EstadoDono } from './dono';
import type { Entrega } from './entregas';
import type { Etapa } from './etapas';
import type { Comparacao } from './comparar';
import type { Fechamento } from './fechamento';
import type { Opiniao } from './opinioes';
import type { Miniapp } from './miniapps';
import type { Previa } from './previa';
import type { Diferenca } from './diferenca';
import type { EstadoSemCensura, ModeloSemCensura } from './semCensura';
import type { ItemCatalogo } from './provedores/catalogo';
import type { Uso } from './provedores/tipos';
import type { CampoDaExtensao, Valores } from './conectores/extensao';
import type { Ligacao } from './conectores/ligacao';
import type { ComandoPronto } from './conectores/prontos';
import type { RecursoAchado } from './conectores/recursos';
import type { ModoDeVolta } from './copia';
import type { ResumoCopia } from './ferramentas/copias';
import type { Lembranca } from './lembrancas';
import type { AgenteId, Atividade, Compromisso, Config, Desenho, EstadoNucleo, EstadoPc, Gravacao, Lembrete, Nivel, Nota, Rotina, Servico, Tarefa } from './tipos';

/** Mensagens trocadas entre a tela e o assistente. O app usa WebSocket; a demonstração, chamadas diretas. */

export interface ResumoProvedor extends ItemCatalogo {
  modelo: string;
  temChave: boolean;
  /** A chave veio de variável de ambiente, então a tela não consegue apagar. */
  chaveDoAmbiente: boolean;
  /** Nos agentes de linha de comando, diz se o programa foi achado no PC. */
  instalado: boolean;
}

export interface ResumoFerramenta { nome: string; titulo: string; descricao: string; grupo: string; nivel: Nivel; piso: Nivel }
export interface ResumoPlugin { id: string; nome: string; descricao: string; origem: 'exemplo' | 'seu'; ligado: boolean; erro?: string }

export interface EstadoVozes { instaladas: boolean; pasta: string; etapa: 'parado' | 'baixando' | 'abrindo'; feito: number; /** O que falta baixar ou, se já está instalado, o que ocupa. */ total: number; /** Quanto de um download parado já está guardado. */ parcial: number; erro?: string }
export type EstadoEstudio = Partial<Record<PacoteId, EstadoVozes>>;

export type PermissaoDoCelular = 'microfone' | 'avisos' | 'hora_certa' | 'mao' | 'restritas';
/** O celular onde ele roda, e o que já foi liberado nele. */
export interface EsteCelular {
  sistema: 'android' | 'iphone';
  /** Como "Android 16". */
  versao: string;
  microfone: boolean;
  avisos: boolean;
  /** Avisa na hora certa mesmo fechado. */
  horaCerta: boolean;
  /** Ver a tela e tocar nela. `nao_existe`: o sistema não deixa nenhum aplicativo fazer isso. `antigo`: precisa de um Android mais novo. */
  mao: 'ligada' | 'desligada' | 'nao_existe' | 'antigo';
}

export interface RegraNaTela extends Pick<Regra, 'id' | 'frase' | 'tipo' | 'ligada' | 'vezes'> { /** O que o código entendeu. */ diz: string }

export interface Retrato {
  versao: string;
  /** Saiu uma versão nova dele, e a pessoa ainda não dispensou o aviso. */
  versaoNova?: VersaoNova;
  /** A primeira vez aberto depois de atualizar. */
  atualizou?: { versao: string; pagina: string };
  demonstracao: boolean;
  /** Só existe no aplicativo do celular. No computador, vazio. */
  aparelho?: EsteCelular;
  /** Ele mora em um servidor, e esta tela é uma página na internet. */
  nuvem?: true;
  config: Config;
  /** Formas que ele mesmo desenhou. */
  desenhos: Desenho[];
  tarefas: Tarefa[];
  lembretes: Lembrete[];
  compromissos: Compromisso[];
  notas: Nota[];
  /** Só as mais novas: a memória inteira pode ter milhares. */
  memoria: { total: number; criados: number; ultimas: Lembranca[] };
  copias: ResumoCopia[];
  gravacao: Gravacao | null;
  aprender: EstadoAprender;
  reuniao: EstadoReuniao;
  legenda: EstadoLegenda;
  interprete: EstadoDoInterprete;
  /** `tem`: só o aplicativo para Windows sabe abrir a câmera e levar janelas. O modelo que enxerga a mão é baixado uma vez. */
  mao: EstadoMao & { tem: boolean; modelo: EstadoVozes };
  /** O último número de cada limite de uso que uma IA informou. */
  limites: Limite[];
  /** Quanto as IAs usaram e custaram neste mês. */
  gasto: ResumoDoGasto;
  /** Os atalhos do computador inteiro que estão valendo. Nulo fora do aplicativo. */
  teclas: EstadoDasTeclas | null;
  /** Só o começo de cada texto, e só para a tela. A IA não recebe esta lista. */
  copiados: { existe: boolean; itens: ResumoCopiado[] };
  diario: ResumoDiario;
  celular: EstadoCelular;
  /** Os aplicativos do celular que mandam neste PC. */
  elo: EstadoElo;
  /** Só no aplicativo do celular: o PC em que ele manda. */
  meuPc?: EstadoDoMeuPc;
  jogo: EstadoJogo & { /** Este sistema sabe quando há um jogo em tela cheia. */ percebe: boolean };
  /** Corte de silêncios que está rodando agora. `feito` vai de 0 a 1. */
  corte: { nome: string; feito: number } | null;
  rotinas: Rotina[];
  /** As regras da pessoa, com o que o código entendeu de cada uma. */
  regras: RegraNaTela[];
  pessoas: Pessoa[];
  /** Os de estudo, com quantos cartões há para hoje. */
  baralhos: ResumoDoBaralho[];
  /** As páginas da internet que ele olha de tempos em tempos. Só onde o servidor faz isso. */
  vigiadas?: PaginaNaTela[];
  habilidades: HabilidadesNaTela;
  atividades: Atividade[];
  /** Existe o histórico em disco do que ele fez. */
  historico?: true;
  servicos: Servico[];
  /** Os agentes que a pessoa criou e o que cada um fez desde que o app abriu. */
  projetos: Projeto[];
  /** O projeto da conversa da janela. Vazio quando ela não é de nenhum. */
  projeto: string;
  /** Os comandos que a pasta do projeto desta conversa traz. */
  comandosDoProjeto?: ComandoDoProjeto[];
  /** A conversa da janela é temporária. */
  temporaria?: true;
  equipe: { agentes: Agente[]; trabalhos: TrabalhoDeAgente[] };
  /** O que leva dias. `andando`: em quais ele trabalha agora. `avanca`: este aparelho trabalha neles sozinho. */
  objetivos: { lista: Objetivo[]; andando: string[]; avanca: boolean };
  /** A ronda. Sem isto, este aparelho não faz. */
  ronda?: (Ronda & { andando: boolean }) | undefined;
  /** O período em que a pessoa ficou fora, enquanto ela não disser que já viu. */
  fora?: { desde: string; ate: string };
  /** Um pedido que se repete e pode virar rotina, até a pessoa responder. */
  repetido?: Repetido;
  /** O modo foco que está valendo. */
  foco?: FocoNaTela;
  /** Trabalhar na lista da pessoa. Sem isto, este aparelho não faz. */
  adiantar?: { ligado: boolean; fazendo: string; fila: readonly string[] } | undefined;
  /** A pausa no que ele começa sozinho, e por que ele espera agora. Sem isto, este aparelho só faz o que pedem. */
  sozinho?: (Sozinho & { espera?: Espera }) | undefined;
  /** Os painéis e os cadernos, só com o nome. O que tem dentro vem quando a tela pede. */
  paineis: PaineisNaTela;
  /** Sem isto, este aparelho não mostra miniapps. */
  miniapps?: Miniapp[];
  /** Em que pé está cada pedido, para a tela Acompanhar. */
  andamento?: EstadoDoAndamento;
  navegador?: ResumoDoNavegador;
  /** As conversas que continuam trabalhando atrás desta. */
  fundo?: ConversaDeFundo[];
  /** O comando `menoli` no terminal da pessoa. */
  comandoMenoli: { existe: boolean; ligado: boolean; /** O que a pessoa ainda precisa colar no terminal dela, para ele achar o comando. */ falta?: string };
  /** Os comandos que ele deixou rodando no terminal. */
  comandos: Array<{ numero: number; comando: string; pasta: string; inicio: number; administrador?: true; /** O que eu faço sozinho quando ele acabar. */ depois?: string }>;
  /** O ajudante que roda comandos como administrador. */
  administrador: { existe: boolean; aberto: boolean };
  provedores: ResumoProvedor[];
  ferramentas: ResumoFerramenta[];
  plugins: ResumoPlugin[];
  conectores: Record<string, EstadoDoConector>;
  pastaDados: string;
  /** Onde está o programa de cada agente. Nulo quando não está instalado. */
  agentes: Array<{ id: AgenteId; nome: string; caminho: string | null }>;
  vozes: EstadoVozes;
  /** Modelos opcionais, cada um com o próprio download. Total zero: não existe para este sistema. */
  estudio: EstadoEstudio;
  /** Criar imagens nesta máquina. Não existe no aplicativo do celular. */
  atelie?: EstadoDoEstudio;
  /** O chat de uma live do YouTube. Não existe no aplicativo do celular. */
  live?: EstadoDaLive;
  semCensura: EstadoSemCensura;
  dono: EstadoDono;
  tela: EstadoTela;
  camera: EstadoDaCamera;
  /** `existe`: só o aplicativo para Windows grava a tela. */
  gravador: EstadoGravador & { existe: boolean };
  ditado: EstadoDitado;
  /** Quem pesquisa na internet agora, e de quais serviços já existe chave guardada. */
  busca: EstadoBusca;
}

export interface EstadoDoConector {
  /** `pronto`: abre sozinho no primeiro uso. `entrar`: o conector quer que a pessoa se identifique. */
  situacao: 'desligado' | 'abrindo' | 'pronto' | 'aberto' | 'erro' | 'entrar';
  erro?: string;
  acoes: Array<{ nome: string; titulo: string; descricao: string; soLe: boolean }>;
  /** Pedidos que ele já traz escritos. */
  prontos?: ComandoPronto[];
  /** Os nomes das chaves guardadas. Os valores nunca saem do cofre. */
  campos: string[];
  /** Com a conta da pessoa: `dentro`, ou `esperando` ela terminar no navegador. */
  conta?: 'dentro' | 'esperando';
  /** Veio de um arquivo .mcpb. `guardados` são os segredos que já têm valor. */
  extensao?: { versao: string; campos: CampoDaExtensao[]; valores: Valores; guardados: string[] };
}
/** A resposta de quem mandou um arquivo .mcpb: o que ele é, antes de instalar. */
export interface ExtensaoNova {
  id: string;
  nome: string;
  versao: string;
  descricao: string;
  autor: string;
  comando: string;
  acoes: string[];
  campos: CampoDaExtensao[];
  /** Já tem esta: instalar troca a versão e fica com o que estava preenchido. */
  atual?: { versao: string; valores: Valores; guardados: string[] };
}

export interface PedidoConfirmacao { id: string; titulo: string; detalhe: string; /** O que muda no arquivo, para quem consegue mostrar linha por linha. */ diferenca?: Diferenca; motivo?: string; botao?: string; /** Uma pergunta com opções, e não um pedido de permissão. Quem não conhece isto mostra a lista no detalhe. */ escolha?: Omit<Pergunta, 'pergunta'>; /** Um segundo sim, que vale também para as próximas. */ sempre?: { botao: string; dica: string }; /** Em que aparelho vai acontecer, quando não é neste. */ onde?: string; /** Quem pede é um agente, em segundo plano. */ agente?: string; /** Quem pede é uma conversa que está em segundo plano. */ conversa?: string; /** Em quantos segundos ele desiste de esperar. */ prazo?: number }

/** O que a escuta embutida conta para a tela, pela conexão só do microfone. */
export type DaEscuta = { tipo: 'pronto' } | { tipo: 'comecou' } | { tipo: 'descartada' } | { tipo: 'fala'; texto: string; volume: number; ms: number; /** Voz de outra pessoa: o texto vem vazio. */ outra?: true; /** A pessoa ainda está falando: vem mais. */ continua?: true };

export type DoCliente =
  | { tipo: 'entrar'; token: string; /** Esta janela sabe passar vídeo para MP4. */ mp4?: boolean }
  /** Entra no pedido em andamento, sem parar. `vez`: qual é, na fila de quem mandou. */
  | { tipo: 'juntar'; vez: number; texto: string }
  | { tipo: 'falar'; id: string; texto: string; /** Ninguém chamou o nome: pode ser conversa com outra pessoa. */ solto?: true; /** Textos grandes que a pessoa colou. */ anexos?: string[]; /** JPEG em base64, já do tamanho certo. */ imagens?: string[] }
  | ({ tipo: 'confirmar'; id: string; aceita: boolean; sempre?: true } & RespostaDada)
  | { tipo: 'cancelar' }
  /** Uma pergunta ao lado da conversa, que não para o pedido em andamento. */
  | { tipo: 'rapida'; id: string; texto: string }
  /** A chamada por voz acabou, e a tela pede o resumo do que foi dito. `separado`: teve parte no modo sem censura. */
  | { tipo: 'resumir_chamada'; id: string; falas: FalaDaChamada[]; separado?: true }
  | { tipo: 'parar_rapida' }
  | { tipo: 'parar_de_ver' }
  | { tipo: 'parar_de_gravar' }
  /** Só abre print e vídeo que ele mesmo salvou desde que foi aberto. Com `pasta`, a pasta onde está. */
  | { tipo: 'abrir_captura'; nome: string; pasta: boolean }
  /** Abriram a lista de limites: pergunta de novo a quem responde sem gastar uso. */
  | { tipo: 'olhar_limites' }
  /** Abriram a conta do mês: confere se os preços de tabela estão velhos. */
  | { tipo: 'olhar_gasto' }
  /** O que tem um nome parecido, para o @ do campo. */
  | { tipo: 'procurar_nomes'; busca: string }
  | { tipo: 'previa'; fazer: 'internet' | 'sem_internet' | 'navegador' | 'pasta'; id: string }
  /** `ia` e `sem_ia`: a pessoa deixou, ou tirou, as perguntas dele para a IA. `vez` volta na resposta. */
  | { tipo: 'prova_da_pagina'; id: string; defeitos: string[] }
  | { tipo: 'miniapp'; fazer: 'pasta' | 'ia' | 'sem_ia' | 'guardar' | 'perguntar' | 'avisar'; id: string; texto?: string; vez?: number }
  /** Aprender olhando. Só este clique começa: nenhuma ferramenta e nenhuma frase chegam aqui. */
  | { tipo: 'aprender'; fazer: 'comecar' | 'terminar' | 'descartar' }
  | { tipo: 'aprender'; fazer: 'corrigir'; passos: string[] }
  /** Anotar a reunião. Só este clique começa: nenhuma ferramenta e nenhuma frase chegam aqui. */
  | { tipo: 'reuniao'; fazer: 'comecar'; mic: boolean; pc: boolean }
  | { tipo: 'reuniao'; fazer: 'terminar' | 'pausar' | 'continuar' | 'descartar' | 'texto' }
  | { tipo: 'reuniao'; fazer: 'renomear' | 'salvar'; nome: string }
  /** `para`: a IA que a tela mostrou antes do clique. */
  | { tipo: 'reuniao'; fazer: 'resumir'; para: string }
  /** As tarefas do resumo que a pessoa marcou, pela posição. */
  | { tipo: 'reuniao'; fazer: 'tarefas'; quais: number[] }
  /** Ouvir o PC ou o microfone e escrever na tela. Só este clique começa. `para`: a IA que a tela mostrou, só com a tradução. */
  | { tipo: 'legenda'; fazer: 'comecar'; fonte: FonteDaLegenda; traduzir: boolean; para: string }
  | { tipo: 'legenda'; fazer: 'traduzir'; sim: boolean; para: string }
  | { tipo: 'legenda'; fazer: 'parar' }
  /** Traduzir em voz alta a conversa de duas pessoas. Só este clique abre o microfone. `para`: a IA que a tela mostrou. */
  | { tipo: 'interprete'; fazer: 'comecar'; lingua: CodigoDeLingua; comVoz: boolean; para: string }
  | { tipo: 'interprete'; fazer: 'pausar' | 'voz'; sim: boolean }
  | { tipo: 'interprete'; fazer: 'trocar' | 'tentar'; id: number }
  | { tipo: 'interprete'; fazer: 'parar' }
  /** Controlar com a mão. Só `comecar` abre a câmera, e ele só sai do clique no cartão. */
  | { tipo: 'mao'; fazer: 'baixar' | 'cancelar' | 'remover' | 'comecar' | 'parar' }
  /** Conectores (MCP). Só estes cliques adicionam um: nenhuma ferramenta e nenhuma frase chegam aqui. */
  | { tipo: 'versao'; fazer: 'olhar' | 'dispensar' | 'baixar' | 'cancelar' | 'instalar' }
  | { tipo: 'conector'; fazer: 'adicionar'; nome: string; ligacao: Ligacao }
  | { tipo: 'conector'; fazer: 'ligar' | 'desligar' | 'apagar' | 'tentar' | 'entrar' | 'sair'; id: string }
  | { tipo: 'conector'; fazer: 'consultas'; id: string; sim: boolean }
  | { tipo: 'conector'; fazer: 'valores'; id: string; valores: Record<string, string> }
  /** Os campos de uma extensão .mcpb. Instalar uma é por outro caminho, com o arquivo. */
  | { tipo: 'conector'; fazer: 'configurar'; id: string; valores: Valores }
  | { tipo: 'conector'; fazer: 'desistir' }
  /** Olha a configuração do Claude Desktop neste PC. */
  | { tipo: 'conector'; fazer: 'procurar' }
  | { tipo: 'conector'; fazer: 'trazer'; nomes: string[] }
  /** Chamaram o nome ou apertaram o microfone: a voz já pode ir carregando. */
  | { tipo: 'preparar_voz' }
  /** O que está sendo escrito, para a IA deste PC já ir carregando. Não fica guardado nem vai para nenhuma IA. */
  | { tipo: 'rascunho'; texto: string }
  /** Conversas que continuam atrás. `levar` é a da tela, e as outras dizem qual. */
  | { tipo: 'fundo'; fazer: 'levar' | 'abrir' | 'parar' | 'tirar'; id?: string }
  /** Na tela Acompanhar. `parar` vale para um pedido, de qualquer conversa. `limpar` tira o que já terminou. */
  | { tipo: 'quadro'; fazer: 'parar' | 'olhei'; id: string }
  /** O que tem em um painel, ou em um caderno ("caderno:id") em um período. */
  | { tipo: 'painel'; id: string; quando?: string }
  | { tipo: 'quadro'; fazer: 'limpar' }
  /** A pessoa mexeu na janela. No máximo um por minuto. `vi`: ela já leu o que aconteceu enquanto estava fora. */
  | { tipo: 'presente'; vi?: true }
  /** A resposta à sugestão de rotina. O que vira rotina é o que o programa achou, e não o que chega daqui. */
  | { tipo: 'repetido'; codigo: string; criar: boolean }
  /** O navegador dele visto daqui. `recebi` pede o próximo quadro: uma tela lenta recebe menos, e não atrasa. */
  | { tipo: 'navegador'; fazer: 'ver' | 'nao_ver' | 'recebi' | 'assumir' | 'devolver' | 'janela' }
  | { tipo: 'navegador'; fazer: 'mexer'; o: Mexida }
  | { tipo: 'nova_conversa'; /** Não entra no histórico nem usa a memória. */ temporaria?: true }
  /** O histórico. Sem busca, vêm as mais novas. */
  | { tipo: 'conversas'; busca: string; projeto?: string }
  /** O histórico do que ele fez. `exportar` leva tudo que a busca acha, em uma planilha. */
  | { tipo: 'acoes'; fazer: 'procurar' | 'exportar'; pedido: PedidoDeAcoes }
  /** Só sai do segundo clique, que diz que não tem volta. */
  | { tipo: 'acoes'; fazer: 'apagar_tudo' }
  | { tipo: 'conversa'; fazer: 'abrir' | 'apagar' | 'fixar' | 'soltar'; id: string }
  | { tipo: 'conversa'; fazer: 'renomear'; id: string; titulo: string }
  /** Salvar em um arquivo de texto. */
  | { tipo: 'conversa'; fazer: 'exportar'; /** Vazio: a que está na tela. */ id: string }
  /** Só sai do segundo clique, que diz que não tem volta. */
  | { tipo: 'conversa'; fazer: 'apagar_todas' }
  /** Tira o último pedido, para mandar de novo. `id`: o do pedido, ou vazio logo depois de reabrir uma conversa. */
  | { tipo: 'conversa'; fazer: 'voltar_um'; id: string }
  /** Abre uma cópia da conversa até aquele pedido. `semEle`: o pedido volta para o campo, para a pessoa mudar. */
  | { tipo: 'conversa'; fazer: 'continuar_de'; id: string; semEle?: true }
  | { tipo: 'acao'; nome: string; args: Record<string, unknown> }
  /** O arquivo do extrato do banco, em base64, que a pessoa escolheu na janela. */
  | { tipo: 'extrato'; nome: string; conteudo: string }
  /** Com `caminho`, só o que aquele pedido mudou naquele arquivo. */
  | { tipo: 'desfazer'; id: string; caminho?: string }
  /** O que um pedido, ou uma ação, mudou nos textos. */
  | { tipo: 'diferencas'; id: string }
  | { tipo: 'configurar'; config: unknown }
  | { tipo: 'chave'; provedor: string; chave: string }
  | { tipo: 'modelos'; provedor: string }
  | { tipo: 'modelos_sem_censura' }
  /** Reconhecer a voz de quem usa. Tudo aqui sai de um clique. */
  | { tipo: 'dono'; fazer: 'baixar' | 'cancelar' | 'remover' | 'comecar' | 'parar' | 'esquecer' }
  /** Só sai de um clique em Configurações. `maior` é a confirmação de ter 18 anos ou mais. */
  | { tipo: 'sem_censura'; ligar: boolean; modelo?: string; maior?: boolean }
  | { tipo: 'testar'; provedor: string }
  | { tipo: 'vozes'; fazer: 'baixar' | 'cancelar' | 'remover'; pacote?: PacoteId }
  /** A tela do Estúdio. Baixar e apagar modelo só saem de um clique. */
  | { tipo: 'atelie'; fazer: 'olhar' }
  /** Apaga o que ele guardou de cada vídeo que ouviu. */
  | { tipo: 'atelie'; fazer: 'esquecer' }
  | { tipo: 'atelie'; fazer: 'baixar' | 'cancelar' | 'remover'; modelo: ModeloDoEstudioId; id?: undefined }
  | { tipo: 'atelie'; fazer: 'parar' | 'ja' | 'tirar' | 'abrir' | 'pasta'; id: string; modelo?: undefined }
  | { tipo: 'atelie'; fazer: 'criar'; pedido: PedidoDaTela }
  | { tipo: 'aparelhos'; microfones: Array<{ id: string; nome: string }>; iniciaSozinho: boolean | null; noAplicativo: boolean; pequeno?: boolean }
  | { tipo: 'procurar_memoria'; busca: string }
  /** Só no aplicativo do celular: abre o pedido de permissão ou a tela do sistema em que a pessoa liga. */
  | { tipo: 'permitir'; qual: PermissaoDoCelular }
  | { tipo: 'copia'; fazer: 'criar' }
  | { tipo: 'copia'; fazer: 'baixar'; nome: string }
  /** Sai de um clique. `conteudo` é um arquivo que a pessoa escolheu, no lugar do nome. */
  | { tipo: 'copia'; fazer: 'restaurar'; modo: ModoDeVolta; nome?: string; conteudo?: string }
  | { tipo: 'cancelar_servico'; id: string }
  /** `soDepois`: ele continua rodando, e só o que eu faria quando ele acabasse é cancelado. */
  | { tipo: 'parar_comando'; numero: number; soDepois?: true }
  /** Todos vêm de um clique. Com `id` em `salvar`, muda o que já existe. */
  | { tipo: 'comando_menoli'; ligar: boolean }
  | { tipo: 'fechar_administrador' }
  | { tipo: 'projeto'; fazer: 'salvar'; id?: string; projeto: unknown }
  /** `levar` põe a conversa de agora no projeto. `entrar` começa uma nova nele. */
  | { tipo: 'projeto'; fazer: 'apagar' | 'entrar' | 'levar'; id: string }
  | { tipo: 'projeto'; fazer: 'sair' }
  | { tipo: 'projeto'; fazer: 'olhar'; pasta: string }
  | { tipo: 'pessoa'; fazer: 'salvar'; id?: string; nome: string; apelidos?: string; quem?: string; contato?: string; aniversario?: string; nota?: string }
  | { tipo: 'pessoa'; fazer: 'apagar'; id: string }
  | { tipo: 'cartoes'; fazer: 'abrir' | 'mais' | 'nota' | 'voltar' | 'ver' | 'salvar' | 'apagar' | 'novo' | 'baralho' | 'apagar_baralho'; /** Qual. Em `novo`, vazio. */ baralho: string; cartao?: string; nota?: number; frente?: string; verso?: string; nome?: string; /** AAAA-MM-DD. Vazio tira. */ prova?: string; /** No meio do estudo: segue dali. */ mesa?: true }
  | { tipo: 'pessoa'; fazer: 'tirar'; id: string; item: string }
  | { tipo: 'pessoa'; fazer: 'feito'; id: string; item: string; sim: boolean }
  | { tipo: 'regra'; fazer: 'entender' | 'salvar'; frase: string }
  | { tipo: 'regra'; fazer: 'ligar' | 'desligar' | 'apagar'; id: string }
  | { tipo: 'agente'; fazer: 'salvar'; id?: string; agente: unknown }
  | { tipo: 'agente'; fazer: 'apagar' | 'parar'; id: string }
  | { tipo: 'agente'; fazer: 'mandar'; id: string; pedido: string }
  /** `adicionar` só sai do botão que fica embaixo do texto inteiro da habilidade. */
  | { tipo: 'habilidade'; fazer: 'adicionar'; conteudo: string }
  | { tipo: 'habilidade'; fazer: 'ligar' | 'desligar' | 'apagar' | 'ver'; id: string }
  | { tipo: 'habilidade'; fazer: 'soltar' }
  /** Todos vêm de um clique em Configurações, na aba Celular. */
  | { tipo: 'celular'; fazer: 'bot'; codigo: string }
  | { tipo: 'celular'; fazer: 'comecar' | 'parar' | 'aceitar' | 'recusar' | 'esquecer' | 'apagar_bot' }
  /** No PC. Cada um destes vem de um clique: nenhuma ferramenta e nenhuma frase chegam aqui. */
  | { tipo: 'elo'; fazer: 'comecar' | 'parar' | 'aceitar' | 'recusar' }
  | { tipo: 'elo'; fazer: 'esquecer'; id: string }
  /** No celular. */
  | { tipo: 'meu_pc'; fazer: 'procurar' | 'parar' | 'confere' | 'esquecer' | 'conversar' | 'voltar' | 'chamar' }
  | { tipo: 'meu_pc'; fazer: 'conectar'; endereco: string };

export type DoServidor =
  | { tipo: 'retrato'; retrato: Retrato }
  | { tipo: 'vozes'; vozes: EstadoVozes; estudio: EstadoEstudio }
  | { tipo: 'atelie'; atelie: EstadoDoEstudio }
  | { tipo: 'live'; live: EstadoDaLive }
  | { tipo: 'abrir_atelie'; ver: 'criar' | 'modelos' }
  | { tipo: 'pc'; pc: EstadoPc }
  | { tipo: 'estado'; estado: EstadoNucleo }
  | { tipo: 'trecho'; id: string; texto: string }
  | { tipo: 'fontes'; id: string; fontes: Fonte[] }
  | { tipo: 'conectores_achados'; achados: Array<{ nome: string; resumo: string; /** Já está na lista dele aqui. */ tem: boolean }> }
  /** Miniaturas do que ele fez neste pedido, para aparecer na conversa. */
  | { tipo: 'fotos'; id: string; fotos: Foto[] }
  | { tipo: 'opinioes'; id: string; opinioes: Opiniao[] }
  | { tipo: 'comparacao'; id: string; comparacao: Comparacao }
  | { tipo: 'fechamento'; id: string; fechamento: Fechamento }
  /** Uma página para ver aqui dentro. `id` é a resposta em que ela nasceu. `abrir` já mostra. */
  | { tipo: 'nomes'; busca: string; itens: Achado[]; /** Dos conectores, que podem demorar mais: quando chegam, a mensagem vem de novo. */ recursos?: RecursoAchado[] }
  | { tipo: 'previa'; id: string; previa: Previa; abrir: boolean }
  | { tipo: 'previa_mudou'; previa: string }
  | { tipo: 'previa_fim' }
  | { tipo: 'miniapp_resposta'; id: string; vez: number; texto: string; erro?: true }
  /** Abre a tela Acompanhar. */
  | { tipo: 'acompanhar'; ver: 'tarefas' | 'objetivos' | 'ronda' | 'paineis' | 'miniapps' | 'estudar' | 'sozinho' | 'live' | 'navegador'; /** Qual painel, ou baralho. Vazio: a lista. */ painel?: string; /** O período, quando é um caderno. */ quando?: string }
  | { tipo: 'painel'; id: string; painel: PainelVisto | null }
  /** Só para a tela que está vendo o navegador dele. */
  | { tipo: 'navegador_ao_vivo'; estado: NavegadorAoVivo }
  | { tipo: 'navegador_quadro'; dados: string }
  /** A lista inteira, cada vez que muda. */
  | { tipo: 'etapas'; id: string; etapas: Etapa[] }
  | { tipo: 'entregas'; id: string; /** Todas as deste pedido, e não só as novas. */ entregas: Entrega[] }
  | { tipo: 'passo'; id: string; ferramenta: string; titulo: string }
  | { tipo: 'resposta'; id: string; texto: string; fala?: string; erro?: boolean; por?: string; uso?: Uso; /** É um plano, ou uma revisão de código: a tela oferece fazer. */ plano?: true | 'revisao'; /** Termina em uma lista com uma pergunta: a tela mostra um botão para cada opção. */ escolher?: ParaEscolher }
  | { tipo: 'diferencas'; id: string; arquivos: Diferenca[] }
  /** Um pedido que começou sem ninguém falar: uma rotina, ou o que ficou combinado para depois de um comando. `texto`: o que aparece no lugar do nome da rotina. */
  | { tipo: 'rotina'; id: string; nome: string; texto?: string }
  /** O que ele ouviu não era com ele, então não responde nada. */
  | { tipo: 'calado'; id: string }
  /** A pessoa acrescentou isto ao pedido em andamento. */
  | { tipo: 'juntou'; id: string; texto: string }
  /** Só para quem pediu para juntar. Sem `deu`, o pedido continua esperando a vez. */
  | { tipo: 'juntar_fim'; vez: number; deu: boolean; texto: string }
  /** O relatório de um agente, que entra na conversa. */
  | { tipo: 'relatorio'; id: string; nome: string; texto: string; erro?: boolean; uso?: Uso }
  | { tipo: 'confirmacao'; pedido: PedidoConfirmacao }
  | { tipo: 'confirmacao_fim'; id: string }
  /** A resposta da pergunta rápida, em pedaços. Com `fim`, o texto é ela inteira. */
  | { tipo: 'resumo_da_chamada'; id: string; resposta: RespostaDaChamada }
  | { tipo: 'rapida'; id: string; texto: string; fim?: true; erro?: true; por?: string; uso?: Uso }
  | { tipo: 'aviso'; titulo: string; texto: string; falar: boolean; tom: 'info' | 'ok' | 'erro'; /** Lembrete: não espera o fim do jogo. */ urgente?: true }
  | { tipo: 'previas'; vozes: Array<{ id: number; nome: string }>; /** Toca já, no lugar da resposta falada. */ agora?: true }
  /** Um texto longo para a tela ler em voz alta. Não passa pela IA nem entra na conversa. */
  | { tipo: 'leitura'; titulo: string; texto: string }
  /** Sem texto, a tela pede para colar. */
  | { tipo: 'teleprompter'; titulo: string; texto: string }
  /** O texto inteiro, só para quem abriu a tela de revisão. */
  | { tipo: 'texto_da_reuniao'; texto: string }
  /** As últimas frases, a cada mudança. Não ficam guardadas em lugar nenhum. */
  | ({ tipo: 'legenda' } & TextoDaLegenda)
  /** A conversa do intérprete. Sem `falas`, elas não mudaram. */
  | { tipo: 'interprete'; ouvindo: string; falando: boolean; traduzindo: boolean; falas?: FalaTraduzida[] }
  | { tipo: 'carregando_voz'; sim: boolean }
  | { tipo: 'modelos_sem_censura'; modelos: ModeloSemCensura[]; erro?: string }
  /** Mudou de conversa: a tela tira da vista a anterior. */
  | { tipo: 'conversa_limpa'; /** A que estava na tela continua em segundo plano. */ fundo?: true }
  /** `inicio`: a página acabou de abrir, e só mostra se ainda não tiver nada. */
  | { tipo: 'conversa_aberta'; titulo: string; falas: FalaGuardada[]; inicio?: true; /** Um pedido no meio, ou a resposta que não entrou na conversa, como um erro. */ andando?: { id: string; voce: string; texto: string; pronta?: true; erro?: true } }
  | { tipo: 'guia_da_pasta'; pasta: string; existe: boolean; guia: GuiaDaPasta | null; /** O comando que costuma conferir um projeto como este. */ sugestao: string }
  | { tipo: 'conversas'; busca: string; /** Só as deste projeto. */ projeto: string; itens: ResumoDeConversa[]; total: number; /** A que está aberta agora. */ atual: string }
  /** Algo mudou no histórico: quem está com ele aberto pergunta de novo. */
  | { tipo: 'conversas_mudaram' }
  /** Abre o histórico na tela, já com a busca. */
  | { tipo: 'mostrar_conversas'; busca: string }
  | { tipo: 'acoes'; pedido: PedidoDeAcoes; pagina: PaginaDeAcoes }
  | { tipo: 'mostrar_acoes'; busca: string }
  /** Vai para uma janela só, que abre o arquivo e devolve o que viu. */
  | { tipo: 'abrir_midia'; id: string; especie: 'imagem' | 'video'; bytes: number; inicio?: number; fim?: number; /** Com isto, a página devolve a imagem pronta em vez de só olhar. */ editar?: Edicao; /** É o vídeo cru do Estúdio: a página devolve ele em MP4. */ emMp4?: true; /** É uma narração com as imagens dela: a página desenha e devolve um MP4. */ filmar?: true; /** É uma narração e uma música: a página devolve as duas juntas. */ misturar?: true; /** A página manda o som dele em pedaços para a escuta, sem carregar o arquivo inteiro. */ escutar?: 'ouvir' | 'medir'; /** Um corte deste vídeo: a página monta e devolve um MP4. */ recortar?: Recorte; /** Este arquivo em outro formato ou tamanho: a página manda o novo em pedaços, direto para o disco. */ converter?: Conversao; /** O que está escrito nestas páginas de um PDF, com o lugar de cada pedaço. Vazio: todas. */ texto?: number[]; /** O tamanho de cada um dos que vêm depois dele: todos viram um arquivo só. */ mais?: number[]; /** É um PDF: a página desenha estas páginas, com o maior lado em `lado` pixels. */ paginas?: { de: number; quantas: number; lado: number }; /** É um PDF, com este nome: a pessoa vai ver as páginas em miniatura e arrumar. */ arrumar?: string; /** A imagem que a IA recebe vem com linhas numeradas por cima. */ regua?: true }
  | { tipo: 'soltar_midia'; id: string }
  /** Testa, escondida, a página que a IA acabou de escrever. `acabou`: pode tirar o quadro. */
  | { tipo: 'provar_pagina'; id: string; acabou?: true }
  | { tipo: 'habilidade'; id: string; texto: string }
  | { tipo: 'lembrancas'; busca: string; itens: Lembranca[] }
  | { tipo: 'copia'; nome: string; conteudo: string }
  /** O que o código entendeu de uma frase, antes de salvar. Sem `diz`, não deu para virar regra. */
  | { tipo: 'regra_entendida'; frase: string; diz: string; regra?: TipoDeRegra; /** Por que a pasta não serve, por exemplo. */ motivo?: string }
  /** Abre "Suas regras" com esta frase no campo. */
  | { tipo: 'mostrar_pessoas'; id?: string }
  | ({ tipo: 'estudo' } & EstudoNaTela)
  | { tipo: 'baralho'; id: string; cartoes: CartaoNaLista[] }
  | { tipo: 'mostrar_regras'; frase: string }
  | { tipo: 'mostrar'; aba: 'voz' | 'memoria' | 'celular' | 'habilidades' | 'equipe' | 'onde' }
  | { tipo: 'iniciar_sozinho'; ligar: boolean }
  | { tipo: 'mini'; pedido: PedidoDaMini }
  | { tipo: 'modelos'; provedor: string; modelos: string[]; erro?: string }
  | { tipo: 'teste'; provedor: string; ok: boolean; texto: string };
