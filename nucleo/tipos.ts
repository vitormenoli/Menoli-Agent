import type { Conector } from './conectores/ligacao';
import type { Gatilho } from './gatilhos';
import type { Agente } from './agentes';
import type { ConfigGravador } from './captura';
import type { ConfigGasto } from './gastoComIa';
import type { ConfigLimites } from './limites';
import type { Habilidades } from './habilidades';
import type { ConfigLegenda } from './legenda';
import type { ConfigDaLive } from './live';
import type { ConfigMao } from './mao';
import type { ConfigTeleprompter } from './teleprompter';
import type { Jeito } from './personalidades';
import type { Objetivo } from './objetivos';
import type { Baralho } from './cartoes';
import type { Pessoa } from './pessoas';
import type { Regra } from './regras';
import type { Ronda } from './ronda';
import type { Presenca } from './fora';
import type { JaSugeridos } from './repete';
import type { SessaoDeFoco } from './foco';
import type { Adiantar, Adianto } from './adiantar';
import type { Sozinho } from './sozinho';
import type { Caderno } from './cadernos';
import type { Painel } from './paineis';
import type { Miniapp } from './miniapps';
import type { Projeto } from './projetos';
import type { Rigor } from './dono';
import type { ConfigCelular } from './celular';
import type { ConfigElo } from './elo';
import type { Paciencia } from './turno';
import type { Pensar } from './pensar';
import type { ConfigTeclas } from './teclas';
/** Tipos do domínio. Este diretório não importa nada de Node nem do navegador. */

export type Nivel = 'livre' | 'confirmar' | 'bloqueada';
export type Origem = 'comando' | 'ia' | 'painel';
export type EstadoNucleo = 'dormindo' | 'ouvindo' | 'pensando' | 'falando' | 'trabalhando' | 'erro';

export interface Tarefa { id: string; texto: string; feita: boolean; criadaEm: string; feitaEm?: string; /** O que ele já deixou pronto dela. */ adianto?: Adianto; /** Nasceu de um site, e-mail ou arquivo que ele leu, e não da pessoa. */ deFora?: true }
export interface Lembrete { id: string; texto: string; quando: string; avisado: boolean; repetir?: 'diario' | 'semanal' | 'mensal'; /** O dia do mês, no mensal. */ noDia?: number; /** Minutos entre um aviso e outro. */ cada?: number; /** Só avisa entre estas horas do dia. */ entre?: [number, number] }
export interface Compromisso { id: string; titulo: string; inicio: string; /** Minutos antes para avisar. Sem isto, 10. */ avisar?: number; /** Foi marcado para daqui a pouco, e o aviso encurtou sozinho. Ao remarcar, volta ao padrão. */ curto?: true; avisado?: true }
export interface Nota { id: string; texto: string; criadaEm: string }
export interface Fato { id: string; texto: string; criadoEm: string }

/** Passos salvos com um nome. Cada passo é uma frase, como a pessoa pediria. */
export interface Rotina {
  id: string;
  nome: string;
  passos: string[];
  /** Horário local, como "08:00", e os dias, em que 0 é domingo. Sem isto, só roda quando a pessoa pede. */
  hora?: string;
  dias?: number[];
  /** No lugar do horário: roda quando isto acontece no PC. */
  gatilho?: Gatilho;
  /** A última vez que o gatilho disparou. */
  disparou?: string;
  /** Roda sozinha no horário ou no gatilho. Desligada, a rotina fica pausada. */
  ligada: boolean;
  /** Último dia em que o horário foi tratado, como "2026-12-30". */
  ultima?: string;
  /** Quem montou foi a IA, ou veio de um arquivo: o "Acesso total" não vale nos passos dela. */
  daIa?: true;
  criadaEm: string;
}

export interface Atividade {
  id: string;
  /** O pedido que levou a isso, para desfazer tudo dele de uma vez. */
  pedido?: string;
  /** Nome do agente que fez, quando não foi ele mesmo. */
  agente?: string;
  quando: string;
  ferramenta: string;
  titulo: string;
  resumo: string;
  origem: Origem;
  resultado: 'ok' | 'negada' | 'erro' | 'desfeita';
  podeDesfazer: boolean;
  /** Mudou um texto, e dá para ver o quê enquanto der para desfazer. */
  dif?: { caminho: string; mais: number; menos: number; novo?: true };
  /** Foi pedido de longe, pelo Telegram. */
  celular?: true;
}

export interface Servico {
  id: string;
  agente: AgenteId;
  pasta: string;
  pedido: string;
  /** Sem isto, veio de uma versão antiga ou da demonstração. */
  modo?: ModoAgente;
  estado: 'rodando' | 'pronto' | 'erro' | 'cancelado';
  andamento: string;
  resultado?: string;
  negadas?: number;
  inicio: string;
  fim?: string;
}

export interface EstadoPc {
  cpu: number;
  ramUsada: number;
  ramTotal: number;
  discos: Array<{ nome: string; livre: number; total: number }>;
  gpu: { nome: string; uso: number; memoriaUsada: number; memoriaTotal: number; temperatura: number } | null;
  ligadoHa: number;
  /** Só no celular, no lugar do processador: ele não conta esse número para os aplicativos. */
  bateria?: { nivel: number; carregando: boolean; rede: string };
}

export type AgenteId = 'claude-code' | 'opencode';
/** O Codex só conversa por enquanto: ainda não recebe serviços em uma pasta. */
export type CerebroAgente = AgenteId | 'codex';
export type ModoAgente = 'analisar' | 'editar';
export type Tema = 'verde' | 'ambar' | 'oceano' | 'violeta' | 'claro';

export interface ConfigVoz {
  ouvir: 'embutido' | 'navegador' | 'aparelho' | 'local' | 'desligado';
  falar: 'embutido' | 'navegador' | 'google' | 'local' | 'desligado';
  sempreOuvindo: boolean;
  /** Fechado pela pessoa: nem o nome, nem o atalho abrem o microfone até ela ligar de novo. Os outros ajustes de escuta ficam como estavam. */
  mutado: boolean;
  /** Com o microfone aberto, atende qualquer fala, mesmo sem o nome. */
  semNome: boolean;
  /** Quanto silêncio ele espera antes de achar que a pessoa terminou. */
  paciencia: Paciencia;
  /** Conversa por voz com o Google: o som do microfone sai do PC. Só liga por clique. */
  aoVivo: boolean;
  /** Quantos minutos por dia ela pode ficar aberta. */
  aoVivoMinutos: number;
  /** Id do microfone no navegador. Vazio usa o padrão do sistema. */
  microfone: string;
  /** O id muda se o programa fechar de repente. O nome ajuda a achar o mesmo aparelho. */
  microfoneNome: string;
  /** O que faz ele parar de falar: qualquer fala de verdade ou só o nome. */
  interromper: 'fala' | 'nome';
  /** Como o reconhecedor escreve o nome na voz desta pessoa, aprendido em "Ensinar meu nome". */
  grafias: string[];
  /** Ignora quem não é a pessoa que ensinou a voz. Só funciona com a escuta embutida. */
  soMinha: boolean;
  rigor: Rigor;
  /** Número da voz embutida, a partir de 1. */
  vozEmbutida: number;
  /** Onde ficam os modelos de voz. Vazio usa a pasta de dados. */
  pastaModelos: string;
  vozNavegador: string;
  /** Nome da voz e modelo do Google, usados quando `falar` é 'google'. */
  vozGoogle: string;
  modeloGoogle: string;
  velocidade: number;
  /** Em semitons, sobre a voz escolhida. Trocar de voz volta para zero. */
  tom: number;
  /** Deixa a voz de estúdio carregada enquanto a placa estiver livre. */
  semprePronta: boolean;
  /** De 0,05 a 1,5. Acima de 1, um limitador segura os picos. */
  volume: number;
  /** Servidor no padrão da OpenAI: /audio/transcriptions e /audio/speech. */
  urlLocal: string;
  modeloOuvir: string;
  modeloFalar: string;
  vozLocal: string;
}

export interface ConfigProvedor { modelo: string; url: string }

export interface Config {
  nome: string;
  primeiraVez: boolean;
  /** O Menoli da pessoa em um servidor. Vazio quando ela usa só este PC. Só muda com um clique. */
  enderecoNuvem: string;
  tema: Tema;
  /** Tamanho do núcleo na tela, de 0,6 a 1,4. */
  tamanho: number;
  /** Luz do núcleo, de 0,2 a 1,6. */
  brilho: number;
  /** Tamanho de tudo na janela do aplicativo, de 0,8 a 1,6. */
  letra: number;
  /** Guarda sozinho o que a pessoa conta e vale para depois. Desligado, só quando ela pedir. */
  aprender: boolean;
  /** Um backup por dia, e a pasta onde ele deixa uma segunda cópia. Vazia, fica só na pasta de dados. */
  copias: { automatica: boolean; pasta: string };
  /** Pode sugerir um vídeo de quem criou o projeto, com outras opções junto. */
  citarCriador: boolean;
  /** Mostrar quando sair uma versão nova dele. */
  avisarVersao: boolean;
  /** Responde sem rodeio nem sermão. É só o jeito de falar: não muda o que cada IA aceita fazer. */
  direto: boolean;
  /** Quanto a IA raciocina antes de responder. */
  pensar: Pensar;
  /** Só o tom das palavras. `jeitoMeu` é a descrição da pessoa, usada quando o jeito é 'meu'. */
  jeito: Jeito;
  jeitoMeu: string;
  /** Modo autônomo: vazio é desligado, "sempre" vale até a pessoa desligar, uma data ISO é até quando vale, "tudo" é o "Permitir tudo" e "total" é o "Acesso total". */
  autonomo: string;
  /** Pode pesquisar na web e ler páginas. No modo sem censura, a IA não usa mesmo com isto ligado. */
  internet: boolean;
  teleprompter: ConfigTeleprompter;
  /** Entrar sozinho no modo jogo quando houver um jogo em tela cheia. */
  jogoSozinho: boolean;
  /** Rodar comandos como administrador, pelo ajudante que o Windows autoriza. Só liga com clique. */
  administrador: boolean;
  /** Guardar na memória do programa os últimos textos copiados. Só liga com clique. */
  guardarCopiados: boolean;
  /** Deixar as conversas no histórico deste aparelho. As do modo sem censura nunca ficam. */
  guardarConversas: boolean;
  /** Oferecer virar rotina quando o mesmo pedido se repete em dias diferentes. */
  sugerirRotinas: boolean;
  /** Anota em disco cada ação que ele faz. */
  guardarAcoes: boolean;
  /** Anotar quais programas e janelas a pessoa usou. Só liga com clique. */
  diario: boolean;
  /** Conversa pelo Telegram. A chave do bot e quem está conectado ficam no cofre, não aqui. */
  celular: ConfigCelular;
  /** O aplicativo do celular mandando neste PC. */
  elo: ConfigElo;
  /** O Estúdio: a pasta dos modelos (vazia, fica na de dados) e com quais ele cria imagem e vídeo. Vazio, o melhor dos baixados. */
  atelie: { pasta: string; modelo: string; video: string; musica: string; efeito: string };
  /** O Escritório 3D deste PC. O endereço só muda com clique. */
  escritorio: { endereco: string; avisar: boolean };
  /** O que o cartão da reunião já traz ligado. */
  reuniao: { mic: boolean; pc: boolean };
  /** Só o jeito da legenda e o que o cartão já traz: ligar é sempre no clique. */
  legenda: ConfigLegenda;
  live: ConfigDaLive;
  /** Só a velocidade do cursor e qual câmera: ligar é sempre no clique. */
  mao: ConfigMao;
  /** A bolinha com o limite de uso da IA, no canto da janela. */
  limites: ConfigLimites;
  /** O teto do que a IA cobrada por uso pode custar no mês. */
  gasto: ConfigGasto;
  /** Os atalhos de teclado do computador inteiro. */
  teclas: ConfigTeclas;
  /** Notificação do sistema quando a janela não está na frente. */
  notificacoes: boolean;
  corpo: 'nucleo' | 'avatar';
  /** Id de uma forma pronta ou de um desenho dele. Só vale com o corpo em 'nucleo'. */
  forma: string;
  qualidade: 'leve' | 'normal' | 'alta';
  voz: ConfigVoz;
  /** Id do provedor, ou 'comandos' para funcionar só por regra, sem IA. */
  cerebro: string;
  /** Provedores tentados em ordem quando o principal falha. */
  reserva: string[];
  /** Quem dá a segunda opinião. Vazio: a primeira da reserva. */
  opiniao: string;
  provedores: Record<string, ConfigProvedor>;
  niveis: Record<string, Nivel>;
  /** Mexer em arquivos só nas pastas liberadas, ou no PC inteiro menos sistema e segredos. */
  acessoArquivos: 'pastas' | 'pc';
  pastasBusca: string[];
  /** Permite olhar a tela. Só liga com um clique, também quando a pessoa pede falando. */
  verTela: boolean;
  /** Olha a tela sem perguntar a cada foto, sempre que o pedido for sobre ela. Só vale com `verTela`. */
  telaSempre: boolean;
  /** Já houve um clique que deixa abrir a webcam quando a pessoa pedir. */
  verCamera: boolean;
  /** A câmera fica aberta, com o aviso aceso, e ele olha sem perguntar. */
  cameraSempre: boolean;
  /** Com a câmera ligada, a imagem dela aparece em um canto da tela. */
  cameraNaTela: boolean;
  /** Pode usar o mouse e o teclado, com a mãozinha à vista. */
  usarTela: boolean;
  /** Já houve um clique que deixa usar o navegador do próprio Menoli. */
  usarNavegador: boolean;
  /** Já houve um clique que deixa gravar a tela quando a pessoa pedir. */
  gravarTela: boolean;
  gravador: ConfigGravador;
  nuncaVer: string[];
  trabalhador: { agente: AgenteId; pastas: string[]; modo: ModoAgente };
  plugins: string[];
  /** Como chegar a cada um fica no cofre. Aqui, só o que serve para mostrar. Só os cliques da aba Conectores mudam isto. */
  conectores: Conector[];
}

/** Uma forma que o próprio assistente desenhou. As peças são texto, conferido de novo a cada uso. */
export interface Desenho { id: string; nome: string; pecas: string }

/** Modo gravação. Sem `fim`, está ligado. Depois de terminar fica guardado, para salvar as marcas. */
export interface Gravacao { inicio: string; fim?: string; marcas: Array<{ /** Milissegundos desde o começo. */ em: number; nota: string }>; avisos: string[] }

export interface Dados {
  config: Config;
  desenhos: Desenho[];
  tarefas: Tarefa[];
  lembretes: Lembrete[];
  compromissos: Compromisso[];
  notas: Nota[];
  /** Memória das versões até a 0.3. Hoje mora em `lembrancas`, e isto só existe para trazer o que já tinha. */
  fatos: Fato[];
  rotinas: Rotina[];
  habilidades: Habilidades;
  /** Os ajudantes que a pessoa criou. */
  agentes: Agente[];
  projetos: Projeto[];
  /** O que leva dias, e ele ajuda a fazer andar. */
  objetivos: Objetivo[];
  /** Quem a pessoa conhece: aniversário, combinados e conversas. */
  pessoas: Pessoa[];
  /** Perguntas e respostas para estudar, e quando cada uma volta. */
  baralhos: Baralho[];
  /** A olhada geral que ele dá sozinho algumas vezes por dia. */
  ronda: Ronda;
  /** O que a pessoa disse uma vez e vale para sempre. O código confere antes de cada ação. */
  regras: Regra[];
  /** Trabalhar na lista de tarefas sozinho, com a pessoa longe. */
  adiantar: Adiantar;
  /** A pausa em tudo que ele começa sem ninguém pedir, e quanto da IA ele pode gastar nisso. */
  sozinho: Sozinho;
  /** Quando a pessoa mexeu aqui por último, para contar o que ela perdeu. */
  presenca: Presenca;
  /** O que ele já sugeriu virar rotina, só por código. */
  repete: JaSugeridos;
  /** O modo foco que está valendo. */
  foco: SessaoDeFoco | null;
  /** Números que a pessoa anota: gastos, peso, quilômetros. */
  cadernos: Caderno[];
  /** As telas que ela montou, com o que quer ver sempre. */
  paineis: Painel[];
  /** As páginas que ela usa sempre, e abre pelo nome. */
  miniapps: Miniapp[];
  atividades: Atividade[];
  /** Dia da última sugestão de um vídeo do criador. */
  criadorCitadoEm?: string;
  /** A versão nova que a pessoa mandou não mostrar mais. */
  versaoDispensada?: string;
  /** A última versão que abriu estes dados, para contar quando mudou. */
  versaoUsada?: string;
  /** Tempo de conversa ao vivo já usado no dia. */
  aoVivo?: { dia: string; segundos: number };
  gravacao?: Gravacao;
}

export function novoId(): string {
  return globalThis.crypto.randomUUID().slice(0, 8);
}
