import { lerFalasDaChamada } from '../nucleo/chamada';
import { fileURLToPath } from 'node:url';
import { homedir, hostname, userInfo } from 'node:os';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { readdir, readFile, stat, statfs } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { lerRespostaDada } from '../nucleo/perguntas';
import { Assistente, type Dependencias } from '../nucleo/assistente';
import { modeloDeSom, modeloDeVideo, ONDE_FICA } from '../nucleo/atelie';
import { ErroDeLigacao } from '../nucleo/conectores/ligacao';
import { prontosDe } from '../nucleo/conectores/prontos';
import { juntarConfig } from '../nucleo/config';
import { ferramentasDoCriador } from '../nucleo/criador';
import { ferramentasDeAjuste, type Aparelhos, type Painel } from '../nucleo/ferramentas/ajustes';
import { ferramentasDoDia } from '../nucleo/ferramentas/dia';
import { falarContagem } from '../nucleo/copia';
import { Copiados } from '../nucleo/copiados';
import { ferramentasDeCopiados } from '../nucleo/ferramentas/copiados';
import { ferramentasDeDiario } from '../nucleo/ferramentas/diario';
import { ferramentasDeVersao } from '../nucleo/ferramentas/versao';
import { ferramentasDeDiagnostico, laudo, pontos, type Ponto } from '../nucleo/ferramentas/diagnostico';
import { ferramentaDeOpiniao } from '../nucleo/ferramentas/opinioes';
import { contarVersao, maisNova, paginaDa, sistemaDo, Versoes, type JeitoDeAtualizar } from '../nucleo/versao';
import { discoCheio } from '../nucleo/ferramentas/pc';
import { ferramentasDeCopia } from '../nucleo/ferramentas/copias';
import { copiar, VigiaDeCopia } from './copiados';
import { DiarioDoPc } from './diario';
import { AJUDA_NO_CELULAR, instrucaoDoCelular, naoTemNoCelular } from '../nucleo/celular';
import { AJUDA_PELO_ELO, instrucaoDoElo, naoTemPeloElo, PORTA_DO_ELO } from '../nucleo/elo';
import { Celular, DepositoDoCelular, RegistroDoCelular } from './celular';
import { Elo, RegistroDoElo } from './elo';
import { ferramentaDeMandar } from './ferramentas/celular';
import { ouvirRecado, SEM_AUDIO } from './voz/recado';
import { ferramentasDeMemoria } from '../nucleo/ferramentas/memoria';
import { caminhosDaLembranca, resumirMemoria, type Rastro } from '../nucleo/lembrancas';
import { daParaVer } from '../nucleo/previa';
import type { Miniapp } from '../nucleo/miniapps';
import { ModoJogo } from '../nucleo/jogo';
import { CortadorDeSilencios } from './silencios';
import { duracaoFalada, ferramentasDeSilencio } from './ferramentas/silencios';
import { ferramentasDeJogo } from '../nucleo/ferramentas/jogo';
import { ferramentasDeCaptura, resultadoDoGravado } from '../nucleo/ferramentas/captura';
import { ferramentasDeGravacao } from '../nucleo/ferramentas/gravacao';
import { sugerirComando } from '../nucleo/conferir';
import { MAX_NO_FUNDO, Palco, pedeSegundoPlano } from '../nucleo/palco';
import { comandoGrave } from '../nucleo/perigo';
import { gravando, guardarAviso } from '../nucleo/gravacao';
import { Gatilhos, type programasDoPc } from './gatilhos';
import { ferramentasDeRotinas } from '../nucleo/ferramentas/rotinas';
import { Agentes, configDoAgente, DepositoComOutraIa, type TrabalhoDeAgente } from '../nucleo/agentes';
import type { QualIa } from '../nucleo/qualIa';
import { modoDeAgora, quadroDaMemoria, quadroDeEstado, quadroDePermissoes, quadroDosAjustes, quadroDosConectores } from '../nucleo/quadrosDoTerminal';
import { ferramentasDosConectores } from '../nucleo/ferramentas/conectores';
import { ferramentasDosAgentes, mexerNosAgentes } from '../nucleo/ferramentas/agentes';
import { ferramentaDeEtapas } from '../nucleo/ferramentas/etapas';
import { ferramentaDePerguntas } from '../nucleo/ferramentas/perguntas';
import { ferramentasDeHabilidades, mexerNasHabilidades } from '../nucleo/ferramentas/habilidades';
import { paraTela } from '../nucleo/habilidades';
import { ferramentasDeAprender } from '../nucleo/ferramentas/aprender';
import { Aprendiz, type JanelaVista } from '../nucleo/aprender';
import { ferramentasDeReuniao } from '../nucleo/ferramentas/reuniao';
import { MAX_RECADO } from '../nucleo/recados';
import { destinoDaTarefa, ordemFalada, pedacoPara, resumirReuniao, type Canal } from '../nucleo/reuniao';
import { arquivosDeReuniao, ReuniaoDoPc } from './reuniao';
import { ferramentasDeLegenda } from '../nucleo/ferramentas/legenda';
import { SISTEMA_DA_LEGENDA } from '../nucleo/legenda';
import { LegendaDoPc } from './legenda';
import { InterpreteDoPc } from './interprete';
import { ENDERECO_DO_YOUTUBE, LiveDoYoutube } from './live';
import { ferramentaDaLive } from '../nucleo/ferramentas/live';
import { PROVEDOR_YOUTUBE, type EstadoDaLive } from '../nucleo/live';
import { ehLingua } from '../nucleo/interprete';
import { ferramentasDaCamera } from '../nucleo/ferramentas/camera';
import { ferramentasDaMao } from '../nucleo/ferramentas/mao';
import { MaoDoPc } from './mao';
import { GravadorDaTela } from './gravador';
import { ImpressoraDoPc, type TirarPrint } from './print';
import { gravadorAberto, WebcamDoPc } from './webcam';
import { MaozinhaDoPc } from './maozinha';
import { NavegadorDoPc, type QuemVe } from './navegador';
import { Andamento, mexerNoQuadro, quadro, type PedidoNoQuadro } from '../nucleo/andamento';
import { COR_DO_TEMA, lerMexida } from '../nucleo/navegador';
import { CuidarDosObjetivos } from '../nucleo/cuidarDosObjetivos';
import { ferramentaDeAcompanhar } from '../nucleo/ferramentas/acompanhar';
import { ferramentasDeObjetivos } from '../nucleo/ferramentas/objetivos';
import { ehDeObjetivo, objetivosParaTela } from '../nucleo/objetivos';
import { CuidarDaRonda } from '../nucleo/cuidarDaRonda';
import { AJUDANTE_DA_RONDA } from '../nucleo/ronda';
import { ferramentasDePessoas, mexerNasPessoas } from '../nucleo/ferramentas/pessoas';
import { ferramentasDeCartoes } from '../nucleo/ferramentas/cartoes';
import { MesaDeEstudo } from '../nucleo/estudo';
import { ferramentasDasRegras, mexerNasRegras, regrasNaTela, type PartesDasRegras } from '../nucleo/ferramentas/regras';
import { noSite, julgar, recusa, sitesProibidos, type CercasDasRegras } from '../nucleo/regras';
import { cercasNoDisco } from './cercas';
import { ferramentasDaRonda } from '../nucleo/ferramentas/ronda';
import { avisoDeFora, ferramentaDeAdiantar, ferramentaDoQueAconteceu } from '../nucleo/ferramentas/fora';
import { AJUDANTE_DA_LISTA, LONGE_MS } from '../nucleo/adiantar';
import { CuidarDaLista } from '../nucleo/cuidarDaLista';
import { soTrabalho } from '../nucleo/fechamento';
import { chegou, estaFora, foraParaTela, novidades } from '../nucleo/fora';
import { CuidarDoQueRepete } from '../nucleo/cuidarDoQueRepete';
import { CuidarDoFoco, focoParaTela } from '../nucleo/foco';
import { ferramentasDeFoco } from '../nucleo/ferramentas/foco';
import { VigiaDoFoco } from './foco';
import { falarAgenda } from '../nucleo/rotinas';
import { argsDaRotina, serveComando, serveSemComando } from '../nucleo/repete';
import { comEspera, emFolga, esperaDe, type Espera } from '../nucleo/sozinho';
import { ferramentaDoSozinho } from '../nucleo/ferramentas/sozinho';
import { ferramentasDePaineis } from '../nucleo/ferramentas/paineis';
import { DA_JANELA, MAX_EXTRATO } from '../nucleo/extrato';
import { LeitorDeExtrato } from './extrato';
import { abrirPainel, paineisNaTela } from '../nucleo/paineis';
import { AJUDANTE_DOS_PAINEIS, CuidarDosPaineis } from '../nucleo/cuidarDosPaineis';
import { ferramentasDoNavegador } from '../nucleo/ferramentas/navegador';
import { ferramentasDaMaozinha } from '../nucleo/ferramentas/maozinha';
import { CarregadorDoWindows, type Carregador } from './maoWindows';
import { ferramentasDeAcesso } from '../nucleo/ferramentas/acessos';
import { ferramentasDeForma } from '../nucleo/ferramentas/formas';
import { escolherJanelas, ferramentasDeJanelas, nomeDaJanela, type Janelas } from '../nucleo/ferramentas/janelas';
import type { AcaoDaMinhaJanela, RespostaDaMinhaJanela } from '../nucleo/minhaJanela';
import type { ConfigTeclas, EstadoDasTeclas } from '../nucleo/teclas';
import { Avisos, semTexto, type ParaAvisar } from '../nucleo/avisos';
import { ferramentasDoMedico } from '../nucleo/ferramentas/medico';
import { BUSCADORES_COM_CHAVE } from '../nucleo/internet';
import { ferramentasDeConsulta } from '../nucleo/ferramentas/consultas';
import { ferramentasDaInternet } from '../nucleo/ferramentas/internet';
import { MAX_IMAGEM_PRONTA } from '../nucleo/edicao';
import { ferramentasDeMidia } from '../nucleo/ferramentas/midia';
import { VigiaDoEscritorio } from '../nucleo/escritorio';
import { ferramentasDoEscritorio } from '../nucleo/ferramentas/escritorio';
import { ferramentasDoPc } from '../nucleo/ferramentas/pc';
import { ferramentaDeVigiarPagina, PaginasVigiadas, paginasNaTela } from '../nucleo/ferramentas/paginasVigiadas';
import { ferramentasDeVigia, Vigia } from '../nucleo/ferramentas/vigia';
import { ferramentaDeComparar } from '../nucleo/ferramentas/comparar';
import { lerParaVigiar, type Leitura } from '../nucleo/paginasVigiadas';
import { ErroFerramenta, Registro, type Ferramenta } from '../nucleo/ferramentas/registro';
import { naNuvem } from '../nucleo/nuvem';
import type { DaEscuta, DoCliente, DoServidor, EstadoEstudio, Retrato } from '../nucleo/protocolo';
import { CATALOGO, provedorPorId } from '../nucleo/provedores/catalogo';
import { ErroProvedor, type Provedor, type Uso } from '../nucleo/provedores/tipos';
import type { DepositoEmArquivo } from './armazenamento';
import { estaDentro } from './caminhos';
import { Atualizador } from './atualizar';
import { Busca } from './busca';
import { pedirJson, QUEM_PEDE } from '../nucleo/pesquisa';
import { Ditado, type Escritor } from './ditado';
import { EscritorDoWindows } from './escritorWindows';
import { Cofre } from './cofre';
import { MidiaDoPc } from './midia';
import { ferramentasDeImagens, ImagensDaConversa } from './ferramentas/imagens';
import { ferramentaDePdf } from './ferramentas/pdf';
import { textoCorridoDoPdf } from './lerPdf';
import { Estudio, type PartesDoEstudio } from './ligarEstudio';
import { produtosDe } from '../nucleo/comparar';
import { linksDoHtml } from '../nucleo/links';
import { htmlDe, lerPagina, montadaDepois, type Baixado } from '../nucleo/pagina';
import { baixar } from './rede';
import { CopiasDoProjeto } from './copiaDoProjeto';
import { Copias, MAX_COPIA } from './copias';
import { ferramentasDeArquivos, procurarNomes, textoPeloNome } from './ferramentas/arquivos';
import { ferramentasDeFaxina } from './ferramentas/faxina';
import { Entregas } from './entregas';
import { ferramentaDeEntregar } from './ferramentas/entregar';
import { ferramentasDePrevia } from './ferramentas/previa';
import type { Imprimir } from './documentos';
import { ferramentasDeMexer } from './ferramentas/mexer';
import { paraLixeira, tamanhoDaLixeira } from './lixeira';
import { ListaVista } from './ferramentas/assunto';
import { Lugares, naPasta } from './lugares';
import { OlhosDoPc, proibida } from './tela';
import { ferramentasDeTela } from '../nucleo/ferramentas/tela';
import { PcDeVerdade } from './ferramentas/computador';
import { JanelasDoPc } from './ferramentas/janelas';
import { OlheiroDoPc } from './ferramentas/vigia';
import { armazemDePaginas } from './paginasVigiadas';
import { MedicoDoPc } from './ferramentas/medico';
import { EscritorioDoPc } from './escritorio';
import { esconderChaves } from '../nucleo/provedores/compativel';
import { ferramentasDeServico, Servicos } from './ferramentas/servicos';
import { ferramentasDeCodigo } from './ferramentas/codigo';
import { ferramentasDoGitHub } from './ferramentas/github';
import { ferramentasDeTerminal } from './ferramentas/terminal';
import { ComandosProntos, Terminal } from './terminal';
import { CAMINHO_DA_VOLTA } from '../nucleo/conectores/conta';
import { Conectores, mexerNosConectores, paginaDaVolta } from './conectores';
import { MAX_EXTENSAO } from './extensoes';
import { olhosDePdf, PAGINAS_POR_VEZ } from './pdfDigitalizado';
import { Plugins } from './plugins';
import { acharGh } from './github';
import { acharNoPath } from './processos';
import { acharAgente, NOMES_AGENTES, procurarCodexDoApp } from './provedores/agentes';
import { criarProvedor } from './provedores/criar';
import { ContaDasIas } from '../nucleo/gastoComIa';
import { textoDoAviso } from '../nucleo/limites';
import { ferramentasDeLimites } from '../nucleo/ferramentas/limites';
import { gravarSeguro } from './arquivoSeguro';
import { LimitesDoPc, type LigacoesDosLimites } from './limites';
import { GuardadoDosMiniapps, miniappDoArquivo, miniappsNaCopia, miniappsNoDisco, PedidosDosMiniapps } from './miniapps';
import { ferramentasDeMiniapps } from '../nucleo/ferramentas/miniapps';
import { PaginasDoAplicativo } from './paginasEscondidas';
import { Previas } from './previa';
import { ProvaDePaginas } from './provaDaPagina';
import { cabecalhos, hostCerto, origemCerta, tokenCerto } from './seguranca';
import { InstaladorDeVozes, instaladoresDeEstudio, MODELO_DONO, MODELO_MAO, vozesInstaladas } from './voz/modelos';
import { VozDoDono } from './voz/dono';
import { Administrador } from './administrador';
import type { ComandoNoPc } from './comandoNoPc';
import type { ComandoNoUnix } from './comandoNoUnix';
import { Terminais, type PartesDosTerminais } from './linhaDeComando';
import { conferirAnexos, conferirImagens, MAX_ANEXO, MAX_ANEXOS, MAX_ESCRITO, MAX_IMAGEM, MAX_IMAGENS } from '../nucleo/anexos';
import { IMAGENS, MAX_FOLHAS } from '../nucleo/midia';
import { semConversa } from '../nucleo/erro';
import { nomeDaVoz, VELOCIDADE } from '../nucleo/ajustes';
import { SEM_CENSURA, soDestePc, vozQueSai, type EstadoSemCensura } from '../nucleo/semCensura';
import { OllamaSemCensura } from './semCensura';
import { separarAtivacao } from '../nucleo/texto';
import { MAX_FILME_BYTES } from '../nucleo/filmagem';
import { MusicasDoPc } from './musicas';
import { VideosDoPc } from './videos';
import { amostras, vozesProntas } from '../nucleo/narracao';
import { comoSeFala } from '../nucleo/porExtenso';
import { pacoteDaVoz, PACOTES, VOZ_LEVE_PADRAO, vozLeveParecida, VOZES, type PacoteId } from '../nucleo/vozes';
import { abrirWav, pcDeVerdade, VozEstudio } from './voz/estudio';
import { VigiaDeJogo, VozPronta } from './voz/pronta';
import { comNomeFalado, MotorDeVoz } from './voz/motor';
import { Conversas, paraATela } from '../nucleo/conversas';
import { ferramentasDeConversas } from '../nucleo/ferramentas/conversas';
import { mexerNasConversas } from '../nucleo/telaDeConversas';
import { ferramentasDosProjetos, mexerNosProjetos, type PartesDosProjetos } from '../nucleo/ferramentas/projetos';
import { ConversasNaPasta } from './conversas';
import { AcoesNaPasta } from './acoesFeitas';
import { ferramentasDeAcoesFeitas } from '../nucleo/ferramentas/acoesFeitas';
import { FILTROS, paraPlanilha, PASSOS_POR_VEZ, type PedidoDeAcoes } from '../nucleo/acoesFeitas';
import { ComandosDoProjeto } from './comandosDoProjeto';
import { lerGuiaDaPasta, mesmoNome } from './projetos';
import { guardarProjeto, lerProjeto, projetoDaPasta } from '../nucleo/projetos';
import { normalizar } from '../nucleo/texto';
import { ENDERECO_AO_VIVO, podeAoVivo, PROVEDOR_AO_VIVO } from '../nucleo/aoVivo';
import { PROVEDOR_VOZ_GOOGLE, VOZES_GOOGLE } from '../nucleo/vozGoogle';
import { ENDERECO_GOOGLE, falarGoogle, modelosDeVozGoogle, TAXA_GOOGLE } from './voz/google';
import { ConversaAoVivo, type TemposAoVivo } from './voz/aoVivo';
import { ErroVoz, falar, listarVozes, transcrever } from './voz/local';
import { ouvirPalavras } from './voz/palavras';

export interface Opcoes {
  deposito: DepositoEmArquivo;
  cofre: Cofre;
  token: string;
  versao: string;
  /** Olhar de tempos em tempos se saiu uma versão nova. */
  olharVersao?: true;
  /** Trocado nos testes, para não falar com o GitHub. */
  pegarVersao?(url: string, sinal: AbortSignal): Promise<unknown>;
  /** O aplicativo instalado troca a própria versão. Fora dele, a pessoa baixa pelo navegador. */
  atualizar?: { jeito: JeitoDeAtualizar; instalar(arquivo: string): void; /** Trocados nos testes, que não falam com o GitHub. */ buscar?(url: string, sinal: AbortSignal): Promise<Response>; confiavel?(url: string): boolean };
  pastaDados: string;
  /** Só os testes trocam, para o Windows não mostrar o aviso. */
  administrador?: Administrador;
  /** Põe e tira o comando `menoli` do terminal da pessoa. */
  comando?: ComandoNoPc | ComandoNoUnix;
  /** Trocado nos testes, que rodam sem os modelos de voz. */
  trabalhadorDeVoz?: URL;
  /** Trocado nos testes: há um jogo em tela cheia agora? */
  jogoAberto?: () => boolean;
  /** Só nos testes, para não mexer na área de transferência de verdade. */
  areaDeCopia?: { vigia(aoCopiar: (texto: string) => void): Pick<VigiaDeCopia, 'existe' | 'ligar' | 'fechar'>; copiar(texto: string): Promise<void> };
  /** Trocado nos testes, para os avisos não demorarem. */
  olharEscritorioMs?: number;
  /** Só nos testes: o programa que cria imagem e a medida da placa. */
  estudio?: PartesDoEstudio['motor'];
  /** Só nos testes: a voz que narra. */
  narrar?: Partial<NonNullable<PartesDoEstudio['narrar']>>;
  /** Só nos testes: quem responde sobre o limite, no lugar dos programas de verdade. */
  limites?: Partial<Pick<LigacoesDosLimites, 'programa' | 'claude' | 'codex'>>;
  /** Só nos testes: quem responde no lugar do YouTube. */
  youtube?: typeof fetch;
  /** Quem busca a lista de preços das IAs. */
  precos?: (url: string, sinal: AbortSignal) => Promise<Response>;
  /** Só os testes trocam: a pasta temporária deles fica em um lugar que o app não abre. */
  lugares?: Lugares;
  diario?: DiarioDoPc;
  /** O aplicativo de janela esconde a janelinha antes de cada foto da tela. */
  semMini?: (sim: boolean) => Promise<void>;
  /** A parte do aplicativo que abre a câmera para o controle com a mão. Fora do aplicativo para Windows, não existe. */
  camera?: { mandar(m: unknown): void; /** Pede uma foto da webcam à janelinha do aplicativo. */ foto(m: unknown): void; /** Trocado nos testes. */ carregador?: () => Carregador };
  /** Trocado nos testes: os programas abertos, no formato do tasklist. */
  programas?: () => Promise<string>;
  /** Trocados nos testes: de onde vêm as páginas vigiadas, e de quanto em quanto tempo olhar se alguma venceu. */
  baixarPagina?: (url: string, sinal: AbortSignal) => Promise<Baixado>;
  olharPaginasMs?: number;
  olharRepeteMs?: number;
  /** Trocado nos testes: quem diz que janela está na frente. */
  olheiro?: () => import('node:child_process').ChildProcess;
  /** Trocado nos testes: conta quais programas estão abertos, para as rotinas que esperam por um. */
  abertos?: typeof programasDoPc;
  /** Fala com a mãozinha desenhada na tela. Fora do aplicativo para Windows, não existe. */
  maozinha?: (m: unknown) => void;
  /** Fala com a janela do navegador do Menoli. Fora do aplicativo, não existe. */
  navegador?: (m: unknown) => void;
  /** Abre uma página escondida, com JavaScript e sem nada da pessoa. Só no aplicativo de janela. */
  paginas?: (m: unknown) => void;
  /** Fala com a janela escondida que grava a tela. Fora do aplicativo para Windows, não existe. */
  gravador?: (m: unknown) => void;
  /** Põe um print na área de transferência. Só o aplicativo faz. */
  copiarImagem?: (caminho: string) => Promise<boolean>;
  /** A imagem que está copiada, em PNG. Nulo quando não tem. */
  lerImagemCopiada?: () => Promise<Uint8Array | null>;
  /** Transforma uma página em PDF. Só o aplicativo sabe. */
  imprimir?: Imprimir;
  /** Mexe na janela do próprio Menoli. Só o aplicativo sabe. */
  minhaJanela?: (acao: AcaoDaMinhaJanela) => Promise<RespostaDaMinhaJanela>;
  /** Os atalhos do computador inteiro e a barra rápida. Só o aplicativo sabe. */
  teclas?: { valer(t: ConfigTeclas): void; livres(teclas: string): Promise<boolean>; barra(): void };
  /** Notificação do sistema. Só o aplicativo mostra, e só com a janela fora da frente. */
  notificar?: (a: ParaAvisar) => void;
  /** Trocado nos testes, para nenhuma foto de verdade ser tirada. */
  tirarPrint?: TirarPrint;
  pastaWeb: string;
  /** Mora em um servidor, e a pessoa fala com ele por uma página: fechar a página não para nada. */
  nuvem?: true;
  pastasPlugins: Array<{ pasta: string; origem: 'exemplo' | 'seu' }>;
  origemDev?: string;
  pc?: PcDeVerdade;
  /** Trocado nos testes, para nenhuma janela de verdade ser mexida. */
  janelas?: Janelas;
  /** Trocado nos testes, para nada ser digitado de verdade. */
  escritor?: Escritor;
  sistema?: NodeJS.Platform;
  /** Trocados nos testes, para não falar com o Google. */
  enderecoVozGoogle?: string;
  enderecoAoVivo?: string;
  temposAoVivo?: Partial<TemposAoVivo>;
  /** Trocado nos testes, para não depender da internet. */
  buscarLista?: (url: string, sinal: AbortSignal) => Promise<string>;
  /** Trocado nos testes, para não falar com o Telegram. */
  enderecoTelegram?: string;
  /** Só nos testes: a porta do celular em um lugar livre deste PC. */
  portaDoElo?: number;
  ondeDoElo?: string;
}

const TIPOS: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm',
};
/** Costumam ser o nome da pessoa, e aparecem no meio das mensagens de erro. */
const nomesDestePc = (): string[] => { try { return [userInfo().username, hostname()]; } catch { return [hostname()]; } };

/** Quanto a resposta espera uma voz que ainda está carregando. */
const ESPERA_FRIA_MS = 3000;
/** Sem som do Google até aqui, a voz do PC assume. */
const ESPERA_GOOGLE_MS = 8000;
const GOOGLE_PARADO_MS = 5 * 60_000;
/** A notificação chama a pessoa de volta: dois minutos era pouco para quem está em outro programa. */
const ESPERA_O_SIM = 10 * 60_000;
/** Quanto o Tab do terminal espera os conectores. */
const PRAZO_DO_TAB = 4000;
const MAX_PERDIDOS = 20;
const INTERPRETANDO = 'O intérprete está ligado. Encerre ele e peça de novo.';
const UMA_HORA = 3_600_000;
/** A tela abriu a ligação e não disse nada a tempo. Em um PC lento é só isso, então ela tenta de novo: só um token errado (4401) é definitivo. */
const DEMOROU = 4408;
const MAX_AUDIO = 12 * 1024 * 1024;
const MAX_PDF = 40 * 1024 * 1024;
/** Um minuto de som, com folga. */
const MAX_PEDACO = 2 * 1024 * 1024;
/** Os únicos arquivos da página que rodam WebAssembly fora da leitura da mão: o que faz MP3 e o que abre imagem de dentro de PDF. */
const CONVERSOR = /^\/assets\/(?:converter|pdf\.worker\.min)-[\w-]+\.m?js$/;
/** Cada pedaço de um arquivo que a página converteu. */
const MAX_DO_ARQUIVO_NOVO = 16 * 1024 * 1024;
const MAX_VISTO = MAX_IMAGEM * MAX_FOLHAS + 3 * 1024 * 1024;

/** Ordens que levam a pessoa para outra conversa: a de agora continua atrás. */
const VAI_PARA_OUTRA = new Set(['abrir_conversa', 'nova_conversa', 'conversa_temporaria', 'abrir_projeto', 'sair_do_projeto']);
class PedidoRuim extends Error { constructor(readonly status: number, m: string) { super(m); } }

async function corpo(req: IncomingMessage, max: number): Promise<Buffer> {
  const partes: Buffer[] = [];
  let total = 0;
  for await (const p of req as AsyncIterable<Buffer>) {
    total += p.length;
    if (total > max) throw new PedidoRuim(413, 'Grande demais.');
    partes.push(p);
  }
  return Buffer.concat(partes);
}

async function lerNaInternet(url: string, sinal: AbortSignal): Promise<string> {
  const r = await fetch(url, { signal: AbortSignal.any([sinal, AbortSignal.timeout(8000)]), redirect: 'error' });
  if (!r.ok) throw new Error('lista indisponível');
  return (await r.text()).slice(0, 500_000);
}

const MAX_NA_PLANILHA = 20_000;
/** O que a tela mandou, conferido. */
function pedidoDeAcoes(m: unknown): PedidoDeAcoes {
  const p = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>;
  const dia = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  return {
    busca: typeof p.busca === 'string' ? p.busca.slice(0, 200) : '', filtro: typeof p.filtro === 'string' && Object.hasOwn(FILTROS, p.filtro) ? p.filtro as PedidoDeAcoes['filtro'] : 'tudo',
    ...(dia(p.de) ? { de: p.de } : {}), ...(dia(p.ate) ? { ate: p.ate } : {}), ...(typeof p.antes === 'string' && !Number.isNaN(Date.parse(p.antes)) ? { antes: p.antes } : {}),
  };
}

export class Aplicativo {
  readonly http: Server;
  porta = 0;
  /** Cabe uma mensagem com todos os anexos no limite, até com cada letra ocupando 6 bytes. */
  private readonly ws = new WebSocketServer({ noServer: true, maxPayload: Math.max(MAX_ANEXO * MAX_ANEXOS * 6 + MAX_IMAGEM * MAX_IMAGENS + 256 * 1024, MAX_COPIA * 1.5) });
  private readonly clientes = new Set<WebSocket>();
  /** O que cada janela disse sobre passar vídeo para MP4. */
  private readonly sabeMp4 = new WeakMap<WebSocket, boolean>();
  private readonly registro: Registro;
  private readonly servicos: Servicos;
  private readonly equipe: Agentes;
  private readonly objetivos: CuidarDosObjetivos;
  private readonly ronda: CuidarDaRonda;
  private readonly paineis: CuidarDosPaineis;
  private readonly lista: CuidarDaLista;
  private readonly repete: CuidarDoQueRepete;
  private readonly foco: CuidarDoFoco;
  private readonly vigiaDoFoco: VigiaDoFoco;
  private readonly pastaDoAgente: (dita: string) => Promise<string>;
  private readonly terminal = new Terminal(() => this.agendarRetrato(), (c) => this.comandosProntos.chegou(c));
  private readonly comandosProntos = new ComandosProntos({ saida: (n) => this.terminal.saida(n), nome: (c) => esconderChaves(c).slice(0, 120), naFrente: () => this.assistente });
  private readonly administrador: Administrador;
  /** Quem está usando o comando `menoli`. */
  private readonly terminais: Terminais;
  private readonly busca: Busca;
  private readonly midia: MidiaDoPc;
  private readonly plugins: Plugins;
  private readonly conectores: Conectores;
  private readonly copias: Copias;
  private readonly copiasDoProjeto = new CopiasDoProjeto();
  private readonly palco: Palco;
  /** Em que pé está cada pedido, de qualquer conversa, para a tela Acompanhar. */
  private readonly andamento = new Andamento({ mudou: () => this.agendarRetrato() });
  private cenas = 0;
  /** Quem está na tela. Quem ficou atrás continua no palco. */
  private readonly cercas: CercasDasRegras;
  private readonly comandosDoProjeto = new ComandosDoProjeto(() => this.agendarRetrato(), Date.now, (p) => this.lugares.livreDeRegra(p));
  private get assistente(): Assistente { return this.palco.assistente; }
  private readonly pc: PcDeVerdade;
  private readonly janelas = new JanelasDoPc();
  private readonly vigia: Vigia;
  private readonly paginas: PaginasVigiadas;
  private readonly lerLoja: (url: string, sinal: AbortSignal) => Promise<Leitura>;
  private readonly aprendiz: Aprendiz;
  private readonly vozes: InstaladorDeVozes;
  private readonly estudio: Record<PacoteId, InstaladorDeVozes>;
  private readonly vozEstudio: VozPronta;
  private readonly silencios = new CortadorDeSilencios({
    mudou: () => this.agendarRetrato(),
    terminou: (r) => {
      if ('erro' in r) return this.emitir({ tipo: 'aviso', titulo: 'Corte de silêncios', texto: `Não consegui cortar ${r.nome}. ${r.erro}`, falar: true, tom: 'erro' });
      this.o.deposito.lembrancas.seguirRastro([{ fez: 'criou', caminho: r.destino }], 'cortar os silêncios', new Date());
      this.emitir({ tipo: 'aviso', titulo: 'Silêncios cortados', texto: `${basename(r.destino)} está pronto, com ${duracaoFalada(r.analise.fica)}. Para ver, diga "abre o que você criou".`, falar: true, tom: 'ok' });
    },
  });
  private readonly vigiaDeJogo = new VigiaDeJogo();
  private readonly gatilhos: Gatilhos;
  private readonly jogo = new ModoJogo((oque, avisos) => this.verJogo(oque === 'entrou', avisos));
  private readonly copiados = new Copiados(() => this.agendarRetrato());
  private readonly diario: DiarioDoPc;
  private readonly celular: Celular;
  private readonly elo: Elo;
  private readonly vigiaDeCopia: Pick<VigiaDeCopia, 'existe' | 'ligar' | 'fechar'>;
  private readonly motor: MotorDeVoz;
  /** As conexões de som da reunião que estão abertas. */
  private readonly sonsDaReuniao = new Set<WebSocket>();
  private readonly microfone = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  /** Uma por vez: duas conversas juntas gastariam em dobro. */
  private aoVivo: ConversaAoVivo | null = null;
  readonly conversas: Conversas;
  private readonly mesa: MesaDeEstudo;
  private readonly acoes: AcoesNaPasta;
  private readonly projetos: Omit<PartesDosProjetos, 'mostrar'>;
  /** Depois de uma falha, a voz do PC assume e o Google só é tentado de novo mais tarde. */
  private googleParadoAte = 0;
  private googleAvisado = false;
  private readonly relogios: NodeJS.Timeout[] = [];
  private readonly versoes: Versoes;
  private readonly escritorio: EscritorioDoPc;
  private readonly vigiaDoEscritorio = new VigiaDoEscritorio();
  private olhandoEscritorio = false;
  private teclas: EstadoDasTeclas | null = null;
  private readonly avisos = new Avisos();
  private notificando: Promise<void> = Promise.resolve();
  private aparelhos: Aparelhos = { microfones: [], iniciaSozinho: null, noAplicativo: false };
  private agendado: NodeJS.Timeout | null = null;
  private esperaIa: NodeJS.Timeout | undefined;
  private rascunho = '';
  private agentes: Retrato['agentes'] = [];
  private filaConfig: Promise<void> = Promise.resolve();
  private readonly livre: OllamaSemCensura;
  private readonly dono: VozDoDono;
  private readonly modeloDono: InstaladorDeVozes;
  private readonly olhos: OlhosDoPc;
  private semCensura: EstadoSemCensura & { ferramentas: boolean } = { modelo: '', estado: 'desligado', ferramentas: false };
  private ligandoLivre: AbortController | null = null;
  private gravava: boolean;
  private readonly atualizador: Atualizador;
  /** A primeira vez aberto em uma versão mais nova. */
  private atualizou: { versao: string; pagina: string } | null = null;
  private readonly ditado: Ditado;
  private readonly reuniao: ReuniaoDoPc;
  private readonly legenda: LegendaDoPc;
  private readonly interprete: InterpreteDoPc;
  private readonly live: LiveDoYoutube;
  /** De onde vem o som da legenda e do intérprete: a tela em que a pessoa clicou. */
  private readonly sons: { legenda: WebSocket | null; interprete: WebSocket | null } = { legenda: null, interprete: null };
  private readonly mao: MaoDoPc;
  private readonly webcam: WebcamDoPc;
  /** Só na nuvem. */
  private readonly entregas: Entregas | null;
  private readonly guardado: GuardadoDosMiniapps;
  private readonly pedidosDosMiniapps: PedidosDosMiniapps;
  private readonly previas = new Previas((previa) => this.emitir({ tipo: 'previa_mudou', previa }), {
    de: (caminho) => miniappDoArquivo(this.o.deposito.ler().miniapps, caminho), guardado: (id) => this.guardado.ler(id),
    internet: (id, sim) => this.mudarMiniapp(id, ({ internet: _i, ...m }) => ({ ...m, ...(sim ? { internet: true as const } : {}) })),
  });
  private readonly provas = new ProvaDePaginas({ previas: this.previas, emitir: (m) => this.emitir(m), temTela: () => [...this.clientes].some((c) => c.readyState === c.OPEN) });
  private readonly escondidas: PaginasDoAplicativo | null;
  private readonly maozinha: MaozinhaDoPc;
  private readonly navegador: NavegadorDoPc;
  private readonly gravador: GravadorDaTela;
  /** Prints e vídeos salvos desde que ele abriu, pelo nome: é o que os botões da conversa podem abrir. */
  private readonly capturas = new Map<string, string>();
  private readonly atelie: Estudio;
  private readonly modeloMao: InstaladorDeVozes;
  private resumindo: AbortController | null = null;
  private procurandoNomes: AbortController | null = null;
  private readonly lugares: Lugares;
  private readonly extratos: LeitorDeExtrato;
  private readonly limites: LimitesDoPc;
  private limitesVistos = 0;
  private readonly conta: ContaDasIas;
  private contaGuardada = '';

  constructor(private readonly o: Opcoes) {
    const { deposito, cofre } = o;
    this.pc = o.pc ?? new PcDeVerdade();
    // No Windows, ler o menu Iniciar leva segundos: melhor já saber quando pedirem o primeiro programa.
    if (!o.pc && process.platform === 'win32') setTimeout(() => this.pc.aquecer(), 20_000).unref();
    this.escritorio = new EscritorioDoPc({ endereco: () => deposito.ler().config.escritorio.endereco, abrirNavegador: async (url) => { await this.pc.abrirEndereco(url); }, nomes: nomesDestePc() });
    const pastaVozes = () => deposito.ler().config.voz.pastaModelos || join(o.pastaDados, 'vozes');
    const mudou = () => this.emitir({ tipo: 'vozes', vozes: this.vozes.estado(), estudio: this.estadoEstudio() });
    this.vozes = new InstaladorDeVozes(pastaVozes, mudou);
    this.estudio = instaladoresDeEstudio(pastaVozes, mudou);
    // Outro programa lê os áudios de referência, e ele não enxerga dentro do pacote do aplicativo.
    const referencias = fileURLToPath(new URL('../vozes/', import.meta.url)).replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
    const placa = { ...pcDeVerdade, ...(o.programas ? { programas: o.programas } : {}), jogando: () => gravando(deposito.ler()) || this.jogo.ligado || this.jogoAberto() };
    const carregando = (sim: boolean) => this.emitir({ tipo: 'carregando_voz', sim });
    this.vozEstudio = new VozPronta(() => new VozEstudio(pastaVozes, o.pastaDados, referencias, placa, carregando, () => deposito.ler().config.voz.semprePronta), placa);
    this.motor = new MotorDeVoz(pastaVozes, () => deposito.ler().config.nome, o.trabalhadorDeVoz ?? new URL('./trabalhador.js', import.meta.url));
    this.servicos = new Servicos(() => this.agendarRetrato(), (s) => {
      if (s.estado === 'pronto' && s.modo === 'editar') deposito.lembrancas.seguirServico(NOMES_AGENTES[s.agente], s.pasta, s.pedido);
      this.emitir({
        tipo: 'aviso', falar: true, tom: s.estado === 'erro' ? 'erro' : 'ok',
        titulo: `${NOMES_AGENTES[s.agente]} ${s.estado === 'erro' ? 'parou com erro' : 'terminou'}`,
        texto: s.estado === 'erro' ? `O serviço "${s.pedido.slice(0, 80)}" deu erro.` : `Terminei o serviço "${s.pedido.slice(0, 80)}".${s.negadas ? ` ${s.negadas} ações foram negadas pelas permissões.` : ''}`,
      });
    });
    this.ditado = new Ditado({
      escritor: o.escritor ?? new EscritorDoWindows(), ...(o.sistema ? { sistema: o.sistema } : {}),
      semOuvir: () => {
        const { voz } = deposito.ler().config;
        if (voz.ouvir !== 'embutido' || !this.vozes.estado().instaladas) return 'O ditado usa a escuta do aplicativo, que roda neste PC. Escolha ela em Configurações, na aba Voz.';
        return voz.mutado ? 'O microfone está mutado. Ligue ele no alto da tela e peça de novo.' : '';
      },
      nome: () => { const c = deposito.ler().config; return { nome: c.nome, grafias: c.voz.grafias }; },
      aoMudar: () => this.agendarRetrato(),
      aoDesligar: (motivo) => this.emitir({ tipo: 'aviso', titulo: 'Ditado desligado', texto: motivo, falar: false, tom: 'info' }),
    });
    const nomeDe = (id: string) => provedorPorId(id)?.nome.replace(/ \((?:CLI|API)\)$/, '') ?? id;
    this.versoes = new Versoes({
      atual: o.versao, sistema: sistemaDo(process.platform), ligado: () => deposito.ler().config.avisarVersao, mudou: () => this.agendarRetrato(),
      pegar: o.pegarVersao ?? ((url, sinal) => pedirJson(fetch, url, sinal, { headers: { 'user-agent': QUEM_PEDE, accept: 'application/vnd.github+json' } })),
      dispensada: () => deposito.ler().versaoDispensada, dispensar: (v) => { deposito.mudar((d) => { if (v) d.versaoDispensada = v; else delete d.versaoDispensada; }); },
    });
    this.atualizador = new Atualizador({
      pasta: join(o.pastaDados, 'atualizacao'), atual: o.versao, mudou: () => this.agendarRetrato(),
      buscar: o.atualizar?.buscar ?? ((url, sinal) => fetch(url, { signal: sinal, redirect: 'follow', headers: { 'user-agent': QUEM_PEDE } })),
      ...(o.atualizar ? { jeito: o.atualizar.jeito } : {}), ...(o.atualizar?.confiavel ? { confiavel: o.atualizar.confiavel } : {}),
      terminou: (versao, motivo) => this.emitir(motivo
        ? { tipo: 'aviso', titulo: `A ${versao} não chegou`, texto: `${motivo} O botão para tentar de novo está no alto da tela.`, falar: false, tom: 'erro' }
        : { tipo: 'aviso', titulo: `A ${versao} está pronta`, texto: o.atualizar?.jeito === 'abre' ? 'Abra o instalador pelo botão no alto da tela.' : 'Clique em Reabrir, no alto da tela, quando puder.', falar: false, tom: 'ok' }),
    });
    this.limites = new LimitesDoPc({
      arquivo: join(o.pastaDados, 'limites.json'), conhecidos: (id) => provedorPorId(id) !== undefined, programa: acharAgente, mudou: () => this.agendarRetrato(),
      avisar: (a) => { if (deposito.ler().config.limites.mostrar) this.emitir({ tipo: 'aviso', titulo: 'Limite de uso', texto: textoDoAviso(a, nomeDe(a.limite.provedor), Date.now()), falar: true, tom: 'info' }); },
      ...o.limites,
    });
    this.conta = new ContaDasIas({
      config: () => deposito.ler().config.gasto, nome: nomeDe, mudou: () => this.agendarRetrato(),
      avisar: (texto, fim) => this.emitir({ tipo: 'aviso', titulo: 'Gasto com IA', texto, falar: true, tom: fim ? 'erro' : 'info' }),
      buscar: o.precos ?? ((url, sinal) => fetch(url, { signal: sinal, headers: { 'user-agent': QUEM_PEDE } })),
    });
    try { this.contaGuardada = readFileSync(join(o.pastaDados, 'gasto.json'), 'utf8'); this.conta.abrir(this.contaGuardada); } catch { /* ainda não existe */ }
    const lugares = this.lugares = o.lugares ?? new Lugares();
    this.extratos = new LeitorDeExtrato(lugares, () => deposito.ler().config);
    this.guardado = new GuardadoDosMiniapps(join(o.pastaDados, 'miniapps'));
    this.pedidosDosMiniapps = new PedidosDosMiniapps({
      deposito, guardado: this.guardado, emitir: (m) => this.emitir(m), provedor: () => this.criar(deposito.ler().config.cerebro),
      impede: () => (this.semCensura.estado !== 'desligado' ? 'No modo sem censura os miniapps não falam com a IA.' : deposito.ler().config.cerebro === 'comandos' ? 'Para isso eu preciso de uma IA. Escolha em Configurações, na aba Cérebro.' : null),
    });
    lugares.regras = () => deposito.ler().regras;
    this.cercas = cercasNoDisco(lugares, { casa: homedir(), doTrabalhador: () => deposito.ler().config.trabalhador.pastas });
    /** Um desvio também não entra no site que a pessoa fechou. */
    const entrar = (endereco: string): void => {
      const r = deposito.ler().regras.find((x) => sitesProibidos([x], new Date()).some((s) => noSite(s, endereco)));
      if (r) throw new ErroFerramenta(recusa(r, false));
    };
    this.reuniao = new ReuniaoDoPc({
      arquivo: join(o.pastaDados, 'reuniao.bin'), transcrever: () => this.motor.transcrever(), mudou: () => this.agendarRetrato(),
      nome: () => { const c = deposito.ler().config; return { nome: c.nome, grafias: c.voz.grafias }; }, mutado: () => deposito.ler().config.voz.mutado,
      aviso: (texto, tom) => this.emitir({ tipo: 'aviso', titulo: 'Reunião', texto, falar: false, tom }),
      // Poucos avisos ele conta em voz alta. Mais do que isso, ficam só na tela.
      acabou: (avisos) => { if (avisos.length) this.emitir({ tipo: 'aviso', titulo: 'Durante a reunião', texto: avisos.join('\n'), falar: avisos.length < 3, tom: 'info' }); },
    });
    const iaLocal = (para: string): boolean => { try { return !this.iaDoClique(para, 'traduzir').nuvem; } catch { return false; } };
    const traduzir = async (sistema: string, pedido: string, para: string, sinal: AbortSignal): Promise<string> => (await this.iaDoClique(para, 'traduzir').ia.passo({ sistema, mensagens: [{ papel: 'usuario', texto: pedido }], ferramentas: [], semPensar: true, sinal: AbortSignal.any([sinal, AbortSignal.timeout(30_000)]), aoTexto: () => undefined })).texto;
    this.live = new LiveDoYoutube({
      chave: () => this.chaveDoYoutube(), nomes: () => [deposito.ler().config.nome], mudou: () => this.emitir({ tipo: 'live', live: this.estadoDaLive() }),
      aviso: (texto, tom, falar) => this.emitir({ tipo: 'aviso', titulo: 'Chat da live', texto, falar, tom }), ...(o.youtube ? { buscar: o.youtube } : {}),
    });
    this.interprete = new InterpreteDoPc({
      escutar: () => this.motor.interpretar(), mutado: () => deposito.ler().config.voz.mutado, quemSou: () => { const c = deposito.ler().config; return { nome: c.nome, grafias: c.voz.grafias }; },
      mudou: () => this.agendarRetrato(), escreveu: (c) => this.emitir({ tipo: 'interprete', ...c }), aviso: (texto, tom) => this.emitir({ tipo: 'aviso', titulo: 'Intérprete', texto, falar: false, tom }), local: iaLocal, traduzir,
    });
    this.legenda = new LegendaDoPc({
      escutar: () => this.motor.legendar(), mutado: () => deposito.ler().config.voz.mutado, mudou: () => this.agendarRetrato(), escreveu: (t) => this.emitir({ tipo: 'legenda', ...t }),
      aviso: (texto, tom) => this.emitir({ tipo: 'aviso', titulo: 'Legenda', texto, falar: false, tom }),
      local: iaLocal, traduzir: (pedido, para, sinal) => traduzir(SISTEMA_DA_LEGENDA, pedido, para, sinal),
    });
    this.modeloMao = new InstaladorDeVozes(() => join(o.pastaDados, 'modelos'), () => this.agendarRetrato(), [MODELO_MAO]);
    this.mao = new MaoDoPc({
      aoAplicativo: (m) => o.camera?.mandar(m), carregador: o.camera?.carregador ?? (() => new CarregadorDoWindows()), config: () => deposito.ler().config.mao, mudou: () => this.agendarRetrato(),
      aviso: (texto, tom) => this.emitir({ tipo: 'aviso', titulo: 'Controlar com a mão', texto, falar: false, tom }),
    });
    this.vigia = new Vigia(new OlheiroDoPc({ lugares, acesso: () => deposito.ler().config }), (a) => this.emitir({ tipo: 'aviso', titulo: a.titulo, texto: a.texto, falar: true, tom: a.certo ? 'ok' : 'info' }));
    this.escondidas = o.paginas ? new PaginasDoAplicativo({ mandar: o.paginas, proibidos: () => sitesProibidos(deposito.ler().regras, new Date()) }) : null;
    const abrirEscondida = async (url: string, sinal: AbortSignal): Promise<Baixado> => { entrar(url); const b = await this.escondidas!.abrir(url, sinal); entrar(b.endereco); return b; };
    const lerLoja = async (url: string, sinal: AbortSignal) => { const f = this.registro.obter('vigiar_pagina'), nunca = f && julgar(deposito.ler().regras, { f, args: {} }, new Date()).find((r) => r.tipo === 'nunca'); if (nunca) throw new ErroFerramenta(recusa(nunca, false));
      const ler = (b: Baixado): Leitura => { const p = lerPagina(b, 60_000); return lerParaVigiar(htmlDe(b), p.titulo, p.texto); };
      const b = await (o.baixarPagina ?? baixar)(url, sinal, { entrar }), l = ler(b);
      if (!this.escondidas || (l.preco && !montadaDepois(b, lerPagina(b)))) return l;
      // Muita loja só põe o preço na página depois, com JavaScript.
      const inteira = await abrirEscondida(url, sinal).then(ler, () => null);
      return inteira && (inteira.preco || !l.preco) && inteira.texto.length >= l.texto.length / 2 ? inteira : l;
    };
    this.lerLoja = lerLoja;
    this.paginas = new PaginasVigiadas({
      armazem: armazemDePaginas(join(o.pastaDados, 'paginas.json')), ligada: () => deposito.ler().config.internet, avisar: (a) => { this.emitir({ tipo: 'aviso', titulo: a.titulo, texto: a.texto, falar: true, tom: a.certo ? 'ok' : 'info' }); this.agendarRetrato(); },
      // A página já vigiada também para quando a pessoa fecha a internet depois.
      ler: lerLoja,
    });
    this.maozinha = new MaozinhaDoPc({
      cfg: () => deposito.ler().config, gravando: () => gravando(deposito.ler()), parar: (texto) => this.assistente.interromper(texto), lembrar: () => void this.naFila(() => this.configurar({ usarTela: true })),
      ...(o.maozinha ? { mandar: o.maozinha } : {}), ...(o.semMini ? { semMini: o.semMini } : {}),
    });
    this.navegador = new NavegadorDoPc({
      cfg: () => deposito.ler().config, parar: (texto) => this.assistente.interromper(texto), lembrar: () => void this.naFila(() => this.configurar({ usarNavegador: true })), cor: () => COR_DO_TEMA[deposito.ler().config.tema], proibidos: () => sitesProibidos(deposito.ler().regras, new Date()), mudou: () => this.agendarRetrato(), ...(o.navegador ? { mandar: o.navegador } : {}),
    });
    const janelas = o.janelas ?? this.janelas;
    /** "print do Discord": acha pelo nome do programa. Minimizada não tem imagem, então ela volta para a tela antes. */
    const janelaParaPrint = async (programa: string) => {
      const j = escolherJanelas(await janelas.listar(), programa)[0]!;
      if (j.minimizada) { await janelas.mover(j, 'frente'); await new Promise((ok) => setTimeout(ok, 500)); }
      return { id: j.id, nome: nomeDaJanela(j) };
    };
    const pastaDe = async (qual: 'Imagens' | 'Vídeos' | 'Músicas') => join((await lugares.deCostume()).find((l) => l.nome === qual)!.caminho, 'Menoli');
    const salvou = (caminho: string) => { this.capturas.set(basename(caminho), caminho); };
    const impressora = new ImpressoraDoPc({
      nuncaVer: () => deposito.ler().config.nuncaVer, pasta: () => pastaDe('Imagens'), salvou, ...(o.semMini ? { semMini: o.semMini } : {}),
      ...(o.copiarImagem ? { copiar: o.copiarImagem } : {}), ...(o.tirarPrint ? { tirar: o.tirarPrint } : {}), ...(o.sistema ? { sistema: o.sistema } : {}),
    });
    this.gravador = new GravadorDaTela({
      ...(o.gravador ? { pedir: o.gravador } : {}), pasta: () => pastaDe('Vídeos'), programas: o.programas ?? pcDeVerdade.programas, salvou, mudou: () => this.agendarRetrato(),
      nomeDoMicrofone: () => deposito.ler().config.voz.microfoneNome, anotacao: join(o.pastaDados, 'gravando.json'),
      sozinho: (g) => {
        const id = randomUUID();
        const r = resultadoDoGravado(g);
        deposito.lembrancas.seguirRastro(r.rastro!, 'Gravar a tela');
        // Sem voz: ninguém pediu agora, e a pessoa pode estar em outra gravação.
        this.emitir({ tipo: 'resposta', id, texto: r.texto, fala: ' ' });
        if (r.fotos) this.emitir({ tipo: 'fotos', id, fotos: r.fotos });
        this.emitir({ tipo: 'aviso', titulo: 'Gravação da tela', texto: `${g.motivo ? `Parei: ${g.motivo} ` : ''}O vídeo está salvo na pasta Menoli, dentro de Vídeos.`, falar: false, tom: g.motivo ? 'info' : 'ok' });
      },
    });
    this.olhos = new OlhosDoPc({ ...(o.maozinha ? { rapida: this.maozinha.fotografar } : {}), cfg: () => deposito.ler().config, aoMudar: () => this.agendarRetrato(), esquecerSempre: () => void this.naFila(() => this.configurar({ telaSempre: false })), ...(o.semMini ? { semMini: o.semMini } : {}) });
    this.webcam = new WebcamDoPc({ ...(o.camera ? { pedir: (m: unknown) => o.camera!.foto(m) } : {}), qual: () => deposito.ler().config.mao.camera, cfg: () => deposito.ler().config, semVez: () => this.semCensura.estado !== 'desligado', programas: o.programas ?? pcDeVerdade.programas, mudou: () => this.agendarRetrato(), desligou: () => void this.naFila(() => this.configurar({ cameraSempre: false })),
      escondeu: () => { void this.naFila(() => this.configurar({ cameraNaTela: false })); this.emitir({ tipo: 'aviso', titulo: 'Escondi a sua imagem', texto: 'A câmera continua ligada. Para ver de novo, diga "mostra a minha câmera".', falar: false, tom: 'info' }); } });
    this.midia = new MidiaDoPc({
      lugares, pastaDasVozes: pastaVozes, transcrever: () => this.motor.transcrever(), chaveDoGoogle: () => this.chaveGoogle(),
      modeloDoGoogle: () => deposito.ler().config.provedores.gemini?.modelo ?? '',
      temTela: () => [...this.clientes].some((c) => c.readyState === c.OPEN),
      pedirATela: (m, foram) => {
        if (m.tipo === 'soltar_midia') { this.emitir(m); return true; }
        const abertas = [...this.clientes].filter((c) => c.readyState === c.OPEN && !foram?.has(c)).reverse();
        // Primeiro a janela que disse que faz MP4. As do Menoli sempre dizem se fazem ou não; quem não disse nada pode nem ser janela, e esperar por ela custa um minuto e meio.
        const janela = abertas.find((c) => this.sabeMp4.get(c)) ?? (m.emMp4 || m.filmar || m.recortar ? undefined : abertas.find((c) => this.sabeMp4.has(c))) ?? abertas.find((c) => !this.sabeMp4.has(c));
        if (janela) foram?.add(janela);
        janela?.send(JSON.stringify(m));
        return janela !== undefined;
      },
    });
    this.busca = new Busca({ chave: (quem) => cofre.obter(quem, ''), claude: () => (deposito.ler().config.cerebro === 'claude-code' ? acharAgente('claude-code') : null), ...(this.escondidas ? { pagina: async (url, sinal) => htmlDe(await abrirEscondida(url, sinal)) } : {}) });
    const vista = new ListaVista();
    const miniapps = miniappsNoDisco({ deposito, lugares, previas: this.previas, guardado: this.guardado, provar: (html, sinal) => this.provas.provar(html, sinal), lixeira: paraLixeira, emitir: (m) => this.emitir(m), criados: (busca) => deposito.lembrancas.criados(busca).flatMap(caminhosDaLembranca) });
    this.copias = new Copias({
      pasta: join(o.pastaDados, 'copias'), deposito, versao: o.versao, mudou: () => this.agendarRetrato(),
      conferir: (c) => lugares.paraLiberar(c, false), mudarPasta: (pasta) => this.configurar({ copias: { pasta } }),
      miniapps: miniappsNaCopia({ ...miniapps, guardado: this.guardado }),
    });
    const aoCopiar = (t: string) => { if (deposito.ler().config.guardarCopiados) this.copiados.guardar(t, new Date()); };
    this.vigiaDeCopia = o.areaDeCopia?.vigia(aoCopiar) ?? new VigiaDeCopia(aoCopiar);
    this.vigiaDeCopia.ligar(deposito.ler().config.guardarCopiados);
    this.diario = o.diario ?? new DiarioDoPc({ arquivo: join(o.pastaDados, 'diario.bin'), nuncaVer: () => deposito.ler().config.nuncaVer, mudou: () => this.agendarRetrato() });
    this.foco = new CuidarDoFoco({ deposito, emitir: (m) => this.emitir(m), mudou: () => { this.vigiaDoFoco.conferir(); this.agendarRetrato(); }, veJanelas: !o.nuvem && this.diario.existe });
    this.vigiaDoFoco = new VigiaDoFoco(this.foco, o.olheiro);
    this.mesa = new MesaDeEstudo(deposito);
    this.conversas = new Conversas(new ConversasNaPasta(join(o.pastaDados, 'conversas')), () => deposito.ler().config.guardarConversas);
    this.acoes = new AcoesNaPasta(join(o.pastaDados, 'historico'), () => deposito.ler().config.guardarAcoes);
    this.acoes.trazer(deposito.ler().atividades);
    deposito.guardaDeAcoes = this.acoes;
    let temporaria = false;
    this.conversas.eventos.em('apagou', (id) => { this.andamento.esquecer(id); void this.repete.conferir(); });
    this.conversas.eventos.em('mudou', () => { this.emitir({ tipo: 'conversas_mudaram' }); if (this.conversas.temporaria !== temporaria) { temporaria = this.conversas.temporaria; this.agendarRetrato(); } });
    const imagens = new ImagensDaConversa(() => deposito.lembrancas.criados().flatMap(caminhosDaLembranca), lugares);
    const lerPdf = textoCorridoDoPdf({ midia: this.midia, ia: () => this.iaDaVez() }), lerPeloNome = textoPeloNome(lugares, vista, lerPdf);
    this.atelie = new Estudio({
      narrar: {
        prontas: () => vozesProntas(this.vozes.estado().instaladas, new Set(PACOTES.map((p) => p.id).filter((id) => this.estudio[id].estado().instaladas))), deSempre: () => deposito.ler().config.voz.vozEmbutida,
        podeUsar: (voz) => this.vozEstudio.podeUsar(voz), dizer: (texto, voz, sinal) => this.dizer(texto, voz, sinal),
        ouvir: async (som, sinal, andou) => (vozesInstaladas(pastaVozes()) ? ouvirPalavras(som, () => this.motor.transcrever(), sinal, andou) : []), ler: (a, ctx) => lerPeloNome(a, deposito.ler().config, ctx, 'narra o'), ...o.narrar,
      },
      podeGuardar: () => deposito.ler().config.guardarConversas && !this.assistente.temporaria && this.semCensura.estado === 'desligado',
      config: () => deposito.ler().config, usar: (modelo) => this.naFila(() => this.configurar({ atelie: modeloDeVideo(modelo) ? { video: modelo } : { [modeloDeSom(modelo)?.faz ?? 'modelo']: modelo } })), pastaDados: o.pastaDados, saida: (tipo) => pastaDe(ONDE_FICA[tipo]), pc: placa, nuvem: o.nuvem === true, midia: this.midia, musicas: new MusicasDoPc(lugares), videos: new VideosDoPc(lugares), temEscuta: () => vozesInstaladas(pastaVozes()), imagens, lixeira: paraLixeira, abrir: (c) => this.pc.abrirArquivo(c),
      emitir: (m) => this.emitir(m), mudou: () => this.agendarRetrato(), salvou, lembrar: (t, caminhos) => deposito.lembrancas.seguirRastro(caminhos.map((caminho) => ({ fez: 'criou' as const, caminho })), t.titulo),
      ia: () => this.iaDaVez()?.ia ?? null, iaDeFora: () => this.iaDaVez()?.nuvem === true,
      placa: { liberar: (mb) => this.liberarAPlaca(mb), devolver: () => this.vozEstudio.reservar(false) }, ...(o.estudio ? { motor: o.estudio } : {}),
    });
    const mexer = ferramentasDeMexer(lugares, paraLixeira, join(o.pastaDados, 'versoes'), o.imprimir);
    this.aprendiz = new Aprendiz({
      mudou: () => this.agendarRetrato(),
      // O que a pessoa pediu para nunca olhar perde o nome e o título aqui, antes de chegar em quem anota.
      listar: async () => (await (o.janelas ?? this.janelas).listar()).map((j): JanelaVista => (proibida({ titulo: j.titulo, programa: `${j.nome} ${j.processo}` }, deposito.ler().config.nuncaVer) ? { ...j, titulo: '', nome: '', processo: '', segredo: true } : j)),
    });
    this.pastaDoAgente = async (dita) => {
      const { caminho, existe } = await lugares.conferir(dita, { acessoArquivos: 'pc', pastasBusca: [] });
      if (!existe || !(await stat(caminho)).isDirectory()) throw new ErroFerramenta(`Não achei a pasta ${caminho}.`);
      return caminho;
    };
    this.projetos = {
      deposito, pasta: (dita) => lugares.paraLiberar(dita, false),
      podeConferir: (comando, pasta) => { const grave = comandoGrave(comando, pasta, homedir()); if (grave) throw new ErroFerramenta(`${grave} Ele não pode rodar sozinho.`); },
      sugerir: async (pasta) => sugerirComando(await readdir(pasta), await readFile(join(pasta, 'package.json'), 'utf8').then(JSON.parse).catch(() => null)),
      // Um projeto cuja pasta ele não pode abrir não serve para nada: escolher a pasta já libera.
      liberar: async (pasta) => {
        const c = deposito.ler().config;
        if (c.acessoArquivos !== 'pc' && !c.pastasBusca.some((p) => lugares.dentro(p, pasta))) await this.naFila(() => this.configurar({ pastasBusca: [...deposito.ler().config.pastasBusca, pasta] }));
      },
    };
    const pastaDoGatilho = async (alvo: string): Promise<string> => {
      const { caminho } = await lugares.conferir(alvo, deposito.ler().config);
      if (!(await stat(caminho).catch(() => null))?.isDirectory()) throw new ErroFerramenta(`${basename(caminho)} não é uma pasta.`);
      return caminho;
    };
    const avisar = (texto: string): void => this.emitir({ tipo: 'aviso', titulo: 'Rotinas', texto, falar: false, tom: 'info' });
    this.gatilhos = new Gatilhos({
      rotinas: () => deposito.ler().rotinas,
      // Sem tela aberta ninguém veria o cartão de permissão, então ela espera.
      disparar: (id, chegaram) => [...this.clientes].some((c) => c.readyState === c.OPEN) && this.assistente.dispararRotina(id, chegaram),
      pausar: (r, porque) => {
        deposito.mudar((d) => { const x = d.rotinas.find((y) => y.id === r.id); if (x) x.ligada = false; });
        avisar(`Pausei a rotina "${r.nome}", porque ela ${porque}. Para ligar de novo, diga "volta a rotina ${r.nome}".`);
      },
      pular: (r) => avisar(`Pulei a rotina "${r.nome}", porque eu estava ocupado.`),
      pasta: pastaDoGatilho,
      ...(o.abertos ? { programas: o.abertos } : {}),
    });
    const rotinas = ferramentasDeRotinas({ deposito, comIa: () => deposito.ler().config.cerebro !== 'comandos', comando: (t) => this.assistente.comando(t), gatilho: async (g) => { if (g.tipo === 'chegou') await pastaDoGatilho(g.alvo); } });
    this.administrador = o.administrador ?? new Administrador({ mudou: () => this.agendarRetrato() });
    const todas: Ferramenta[] = [
      ...ferramentasDoDia({ novidades: (de, ate) => { const r = this.retrato(); return soTrabalho(novidades(r, de, ate), r.andamento?.pedidos ?? []); }, programas: (de, ate) => (deposito.ler().config.diario ? this.diario.diario.programas(+de, +ate) : []) }), ...ferramentasDeTerminal(this.terminal, lugares, { ajudante: this.administrador, ligado: () => deposito.ler().config.administrador }), ...ferramentasDeCodigo(lugares), ...ferramentasDoGitHub(lugares), ...ferramentasDeConversas(this.conversas, (busca) => this.emitir({ tipo: 'mostrar_conversas', busca }), {
        trazer: (id) => { const atras = this.palco.onde(id); if (atras) this.palco.trazerDepois(atras); return atras !== null; },
        tirar: (id) => { const atras = this.palco.onde(id); if (atras) this.palco.tirar(atras); },
      }), ...ferramentasDeMemoria({ existe: (c) => lugares.existe(c), mostrar: (l) => vista.guardar(l) }), ...ferramentasDeCopia(this.copias), ...ferramentasDeForma(), ...ferramentasDoPc(this.pc), ...ferramentasDoMedico(new MedicoDoPc(), this.pc), ...ferramentasDeJanelas(janelas, o.minhaJanela), ...ferramentasDeVigia(this.vigia, this.paginas), ferramentaDeVigiarPagina(this.paginas), ferramentaDeComparar({ ligada: () => deposito.ler().config.internet, ler: this.lerLoja }),
      ...ferramentasDeAcoesFeitas({ guarda: this.acoes, ligado: () => deposito.ler().config.guardarAcoes, mostrar: (busca) => this.emitir({ tipo: 'mostrar_acoes', busca }) }),
      ...ferramentasDosProjetos({ ...this.projetos, mostrar: () => this.emitir({ tipo: 'mostrar_conversas', busca: '' }) }),
      ...ferramentasDosAgentes({ deposito, agentes: () => this.equipe, pasta: this.pastaDoAgente, copiar: (pasta, nome) => this.copiasDoProjeto.criar(pasta, nome), cerebros: () => this.cerebros(), mostrar: () => this.emitir({ tipo: 'mostrar', aba: 'equipe' }) }),
      ...ferramentasDeObjetivos({ deposito, comIa: () => deposito.ler().config.cerebro !== 'comandos', avancar: (id, novidade, externo) => this.objetivos.avancar(id, novidade, externo), parar: (id) => this.objetivos.parar(id), mostrar: () => this.emitir({ tipo: 'acompanhar', ver: 'objetivos' }) }),
      ...ferramentasDaRonda({ deposito, fazer: () => this.ronda.fazer(), parar: () => this.ronda.parar(), mostrar: () => this.emitir({ tipo: 'acompanhar', ver: 'ronda' }) }),
      ...ferramentasDePessoas({ deposito, mostrar: (id) => this.emitir({ tipo: 'mostrar_pessoas', ...(id ? { id } : {}) }) }),
      ...ferramentasDeCartoes({
        deposito, mesa: this.mesa, ia: () => { const v = this.iaDaVez(); return v && { ia: v.ia, max: pedacoPara(v.nuvem) }; }, salvar: (nome, conteudo) => this.emitir({ tipo: 'copia', nome, conteudo }),
        mostrar: (baralho) => this.emitir({ tipo: 'acompanhar', ver: 'estudar', painel: baralho ?? '' }),
        material: async (dito, ctx) => {
          const { celular } = deposito.ler().config;
          if (ctx.deLonge && celular.ligado && !celular.arquivos) throw new ErroFerramenta('Pedir arquivos pelo celular está desligado. Para ligar, no PC, abra Configurações, aba Celular.');
          return await this.atelie.fala(dito, ctx) ?? lerPeloNome({ arquivo: dito }, deposito.ler().config, ctx, 'cria cartões do');
        },
      }),
      ferramentaDaLive({
        chat: () => this.live.chat, titulo: () => this.live.assunto, entrar: (link, sinal) => this.live.entrar(link, sinal), sair: () => this.live.sair(), temChave: () => Boolean(this.chaveDoYoutube()),
        canal: () => this.live.deQuem, entrarNoMeu: (sinal) => this.live.entrarNoCanal(deposito.ler().config.live.canal!, sinal), config: () => deposito.ler().config.live, guardar: (live) => void this.configurar({ live }), porCima: () => this.aparelhos.noAplicativo,
        ia: () => { const v = this.iaDaVez(); return v && { ia: v.ia, max: pedacoPara(v.nuvem) }; }, quem: () => ({ nome: deposito.ler().config.nome, dono: this.live.dono }),
        mostrar: () => this.emitir({ tipo: 'acompanhar', ver: 'live' }), mudou: () => this.emitir({ tipo: 'live', live: this.estadoDaLive() }),
      }),
      ...ferramentasDasRegras({ deposito, ferramentas: () => this.registro.todas(), pasta: (dita) => lugares.daRegra(dita), mostrar: (frase = '') => this.emitir({ tipo: 'mostrar_regras', frase }) }),
      ferramentaDoQueAconteceu({ deposito, fontes: () => this.retrato(), mostrar: () => this.emitir({ tipo: 'acompanhar', ver: 'tarefas' }) }), ferramentaDeAdiantar({ deposito, lista: () => this.lista, mostrar: () => this.emitir({ tipo: 'acompanhar', ver: 'tarefas' }) }),
      ferramentaDoSozinho({ deposito, fontes: () => this.retrato(), espera: () => this.espera(), mostrar: () => this.emitir({ tipo: 'acompanhar', ver: 'sozinho' }) }),
      ...ferramentasDeFoco({ deposito, foco: this.foco }),
      ...ferramentasDePaineis({ deposito, mostrar: (painel, quando) => this.emitir({ tipo: 'acompanhar', ver: 'paineis', painel, ...(quando ? { quando } : {}) }), extrato: (dito, agora) => this.extratos.ler(dito, agora), avisar: (titulo, texto) => this.emitir({ tipo: 'aviso', titulo, texto, falar: false, tom: 'ok' }), atualizar: (b) => this.paineis.atualizar(b), paginas: () => paginasNaTela(this.paginas.lista), salvar: (nome, conteudo) => this.emitir({ tipo: 'copia', nome, conteudo }) }),
      ferramentaDeEtapas(), ferramentaDePerguntas(), ...ferramentasDeHabilidades({ deposito, mostrar: () => this.emitir({ tipo: 'mostrar', aba: 'habilidades' }) }),
      ...rotinas, ...ferramentasDeAprender({ aprendiz: this.aprendiz, salvar: rotinas.find((f) => f.nome === 'salvar_rotina')!, deposito, semOlhar: () => (process.platform === 'win32' || o.janelas ? '' : 'Aprender olhando ainda só funciona no Windows. Você pode criar a rotina falando, como "quando eu falar modo live, abre o OBS e o Discord".') }),
      ...ferramentasDeReuniao({
        reuniao: this.reuniao.reuniao, criar: mexer.find((f) => f.nome === 'criar_arquivo')!, ...arquivosDeReuniao(lugares, () => deposito.ler().config),
        semPoder: () => this.semReuniao(), terminar: () => void this.reuniao.terminar(), pausar: () => this.reuniao.pausar(), continuar: () => { if (!this.sonsDaReuniao.size) throw new ErroFerramenta('A tela que ouvia a reunião fechou. Clique em Continuar para eu voltar a ouvir.'); this.reuniao.continuar(); }, salvou: () => this.reuniao.descartar(),
      }),
      ...ferramentasDeLimites({
        lista: () => this.limites.lista(), olhar: async (ids) => { if (this.semCensura.estado === 'desligado') await this.limites.olhar(ids); }, cerebro: () => deposito.ler().config.cerebro,
        prontas: () => this.cerebros().filter((c) => c.pronto && c.nuvem).map((c) => ({ id: c.id, nome: nomeDe(c.id) })),
        gasto: () => ({ resumo: this.conta.resumo(), config: deposito.ler().config.gasto }), verPrecos: () => this.conta.verPrecos(),
      }),
      ...ferramentasDaMao({ mao: this.mao.mao, semPoder: () => this.semMao(), parar: () => this.mao.parar() }),
      ...ferramentasDeLegenda({ legenda: this.legenda.legenda, semPoder: () => this.semLegenda(), parar: () => this.legenda.parar(), interprete: this.interprete.interprete, semInterprete: () => this.semInterprete(), pararInterprete: () => this.interprete.parar() }),
      ...ferramentasDeArquivos((c) => this.pc.abrirArquivo(c), lugares, vista, (m) => this.emitir(m), (busca) => deposito.lembrancas.criados(busca).flatMap(caminhosDaLembranca), olhosDePdf(this.midia), lerPdf), ...mexer,
      ...(o.nuvem ? [ferramentaDeEntregar({ lugares, criados: (busca) => deposito.lembrancas.criados(busca).flatMap(caminhosDaLembranca) })] : []),
      ...ferramentasDeMiniapps(miniapps),
      ...ferramentasDePrevia({ previas: this.previas, lugares, emitir: (m) => this.emitir(m), criados: (busca) => deposito.lembrancas.criados(busca).flatMap(caminhosDaLembranca), minhas: () => [this.porta, PORTA_DO_ELO], nuvem: o.nuvem === true }), ...ferramentasDeJogo(this.jogo), ...ferramentasDeSilencio(lugares, this.silencios, () => (gravando(deposito.ler()) ? 'Você está gravando, e cortar o vídeo agora deixaria o PC pesado. Peça de novo quando terminar.' : this.jogo.ligado ? 'Você está jogando, e cortar o vídeo agora deixaria o PC pesado. Peça de novo depois.' : null)), ...ferramentasDeGravacao(mexer.find((f) => f.nome === 'criar_arquivo'), () => deposito.ler(), async () => { const g = await this.gravador.parar(); return g && resultadoDoGravado(g); }),
      ...ferramentasDeCopiados({ copiados: this.copiados, existe: this.vigiaDeCopia.existe, mostrar: () => this.emitir({ tipo: 'mostrar', aba: 'memoria' }), copiar: o.areaDeCopia?.copiar ?? copiar }),
      ...ferramentasDeDiario({
        diario: this.diario.diario, existe: this.diario.existe, ligado: () => deposito.ler().config.diario,
        alerta: async () => discoCheio(await this.pc.estado()), salvar: async () => { await this.diario.guardar(); this.agendarRetrato(); return !this.diario.diario.mudou; },
        fora: (agora) => avisoDeFora({ deposito, fontes: () => this.retrato() }, agora),
      }),
      ...ferramentasDeFaxina(lugares, { mandar: paraLixeira, medir: tamanhoDaLixeira, abrir: () => this.pc.abrirLixeira() }),
      ...ferramentasDeMidia(this.midia, imagens), ...this.atelie.ferramentas, ...ferramentasDeImagens({ midia: this.midia, lugares, lixeira: paraLixeira, imagens }), ferramentaDePdf({ midia: this.midia, lugares, lixeira: paraLixeira, ia: () => this.iaDaVez() }), ...ferramentasDeTela(this.olhos), ...ferramentasDaCamera(this.webcam, () => void this.naFila(() => this.configurar({ verCamera: true }))), ...ferramentasDaMaozinha(this.maozinha), ...ferramentasDoNavegador(this.navegador), ferramentaDeAcompanhar({ tarefas: () => { const meu = this.assistente.pedidoDeAgora?.id; return quadro(this.retrato()).filter((t) => t.id !== meu); }, mostrar: (ver) => this.emitir({ tipo: 'acompanhar', ver }), navegador: () => this.navegador.existe }), ...ferramentasDeCaptura({ impressora, janela: janelaParaPrint, gravador: this.gravador, lembrar: () => void this.naFila(() => this.configurar({ gravarTela: true })), lixeira: paraLixeira }), ...ferramentasDeServico(this.servicos, () => deposito.ler().agentes), ...ferramentasDoEscritorio(this.escritorio), ferramentaDeOpiniao, ferramentaDeMandar({ lugares, dono: () => this.celular.nomeDoDono, mandar: (caminho, sinal) => this.celular.mandarArquivo(caminho, sinal) }), ...ferramentasDeAjuste(this.painel()),
      ...ferramentasDeAcesso({
        mudar: (m) => this.painel().mudar(m), conferir: (p, para) => lugares.paraLiberar(p, para === 'agentes'), dentro: (a, b) => lugares.dentro(a, b),
        agentes: () => { this.verAgentes(); return this.agentes; },
        lugares: async () => ({ meus: [{ nome: 'Dados', caminho: o.pastaDados }, { nome: 'Plugins', caminho: join(o.pastaDados, 'plugins') }, { nome: 'Vozes', caminho: pastaVozes() }], doPc: await lugares.deCostume() }),
      }),
      ...ferramentasDeDiagnostico(() => this.conferirTudo()), ...ferramentasDeVersao(this.versoes, (url) => this.pc.abrirEndereco(url), (v) => this.atualizador.baixar(v)),
      ...ferramentasDosConectores({ ligar: (id, sim) => this.conectores.ligar(id, sim), estado: () => this.conectores.estado() }),
      ...ferramentasDoCriador(o.buscarLista ?? lerNaInternet),
      ...ferramentasDeConsulta({ ligada: () => deposito.ler().config.internet, pegar: (url, sinal) => pedirJson(fetch, url, sinal, { headers: { 'user-agent': QUEM_PEDE } }) }),
      ...ferramentasDaInternet({
        ligada: () => deposito.ler().config.internet, comIa: () => deposito.ler().config.cerebro !== 'comandos' && this.semCensura.estado === 'desligado',
        buscar: (termo, sinal) => this.busca.buscar(termo, sinal),
        ler: async (url, sinal, max) => {
          const b = await baixar(url, sinal, { entrar }), p = lerPagina(b, max);
          return this.escondidas && montadaDepois(b, p) ? abrirEscondida(url, sinal).then((x) => lerPagina(x, max), () => p) : p;
        },
        links: async (url, sinal) => {
          const b = await baixar(url, sinal, { entrar }), l = linksDoHtml(htmlDe(b), b.endereco);
          return this.escondidas && produtosDe(l).length < 2 ? abrirEscondida(url, sinal).then((x) => linksDoHtml(htmlDe(x), x.endereco), () => l) : l;
        },
        abrirPesquisa: (termo) => this.pc.abrirEndereco(`https://www.google.com/search?q=${encodeURIComponent(termo)}`),
      }),
    ];
    this.entregas = o.nuvem ? new Entregas({ lugares, acesso: () => deposito.ler().config, recebidos: join(homedir(), 'Recebidos') }) : null;
    this.registro = new Registro(o.nuvem ? todas.filter((f) => naNuvem(f, o.navegador !== undefined)) : todas);
    this.livre = new OllamaSemCensura(() => deposito.ler().config.provedores.ollama?.url || provedorPorId('ollama')!.url);
    this.modeloDono = new InstaladorDeVozes(pastaVozes, () => this.ajustarDono(), [MODELO_DONO]);
    this.dono = new VozDoDono({
      cofre: new Cofre(join(o.pastaDados, 'voz-dono.bin')), aoMudar: () => this.ajustarDono(), instalado: () => this.modeloDono.estado().instaladas,
      cfg: () => { const c = deposito.ler().config; return { ligado: c.voz.soMinha && c.voz.ouvir === 'embutido', rigor: c.voz.rigor, nome: c.nome, grafias: c.voz.grafias }; },
    });
    this.plugins = new Plugins(this.registro, o.pastasPlugins);
    this.conectores = new Conectores({
      deposito, registro: this.registro, cofre, pasta: o.pastaDados, versao: o.versao, mudou: () => this.agendarRetrato(),
      abrirNavegador: (url) => this.pc.abrirEndereco(url), porta: () => this.porta,
      lugares: async () => { const l = new Map((await lugares.deCostume()).map((x) => [x.nome, x.caminho])); return { desktop: l.get('Área de Trabalho'), documentos: l.get('Documentos'), downloads: l.get('Downloads') }; },
      avisar: (t) => this.emitir({ tipo: 'aviso', titulo: 'Conectores', texto: t, falar: false, tom: 'info' }),
      imagem: async (dados) => (await this.midia.editar(dados, { mudancas: [], formato: 'jpg' }, AbortSignal.timeout(30_000))).visto.imagens[0]!,
    });
    const nuvem = o.nuvem ? { nuvem: { navegador: o.navegador !== undefined } } : {};
    const daJanela = (x: Required<Pick<Dependencias, 'emitir' | 'conversas' | 'noFundo'>>): Dependencias => ({
      ...x, ...nuvem, deposito, registro: this.registro, naPasta, cercas: this.cercas, projetos: { guia: (p: string) => this.guiaDaPasta(p), mudou: () => this.agendarRetrato(), mesmoNome },
      mexeuEm: (rastro, pedido) => { if (!x.noFundo()) void this.mostrarPaginas(rastro, pedido); }, prontos: this.conectores.prontos(), citados: this.conectores.citados(), comandosDoProjeto: this.comandosDoProjeto,
      jogando: () => this.jogo.ligado, trocouHabilidade: () => this.agendarRetrato(), prazoConfirmacaoMs: ESPERA_O_SIM,
      semNinguem: () => this.aoVivo !== null || ![...this.clientes].some((s) => s.readyState === s.OPEN),
      aprendendo: () => this.aprendiz.estado().etapa,
      emReuniao: () => this.reuniao.reuniao.ligada, naLive: () => this.live.ligada,
      nomesPrivados: nomesDestePc(),
      pequeno: () => this.aparelhos.pequeno === true, acabouDeTirarPrint: () => impressora.acabouDeTirar(),
      nomeProvedor: (id) => (id === SEM_CENSURA ? `${this.semCensura.modelo}, só neste PC` : provedorPorId(id)?.nome ?? id),
      cerebros: () => this.cerebros(),
      telaAgora: (texto) => this.olhos.junto(texto), cameraAgora: (texto, sinal) => this.webcam.junto(texto, sinal),
      semCensura: () => {
        if (this.semCensura.estado !== 'ligado') throw new ErroProvedor('config', 'O modo sem censura foi desligado.');
        return this.livre.provedor(this.semCensura.modelo, this.semCensura.ferramentas);
      },
      provedor: async (id) => this.criar(id),
    });
    this.palco = new Palco({
      conversas: this.conversas, criar: (x) => { const d = daJanela(x); return { d, assistente: new Assistente(d) }; },
      emitir: (m) => this.emitir(m), mudou: () => this.agendarRetrato(), andamento: this.andamento,
      terminou: (c) => this.emitir({ tipo: 'aviso', titulo: 'Em segundo plano', texto: c.estado === 'erro' ? `"${c.titulo}" parou com um erro.` : c.negou ? `"${c.titulo}" já respondeu, sem fazer o que você negou.` : `Terminei "${c.titulo}".`, falar: true, tom: c.estado === 'erro' ? 'erro' : 'ok' }),
    });
    const daEquipe = {
      deposito, registro: this.registro, emitir: (m: DoServidor) => this.emitir(m), mudou: () => this.agendarRetrato(), nomesPrivados: nomesDestePc(), naPasta, cercas: this.cercas,
      nomeProvedor: (id: string) => provedorPorId(id)?.nome ?? id, provedor: async (id: string, config: Parameters<typeof criarProvedor>[1]) => this.comConta(id, config),
      impede: () => (this.semCensura.estado === 'desligado' ? null : 'No modo sem censura os agentes não trabalham, porque a IA deles pode ser de fora deste PC.'),
    };
    this.equipe = new Agentes({ ...daEquipe, terminou: (t, extra) => this.agenteTerminou(t, extra) });
    this.objetivos = new CuidarDosObjetivos({ ...daEquipe, comIa: () => deposito.ler().config.cerebro !== 'comandos', livre: () => this.desocupado() });
    this.ronda = new CuidarDaRonda({ ...daEquipe, comIa: () => deposito.ler().config.cerebro !== 'comandos', livre: () => this.desocupado(), fatos: (r) => this.fatosDaRonda(r.olhar) });
    this.paineis = new CuidarDosPaineis({ ...daEquipe, comIa: () => deposito.ler().config.cerebro !== 'comandos', livre: () => this.desocupado() });
    this.repete = new CuidarDoQueRepete({
      deposito, conversas: this.conversas, mudou: () => this.agendarRetrato(), livre: () => this.desocupado(),
      podeMostrar: () => this.clientes.size > 0 && !deposito.ler().config.primeiraVez && !this.assistente.semCensura && !this.assistente.temporaria && !this.foco.atual && this.desocupadoDeGravar(),
      serve: (t) => { const p = this.assistente.comando(t); return p ? (serveComando(p, (n) => this.registro.obter(n)) ? 'comando' : null) : deposito.ler().config.cerebro !== 'comandos' && serveSemComando(t) ? 'ia' : null; },
    });
    this.lista = new CuidarDaLista({ ...daEquipe, comIa: () => deposito.ler().config.cerebro !== 'comandos', livre: () => this.desocupado(), longe: () => estaFora(deposito.ler().presenca, new Date(), LONGE_MS) });
    const quem = (ia: QualIa | undefined): ReturnType<PartesDosTerminais['quem']> => {
      const c = configDoAgente(deposito.ler().config, ia);
      const modelo = c.provedores[c.cerebro]?.modelo ?? '';
      const estado = this.conectores.estado();
      const barras = prontosDe(c.conectores, (id) => estado[id]?.prontos).map((p) => ({ barra: p.barra, faz: `${p.conector.nome}: ${p.descricao || p.titulo}`, falta: p.campos.some((x) => x.precisa) }));
      return { nome: c.nome, ia: c.cerebro === 'comandos' ? 'os comandos prontos, sem IA' : `${provedorPorId(c.cerebro)?.nome ?? c.cerebro}${modelo ? ` (${modelo})` : ''}`, ...(barras.length ? { barras } : {}) };
    };
    this.terminais = new Terminais({
      token: o.token, agentes: () => this.equipe, pasta: this.pastaDoAgente, conversas: () => this.conversas.irma(),
      projeto: {
        de: (pasta) => projetoDaPasta(deposito.ler().projetos, pasta, mesmoNome)?.nome ?? '',
        guia: async (pasta) => (await this.guiaDaPasta(pasta))?.arquivo ?? '',
        criar: async (dita) => {
          const pasta = await lugares.paraLiberar(dita, false);
          const livre = (nome: string, n = 1): string => { const x = n > 1 ? `${nome} ${n}` : nome; return deposito.ler().projetos.some((p) => normalizar(p.nome) === normalizar(x)) ? livre(nome, n + 1) : x; };
          const guia = await this.guiaDaPasta(pasta);
          const lido = lerProjeto({ nome: livre(basename(pasta)), pasta, seguirGuia: guia !== null });
          if (!lido.ok) throw new ErroFerramenta(lido.porque);
          const { projeto } = guardarProjeto(deposito, lido.projeto, undefined, new Date());
          await this.projetos.liberar?.(pasta);
          return `Pronto, esta pasta agora é o projeto "${projeto.nome}".${guia ? ` Vou seguir o ${guia.arquivo} dela.` : ''} As instruções dele ficam em Conversas, na janela do Menoli.`;
        },
      },
      ia: () => { const c = deposito.ler().config; return { cerebro: c.cerebro, modelo: c.provedores[c.cerebro]?.modelo ?? '' }; },
      ias: () => this.cerebros().filter((x) => x.pronto && provedorPorId(x.id)).map(({ id, nome }) => ({ id, nome })),
      modelos: (id) => this.modelosDe(id),
      citaveis: (busca) => this.conectores.procurarCitaveis(busca, AbortSignal.timeout(PRAZO_DO_TAB)),
      comandos: async (pastas) => {
        await Promise.all(pastas.map((p) => this.comandosDoProjeto.carregar(p)));
        return pastas.flatMap((p) => this.comandosDoProjeto.lista(p)).map((x) => ({ barra: x.barra, faz: `Deste projeto: ${x.descricao}`, falta: x.pede !== '' }));
      },
      quem,
      copiar: o.areaDeCopia?.copiar ?? copiar,
      imagem: async (caminho) => {
        if (caminho === undefined && !o.lerImagemCopiada) throw new ErroFerramenta('Para colar uma imagem, o aplicativo do Menoli precisa estar aberto. Para mandar a de um arquivo: /imagem foto.png');
        if (caminho !== undefined && !IMAGENS.includes(extname(caminho).toLowerCase())) throw new ErroFerramenta(`Esse arquivo não é uma imagem que eu abro. Eu vejo ${IMAGENS.join(', ')}.`);
        const de = caminho ?? await o.lerImagemCopiada!();
        if (!de) throw new ErroFerramenta('Não tem nenhuma imagem copiada. Para mandar a de um arquivo: /imagem foto.png');
        return (await this.midia.ver(typeof de === 'string' ? de : Buffer.from(de), 'imagem', {}, AbortSignal.timeout(30_000))).imagens[0]!;
      },
      quadro: (qual, t) => {
        const c = deposito.ler().config;
        const { ia } = quem(t.ia);
        if (qual === 'conectores') return quadroDosConectores(c, this.conectores.estado());
        if (qual === 'memoria') return quadroDaMemoria(c, { total: deposito.lembrancas.todas().filter((l) => !l.trocada).length, partes: deposito.lembrancas.resumo(), ...(t.busca ? { busca: t.busca, achadas: deposito.lembrancas.buscar(t.busca, 10) } : {}) });
        if (qual === 'ajustes') return quadroDosAjustes(c, ia);
        if (qual === 'diagnostico') return this.conferirTudo(t.ia).then((l) => laudo(l).texto.replaceAll('**', ''));
        if (qual === 'estado') return quadroDeEstado({
          versao: o.versao, ...(this.versoes.estado() ? { nova: this.versoes.estado()!.versao } : {}), ia, daqui: t.ia !== undefined, pasta: t.pasta, projeto: t.pasta ? projetoDaPasta(deposito.ler().projetos, t.pasta, mesmoNome)?.nome ?? '' : '', temporaria: t.temporaria,
          modo: modoDeAgora(c, new Date()), comandos: this.terminal.abertos().length, agentes: this.equipe.trabalhos.filter((x) => x.estado === 'rodando').length, conectores: c.conectores.filter((x) => x.ligado).length,
        });
        return quadroDePermissoes(c, this.registro.todas().map((f) => ({ nome: f.nome, titulo: f.titulo, nivel: this.registro.nivelDe(f, c), deFabrica: f.nivel })), new Date(), this.administrador.existe);
      },
      impede: () => (this.semCensura.estado === 'desligado' ? null : 'O modo sem censura está ligado, e ele só funciona na janela do Menoli.'),
      assistente: (falar, pasta, conversas, ia) => this.contando('terminal', falar, (emitir) => new Assistente({
        deposito: new DepositoComOutraIa(deposito, ia), registro: this.registro, emitir, naPasta, cercas: this.cercas, terminal: { pasta }, prontos: this.conectores.prontos(), citados: this.conectores.citados(), comandosDoProjeto: this.comandosDoProjeto, conversas, projetos: { guia: (p: string) => this.guiaDaPasta(p), mesmoNome }, nomesPrivados: nomesDestePc(),
        nomeProvedor: (id) => provedorPorId(id)?.nome ?? id, cerebros: () => this.cerebros(), prazoConfirmacaoMs: ESPERA_O_SIM,
        provedor: async (id) => this.criar(id, ia()),
      })),
    });
    this.celular = new Celular({
      cofre, endereco: o.enderecoTelegram, config: () => deposito.ler().config.celular, mudou: () => this.agendarRetrato(),
      ligar: (ligado) => this.naFila(() => this.configurar({ celular: { ligado } })),
      ouvir: (ogg, sinal) => {
        if (!vozesInstaladas(pastaVozes())) throw new ErroFerramenta(SEM_AUDIO);
        return ouvirRecado(ogg, () => this.motor.transcrever(), sinal);
      },
      // Uma conversa à parte: a do PC não muda, e o que é liberado na frente do PC não vale de longe.
      assistente: (falar) => this.contando('celular', falar, (emitir) => new Assistente({
        deposito: new DepositoDoCelular(deposito), registro: new RegistroDoCelular(this.registro, () => deposito.ler().config.celular), emitir, cercas: this.cercas,
        remoto: { ajuda: AJUDA_NO_CELULAR, naoTem: naoTemNoCelular, instrucao: () => instrucaoDoCelular(deposito.ler().config.celular) },
        nomesPrivados: nomesDestePc(), nomeProvedor: (id) => provedorPorId(id)?.nome ?? id, cerebros: () => this.cerebros(),
        provedor: async (id) => this.criar(id), prazoConfirmacaoMs: 5 * 60_000,
      })),
    });
    this.elo = new Elo({
      cofre, ...(o.portaDoElo !== undefined ? { porta: o.portaDoElo } : {}), ...(o.ondeDoElo ? { onde: o.ondeDoElo } : {}), config: () => deposito.ler().config.elo, mudou: () => this.agendarRetrato(), nome: hostname().slice(0, 40),
      ligar: (ligado) => this.naFila(() => this.configurar({ elo: { ligado } })),
      assistente: (falar) => this.contando('celular', falar, (emitir) => new Assistente({
        deposito: new DepositoDoCelular(deposito), registro: new RegistroDoElo(this.registro, () => deposito.ler().config.elo), emitir, cercas: this.cercas,
        remoto: { ajuda: AJUDA_PELO_ELO, naoTem: naoTemPeloElo, instrucao: () => instrucaoDoElo(deposito.ler().config.elo) },
        nomesPrivados: nomesDestePc(), nomeProvedor: (id) => provedorPorId(id)?.nome ?? id, cerebros: () => this.cerebros(),
        provedor: async (id) => this.criar(id), prazoConfirmacaoMs: 5 * 60_000,
      })),
    });
    this.gravava = gravando(deposito.ler());
    const usada = deposito.ler().versaoUsada;
    if (usada !== o.versao) { if (usada && maisNova(o.versao, usada)) this.atualizou = { versao: o.versao, pagina: paginaDa(o.versao) }; deposito.mudar((d) => { d.versaoUsada = o.versao; }); }
    void this.atualizador.limpar();
    deposito.eventos.em('mudou', () => { this.verGravacao(); this.agendarRetrato(); });
    deposito.lembrancas.eventos.em('mudou', () => this.agendarRetrato());
    this.http = createServer((req, res) => void this.atender(req, res));
    // Mandar um arquivo grande por uma internet lenta leva mais que os 5 minutos de costume.
    if (o.nuvem) this.http.requestTimeout = UMA_HORA;
    this.http.on('upgrade', (req, socket, head) => {
      // Quem derruba a conexão no meio da recusa não pode derrubar o servidor junto.
      socket.on('error', () => socket.destroy());
      const certo = ['/ws', '/terminal', '/voz', '/ao-vivo', '/reuniao', '/legenda', '/interprete'].includes(req.url ?? '') && this.origemOk(req);
      if (!certo) return void socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      if (req.url === '/voz') return this.microfone.handleUpgrade(req, socket, head, (s) => this.escutar(s));
      if (req.url === '/legenda' || req.url === '/interprete') { const quem = req.url === '/legenda' ? 'legenda' : 'interprete'; return this.microfone.handleUpgrade(req, socket, head, (s) => this.ouvirSom(s, quem)); }
      if (req.url === '/reuniao') return this.microfone.handleUpgrade(req, socket, head, (s) => this.ouvirReuniao(s));
      if (req.url === '/ao-vivo') return this.microfone.handleUpgrade(req, socket, head, (s) => this.conversarAoVivo(s));
      this.ws.handleUpgrade(req, socket, head, (s) => (req.url === '/terminal' ? this.terminais.conectar(s) : this.conectar(s)));
    });
  }

  /** Antes de a porta abrir, para a primeira tela já receber a conversa. */
  private async voltarAUltima(): Promise<void> {
    try {
      const id = await this.conversas.ultima();
      if (id) await this.assistente.retomar(id);
    } catch (e) { console.error('[conversas] Não consegui voltar para a última:', semConversa(e)); }
  }

  async iniciar(porta: number): Promise<number> {
    // Perguntar ao Windows onde ficam as pastas demora, e o primeiro pedido não precisa esperar por isso.
    void this.lugares.preparar();
    void this.dono.abrir().then(() => this.ajustarDono());
    this.ajustarVoz();
    this.verAgentes();
    void this.diario.abrir().then(() => this.diario.ligar(this.o.deposito.ler().config.diario));
    void this.reuniao.abrir();
    void this.limites.abrir();
    void this.gravador.retomar();
    void this.copias.reler().then(() => this.backupDoDia());
    void procurarCodexDoApp().then(() => this.agendarRetrato());
    await this.plugins.ajustar(this.o.deposito.ler().config.plugins);
    this.conectores.abrir();
    this.celular.abrir();
    this.elo.abrir();
    await this.voltarAUltima();
    for (let p = porta; ; p++) {
      try {
        await new Promise<void>((ok, falha) => {
          this.http.once('error', falha);
          this.http.listen(p, '127.0.0.1', () => { this.http.off('error', falha); ok(); });
        });
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE' || porta === 0 || p >= porta + 10) throw e;
      }
    }
    this.porta = (this.http.address() as { port: number }).port;
    // Sem tela aberta ninguém veria o aviso, então o lembrete espera a próxima. Em um servidor ele sai na hora, pelo Telegram, e fica guardado para quando a página abrir.
    this.vigiaDoFoco.conferir();
    const alguem = () => this.o.nuvem === true || [...this.clientes].some((c) => c.readyState === c.OPEN);
    this.relogios.push(
      setInterval(() => { if (alguem()) this.assistente.tique(); }, 1000),
      setInterval(() => { if (alguem()) void this.vigia.tique(); }, 5000),
      setInterval(() => { if (alguem() && !emFolga(this.o.deposito.ler().sozinho, new Date())) void this.paginas.tique(); }, this.o.olharPaginasMs ?? 20_000),
      setInterval(() => { if (this.clientes.size) void this.mandarPc(); }, 4000),
      setInterval(() => { if (alguem() && !this.espera()) { this.objetivos.tique(); this.ronda.tique(); this.paineis.tique(); this.lista.tique(); } }, 60_000),
      setInterval(() => { if (!emFolga(this.o.deposito.ler().sozinho, new Date())) void this.repete.olhar(); }, this.o.olharRepeteMs ?? 60_000),
      setInterval(() => void this.aprendiz.tique(), 1500),
      setInterval(() => void this.gatilhos.tique(), 2000),
      setInterval(() => { this.reuniao.tique(); this.legenda.tique(); this.interprete.tique(); this.mao.tique(); }, 1000),
      setInterval(() => void this.olharEscritorio(), this.o.olharEscritorioMs ?? 5000),
      setInterval(() => this.olharJogo(), 4000),
      setInterval(() => { if (alguem()) this.foco.tique(); }, 1000),
      setInterval(() => this.olharLimites(), 20_000),
      setInterval(() => this.backupDoDia(), 30 * 60_000),
      ...(this.o.olharVersao ? [setInterval(() => { if (this.clientes.size) this.versoes.tique(); }, 60_000)] : []),
      setInterval(() => { for (const c of this.clientes) c.ping(); }, 30_000),
    );
    this.gatilhos.ligou();
    return this.porta;
  }

  private estadoEstudio(): EstadoEstudio { return Object.fromEntries(PACOTES.map((p) => [p.id, this.estudio[p.id].estado()])); }

  /** `pronto`: dá para usar agora, sem configurar mais nada. */
  private cerebros() {
    return this.retrato().provedores.map((p) => ({ id: p.id, nome: p.nome, nuvem: p.grupo !== 'local', pronto: p.grupo === 'agente' ? p.instalado : p.chave === 'obrigatoria' ? p.temChave : Boolean(p.modelo) }));
  }

  /** O que os ajustes por voz enxergam e podem fazer. */
  private painel(): Painel {
    const ler = () => this.o.deposito.ler().config;
    const pronta = (id: number) => this.vozes.estado().instaladas && (id <= 10 || this.temEstudio(id));
    return {
      ler, vozPronta: pronta, vozDemora: (id) => this.temEstudio(id) && !this.vozEstudio.estaPronta(id),
      mudar: async (m) => {
        await this.naFila(() => this.configurar(m, true));
        this.emitir({ tipo: 'retrato', retrato: this.retrato() });
      },
      emitir: (m) => this.emitir(m),
      faltaBaixar: (id) => {
        const p = pacoteDaVoz(id);
        const extra = p ? this.estudio[p].estado() : null;
        if (extra && !extra.total) return null;
        const falta = (e: { instaladas: boolean; total: number; parcial: number }) => (e.instaladas ? 0 : Math.max(0, e.total - e.parcial));
        return falta(this.vozes.estado()) + (extra ? falta(extra) : 0);
      },
      baixarVoz: (id) => void this.baixarVoz(id).catch((e: unknown) => console.error('[vozes]', semConversa(e))),
      cerebros: () => this.cerebros(),
      modelos: (id) => this.modelosDe(id),
      modelosDeVoz: () => this.modelosDeVoz().catch(() => []),
      convidado: (sim) => this.dono.convidar(sim),
      soDono: async () => {
        if (!this.dono.estado().temPerfil || ler().voz.ouvir !== 'embutido') return false;
        await this.naFila(() => this.configurar({ voz: { soMinha: true } }));
        return this.dono.convidar(false);
      },
      desligarSemCensura: () => this.desligarSemCensura(),
      ditado: (sim) => {
        if (!sim) return this.ditado.desligar() ? 'Ditado desligado.' : 'O ditado já está desligado.';
        if (this.reuniao.reuniao.ligada) throw new ErroFerramenta('Estou anotando uma reunião. Termine ela antes de ditar.');
        if (this.interprete.ligada) throw new ErroFerramenta(INTERPRETANDO);
        const texto = this.ditado.ligar();
        // Os dois juntos mandariam para o Google o que era só para escrever.
        this.aoVivo?.encerrar();
        return texto;
      },
      ...(this.o.nuvem ? {} : { nestePc: true as const }),
      aparelhos: () => this.aparelhos, ...(this.o.teclas ? { teclasLivres: this.o.teclas.livres, abrirBarra: this.o.teclas.barra } : {}),
      guardaCopiados: () => this.vigiaDeCopia.existe,
      temDiario: () => this.diario.existe,
      donoDoCelular: () => this.celular.estado().dono, celularesNoPc: () => this.elo.estado().celulares.length,
      temCamera: () => this.webcam.existe, pararMao: () => this.mao.parar(), insistirNaCamera: () => this.webcam.insistir(), temMaozinha: () => this.maozinha.existe, temNavegador: () => this.navegador.existe, temGravador: () => this.gravador.existe,
      apertar: async () => {
        const soltas = this.registro.todas().filter((f) => !f.soLeitura && f.grupo !== 'ajustes' && this.registro.nivelDe(f, ler()) === 'livre');
        if (soltas.length) await this.naFila(() => this.configurar({ niveis: Object.fromEntries(soltas.map((f) => [f.nome, 'confirmar'])) }));
        return soltas.length;
      },
    };
  }

  /** Carrega ou solta o modelo de quem fala, conforme o que está em uso. */
  private ajustarDono(): void {
    const pasta = this.o.deposito.ler().config.voz.pastaModelos || join(this.o.pastaDados, 'vozes');
    this.motor.medirQuemFala(this.dono.precisaDoModelo ? join(pasta, MODELO_DONO.precisa[0]!) : '');
    this.agendarRetrato();
  }

  /** Ligado por um clique, nunca por voz, texto, plugin ou conteúdo lido. */
  private async ligarSemCensura(modelo: string): Promise<void> {
    if (this.semCensura.estado === 'ligando') return;
    const aviso = (texto: string) => this.emitir({ tipo: 'aviso', titulo: 'Modo sem censura', texto, falar: false, tom: 'erro' });
    const porque = vozQueSai(this.o.deposito.ler().config.voz);
    if (porque) return aviso(porque);
    this.desligarSemCensura();
    this.olhos.parar();
    this.equipe.parar();
    this.objetivos.parar();
    this.ronda.parar();
    this.paineis.parar();
    this.lista.parar();
    this.palco.pararTodas();
    this.terminais.parar();
    this.administrador.fechar();
    const corte = new AbortController();
    this.ligandoLivre = corte;
    this.semCensura = { modelo, estado: 'ligando', ferramentas: false };
    this.webcam.ajustar();
    this.agendarRetrato();
    // O modelo carrega primeiro: a voz da placa só volta se ainda couber, senão fica a leve.
    this.vozEstudio.fechar();
    this.vozEstudio.reservar(true);
    try {
      const m = await this.livre.carregar(modelo, AbortSignal.any([corte.signal, AbortSignal.timeout(180_000)]));
      if (corte.signal.aborted) return;
      const mudou = vozQueSai(this.o.deposito.ler().config.voz);
      if (mudou) throw new ErroProvedor('config', mudou);
      this.semCensura = { modelo, estado: 'ligado', ferramentas: m.ferramentas };
      this.vozEstudio.reservar(false);
      this.assistente.ligarSemCensura();
      this.emitir({ tipo: 'conversa_limpa' });
    } catch (e) {
      if (corte.signal.aborted) return;
      this.semCensura = { modelo: '', estado: 'desligado', ferramentas: false };
      this.webcam.ajustar();
      this.vozEstudio.reservar(false);
      aviso(e instanceof ErroProvedor ? e.message : e instanceof Error && e.name === 'TimeoutError' ? 'O modelo demorou demais para carregar.' : 'Não consegui ligar.');
    } finally {
      if (this.ligandoLivre === corte) this.ligandoLivre = null;
      this.agendarRetrato();
    }
  }

  private desligarSemCensura(): boolean {
    const { modelo, estado } = this.semCensura;
    if (estado === 'desligado') return false;
    this.ligandoLivre?.abort();
    this.ligandoLivre = null;
    this.semCensura = { modelo: '', estado: 'desligado', ferramentas: false };
    this.webcam.ajustar();
    this.vozEstudio.reservar(false);
    this.assistente.desligarSemCensura();
    this.emitir({ tipo: 'conversa_limpa' });
    void this.livre.soltar(modelo);
    this.agendarRetrato();
    return true;
  }

  /** Baixa o que falta para uma voz e passa a usar. A pessoa já confirmou o tamanho. */
  private async baixarVoz(id: number): Promise<void> {
    const p = pacoteDaVoz(id);
    const certo = (this.vozes.estado().instaladas || await this.vozes.instalar()) && (!p || this.estudio[p].estado().instaladas || await this.estudio[p].instalar());
    if (!certo) return this.emitir({ tipo: 'aviso', titulo: 'Voz nova', texto: 'O download da voz não terminou. Dá para continuar em Configurações, na aba Voz.', falar: true, tom: 'erro' });
    await this.painel().mudar({ voz: { falar: 'embutido', vozEmbutida: id } });
    this.emitir({ tipo: 'aviso', titulo: 'Voz nova', texto: `Terminei de baixar. Agora eu falo assim, com a voz ${nomeDaVoz(id)}.`, falar: true, tom: 'ok' });
  }

  /** Uma mudança por vez, senão uma pode desfazer a outra. */
  private naFila(fn: () => Promise<void>): Promise<void> {
    const vez = this.filaConfig.then(fn);
    this.filaConfig = vez.catch(() => undefined);
    return vez;
  }

  private temEstudio(voz: number): boolean {
    const p = pacoteDaVoz(voz);
    return p !== null && this.estudio[p].estado().instaladas;
  }

  /** A voz do PC está em uso: escolhida, ou no lugar da do Google enquanto ela falha. */
  private falaNoPc(): boolean {
    const { falar } = this.o.deposito.ler().config.voz;
    return falar === 'embutido' || (falar === 'google' && Date.now() < this.googleParadoAte);
  }

  private chaveGoogle(): string | undefined { return this.o.cofre.obter(PROVEDOR_VOZ_GOOGLE, provedorPorId(PROVEDOR_VOZ_GOOGLE)!.url); }

  private async modelosDeVoz(): Promise<string[]> {
    const chave = this.chaveGoogle();
    if (!chave) throw new ErroVoz('Falta a sua chave do Google.');
    return modelosDeVozGoogle(this.o.enderecoVozGoogle ?? ENDERECO_GOOGLE, chave, AbortSignal.timeout(15_000));
  }

  /** Nova chave, voz ou modelo: vale tentar o Google de novo, e avisar de novo se falhar. */
  private soltarGoogle(): void { this.googleParadoAte = 0; this.googleAvisado = false; }

  /** Falso quando o Google não conseguiu: nada foi enviado ainda e a voz do PC assume. Numa prévia, o motivo sobe para a tela. */
  private async falarNoGoogle(texto: string, previa: string | undefined, res: ServerResponse, cab: Record<string, string>): Promise<boolean> {
    if (!previa && Date.now() < this.googleParadoAte) return false;
    const { voz } = this.o.deposito.ler().config;
    const corte = new AbortController();
    res.once('close', () => corte.abort());
    const demorou = new AbortController();
    let prazo = setTimeout(() => demorou.abort(), ESPERA_GOOGLE_MS);
    try {
      const chave = this.chaveGoogle();
      if (!chave) throw new ErroVoz('Falta a sua chave do Google.');
      const nome = VOZES_GOOGLE.some((v) => v.id === previa) ? previa! : voz.vozGoogle;
      for await (const som of falarGoogle({ base: this.o.enderecoVozGoogle ?? ENDERECO_GOOGLE, chave, modelo: voz.modeloGoogle, voz: nome, texto, sinal: AbortSignal.any([corte.signal, demorou.signal]) })) {
        clearTimeout(prazo);
        prazo = setTimeout(() => demorou.abort(), ESPERA_GOOGLE_MS);
        if (!res.headersSent) res.writeHead(200, { ...cab, 'content-type': 'audio/pcm', 'x-taxa': String(TAXA_GOOGLE), 'x-ritmo': '1', 'cache-control': 'no-store' });
        res.write(som);
      }
      res.end();
      if (!previa) this.googleAvisado = false;
      return true;
    } catch (e) {
      if (corte.signal.aborted) return true;
      const motivo = e instanceof ErroVoz ? e.message : demorou.signal.aborted ? 'O Google demorou demais para responder.' : 'Não consegui falar com o Google.';
      if (previa && !res.headersSent) throw new ErroVoz(motivo);
      if (!previa) {
        this.googleParadoAte = Date.now() + GOOGLE_PARADO_MS;
        this.ajustarVoz();
        if (!this.googleAvisado) this.emitir({ tipo: 'aviso', titulo: 'Voz do Google', texto: `${motivo} Por enquanto eu falo com a voz do PC.`, falar: false, tom: 'erro' });
        this.googleAvisado = true;
      }
      if (!res.headersSent) return false;
      res.destroy();
      return true;
    } finally { clearTimeout(prazo); }
  }

  /** A voz escolhida é de estúdio e ainda não carregou. */
  private vozFria(): boolean {
    const { voz } = this.o.deposito.ler().config;
    return this.falaNoPc() && this.temEstudio(voz.vozEmbutida) && !this.vozEstudio.estaPronta(voz.vozEmbutida);
  }

  /** Com jogo ou gravação, a placa é deles até a pessoa mandar o pedido. */
  private adiantarIa(texto: string): void {
    const { config } = this.o.deposito.ler();
    const { url, modelo } = { url: '', modelo: '', ...config.provedores.ollama };
    // Um modelo "cloud" passa pelo Ollama deste PC, mas roda fora dele e gasta a cota.
    if (config.cerebro !== 'ollama' || !soDestePc(url || provedorPorId('ollama')!.url) || /[:-]cloud$/.test(modelo)) return;
    this.rascunho = texto;
    // De tempos em tempos, e não depois da última tecla: quem digita sem parar só pararia no Enter.
    this.esperaIa ??= setTimeout(() => {
      this.esperaIa = undefined;
      const rascunho = this.rascunho;
      this.rascunho = '';
      if (this.jogo.ligado || this.jogoAberto() || gravando(this.o.deposito.ler()) || this.semCensura.estado !== 'desligado') return;
      void this.assistente.adiantar(rascunho).catch(() => undefined);
    }, 300).unref();
  }

  private aquecerVoz(): void { if (this.vozFria()) this.vozEstudio.adiantar(); }

  /** A voz escolhida fica carregada desde a abertura, para a primeira fala não esperar. */
  private ajustarVoz(): void {
    const { voz } = this.o.deposito.ler().config;
    const embutida = this.falaNoPc() && this.vozes.estado().instaladas;
    if (embutida) try { this.motor.prepararFala(); } catch { /* sem os modelos, a tela já explica */ }
    this.vozEstudio.querer(embutida && this.temEstudio(voz.vozEmbutida) ? voz.vozEmbutida : null, voz.semprePronta);
  }

  /** Uma frase inteira, para juntar em um arquivo. A velocidade é a normal: a da conversa é gosto de quem ouve. */
  private async dizer(escrito: string, voz: number, sinal: AbortSignal): Promise<{ taxa: number; pcm: Int16Array }> {
    const texto = comoSeFala(escrito);
    if (!pacoteDaVoz(voz)) {
      const { taxa, pcm } = abrirWav(await this.motor.falar(texto, voz - 1, 1));
      return { taxa, pcm: amostras(pcm) };
    }
    const som = await this.vozEstudio.falar(comNomeFalado(texto), voz, sinal), partes: Uint8Array[] = [];
    for await (const p of som.pedacos) partes.push(p);
    return { taxa: som.taxa, pcm: amostras(Buffer.concat(partes)) };
  }

  /** Falso quando a voz de estúdio não pode falar agora; nada foi enviado ainda e a voz leve assume. */
  private async falarEstudio(texto: string, pedida: number, res: ServerResponse, cab: Record<string, string>): Promise<boolean> {
    const voz = this.vozEstudio.quemFala(pedida);
    if (!this.temEstudio(voz) || !(await this.vozEstudio.podeUsar(voz))) return false;
    const corte = new AbortController();
    res.once('close', () => corte.abort());
    // Modelo grande em HD leva até 40 s na primeira vez: a voz leve responde e a escolhida continua carregando atrás.
    const demorou = new AbortController();
    const prazo = this.vozFria() && voz === this.o.deposito.ler().config.voz.vozEmbutida ? setTimeout(() => demorou.abort(), ESPERA_FRIA_MS) : undefined;
    this.aquecerVoz();
    try {
      const som = await this.vozEstudio.falar(comNomeFalado(texto), voz, AbortSignal.any([corte.signal, demorou.signal])).finally(() => clearTimeout(prazo));
      res.writeHead(200, { ...cab, 'content-type': 'audio/pcm', 'x-taxa': String(som.taxa), 'x-ritmo': '1', 'cache-control': 'no-store' });
      for await (const p of som.pedacos) res.write(p);
      res.end();
    } catch (e) {
      if (corte.signal.aborted) return true;
      if (demorou.signal.aborted) return false;
      if (!res.headersSent) { console.error('[estudio]', voz, semConversa(e)); return false; }
      res.destroy();
    }
    return true;
  }

  async fechar(): Promise<void> {
    this.relogios.forEach(clearInterval);
    // Cifrar leva um ou dois segundos, e a janela só espera quatro.
    const diario = this.diario.fechar();
    this.vigiaDoFoco.fechar();
    this.resumindo?.abort();
    this.legenda.parar();
    this.interprete.parar();
    this.live.sair();
    this.previas.fecharTodas();
    this.pedidosDosMiniapps.parar();
    this.guardado.terminar();
    this.mao.parar();
    this.webcam.fechar();
    this.gravador.fechar();
    const reuniao = this.reuniao.fechar();
    this.celular.fechar();
    this.elo.fechar();
    this.atelie.fechar();
    if (this.agendado) clearTimeout(this.agendado);
    clearTimeout(this.esperaIa);
    this.assistente.cancelar();
    this.maozinha.fechar();
    this.navegador.encerrar();
    if (this.semCensura.estado !== 'desligado') { this.ligandoLivre?.abort(); await this.livre.soltar(this.semCensura.modelo); }
    this.equipe.parar();
    this.objetivos.parar();
    this.ronda.parar();
    this.paineis.parar();
    this.lista.parar();
    this.palco.pararTodas();
    this.terminais.fechar();
    this.servicos.cancelarTodos();
    this.terminal.fechar();
    this.comandosProntos.fechar();
    this.conectores.fechar();
    this.administrador.fechar();
    this.vozes.cancelar();
    this.modeloDono.cancelar();
    this.modeloMao.cancelar();
    for (const i of Object.values(this.estudio)) i.cancelar();
    await this.silencios.parar();
    this.midia.fechar();
    this.ditado.desligar();
    this.motor.fechar();
    this.janelas.encerrar();
    this.vozEstudio.encerrar();
    this.vigiaDeJogo.fechar();
    this.gatilhos.fechar();
    this.vigiaDeCopia.fechar();
    this.limites.guardar();
    this.guardarConta();
    for (const c of [...this.ws.clients, ...this.microfone.clients]) c.terminate();
    this.o.deposito.salvar();
    for (const h of [this.http, ...(this.porArquivo ? [this.porArquivo] : [])]) await new Promise<void>((ok) => { h.close(() => ok()); h.closeAllConnections(); });
    await diario;
    await reuniao;
    await this.conversas.assentar();
  }

  private origemOk(req: IncomingMessage): boolean {
    // Em desenvolvimento, o Vite repassa o pedido com o Host dele.
    const dev = this.o.origemDev !== undefined && req.headers.host === new URL(this.o.origemDev).host;
    return (dev || hostCerto(req, this.porta)) && origemCerta(req, this.porta, this.o.origemDev);
  }

  private async atender(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const cab = cabecalhos(this.porta, req.url === '/mao.html', CONVERSOR.test(req.url ?? ''));
    const json = (status: number, valor: unknown) => { res.writeHead(status, { ...cab, 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(valor)); };
    try {
      const dev = this.o.origemDev !== undefined && req.headers.host === new URL(this.o.origemDev).host;
      if (!hostCerto(req, this.porta) && !dev) throw new PedidoRuim(403, 'Endereço não permitido.');
      const caminho = new URL(req.url ?? '/', 'http://x').pathname;
      if (caminho.startsWith('/api/')) {
        if (!tokenCerto(this.o.token, req.headers.authorization?.replace(/^Bearer /, ''))) throw new PedidoRuim(401, 'Não autorizado.');
        if (caminho === '/api/saude' && req.method === 'GET') return json(200, { app: 'menoli-assistente', versao: this.o.versao });
        if (req.method !== 'POST' || !this.origemOk(req)) throw new PedidoRuim(403, 'Não permitido.');
        const config = this.o.deposito.ler().config;
        if (caminho === '/api/transcrever') return json(200, { texto: await transcrever(config, this.o.cofre, await corpo(req, MAX_AUDIO)) });
        const som = /^\/api\/som\/([\w-]{8,64})(\/fim)?$/.exec(caminho);
        if (som) return json(200, { falas: await this.midia.ouvir(som[1]!, await corpo(req, MAX_PEDACO), som[2] !== undefined) });
        const visto = /^\/api\/midia\/([\w-]{20,64})$/.exec(caminho);
        if (visto) {
          if (!this.midia.receber(visto[1]!, JSON.parse((await corpo(req, MAX_VISTO)).toString('utf8')))) throw new PedidoRuim(404, 'Ninguém mais espera por isso.');
          return json(200, {});
        }
        const andou = /^\/api\/midia\/([\w-]{20,64})\/andou$/.exec(caminho);
        if (andou) {
          if (!this.midia.andou(andou[1]!, Number((await corpo(req, 64)).toString('utf8')))) throw new PedidoRuim(404, 'Ninguém mais espera por isso.');
          return json(200, {});
        }
        const arrumado = /^\/api\/midia\/([\w-]{20,64})\/salvar$/.exec(caminho);
        if (arrumado) {
          // A janela diz só quais páginas ficam. De qual arquivo elas são, quem sabe é o bilhete.
          const paginas = (await corpo(req, 64_000)).toString('utf8'), arquivos = await this.midia.pdfArrumado(arrumado[1]!);
          if (arquivos === null) throw new PedidoRuim(404, 'Essas páginas não valem mais. Abra o PDF de novo.');
          const r = await this.assistente.clique('mexer_pdf', { fazer: 'montar', arquivos, paginas });
          return json(200, r ? { texto: r.texto, caminho: r.rastro?.[0]?.caminho ?? '' } : {});
        }
        const editada = /^\/api\/imagem\/([\w-]{20,64})$/.exec(caminho);
        if (editada) {
          if (!this.midia.esperaPronta(editada[1]!) || !this.midia.receberPronta(editada[1]!, await corpo(req, this.midia.eFilme(editada[1]!) ? MAX_FILME_BYTES : MAX_IMAGEM_PRONTA))) throw new PedidoRuim(404, 'Ninguém mais espera por isso.');
          return json(200, {});
        }
        const novo = /^\/api\/pedaco\/([\w-]{20,64})(\/fim)?$/.exec(caminho);
        if (novo) {
          const dados = await corpo(req, novo[2] ? 64 : MAX_DO_ARQUIVO_NOVO);
          if (!(novo[2] ? this.midia.fecharPedacos(novo[1]!, Number(dados.toString('utf8'))) : await this.midia.guardarPedaco(novo[1]!, Number(req.headers['x-onde'] ?? NaN), dados))) throw new PedidoRuim(404, 'Ninguém mais espera por isso.');
          return json(200, {});
        }
        if (caminho === '/api/paginas') {
          // Um PDF digitalizado que a pessoa soltou na conversa: a página dela não sabe abrir, e aqui ele vira imagem.
          const parar = new AbortController(), cabem = Math.min(MAX_IMAGENS, Math.max(1, Math.trunc(Number(req.headers['x-cabem'])) || 1)), pdf = await corpo(req, MAX_PDF);
          res.on('close', () => parar.abort());
          return json(200, await olhosDePdf(this.midia)(pdf, 1, PAGINAS_POR_VEZ, parar.signal, cabem));
        }
        if (this.entregas && caminho === '/api/baixar') {
          const { caminho: qual } = JSON.parse((await corpo(req, 16_000)).toString('utf8')) as { caminho?: unknown };
          if (typeof qual !== 'string' || !qual) throw new PedidoRuim(400, 'Arquivo inválido.');
          return json(200, await this.entregas.preparar(qual));
        }
        if (this.entregas && caminho === '/api/receber') return json(200, await this.entregas.receber(decodeURIComponent(String(req.headers['x-nome'] ?? '')), req));
        if (caminho === '/api/extensao') return json(200, await this.conectores.abrirArquivo(await corpo(req, MAX_EXTENSAO)));
        if (caminho === '/api/extensao/instalar') {
          const { id, valores } = JSON.parse((await corpo(req, 512 * 1024)).toString('utf8')) as { id?: unknown; valores?: unknown };
          return json(200, { conector: await this.conectores.instalar(String(id), valores) });
        }
        if (caminho === '/api/vozes') return json(200, { vozes: await listarVozes(config, this.o.cofre) });
        if (caminho === '/api/vozes-google') return json(200, { modelos: await this.modelosDeVoz() });
        if (caminho === '/api/falar') {
          const { texto: escrito, voz, lingua } = JSON.parse((await corpo(req, 64_000)).toString('utf8')) as { texto?: unknown; voz?: unknown; lingua?: unknown };
          if (typeof escrito !== 'string' || !escrito.trim() || escrito.length > 4000) throw new PedidoRuim(400, 'Texto inválido.');
          if (lingua === 'pt' || ehLingua(lingua)) {
            // O intérprete fala sempre com a voz leve deste PC: ela sabe as línguas, começa logo e o texto não sai daqui.
            const n = config.voz.vozEmbutida, { velocidade } = config.voz, nossa = lingua === 'pt';
            const som = await this.motor.falar(nossa ? comoSeFala(escrito) : escrito, (n >= 1 && n <= 10 ? n : vozLeveParecida(n)) - 1, nossa ? velocidade : Math.min(velocidade, VELOCIDADE.normal), nossa ? undefined : lingua);
            res.writeHead(200, { ...cab, 'content-type': 'audio/wav', 'cache-control': 'no-store' });
            return void res.end(som);
          }
          const texto = comoSeFala(escrito);
          // Um número é prévia de uma voz embutida: essa nunca vai para o Google.
          const google = config.voz.falar === 'google';
          if (google && !Number(voz)) {
            if (await this.falarNoGoogle(texto, typeof voz === 'string' && voz ? voz : undefined, res, cab)) return;
            // Sem as vozes embutidas, quem fala no lugar é a voz do sistema, na própria página.
            if (!this.vozes.estado().instaladas) return json(503, { erro: 'A voz do Google falhou.', reserva: 'navegador' });
          }
          if (google || config.voz.falar === 'embutido') {
            const n = Math.trunc(Number(voz) || config.voz.vozEmbutida);
            if (n > 10 && await this.falarEstudio(texto, n, res, cab)) return;
            const som = await this.motor.falar(texto, (n >= 1 && n <= 10 ? n : vozLeveParecida(n)) - 1, config.voz.velocidade);
            res.writeHead(200, { ...cab, 'content-type': 'audio/wav', 'cache-control': 'no-store' });
            return void res.end(som);
          }
          const a = await falar(config, this.o.cofre, texto, typeof voz === 'string' && voz ? voz.slice(0, 120) : undefined);
          res.writeHead(200, { ...cab, 'content-type': a.tipo, 'cache-control': 'no-store' });
          return void res.end(a.audio);
        }
        throw new PedidoRuim(404, 'Não existe.');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new PedidoRuim(405, 'Não permitido.');
      const midia = /^\/midia\/([\w-]{20,64})(?:\/(\d{1,2}))?$/.exec(caminho);
      if (midia) { if (!this.midia.servir(midia[1]!, req, res, cab, Number(midia[2] ?? 0))) throw new PedidoRuim(404, 'Não existe.'); return; }
      const criada = /^\/estudio\/([\w-]{32})$/.exec(caminho);
      if (criada) { if (!await this.atelie.trabalho.servir(criada[1]!, req, res, cab)) throw new PedidoRuim(404, 'Não existe.'); return; }
      const pronto = this.entregas && /^\/baixar\/([\w-]{32})$/.exec(caminho);
      if (pronto) { if (!await this.entregas!.servir(pronto[1]!, req, res, cab)) throw new PedidoRuim(404, 'Este link já venceu. Clique em Baixar de novo na conversa.'); return; }
      if (caminho.startsWith('/previa/')) { if (!await this.previas.servir(new URL(req.url ?? '/', 'http://x').pathname, req, res, this.porta, this.o.origemDev)) throw new PedidoRuim(404, 'Não existe.'); return; }
      if (caminho === CAMINHO_DA_VOLTA && req.method === 'GET') {
        const r = await this.conectores.volta(new URL(req.url ?? '/', 'http://x').searchParams);
        res.writeHead(r.certo ? 200 : 400, { ...cab, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return void res.end(paginaDaVolta(r));
      }
      if (caminho === '/mao/modelo') return this.enviar(join(this.o.pastaDados, 'modelos', MODELO_MAO.precisa[0]!), 'no-cache', req, res, cab);
      this.arquivoWeb(caminho, req, res, cab);
    } catch (e) {
      if (res.headersSent) return void res.destroy();
      if (e instanceof PedidoRuim) return json(e.status, { erro: e.message });
      if (e instanceof ErroVoz || e instanceof ErroFerramenta) return json(502, { erro: e.message });
      if (e instanceof ErroDeLigacao) return json(400, { erro: e.message });
      if (e instanceof SyntaxError || e instanceof URIError) return json(400, { erro: 'Pedido inválido.' });
      console.error('[http]', semConversa(e));
      json(500, { erro: 'Erro interno.' });
    }
  }

  /** A página que ele acabou de criar aparece ao lado da conversa. */
  private async mostrarPaginas(rastro: readonly Rastro[], id: string): Promise<void> {
    for (const r of rastro) {
      if (r.pasta || !daParaVer(r.caminho) || (r.fez !== 'criou' && r.fez !== 'editou')) continue;
      try { this.emitir({ tipo: 'previa', id, previa: await this.previas.abrir(r.caminho), abrir: r.fez === 'criou' }); } catch { /* sumiu nesse meio tempo */ }
    }
  }

  private arquivoWeb(caminho: string, req: IncomingMessage, res: ServerResponse, cab: Record<string, string>): void {
    const base = resolve(this.o.pastaWeb);
    let nome: string;
    try { nome = decodeURIComponent(caminho); } catch { throw new PedidoRuim(400, 'Endereço inválido.'); }
    const alvo = resolve(join(base, nome === '/' ? 'index.html' : nome));
    if (!estaDentro(base, alvo) || nome.includes('\0')) throw new PedidoRuim(404, 'Não existe.');
    this.enviar(alvo, caminho.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache', req, res, cab);
  }

  private enviar(alvo: string, guardar: string, req: IncomingMessage, res: ServerResponse, cab: Record<string, string>): void {
    let tamanho = -1;
    try { const s = statSync(alvo); if (s.isFile()) tamanho = s.size; } catch { /* não existe */ }
    if (tamanho < 0) throw new PedidoRuim(404, 'Não existe.');
    res.writeHead(200, { ...cab, 'content-type': TIPOS[extname(alvo)] ?? 'application/octet-stream', 'content-length': tamanho, 'cache-control': guardar });
    if (req.method === 'HEAD') return void res.end();
    createReadStream(alvo).on('error', () => res.destroy()).pipe(res);
  }

  /** Conexão só do microfone: primeiro o token, depois o som em blocos de 16 bits. */
  private escutar(s: WebSocket): void {
    let escuta: ReturnType<MotorDeVoz['ouvir']> | null = null;
    const prazo = setTimeout(() => s.close(DEMOROU, 'demorou'), 5000);
    s.on('error', () => s.terminate());
    s.on('close', () => { clearTimeout(prazo); escuta?.fechar(); if (escuta) this.ditado.desligar('O microfone fechou.'); });
    s.on('message', (cru, binario) => {
      if (escuta) {
        const b = cru as Buffer;
        if (binario && b.length > 0 && b.length % 2 === 0) escuta.som(new Uint8Array(b).buffer);
        return;
      }
      let m: { tipo?: unknown; token?: unknown } = {};
      try { m = Object(JSON.parse(binario ? '' : cru.toString())) as typeof m; } catch { /* recusa abaixo */ }
      if (m.tipo !== 'entrar' || !tokenCerto(this.o.token, m.token)) return s.close(4401, 'token errado');
      clearTimeout(prazo);
      const mandar = (r: unknown) => { if (s.readyState === s.OPEN) s.send(JSON.stringify(r)); };
      try {
        escuta = this.motor.ouvir((x) => mandar(this.semConversaDaReuniao(this.paraDitar(x, this.dono.filtrar(x, () => void this.configurar({ voz: { soMinha: true } }))))), () => { this.dono.parar(); s.close(); }, {
          // Já olha a placa enquanto a pessoa fala, para não gastar esse tempo depois de ouvir o nome.
          quer: () => { if (this.ditado.ligado || this.reuniao.reuniao.ligada) return false; const fria = this.vozFria(); if (fria) void this.vozEstudio.podeUsar(this.o.deposito.ler().config.voz.vozEmbutida); return fria; },
          ouviu: (texto) => { if (this.reuniao.reuniao.ligada) return; const c = this.o.deposito.ler().config; if (separarAtivacao(texto, c.nome, c.voz.grafias).chamou) { this.aquecerVoz(); this.vozEstudio.acordar(); this.adiantarIa(texto); } },
        });
        if (this.o.deposito.ler().config.voz.falar === 'embutido') this.motor.prepararFala();
      } catch (e) { mandar({ tipo: 'erro', texto: e instanceof ErroVoz ? e.message : 'A escuta não conseguiu começar.' }); s.close(); }
    });
  }

  /** Com o ditado ligado, a fala vai para o campo em foco e a tela só sabe que alguém falou: nada vira pedido nem chega à IA. */
  private paraDitar(crua: DaEscuta, m: DaEscuta): DaEscuta {
    if (!this.ditado.ligado || m.tipo !== 'fala') return m;
    // O filtro de voz troca a ordem de parar de outra pessoa por "para", e isso não é texto dela.
    if (m.texto && crua.tipo === 'fala' && crua.texto === m.texto) void this.ditado.ouvir(m.texto);
    return { ...m, texto: '' };
  }

  /** O que foi dito na reunião não vira pedido: daqui só passa a ordem dada a ele pelo nome. */
  private semConversaDaReuniao(m: DaEscuta): DaEscuta {
    if (!this.reuniao.reuniao.ligada || m.tipo !== 'fala' || !m.texto) return m;
    const { nome, voz } = this.o.deposito.ler().config;
    return ordemFalada(m.texto, nome, voz.grafias) ? m : { ...m, texto: '' };
  }

  /** Por que não dá para anotar uma reunião agora. Vazio quando dá. */
  private semReuniao(): string {
    const { voz } = this.o.deposito.ler().config;
    if (!this.vozes.estado().instaladas) return 'Para anotar a reunião eu uso a escuta que roda neste PC, e ela ainda não foi baixada. Veja em Configurações, na aba Voz.';
    if (this.ditado.ligado) return 'O ditado está ligado. Diga "para o ditado" e peça de novo.';
    if (this.aoVivo) return 'A conversa ao vivo está aberta. Termine ela e peça de novo.';
    if (this.legenda.ligada) return 'A legenda está ligada. Diga "desliga a legenda" e peça de novo.';
    if (this.interprete.ligada) return INTERPRETANDO;
    if (gravando(this.o.deposito.ler())) return 'O modo gravação está ligado. Diga "terminei de gravar" e peça de novo.';
    if (voz.mutado && !this.o.deposito.ler().config.reuniao.pc) return 'O microfone está no mudo e o som do PC está desligado nas opções da reunião. Ligue um dos dois.';
    return '';
  }

  /** Tem trabalho andando: um pedido na conversa ou um agente. Um cartão esperando o clique não conta, porque sem a pessoa nada anda. */
  get trabalhando(): boolean { return (this.assistente.ocupado && !this.assistente.esperandoResposta) || this.palco.algumaRodando || this.equipe.algumRodando || this.objetivos.algumRodando || this.ronda.andando || this.paineis.andando || this.lista.andando; }
  /** A pessoa voltou a mexer no PC depois de um tempo fora. */
  voltou(): void { this.gatilhos.voltou(); }
  /** Quais atalhos do computador inteiro o aplicativo conseguiu para ele. */
  dasTeclas(m: unknown): void { const o = Object(m) as Record<string, unknown>; this.teclas = { falar: o.falar === true, barra: o.barra === true }; this.agendarRetrato(); }
  /** O que a parte do aplicativo com a câmera conta. */
  daCamera(m: unknown): void { this.mao.receber(m); }
  daWebcam(m: unknown): void { this.webcam.receber(m); }
  daMaozinha(m: unknown): void { this.maozinha.receber(m); }
  doNavegador(m: unknown): void { this.navegador.receber(m); }
  daPagina(m: unknown): void { this.escondidas?.receber(m); }
  doGravador(m: unknown): void { this.gravador.receber(m); }
  private semMao(): string { return this.o.camera ? '' : 'Controlar com a mão funciona no aplicativo para Windows.'; }

  /** Por que não dá para ligar a legenda agora. Vazio quando dá. */
  private semLegenda(): string {
    if (!this.vozes.estado().instaladas) return 'A legenda usa a escuta que roda neste PC, e ela ainda não foi baixada. Veja em Configurações, na aba Voz.';
    return this.reuniao.reuniao.ligada ? 'Estou anotando uma reunião. Termine ela e peça de novo.' : this.interprete.ligada ? INTERPRETANDO : '';
  }

  /** Por que não dá para interpretar uma conversa agora. Vazio quando dá. */
  private semInterprete(): string {
    if (this.o.nuvem) return 'Na nuvem eu não uso o microfone. O intérprete funciona no aplicativo do computador.';
    if (!this.vozes.estado().instaladas) return 'O intérprete usa a escuta e a voz que rodam neste PC, e elas ainda não foram baixadas. Veja em Configurações, na aba Voz.';
    if (!this.iaDaVez()) return 'Para traduzir eu preciso de uma IA. Escolha em Configurações, na aba Cérebro.';
    if (this.reuniao.reuniao.ligada) return 'Estou anotando uma reunião. Termine ela e peça de novo.';
    if (this.ditado.ligado) return 'O ditado está ligado. Diga "para o ditado" e peça de novo.';
    if (this.legenda.ligada) return 'A legenda está ligada. Diga "desliga a legenda" e peça de novo.';
    if (gravando(this.o.deposito.ler())) return 'O modo gravação está ligado. Diga "terminei de gravar" e peça de novo.';
    return '';
  }

  /** Uma conexão só, da tela em que a pessoa clicou: primeiro o token, depois só som. */
  private ouvirSom(s: WebSocket, quem: 'legenda' | 'interprete'): void {
    const q = this[quem];
    const prazo = setTimeout(() => s.close(DEMOROU, 'demorou'), 5000);
    s.on('error', () => s.terminate());
    s.on('close', () => {
      clearTimeout(prazo);
      if (this.sons[quem] !== s) return;
      this.sons[quem] = null;
      // Se ela já desligou e a pessoa pediu de novo, o cartão novo fica.
      if (q.ligada) q.parar(`A tela que ouvia o som fechou, então ${quem === 'legenda' ? 'desliguei a legenda' : 'encerrei o intérprete'}.`);
    });
    s.on('message', (cru, binario) => {
      if (this.sons[quem] === s) {
        const b = cru as Buffer;
        if (binario && b.length > 0 && b.length % 2 === 0) q.som(Buffer.from(b));
        return;
      }
      let m: { tipo?: unknown; token?: unknown } = {};
      try { m = Object(JSON.parse(binario ? '' : cru.toString())) as typeof m; } catch { /* recusa abaixo */ }
      if (m.tipo !== 'entrar' || !tokenCerto(this.o.token, m.token)) return s.close(4401, 'token errado');
      if (!q.ligada || this.sons[quem]) return s.close(4403, 'desligada');
      clearTimeout(prazo);
      this.sons[quem] = s;
    });
  }

  /** Um lado da conversa por conexão: primeiro o token e o lado, depois só som. */
  private ouvirReuniao(s: WebSocket): void {
    let canal: Canal | null = null;
    const prazo = setTimeout(() => s.close(DEMOROU, 'demorou'), 5000);
    s.on('error', () => s.terminate());
    s.on('close', () => {
      clearTimeout(prazo);
      if (canal) this.sonsDaReuniao.delete(s);
      // A janela fechou ou recarregou: nada mais chega, então o tempo não pode continuar correndo.
      if (canal && !this.sonsDaReuniao.size) this.reuniao.pausar('A tela que ouvia a reunião fechou. Clique em Continuar para eu voltar a ouvir.');
    });
    s.on('message', (cru, binario) => {
      if (canal) {
        const b = cru as Buffer;
        if (binario && b.length > 0 && b.length % 2 === 0) this.reuniao.som(canal, Buffer.from(b));
        return;
      }
      let m: { tipo?: unknown; token?: unknown; canal?: unknown } = {};
      try { m = Object(JSON.parse(binario ? '' : cru.toString())) as typeof m; } catch { /* recusa abaixo */ }
      if (m.tipo !== 'entrar' || !tokenCerto(this.o.token, m.token)) return s.close(4401, 'token errado');
      const pedido = m.canal === 'voce' || m.canal === 'outros' ? m.canal : null;
      if (!pedido || !this.reuniao.aceita(pedido)) return s.close(4403, 'desligada');
      clearTimeout(prazo);
      canal = pedido;
      this.sonsDaReuniao.add(s);
    });
  }

  /** A IA que a tela mostrou antes do clique, para ler um texto sem ferramenta nenhuma. O modo sem censura promete que nada sai deste PC. */
  /** A que a pessoa está usando, para um trabalho que não é da conversa. */
  private iaDaVez(): { ia: Provedor; nuvem: boolean } | null { const id = this.semCensura.estado === 'ligado' ? SEM_CENSURA : this.o.deposito.ler().config.cerebro; try { return id === 'comandos' ? null : this.iaDoClique(id, 'traduzir'); } catch { return null; } }
  private iaDoClique(para: string, oque: 'resumir' | 'traduzir'): { ia: Provedor; nuvem: boolean } {
    const { deposito } = this.o;
    const separado = this.semCensura.estado === 'ligado';
    const id = separado ? SEM_CENSURA : deposito.ler().config.cerebro;
    if (id === 'comandos') throw new ErroFerramenta(`Para ${oque} eu preciso de uma IA. Escolha em Configurações, na aba Cérebro.`);
    if (this.semCensura.estado === 'ligando') throw new ErroFerramenta('Espere o modo sem censura terminar de ligar.');
    if (id !== para) throw new ErroFerramenta('A IA mudou depois que a tela mostrou o destino. Confira e clique de novo.');
    return { ia: separado ? this.livre.provedor(this.semCensura.modelo, false) : this.criar(id), nuvem: !separado && provedorPorId(id)?.grupo !== 'local' };
  }

  /** Criar imagem ocupa a placa inteira. Enquanto isso fala a voz leve, e o que estiver carregado e parado sai. */
  private async liberarAPlaca(precisaMb: number): Promise<void> {
    this.vozEstudio.reservar(true);
    const falta = async (): Promise<boolean> => Number.parseInt(await pcDeVerdade.memoriaLivre(), 10) < precisaMb;
    if (!await falta()) return;
    this.vozEstudio.largar();
    await new Promise((ok) => setTimeout(ok, 1500));
    if (await falta()) await this.livre.soltarTodos();
  }

  private async resumirReuniao(para: string): Promise<void> {
    const r = this.reuniao.reuniao;
    if (r.onde !== 'revisar' || this.resumindo) return;
    const { ia, nuvem } = this.iaDoClique(para, 'resumir');
    const corte = this.resumindo = new AbortController();
    const comeco = r.comeco.getTime();
    try {
      const feito = await resumirReuniao(r.texto(), pedacoPara(nuvem), async (sistema, texto) => (await ia.passo({ sistema, mensagens: [{ papel: 'usuario', texto }], ferramentas: [], sinal: AbortSignal.any([corte.signal, AbortSignal.timeout(300_000)]), aoTexto: () => undefined })).texto, (t) => { if (!corte.signal.aborted) r.resumir(t); });
      if (!corte.signal.aborted && r.onde === 'revisar' && r.comeco.getTime() === comeco) r.comResumo(feito);
    } catch (e) {
      if (corte.signal.aborted) return;
      r.resumir('');
      throw e instanceof ErroFerramenta ? e : new ErroFerramenta(e instanceof ErroProvedor ? e.message : e instanceof Error && e.name === 'TimeoutError' ? 'A IA demorou demais para resumir.' : 'Não consegui resumir. O texto continua aqui.');
    } finally { if (this.resumindo === corte) this.resumindo = null; }
  }

  /** Conversa por voz com o Google. A tela manda o token, a primeira frase e depois só som. */
  private conversarAoVivo(s: WebSocket): void {
    let conversa: ConversaAoVivo | null = null;
    const prazo = setTimeout(() => s.close(DEMOROU, 'demorou'), 5000);
    s.on('error', () => s.terminate());
    s.on('close', () => { clearTimeout(prazo); conversa?.encerrar(); });
    s.on('message', (cru, binario) => {
      if (conversa) { if (binario) conversa.som(cru as Buffer); return; }
      let m: { tipo?: unknown; token?: unknown; texto?: unknown } = {};
      try { m = Object(JSON.parse(binario ? '' : cru.toString())) as typeof m; } catch { /* recusa abaixo */ }
      if (m.tipo !== 'entrar' || !tokenCerto(this.o.token, m.token)) return s.close(4401, 'token errado');
      clearTimeout(prazo);
      const { deposito, cofre } = this.o;
      // O modo sem censura promete que nada sai do PC, e sem a tela aberta ninguém responde às confirmações.
      if (!podeAoVivo(deposito.ler().config.voz) || this.semCensura.estado !== 'desligado' || this.ditado.ligado || this.reuniao.reuniao.ligada || !this.clientes.size) return s.close(4403, 'desligada');
      this.aoVivo?.encerrar();
      const minha = conversa = this.aoVivo = new ConversaAoVivo({
        tela: { mandar: (r) => { if (s.readyState === s.OPEN) s.send(JSON.stringify(r)); }, som: (b) => { if (s.readyState === s.OPEN) s.send(b); } },
        assistente: this.assistente, deposito, endereco: this.o.enderecoAoVivo ?? ENDERECO_AO_VIVO,
        chave: cofre.obter(PROVEDOR_AO_VIVO, provedorPorId(PROVEDOR_AO_VIVO)!.url),
        aoFim: () => { if (this.aoVivo === minha) this.aoVivo = null; s.close(); },
        ...(this.o.temposAoVivo ? { tempos: this.o.temposAoVivo } : {}),
      });
      minha.comecar(typeof m.texto === 'string' ? m.texto.trim().slice(0, 2000) : '');
    });
  }

  /** Na nuvem, o que eu avisei sem nenhuma página aberta. */
  private perdidos: Array<Extract<DoServidor, { tipo: 'aviso' }>> = [];

  /** Atende também por um arquivo desta máquina, sem abrir nenhuma porta de rede. É por ele que a porta com senha fala comigo. */
  async atenderEm(caminho: string): Promise<void> {
    rmSync(caminho, { force: true });
    const s = createServer();
    for (const e of ['request', 'upgrade'] as const) s.on(e, (...a: unknown[]) => { this.http.emit(e, ...a); });
    await new Promise<void>((ok, nao) => { s.once('error', nao); s.listen(caminho, ok); });
    s.requestTimeout = UMA_HORA;
    this.porArquivo = s;
  }
  private porArquivo: Server | null = null;

  private conectar(s: WebSocket): void {
    let dentro = false;
    const responder = (r: DoServidor): void => { if (s.readyState === s.OPEN) s.send(JSON.stringify(r)); };
    const tela: QuemVe = { estado: (estado) => responder({ tipo: 'navegador_ao_vivo', estado }), quadro: (dados) => responder({ tipo: 'navegador_quadro', dados }) };
    const prazo = setTimeout(() => s.close(DEMOROU, 'demorou'), 5000);
    s.on('error', () => s.terminate());
    s.on('close', () => {
      clearTimeout(prazo);
      this.clientes.delete(s);
      this.navegador.naoVer(tela);
      if (!dentro || this.clientes.size) return;
      this.ditado.desligar(); this.aprendiz.descartar();
      // Ninguém mais na tela para responder: o que estava esperando confirmação é cancelado. Em um servidor, a pessoa fecha a página e volta depois.
      if (!this.o.nuvem) { this.assistente.cancelar(); this.palco.pararTodas(); }
    });
    s.on('message', (cru, binario) => {
      let m: DoCliente;
      try { m = JSON.parse(binario ? '' : cru.toString()) as DoCliente; } catch { return s.close(4400, 'mensagem inválida'); }
      if (!m || typeof m !== 'object') return s.close(4400, 'mensagem inválida');
      if (!dentro) {
        if (m.tipo !== 'entrar' || !tokenCerto(this.o.token, m.token)) return s.close(4401, 'token errado');
        dentro = true;
        clearTimeout(prazo);
        this.clientes.add(s);
        if (typeof m.mp4 === 'boolean') this.sabeMp4.set(s, m.mp4);
        if (m.mp4) this.atelie.janelaAbriu();
        this.verAgentes();
        s.send(JSON.stringify({ tipo: 'retrato', retrato: this.retrato() } satisfies DoServidor));
        for (const pedido of [...this.equipe.cartoes(), ...this.objetivos.cartoes(), ...this.palco.cartoes()]) s.send(JSON.stringify({ tipo: 'confirmacao', pedido } satisfies DoServidor));
        void this.mandarPc();
        const { aberta } = this.conversas;
        if (this.semCensura.estado !== 'desligado') return;
        // A página pode ter ficado fechada por horas, ou caído no meio de um pedido: ela volta igual ao que está acontecendo aqui.
        if (this.o.nuvem) {
          const { cartaoDaFrente: cartao } = this.palco;
          const perdidos = this.perdidos.splice(0).map((a) => ({ ...a, falar: false }));
          for (const x of [...perdidos, ...(aberta || this.assistente.ocupado ? this.palco.desenho() : []), ...(cartao ? [{ tipo: 'confirmacao', pedido: cartao } as const] : [])]) s.send(JSON.stringify(x satisfies DoServidor));
        } else if (aberta) s.send(JSON.stringify({ tipo: 'conversa_aberta', titulo: aberta.titulo, falas: paraATela(aberta.falas), inicio: true } satisfies DoServidor));
        return;
      }
      this.receber(m, responder, tela).catch((e: unknown) => console.error('[mensagem]', semConversa(e)));
    });
  }

  private async receber(m: DoCliente, responder: (r: DoServidor) => void, tela: QuemVe): Promise<void> {
    const texto = (v: unknown, max = 200): v is string => typeof v === 'string' && v.length <= max;
    const { deposito, cofre } = this.o;
    switch (m.tipo) {
      case 'falar': {
        if (!texto(m.id, 64)) return;
        const anexos = conferirAnexos(m.anexos);
        const imagens = conferirImagens(m.imagens);
        if (!texto(m.texto, MAX_ESCRITO) || !anexos || !imagens) return responder({ tipo: 'resposta', id: m.id, texto: 'Essa mensagem passou do limite de tamanho, então eu não li.', erro: true });
        if (pedeSegundoPlano(m.texto)) {
          const foi = this.assistente.ocupado ? this.aoFundo(responder, true) : null;
          if (foi === null) responder({ tipo: 'resposta', id: m.id, texto: 'Não estou fazendo nada agora, então não tem o que deixar em segundo plano.' });
          else if (!foi) responder({ tipo: 'calado', id: m.id });
          return;
        }
        // "Conversa nova" dita no meio de um pedido não para ele.
        if (this.assistente.ocupado && !anexos.length && !imagens.length) { const p = this.assistente.comando(m.texto); if (p?.length === 1 && VAI_PARA_OUTRA.has(p[0]!.acao) && !this.livrarAFrente(responder)) return; }
        this.estaAqui();
        this.aquecerVoz();
        this.maozinha.aquecer();
        // O arquivo do comando pode ter acabado de ser escrito.
        if (m.texto.trimStart().startsWith('/')) await Promise.all(this.assistente.pastasDosComandos.map((p) => this.comandosDoProjeto.carregar(p)));
        return this.assistente.falar(m.id, m.texto, m.solto === true, anexos, imagens);
      }
      case 'confirmar': if (texto(m.id)) { this.palco.confirmar(m.id, m.aceita === true, m.sempre === true, lerRespostaDada(m)); this.equipe.confirmar(m.id, m.aceita === true, m.sempre === true); this.objetivos.confirmar(m.id, m.aceita === true); } return;
      case 'cancelar': return this.assistente.cancelar();
      case 'rapida':
        if (texto(m.id, 64) && texto(m.texto, MAX_ESCRITO)) void this.assistente.perguntaRapida(m.id, m.texto, responder);
        return;
      case 'resumir_chamada': {
        const falas = lerFalasDaChamada(m.falas);
        if (texto(m.id, 64) && falas.length) responder({ tipo: 'resumo_da_chamada', id: m.id, resposta: await this.assistente.resumirChamada(falas, m.separado === true) });
        return;
      }
      case 'parar_rapida': return this.assistente.pararRapida();
      case 'juntar': if (typeof m.vez === 'number' && texto(m.texto, MAX_RECADO)) responder({ tipo: 'juntar_fim', vez: m.vez, deu: this.assistente.juntar(m.texto), texto: m.texto }); return;
      case 'parar_de_ver': this.olhos.parar(); return;
      case 'parar_de_gravar': return void this.gravador.pararPeloAviso();
      case 'abrir_captura': {
        const caminho = texto(m.nome) ? this.capturas.get(m.nome) : undefined;
        if (!caminho || !existsSync(caminho)) return responder({ tipo: 'aviso', titulo: 'Abrir', texto: 'Não achei mais esse arquivo.', falar: false, tom: 'erro' });
        return this.pc.abrirArquivo(m.pasta === true ? dirname(caminho) : caminho).catch(() => responder({ tipo: 'aviso', titulo: 'Abrir', texto: 'O sistema não deixou abrir.', falar: false, tom: 'erro' }));
      }
      case 'procurar_nomes': {
        if (!texto(m.busca, 60)) return;
        this.procurandoNomes?.abort();
        const busca = this.procurandoNomes = new AbortController();
        const projeto = deposito.ler().projetos.find((p) => p.id === this.assistente.emProjeto)?.pasta;
        // Sem projeto e sem nada digitado, mostrar o disco inteiro não ajuda: ficam só os agentes.
        const onde = projeto ? [projeto] : m.busca ? this.lugares.raizes(deposito.ler().config) : [];
        const itens = onde.length ? await procurarNomes(m.busca, onde, this.lugares, busca.signal).catch(() => []) : [];
        if (busca.signal.aborted) return;
        // O que já estava na memória vem junto. Um conector que precisa abrir não segura os arquivos.
        const dosConectores = this.conectores.procurarCitaveis(m.busca, AbortSignal.any([busca.signal, AbortSignal.timeout(20_000)]));
        const logo = await Promise.race([dosConectores, new Promise<null>((ok) => { setTimeout(() => ok(null), 60); })]);
        if (busca.signal.aborted) return;
        responder({ tipo: 'nomes', busca: m.busca, itens, ...(logo?.length ? { recursos: logo } : {}) });
        const depois = logo ? [] : await dosConectores;
        if (depois.length && !busca.signal.aborted) responder({ tipo: 'nomes', busca: m.busca, itens, recursos: depois });
        return;
      }
      case 'previa': {
        const p = texto(m.id) ? this.previas.ver(m.id) : null;
        if (!p) return responder({ tipo: 'aviso', titulo: 'Prévia', texto: 'Esta prévia já fechou. Peça para eu mostrar de novo.', falar: false, tom: 'erro' });
        if (m.fazer === 'internet' || m.fazer === 'sem_internet') { const nova = this.previas.internet(p.id, m.fazer === 'internet'); if (nova) responder({ tipo: 'previa', id: '', previa: nova, abrir: true }); return; }
        const alvo = p.endereco ?? (m.fazer === 'pasta' ? dirname(p.caminho) : p.caminho);
        return (p.endereco ? this.pc.abrirEndereco(p.endereco) : this.pc.abrirArquivo(alvo)).catch(() => responder({ tipo: 'aviso', titulo: 'Prévia', texto: 'O sistema não deixou abrir.', falar: false, tom: 'erro' }));
      }
      case 'prova_da_pagina': return this.provas.receber(m.id, m.defeitos);
      case 'miniapp': {
        const app = texto(m.id, 60) ? this.o.deposito.ler().miniapps.find((x) => x.id === m.id) : undefined;
        if (!app) return;
        if (m.fazer === 'ia' || m.fazer === 'sem_ia') {
          this.mudarMiniapp(app.id, ({ ia: _i, ...x }) => ({ ...x, ...(m.fazer === 'ia' ? { ia: true as const } : {}) }));
          if (m.fazer === 'sem_ia') this.pedidosDosMiniapps.parar(app.id);
          return;
        }
        if (m.fazer === 'pasta') return this.pc.abrirArquivo(dirname(app.arquivo)).catch(() => responder({ tipo: 'aviso', titulo: app.nome, texto: 'O sistema não deixou abrir a pasta.', falar: false, tom: 'erro' }));
        return this.pedidosDosMiniapps.tratar(m, app, responder);
      }
      case 'olhar_gasto': return this.semCensura.estado === 'desligado' ? this.conta.verPrecos() : undefined;
      case 'olhar_limites': return this.semCensura.estado === 'desligado' ? this.limites.olhar(['claude-code', 'codex']) : undefined;
      case 'aprender':
        try {
          if (m.fazer === 'comecar') await this.aprendiz.comecar();
          else if (m.fazer === 'terminar') {
            this.aprendiz.terminar();
            if (this.aprendiz.estado().etapa === 'parado') responder({ tipo: 'aviso', titulo: 'Aprender olhando', texto: 'Não vi nenhum programa, site ou arquivo mudar, então não anotei nada.', falar: false, tom: 'info' });
          } else if (m.fazer === 'descartar') this.aprendiz.descartar();
          else if (m.fazer === 'corrigir') this.aprendiz.corrigir(m.passos);
        } catch (e) {
          if (!(e instanceof ErroFerramenta)) throw e;
          responder({ tipo: 'aviso', titulo: 'Aprender olhando', texto: e.message, falar: false, tom: 'erro' });
        }
        return;
      case 'legenda':
        try {
          if (m.fazer === 'comecar') {
            const nao = this.semLegenda();
            if (nao) { this.legenda.parar(); throw new ErroFerramenta(nao); }
            if (m.traduzir === true) this.iaDoClique(String(m.para), 'traduzir');
            // A conexão da legenda anterior pode demorar a fechar, e só cabe uma.
            const velha = this.sons.legenda;
            this.sons.legenda = null;
            velha?.close();
            this.legenda.comecar(m.fonte === 'mic' ? 'mic' : 'pc', m.traduzir === true, String(m.para));
            this.emitir({ tipo: 'retrato', retrato: this.retrato() });
          } else if (m.fazer === 'traduzir') {
            if (m.sim === true) this.iaDoClique(String(m.para), 'traduzir');
            this.legenda.traduzir(m.sim === true, String(m.para));
          } else if (m.fazer === 'parar') this.legenda.parar();
        } catch (e) {
          if (!(e instanceof ErroFerramenta)) throw e;
          responder({ tipo: 'aviso', titulo: 'Legenda', texto: e.message, falar: false, tom: 'erro' });
        }
        return;
      case 'interprete':
        try {
          if (m.fazer === 'comecar') {
            const nao = this.semInterprete();
            if (nao) { this.interprete.parar(); throw new ErroFerramenta(nao); }
            if (!ehLingua(m.lingua)) throw new ErroFerramenta('Escolha a língua da outra pessoa.');
            const { lingua } = m;
            this.iaDoClique(String(m.para), 'traduzir');
            this.aoVivo?.encerrar();
            const velha = this.sons.interprete;
            this.sons.interprete = null;
            velha?.close();
            this.interprete.comecar(lingua, m.comVoz === true, String(m.para));
            this.o.deposito.mudar((d) => { d.config.legenda.outra = lingua; });
            this.emitir({ tipo: 'retrato', retrato: this.retrato() });
          } else if (m.fazer === 'pausar') this.interprete.interprete.pausar(m.sim === true);
          else if (m.fazer === 'voz') this.interprete.interprete.voz(m.sim === true);
          else if (m.fazer === 'trocar') this.interprete.interprete.trocarLado(Number(m.id));
          else if (m.fazer === 'tentar') this.interprete.interprete.tentar(Number(m.id));
          else if (m.fazer === 'parar') this.interprete.parar();
        } catch (e) {
          if (!(e instanceof ErroFerramenta)) throw e;
          responder({ tipo: 'aviso', titulo: 'Intérprete', texto: e.message, falar: false, tom: 'erro' });
        }
        return;
      case 'reuniao':
        try {
          if (m.fazer === 'comecar') {
            const nao = this.semReuniao();
            if (nao) throw new ErroFerramenta(nao);
            this.reuniao.comecar(m.mic === true, m.pc === true);
            // Quem começa agora precisa abrir o som já, sem esperar o próximo retrato.
            this.emitir({ tipo: 'retrato', retrato: this.retrato() });
          } else if (m.fazer === 'terminar') await this.reuniao.terminar();
          else if (m.fazer === 'pausar') this.reuniao.pausar();
          else if (m.fazer === 'continuar') this.reuniao.continuar();
          else if (m.fazer === 'descartar') { this.resumindo?.abort(); this.reuniao.descartar(); }
          else if (m.fazer === 'renomear') this.reuniao.reuniao.renomear(m.nome);
          else if (m.fazer === 'texto') responder({ tipo: 'texto_da_reuniao', texto: this.reuniao.reuniao.texto() });
          else if (m.fazer === 'resumir') await this.resumirReuniao(String(m.para));
          else if (m.fazer === 'salvar' && texto(m.nome)) {
            if (this.resumindo) throw new ErroFerramenta('Ainda estou resumindo. Espere terminar para salvar com o resumo.');
            const feito = await this.assistente.acaoDoPainel('salvar_reuniao', { nome: m.nome });
            if (feito) responder({ tipo: 'aviso', titulo: 'Reunião salva', texto: 'Está na pasta Reuniões. Para ver, diga "abre o que você criou".', falar: false, tom: 'ok' });
          } else if (m.fazer === 'tarefas') {
            const r = this.reuniao.reuniao;
            const tarefas = r.estado().resumo?.tarefas ?? [];
            const quais = [...new Set(Array.isArray(m.quais) ? m.quais : [])].flatMap((i) => (tarefas[i] ? [tarefas[i]] : []));
            let feitas = 0;
            for (const t of quais) { const d = destinoDaTarefa(t, r.comeco, new Date()); if (await this.assistente.acaoDoPainel(d.acao, d.args)) feitas++; }
            if (feitas) responder({ tipo: 'aviso', titulo: 'Reunião', texto: feitas === 1 ? 'Criei 1 item na sua lista.' : `Criei ${feitas} itens na sua lista.`, falar: false, tom: 'ok' });
          }
        } catch (e) {
          if (!(e instanceof ErroFerramenta)) throw e;
          responder({ tipo: 'aviso', titulo: 'Reunião', texto: e.message, falar: false, tom: 'erro' });
        }
        return;
      case 'mao':
        try {
          if (m.fazer === 'baixar') await this.modeloMao.instalar();
          else if (m.fazer === 'cancelar') this.modeloMao.cancelar();
          else if (m.fazer === 'remover') { this.mao.parar(); this.modeloMao.remover(); }
          else if (m.fazer === 'parar') this.mao.parar();
          else if (m.fazer === 'comecar') {
            const nao = this.semMao() || (this.modeloMao.estado().instaladas ? '' : 'Falta baixar o modelo que enxerga a mão.');
            if (nao) throw new ErroFerramenta(nao);
            this.mao.comecar();
          }
        } catch (e) {
          if (!(e instanceof ErroFerramenta)) throw e;
          responder({ tipo: 'aviso', titulo: 'Controlar com a mão', texto: e.message, falar: false, tom: 'erro' });
        }
        return;
      case 'dono':
        if (m.fazer === 'baixar') await this.modeloDono.instalar();
        else if (m.fazer === 'cancelar') this.modeloDono.cancelar();
        else if (m.fazer === 'remover') { await this.dono.esquecer(); await this.configurar({ voz: { soMinha: false } }); this.modeloDono.remover(); }
        else if (m.fazer === 'comecar') this.dono.comecar();
        else if (m.fazer === 'parar') this.dono.parar();
        else if (m.fazer === 'esquecer') { await this.dono.esquecer(); await this.configurar({ voz: { soMinha: false } }); }
        return;
      case 'modelos_sem_censura': {
        try { responder({ tipo: 'modelos_sem_censura', modelos: await this.livre.listar(AbortSignal.timeout(20_000)) }); }
        catch (e) { responder({ tipo: 'modelos_sem_censura', modelos: [], erro: e instanceof ErroProvedor ? e.message : 'O Ollama não respondeu.' }); }
        return;
      }
      case 'sem_censura':
        if (m.ligar !== true) { this.assistente.cancelar(); this.desligarSemCensura(); return; }
        if (m.maior === true && texto(m.modelo) && m.modelo) await this.ligarSemCensura(m.modelo);
        return;
      case 'preparar_voz': return this.aquecerVoz();
      case 'rascunho': if (texto(m.texto, MAX_ESCRITO)) this.adiantarIa(m.texto); return;
      case 'fundo': {
        if (m.fazer === 'levar') { if (this.assistente.ocupado) this.aoFundo(responder); return; }
        if (!texto(m.id, 64)) return;
        if (m.fazer === 'abrir') return this.trazerParaAFrente(m.id, responder);
        if (m.fazer === 'parar') return this.palco.parar(m.id);
        return this.palco.tirar(m.id);
      }
      case 'atelie':
        try { return await this.atelie.atender(m); } catch (e) {
          if (!(e instanceof ErroFerramenta)) throw e;
          return responder({ tipo: 'aviso', titulo: 'Criar imagem', texto: e.message, falar: false, tom: 'erro' });
        }
      case 'painel': {
        if (!texto(m.id, 80)) return;
        const p = deposito.ler().paineis.find((x) => x.id === m.id);
        if (p) this.paineis.abriu(p);
        return responder({ tipo: 'painel', id: m.id, painel: abrirPainel({ ...deposito.ler(), vigiadas: paginasNaTela(this.paginas.lista) }, m.id, typeof m.quando === 'string' ? m.quando.slice(0, 40) : '', new Date(), this.paineis.buscando) });
      }
      case 'presente': return this.estaAqui(m.vi === true);
      case 'repetido': {
        const r = this.repete.responder(String(m.codigo));
        if (r && m.criar === true && await this.assistente.acaoDoPainel('salvar_rotina', argsDaRotina(r))) responder({ tipo: 'aviso', titulo: 'Rotina criada', texto: `"${r.nome}" roda ${falarAgenda(r)}. Para pausar ou apagar, use o quadro Rotinas.`, falar: false, tom: 'ok' });
        return;
      }
      case 'quadro':
        return mexerNoQuadro(this.andamento, m, () => quadro(this.retrato()));
      case 'navegador':
        switch (m.fazer) {
          case 'ver': return this.navegador.ver(tela);
          case 'nao_ver': return this.navegador.naoVer(tela);
          case 'recebi': return this.navegador.recebi(tela);
          case 'assumir': return this.navegador.assumir();
          case 'devolver': return this.navegador.devolver();
          case 'janela': if (this.navegador.existe) await this.navegador.janela('mostrar'); return;
          case 'mexer': { const o = lerMexida(m.o); if (o) await this.navegador.mexer(o); return; }
          default: return;
        }
      case 'nova_conversa': if (!this.livrarAFrente(responder)) return; this.equipe.recomecar(); return this.assistente.novaConversa(m.temporaria === true);
      case 'fechar_administrador': return this.administrador.fechar();
      case 'comando_menoli':
        if (typeof m.ligar !== 'boolean' || !this.o.comando) return;
        try {
          await this.o.comando.mudar(m.ligar);
          responder({ tipo: 'aviso', titulo: 'Comando menoli', texto: !m.ligar ? 'Tirei o comando do terminal.' : this.faltaNoTerminal() ? 'Falta um passo: cole no terminal a linha que apareceu embaixo da chave.' : 'Pronto. Abra um terminal novo e escreva menoli.', falar: false, tom: 'ok' });
        } catch (e) {
          console.error('[comando]', semConversa(e));
          responder({ tipo: 'aviso', titulo: 'Comando menoli', texto: e instanceof ErroFerramenta ? e.message : process.platform === 'win32' ? 'Não consegui mudar o PATH da sua conta. Nada mais foi mexido.' : 'Não consegui criar o comando em ~/.local/bin. Nada mais foi mexido.', falar: false, tom: 'erro' });
        }
        return this.agendarRetrato();
      case 'cartoes': { const r = this.mesa.atender(m); if (r) responder(r); return this.agendarRetrato(); }
      case 'pessoa': { const r = mexerNasPessoas(this.o.deposito, m, new Date()); if (r) responder(r); return this.agendarRetrato(); }
      case 'regra': { const r = await mexerNasRegras(this.partesDasRegras, m, new Date()); if (r) responder(r); return this.agendarRetrato(); }
      case 'agente': {
        if (m.fazer === 'parar' && m.id === AJUDANTE_DA_RONDA) { this.ronda.parar(); return this.agendarRetrato(); }
        if (m.fazer === 'parar' && m.id === AJUDANTE_DA_LISTA) { this.lista.parar(); return; }
        if (m.fazer === 'parar' && m.id === AJUDANTE_DOS_PAINEIS) { this.paineis.parar(); return; }
        if (m.fazer === 'parar' && texto(m.id, 100) && ehDeObjetivo(m.id)) { this.objetivos.parar(m.id); return this.agendarRetrato(); }
        const r = await mexerNosAgentes({ deposito, agentes: this.equipe, pasta: this.pastaDoAgente }, m, new Date());
        if (r) responder(r);
        return this.agendarRetrato();
      }
      case 'projeto':
        if ((m.fazer === 'entrar' || m.fazer === 'sair') && !this.livrarAFrente(responder)) return;
        await mexerNosProjetos({ ...this.projetos, guia: (p: string) => this.guiaDaPasta(p), assistente: this.assistente, responder, emitir: (r) => this.emitir(r) }, m, new Date());
        return this.agendarRetrato();
      case 'acoes': {
        if (m.fazer === 'apagar_tudo') { await this.acoes.apagarTudo(); responder({ tipo: 'acoes', pedido: { busca: '', filtro: 'tudo' }, pagina: { itens: [], mais: false } }); return responder({ tipo: 'aviso', titulo: 'Histórico', texto: 'Apaguei o histórico do que eu fiz.', falar: false, tom: 'ok' }); }
        const pedido = pedidoDeAcoes(m.pedido);
        if (m.fazer === 'procurar') return responder({ tipo: 'acoes', pedido, pagina: await this.acoes.procurar(pedido, PASSOS_POR_VEZ) });
        const { itens, mais } = await this.acoes.procurar(pedido, MAX_NA_PLANILHA);
        if (!itens.length) return responder({ tipo: 'aviso', titulo: 'Histórico', texto: 'Não achei nada para salvar.', falar: false, tom: 'info' });
        if (mais) responder({ tipo: 'aviso', titulo: 'Histórico', texto: `Salvei as ${MAX_NA_PLANILHA.toLocaleString('pt-BR')} ações mais novas. Para as outras, escolha as datas.`, falar: false, tom: 'info' });
        return responder({ tipo: 'copia', nome: 'O que o assistente fez.csv', conteudo: paraPlanilha(itens) });
      }
      case 'conversas': case 'conversa':
        if (m.tipo === 'conversa' && m.fazer === 'abrir') {
          const atras = this.palco.onde(String(m.id));
          if (atras) return this.trazerParaAFrente(atras, responder);
          if (!this.livrarAFrente(responder)) return;
        }
        if (m.tipo === 'conversa' && m.fazer === 'apagar_todas') this.palco.tirarTodas();
        return mexerNasConversas(m, { conversas: this.conversas, assistente: this.assistente, nome: deposito.ler().config.nome, responder, emitir: (r) => this.emitir(r), salvar: (nome, conteudo) => responder({ tipo: 'copia', nome, conteudo }) });
      case 'habilidade': {
        if (m.fazer === 'soltar') this.assistente.soltarHabilidade();
        const r = mexerNasHabilidades(this.o.deposito, m, new Date());
        if (r) responder(r);
        return this.agendarRetrato();
      }
      case 'extrato': if (texto(m.nome) && texto(m.conteudo, MAX_EXTRATO * 1.4)) { this.extratos.naMao.receber(m.nome, m.conteudo); await this.assistente.acaoDoPainel('caderno', { caderno: 'Gastos', fazer: 'importar', texto: DA_JANELA }); } return;
      case 'acao': if (texto(m.nome)) await this.assistente.acaoDoPainel(m.nome, m.args); return;
      case 'desfazer': if (texto(m.id) && (m.caminho === undefined || texto(m.caminho, 4096))) responder({ tipo: 'aviso', titulo: 'Desfazer', texto: await this.quemFez(m.id).desfazer(m.id, m.caminho), falar: false, tom: 'info' }); return;
      case 'diferencas': if (texto(m.id)) responder({ tipo: 'diferencas', id: m.id, arquivos: this.quemFez(m.id).diferencas(m.id) }); return;
      case 'vozes':
        if (m.pacote !== undefined) {
          const p = PACOTES.find((x) => x.id === m.pacote)?.id;
          if (!p) return;
          const i = this.estudio[p];
          if (m.fazer === 'cancelar') i.cancelar();
          // Quem acabou de baixar um modelo quer ouvir uma voz dele.
          else if (m.fazer === 'baixar') { if (await i.instalar()) await this.configurar({ voz: { vozEmbutida: VOZES.find((v) => v.pacote === p)!.id } }); }
          else if (m.fazer === 'remover') {
            if (Object.values(this.estudio).some((x) => x.estado().etapa !== 'parado') || this.vozes.estado().etapa !== 'parado') return i.remover();
            this.vozEstudio.fechar();
            if (pacoteDaVoz(this.o.deposito.ler().config.voz.vozEmbutida) === p) await this.configurar({ voz: { vozEmbutida: VOZ_LEVE_PADRAO } });
            await new Promise((ok) => setTimeout(ok, 500));
            i.remover();
          }
          return;
        }
        if (m.fazer === 'cancelar') return this.vozes.cancelar();
        // Baixou agora, então já passa a usar: a pessoa acabou de pedir isso.
        if (m.fazer === 'baixar' && await this.vozes.instalar()) await this.configurar({ voz: { ouvir: 'embutido', falar: 'embutido' } });
        return;
      case 'procurar_memoria': if (texto(m.busca)) responder({ tipo: 'lembrancas', busca: m.busca, itens: deposito.lembrancas.buscar(m.busca, 40) }); return;
      case 'copia':
        try {
          if (m.fazer === 'criar') { const { copia, onde, aviso } = await this.copias.fazer(); responder({ tipo: 'aviso', titulo: aviso ? 'Backup feito só neste lugar' : 'Backup feito', texto: aviso ? `${onde}. ${aviso}` : `${falarContagem(copia.contagem)}. Está em ${onde}`, falar: false, tom: aviso ? 'erro' : 'ok' }); }
          else if (m.fazer === 'baixar' && texto(m.nome)) responder({ tipo: 'copia', nome: m.nome, conteudo: await this.copias.baixar(m.nome) });
          else if (m.fazer === 'restaurar' && (m.modo === 'juntar' || m.modo === 'trocar')) {
            const feito = texto(m.nome) ? await this.copias.voltar(m.nome, m.modo) : texto(m.conteudo, MAX_COPIA) ? await this.copias.voltarDeArquivo(m.conteudo, m.modo) : null;
            if (feito === null) return;
            this.soltarGoogle();
            await this.configurar({});
            responder({ tipo: 'aviso', titulo: 'Backup restaurado', texto: feito, falar: false, tom: 'ok' });
          }
        } catch (e) {
          if (!(e instanceof ErroFerramenta)) console.error('[backup]', semConversa(e));
          responder({ tipo: 'aviso', titulo: 'Backup', texto: e instanceof ErroFerramenta ? e.message : 'Não deu certo. Nada foi mudado.', falar: false, tom: 'erro' });
        }
        return;
      case 'cancelar_servico': if (texto(m.id)) this.servicos.cancelar(m.id); return;
      case 'parar_comando': if (this.terminal.abertos().some((c) => c.numero === m.numero)) { if (m.soDepois === true) this.terminal.soAvisar(m.numero); else await this.terminal.parar(m.numero); } return;
      case 'configurar': return this.naFila(() => this.configurar(m.config));
      case 'versao':
        if (m.fazer === 'dispensar') { if (this.atualizou) { this.atualizou = null; return this.agendarRetrato(); } return this.versoes.dispensar(); }
        if (m.fazer === 'baixar') { const v = this.versoes.estado(); if (v) this.atualizador.baixar(v); return; }
        if (m.fazer === 'cancelar') return this.atualizador.cancelar();
        if (m.fazer === 'instalar') return this.instalarVersao();
        return void this.versoes.perguntar().then((v) => this.emitir({ tipo: 'aviso', falar: false, ...contarVersao(v) }));
      case 'conector': return mexerNosConectores(this.conectores, m, responder);
      case 'aparelhos':
        this.aparelhos = {
          noAplicativo: m.noAplicativo === true, pequeno: m.pequeno === true, iniciaSozinho: typeof m.iniciaSozinho === 'boolean' ? m.iniciaSozinho : null,
          microfones: (Array.isArray(m.microfones) ? m.microfones : []).slice(0, 20).filter((x) => texto(x?.id) && texto(x?.nome) && x.nome).map((x) => ({ id: x.id, nome: x.nome })),
        };
        return;
      case 'chave': {
        if (!texto(m.provedor) || !texto(m.chave, 1000) || !(m.provedor === 'voz' || m.provedor === PROVEDOR_YOUTUBE || (BUSCADORES_COM_CHAVE as readonly string[]).includes(m.provedor) || provedorPorId(m.provedor)?.chave !== 'nao' && provedorPorId(m.provedor))) return;
        try {
          await cofre.definir(m.provedor, m.chave.trim());
          if (m.provedor === PROVEDOR_VOZ_GOOGLE) this.soltarGoogle();
          responder({ tipo: 'aviso', titulo: 'Chave', texto: m.chave ? 'Chave guardada neste PC.' : 'Chave apagada.', falar: false, tom: 'ok' });
        } catch { responder({ tipo: 'aviso', titulo: 'Chave', texto: 'Não consegui guardar a chave.', falar: false, tom: 'erro' }); }
        return this.agendarRetrato();
      }
      case 'celular': {
        const c = this.celular;
        try {
          if (m.fazer === 'bot') { if (texto(m.codigo, 200)) await c.guardarBot(m.codigo); }
          else if (m.fazer === 'comecar') c.comecar();
          else if (m.fazer === 'parar') c.parar();
          else if (m.fazer === 'aceitar' || m.fazer === 'recusar') await c.aceitar(m.fazer === 'aceitar');
          else if (m.fazer === 'esquecer') await c.esquecer();
          else if (m.fazer === 'apagar_bot') await c.apagarBot();
        } catch (e) {
          if (!(e instanceof ErroFerramenta)) console.error('[celular]', semConversa(e));
          responder({ tipo: 'aviso', titulo: 'Celular', texto: e instanceof ErroFerramenta ? e.message : 'Não consegui guardar. Tente de novo.', falar: false, tom: 'erro' });
        }
        return;
      }
      case 'elo':
        try {
          if (m.fazer === 'comecar') this.elo.comecar();
          else if (m.fazer === 'parar') this.elo.parar();
          else if (m.fazer === 'aceitar' || m.fazer === 'recusar') await this.elo.aceitar(m.fazer === 'aceitar');
          else if (m.fazer === 'esquecer' && texto(m.id)) await this.elo.esquecer(m.id);
        } catch (e) {
          console.error('[elo]', semConversa(e));
          responder({ tipo: 'aviso', titulo: 'Celular', texto: 'Não consegui guardar. Tente de novo.', falar: false, tom: 'erro' });
        }
        return;
      case 'modelos': case 'testar': {
        if (!texto(m.provedor) || !provedorPorId(m.provedor)) return;
        const { tipo, provedor } = m;
        try {
          const p = this.criar(provedor);
          if (tipo === 'modelos') return responder({ tipo, provedor, modelos: await p.listarModelos(AbortSignal.timeout(20_000)) });
          const antes = Date.now();
          const r = await p.passo({ sistema: 'Responda só com a palavra: pronto', mensagens: [{ papel: 'usuario', texto: 'Teste de conexão.' }], ferramentas: [], sinal: AbortSignal.timeout(90_000), aoTexto: () => undefined });
          responder({ tipo: 'teste', provedor, ok: true, texto: `Funcionou em ${((Date.now() - antes) / 1000).toFixed(1).replace('.', ',')} s: "${r.texto.trim().slice(0, 80)}"` });
        } catch (e) {
          const erro = e instanceof ErroProvedor ? e.message : e instanceof Error && e.name === 'TimeoutError' ? 'Demorou demais para responder.' : 'Não consegui conectar.';
          responder(tipo === 'modelos' ? { tipo, provedor, modelos: [], erro } : { tipo: 'teste', provedor, ok: false, texto: erro });
        }
        return;
      }
      default: return;
    }
  }

  private faltaNoTerminal(): string { const c = this.o.comando; return c && 'falta' in c ? c.falta : ''; }

  private async configurar(cru: unknown, noPedido = false): Promise<void> {
    const { deposito, cofre } = this.o;
    const antes = deposito.ler().config;
    // Conector só entra, sai e muda pela aba dele.
    const mudanca = cru && typeof cru === 'object' ? { ...cru, conectores: undefined } : cru;
    const depois = juntarConfig(antes, mudanca);
    // Chave digitada para um servidor não pode ir parar em outro.
    const origem = (u: string) => { try { return new URL(u).origin; } catch { return u; } };
    const trocou = Object.keys(depois.provedores).filter((id) => origem(depois.provedores[id]!.url) !== origem(antes.provedores[id]?.url ?? provedorPorId(id)!.url));
    if (origem(depois.voz.urlLocal) !== origem(antes.voz.urlLocal)) trocou.push('voz');
    for (const id of trocou) if (cofre.guardada(id)) await cofre.definir(id, '');
    deposito.mudar((d) => { d.config = juntarConfig(d.config, mudanca); });
    this.conta.conferirTeto();
    if ((['falar', 'vozGoogle', 'modeloGoogle'] as const).some((k) => depois.voz[k] !== antes.voz[k])) this.soltarGoogle();
    if (depois.cerebro !== antes.cerebro) { this.terminais.trocouDeIa(); if (noPedido) this.assistente.esquecerConversa(); else this.assistente.novaConversa(this.assistente.temporaria); }
    const porque = this.semCensura.estado === 'desligado' ? null : vozQueSai(depois.voz) ?? (soDestePc(depois.provedores.ollama?.url || provedorPorId('ollama')!.url) ? null : 'O endereço do Ollama agora fica fora deste PC.');
    if (porque && this.desligarSemCensura()) this.emitir({ tipo: 'aviso', titulo: 'Modo sem censura desligado', texto: porque, falar: false, tom: 'info' });
    if (this.aoVivo && !podeAoVivo(deposito.ler().config.voz)) this.aoVivo.encerrar();
    if (depois.voz.mutado !== antes.voz.mutado) this.reuniao.mudo(depois.voz.mutado);
    const falta = this.ditado.ligado && (depois.voz.mutado || depois.voz.ouvir !== 'embutido');
    if (falta) this.ditado.desligar('O microfone fechou.');
    if (depois.jogoSozinho !== antes.jogoSozinho) {
      // A voz de estúdio abre o vigia de novo se precisar dele.
      if (!depois.jogoSozinho) this.vigiaDeJogo.fechar();
      this.olharJogo();
    }
    this.vigiaDeCopia.ligar(depois.guardarCopiados);
    this.diario.ligar(depois.diario);
    if (depois.celular.ligado !== antes.celular.ligado) this.celular.ajustar();
    if (depois.elo.ligado !== antes.elo.ligado) this.elo.ajustar();
    if (JSON.stringify(depois.mao) !== JSON.stringify(antes.mao)) this.mao.ajustar();
    if (!depois.administrador) this.administrador.fechar();
    if (JSON.stringify(depois.teclas) !== JSON.stringify(antes.teclas)) this.o.teclas?.valer(depois.teclas);
    if (!depois.guardarCopiados) this.copiados.limpar();
    this.olhos.conferir();
    this.webcam.ajustar();
    this.ajustarDono();
    this.ajustarVoz();
    await this.plugins.ajustar(deposito.ler().config.plugins);
    this.agendarRetrato();
  }

  private verAgentes(): void {
    this.agentes = (['claude-code', 'opencode'] as const).map((id) => ({ id, nome: NOMES_AGENTES[id], caminho: acharAgente(id) }));
  }

  /** Uma conversa de fora da janela também aparece no quadro de quem acompanha. */
  private contando(por: NonNullable<PedidoNoQuadro['por']>, falar: (m: DoServidor) => void, criar: (emitir: (m: DoServidor) => void) => Assistente): Assistente {
    const cena = `${por}-${++this.cenas}`;
    const a: Assistente = criar((m) => {
      this.andamento.ouvir(m, { cena, pedido: a.pedidoDeAgora, parou: a.parou, passageira: a.temporaria, por, parar: () => a.cancelar() });
      falar(m);
    });
    return a;
  }

  private mudarMiniapp(id: string, fn: (m: Miniapp) => Miniapp): void { this.o.deposito.mudar((d) => { d.miniapps = d.miniapps.map((m) => (m.id === id ? fn(m) : m)); }); this.agendarRetrato(); }

  /** As instruções de um projeto. Em uma pasta que a pessoa fechou, nem essas. */
  private async guiaDaPasta(pasta: string): ReturnType<typeof lerGuiaDaPasta> { return await this.lugares.livreDeRegra(pasta) ? lerGuiaDaPasta(pasta) : null; }
  private get partesDasRegras(): PartesDasRegras { return { deposito: this.o.deposito, ferramentas: () => this.registro.todas(), pasta: (dita) => this.lugares.daRegra(dita) }; }

  private chaveDoYoutube(): string | undefined { return this.o.cofre.obter(PROVEDOR_YOUTUBE, ENDERECO_DO_YOUTUBE); }
  private estadoDaLive(): EstadoDaLive { return { chave: Boolean(this.chaveDoYoutube()), live: this.live.estado() }; }

  private retrato(): Retrato {
    const d = this.o.deposito.ler();
    return {
      versao: this.o.versao, ...(this.versoes.estado() ? { versaoNova: this.atualizador.com(this.versoes.estado()!) } : {}), ...(this.atualizou ? { atualizou: this.atualizou } : {}), demonstracao: false, ...(this.o.nuvem ? { nuvem: true as const } : {}), config: d.config, desenhos: d.desenhos,
      tarefas: d.tarefas, lembretes: d.lembretes, compromissos: d.compromissos, notas: d.notas, rotinas: d.rotinas, pessoas: d.pessoas, baralhos: this.mesa.resumos(), regras: regrasNaTela(this.partesDasRegras), vigiadas: paginasNaTela(this.paginas.lista), habilidades: paraTela(d.habilidades, this.assistente.emUso), aprender: this.aprendiz.estado(), reuniao: this.reuniao.reuniao.estado(), legenda: this.legenda.legenda.estado(), interprete: this.interprete.interprete.estado(), limites: this.limites.lista(), gasto: this.conta.resumo(), teclas: this.teclas, mao: { ...this.mao.mao.estado(), tem: this.o.camera !== undefined, modelo: this.modeloMao.estado() }, memoria: resumirMemoria(this.o.deposito.lembrancas.todas()), copias: this.copias.lista, gravacao: d.gravacao ?? null, corte: this.silencios.corte, ditado: this.ditado.estado(), jogo: { ...this.jogo.estado(), percebe: Boolean(this.o.jogoAberto) || process.platform === 'win32' }, diario: this.diario.resumo(), copiados: { existe: this.vigiaDeCopia.existe, itens: this.copiados.resumo() },
      historico: true as const, ...focoParaTela(d.foco),
      atividades: d.atividades.slice(0, 60), servicos: this.servicos.lista, projetos: d.projetos, projeto: this.assistente.emProjeto, comandosDoProjeto: this.assistente.pastasDosComandos.flatMap((p) => this.comandosDoProjeto.lista(p)), ...(this.assistente.temporaria ? { temporaria: true as const } : {}), andamento: this.andamento.estado(), navegador: this.navegador.resumo, fundo: this.palco.lista(), equipe: { agentes: d.agentes, trabalhos: [...this.equipe.trabalhos, ...this.objetivos.trabalhos, ...this.ronda.trabalhos, ...this.paineis.trabalhos, ...this.lista.trabalhos] }, miniapps: d.miniapps, paineis: paineisNaTela(d), ronda: { ...d.ronda, andando: this.ronda.andando }, adiantar: { ligado: d.adiantar.ligado, fazendo: this.lista.fazendo, fila: this.lista.naFila }, sozinho: comEspera(d.sozinho, this.espera()), ...foraParaTela(d.presenca), ...(this.repete.atual ? { repetido: this.repete.atual } : {}), objetivos: { lista: objetivosParaTela(d.objetivos), andando: this.objetivos.andando, avanca: true }, comandoMenoli: { existe: this.o.comando?.existe ?? false, ligado: this.o.comando?.ligado ?? false, ...(this.faltaNoTerminal() ? { falta: this.faltaNoTerminal() } : {}) }, administrador: { existe: this.administrador.existe, aberto: this.administrador.aberto }, comandos: this.terminal.abertos().map(({ numero, comando, pasta, inicio, administrador, depois }) => ({ numero, comando: esconderChaves(comando).slice(0, 200), pasta, inicio, ...(administrador ? { administrador } : {}), ...(depois ? { depois } : {}) })),
      provedores: CATALOGO.map((p) => ({
        ...p, url: d.config.provedores[p.id]?.url || p.url, modelo: d.config.provedores[p.id]?.modelo ?? '',
        temChave: Boolean(this.o.cofre.obter(p.id, d.config.provedores[p.id]?.url || p.url)), chaveDoAmbiente: this.o.cofre.doAmbiente(p.id, d.config.provedores[p.id]?.url || p.url),
        instalado: p.grupo !== 'agente' || (p.id === 'codex' ? acharAgente('codex') !== null : this.agentes.some((a) => a.id === p.id && a.caminho !== null)),
      })),
      ferramentas: this.registro.todas().map((f) => ({ nome: f.nome, titulo: f.titulo, descricao: f.descricao, grupo: f.grupo, nivel: this.registro.nivelDe(f, d.config), piso: f.nivelMinimo ?? 'livre' })),
      plugins: this.plugins.resumo(d.config.plugins), conectores: this.conectores.estado(),
      pastaDados: this.o.pastaDados, agentes: this.agentes, vozes: this.vozes.estado(), estudio: this.estadoEstudio(), atelie: this.atelie.trabalho.estado(),
      semCensura: { modelo: this.semCensura.modelo, estado: this.semCensura.estado },
      tela: this.olhos.estado(), camera: this.webcam.estado(), gravador: { ...this.gravador.estado(), existe: this.gravador.existe },
      dono: { modelo: this.modeloDono.estado(), ...this.dono.estado() }, busca: this.busca.estado(), live: this.estadoDaLive(), celular: this.celular.estado(), elo: this.elo.estado(),
    };
  }

  /** O relatório aparece na conversa e fica na memória dela, para a pessoa perguntar "o que ele achou?". */
  /** Sem uma conversa que pediu, ou com ela já fechada, o relatório vai para a que está na janela. */
  private agenteTerminou(t: Readonly<TrabalhoDeAgente>, { entregue, ...extra }: { externo: boolean; uso?: Uso; entregue: 'aqui' | 'longe' | false }): void {
    const erro = t.estado === 'erro';
    if (!entregue) this.assistente.receberRelatorio(t, extra);
    this.emitir({ tipo: 'aviso', titulo: `Agente ${t.nome}`, texto: erro ? `${t.nome} parou com erro.` : `${t.nome} terminou. O relatório está na conversa${entregue === 'longe' ? ' que pediu' : ''}.`, falar: true, tom: erro ? 'erro' : 'ok' });
  }

  /** A conversa da tela continua atrás. Falso quando não deu, e a pessoa fica sabendo por quê. Em um clique que deu certo, o quadro na tela já responde. */
  private aoFundo(responder: (r: DoServidor) => void, falado = false): boolean {
    const foi = this.aoVivo ? 'nao' : this.palco.levar();
    if (foi === 'foi' && !falado) return true;
    const texto = { foi: 'Continuo esse pedido aqui atrás e aviso quando terminar. Pode pedir outra coisa.', cheio: `Já tem ${MAX_NO_FUNDO} conversas trabalhando atrás. Espere uma terminar ou pare uma delas.`, nao: this.assistente.temporaria ? 'Uma conversa temporária não fica guardada, então não dá para deixar atrás.' : 'Agora não dá, porque estou usando a tela ou conversando ao vivo.' }[foi];
    responder({ tipo: 'aviso', titulo: 'Em segundo plano', texto, falar: true, tom: foi === 'foi' ? 'info' : 'erro' });
    return foi === 'foi';
  }

  /** A pessoa vai para outra conversa. O que está andando continua atrás quando dá, e só para quando não pode mesmo. Falso: melhor ficar nesta. */
  private livrarAFrente(responder: (r: DoServidor) => void): boolean {
    if (!this.assistente.ocupado || this.aoVivo || !this.assistente.podeIrAoFundo) return true;
    if (this.aoFundo(responder)) return true;
    this.palco.mostrar();
    return false;
  }

  private trazerParaAFrente(id: string, responder: (r: DoServidor) => void): void {
    const foi = this.aoVivo ? 'nao' : this.palco.trazer(id);
    if (foi !== 'foi') responder({ tipo: 'aviso', titulo: 'Em segundo plano', texto: foi === 'cheio' ? `Já tem ${MAX_NO_FUNDO} conversas trabalhando atrás. Espere uma terminar ou pare uma delas.` : 'Não dá para abrir essa conversa agora.', falar: false, tom: 'erro' });
  }

  /** O que só este computador sabe: o disco enchendo e, se a pessoa pediu, onde ficam os projetos dela. */
  private async fatosDaRonda(olhar: readonly string[]): Promise<string[]> {
    const cheio = this.o.nuvem ? '' : await this.pc.estado().then(discoCheio, () => '');
    const projetos = olhar.some((o) => /\b(?:pull requests?|prs?|projetos?|github|testes?|codigo)\b/.test(normalizar(o))) ? this.o.deposito.ler().projetos.slice(0, 8).map((p) => `Projeto "${p.nome}" em ${p.pasta}`) : [];
    return [cheio, ...projetos].filter(Boolean);
  }

  /** A pessoa falou ou clicou aqui. Marca no máximo uma vez por minuto, para não gravar o disco à toa. */
  private estaAqui(vi = false): void {
    const agora = new Date(), { presenca } = this.o.deposito.ler();
    if (!vi && !estaFora(presenca, agora, 50_000)) return;
    const nova = chegou(presenca, agora);
    this.o.deposito.mudar((d) => { d.presenca = vi && nova.desde ? { ...nova, visto: true } : nova; });
    this.agendarRetrato();
  }

  /** Por que nada começa sozinho agora: a pessoa mandou parar, ou o limite da IA está no fim. */
  private espera(): Espera | null {
    const { sozinho, config } = this.o.deposito.ler();
    return esperaDe(sozinho, this.limites.lista(), { id: config.cerebro, nome: provedorPorId(config.cerebro)?.nome ?? config.cerebro }, new Date(), this.conta.noTeto(config.cerebro));
  }

  /** Ninguém está usando este programa nem a máquina para algo que um trabalho sozinho atrapalharia. */
  private desocupado(): boolean {
    return !this.assistente.ocupado && !this.palco.algumaAberta && !this.aoVivo && this.desocupadoDeGravar();
  }
  /** Nada sendo gravado, nem reunião, nem jogo: dá para pôr na tela um pedido antigo dela. */
  private desocupadoDeGravar(): boolean {
    return !this.gravava && this.gravador.estado().etapa === 'parado' && this.reuniao.reuniao.estado().etapa === 'parado' && !this.jogo.ligado && !this.jogoAberto();
  }

  /** O que se perderia se eu fechasse agora. */
  private noMeioDe(): string | null {
    const abertos = this.terminal.abertos().length;
    return this.gravava || this.gravador.estado().etapa !== 'parado' ? 'de uma gravação' : this.reuniao.reuniao.estado().etapa !== 'parado' ? 'de uma reunião' : this.assistente.ocupado || this.palco.algumaAberta ? 'de um pedido'
      : this.servicos.lista.some((s) => s.estado === 'rodando') || this.equipe.algumRodando || this.equipe.cartoes().length ? 'do trabalho de um agente' : this.objetivos.andando.length ? 'do trabalho em um objetivo' : this.ronda.andando ? 'da ronda' : this.paineis.andando ? 'de um painel' : this.lista.andando ? 'de uma tarefa da sua lista'
        : this.atelie.trabalho.ocupado ? 'de uma criação do Estúdio'
          : abertos ? `de ${abertos === 1 ? 'um comando que está rodando' : `${abertos} comandos que estão rodando`}` : null;
  }
  /** Só chega aqui pelo clique na janela: nem a IA nem a voz instalam. */
  private async instalarVersao(): Promise<void> {
    const v = this.versoes.estado();
    if (!v || !this.o.atualizar) return;
    const meio = this.noMeioDe();
    if (meio) return this.emitir({ tipo: 'aviso', titulo: 'Espere um pouco', texto: `Estou no meio ${meio}. Quando acabar, ou se você parar, clique de novo.`, falar: false, tom: 'info' });
    const arquivo = await this.atualizador.paraInstalar(v);
    if (arquivo) this.o.atualizar.instalar(arquivo);
  }

  private backupDoDia(): void { this.copias.diaria().catch((e: unknown) => console.error('[backup] O backup do dia não saiu:', semConversa(e))); }

  private agendarRetrato(): void {
    this.agendado ??= setTimeout(() => { this.agendado = null; if (this.clientes.size) this.emitir({ tipo: 'retrato', retrato: this.retrato() }); }, 40);
  }

  private async mandarPc(): Promise<void> {
    try { this.emitir({ tipo: 'pc', pc: await this.pc.estado() }); } catch { /* tenta de novo no próximo ciclo */ }
  }

  /** Começou ou terminou de gravar. A tela sabe antes da resposta, para não falar no começo do vídeo. */
  private verGravacao(): void {
    const agora = gravando(this.o.deposito.ler());
    if (agora === this.gravava) return;
    this.gravava = agora;
    this.emitir({ tipo: 'retrato', retrato: this.retrato() });
    // Solta a placa já, em vez de esperar a próxima olhada.
    if (agora) void this.vozEstudio.olhar().catch(() => undefined);
  }

  private jogoAberto(): boolean { return this.o.jogoAberto ? this.o.jogoAberto() : this.vigiaDeJogo.jogando(); }
  /** Só com o aviso ligado e uma tela aberta para mostrar. Com o escritório fechado, fica quieto. */
  private async olharEscritorio(): Promise<void> {
    if (this.olhandoEscritorio) return;
    const { avisar, endereco } = this.o.deposito.ler().config.escritorio;
    if (!avisar || ![...this.clientes].some((c) => c.readyState === c.OPEN)) return this.vigiaDoEscritorio.zerar();
    this.olhandoEscritorio = true;
    try {
      const lista = await this.escritorio.agentes();
      const agora = this.o.deposito.ler().config.escritorio;
      if (!agora.avisar || agora.endereco !== endereco) return this.vigiaDoEscritorio.zerar();
      const texto = this.vigiaDoEscritorio.olhar(lista);
      if (texto) this.emitir({ tipo: 'aviso', titulo: 'Escritório 3D', texto, falar: true, tom: 'info' });
    } catch { this.vigiaDoEscritorio.zerar(); } finally { this.olhandoEscritorio = false; }
  }

  /** De qual conversa é aquele pedido ou aquela ação: do Telegram, do celular pareado, de um agente, de um terminal ou da janela. */
  private quemFez(id: string): Assistente {
    return this.celular.conversa.temVolta(id) ? this.celular.conversa : this.elo.donoDaVolta(id) ?? this.equipe.quemDesfaz(id) ?? this.objetivos.quemDesfaz(id) ?? this.terminais.quemDesfaz(id) ?? this.palco.quemDesfaz(id) ?? this.assistente;
  }

  /** `ia`: a escolhida só para quem está pedindo. */
  private criar(id: string, ia?: QualIa) { return this.comConta(id, configDoAgente(this.o.deposito.ler().config, ia)); }
  /** Toda IA nasce aqui, para nenhum trabalho ficar fora da conta do mês. */
  private comConta(id: string, config: Parameters<typeof criarProvedor>[1]) { return this.conta.envolver(criarProvedor(id, config, this.o.cofre, (l) => this.limites.anotar(l)), config.provedores[id]?.modelo ?? ''); }
  private guardarConta(): void {
    const texto = this.conta.paraGuardar();
    if (texto === this.contaGuardada) return;
    try { gravarSeguro(join(this.o.pastaDados, 'gasto.json'), texto); this.contaGuardada = texto; } catch { /* tenta de novo na próxima */ }
  }
  /** Olha tudo de que eu dependo, sem pedir nada à IA: só a lista de modelos dela, que não gasta. */
  private async conferirTudo(ia?: QualIa): Promise<Ponto[]> {
    const r = this.retrato(), config = configDoAgente(r.config, ia), sinal = AbortSignal.timeout(12_000);
    const provedores = ia?.modelo ? r.provedores.map((p) => (p.id === ia.cerebro ? { ...p, modelo: ia.modelo } : p)) : r.provedores;
    const daIa = provedores.find((p) => p.id === config.cerebro);
    const perguntar = daIa !== undefined && daIa.grupo !== 'agente' && this.semCensura.estado === 'desligado' && !(daIa.chave === 'obrigatoria' && !daIa.temChave);
    const p = perguntar ? this.criar(daIa.id, ia) : null;
    const [modelos, naPlaca, sumidas, livre] = await Promise.all([
      p ? p.listarModelos(sinal).catch((e: unknown) => ({ porque: e instanceof ErroProvedor ? e.message : 'Demorou demais para responder.', fora: !(e instanceof ErroProvedor) || e.codigo === 'rede' })) : null,
      p?.naPlaca?.(sinal).catch(() => null) ?? null,
      Promise.all(config.pastasBusca.map((x) => stat(x).then((s) => (s.isDirectory() ? [] : [x]), () => [x]))).then((l) => l.flat()),
      statfs(this.o.pastaDados).then((s) => s.bavail * s.bsize, () => null),
    ]);
    return pontos({ ...r, config, provedores }, { ia: modelos, naPlaca, sumidas, livre, git: acharNoPath('git') !== null, github: acharGh() !== null }, new Date());
  }
  private async modelosDe(id: string): Promise<string[]> { try { return await this.criar(id).listarModelos(AbortSignal.timeout(15_000)); } catch { return []; } }

  /** De cinco em cinco minutos, só com a bolinha à vista, e nunca no meio de um jogo, de uma gravação ou do modo sem censura, que promete não falar com ninguém de fora. */
  private olharLimites(): void {
    this.limites.guardar();
    this.guardarConta();
    const { limites, cerebro } = this.o.deposito.ler().config;
    if (!limites.mostrar || this.semCensura.estado !== 'desligado' || this.gravava || this.jogo.ligado || Date.now() - this.limitesVistos < 5 * 60_000 || ![...this.clientes].some((c) => c.readyState === c.OPEN)) return;
    this.limitesVistos = Date.now();
    void this.limites.olhar([cerebro]);
  }

  private olharJogo(): void { this.jogo.olhar(this.o.deposito.ler().config.jogoSozinho ? this.jogoAberto() : null, Date.now()); }

  private verJogo(entrou: boolean, avisos: string[]): void {
    this.agendarRetrato();
    if (entrou) {
      void this.vozEstudio.olhar().catch(() => undefined);
      this.motor.soltarAMao();
      // A IA local ocupa quase a placa toda. Se a pessoa falar com ela, carrega de novo.
      if (this.semCensura.estado === 'ligado') void this.livre.soltar(this.semCensura.modelo);
    }
    // Poucos avisos ele conta em voz alta. Mais do que isso, ficam só na tela.
    if (avisos.length) this.emitir({ tipo: 'aviso', titulo: 'Enquanto você jogava', texto: avisos.join('\n'), falar: avisos.length < 3, tom: 'info' });
  }

  private emitir(m: DoServidor): void {
    // Erro de um clique aparece na hora, sem som. O resto espera o fim da gravação.
    if (m.tipo === 'aviso' && this.gravava && (m.falar || m.tom !== 'erro')) return this.o.deposito.mudar((d) => guardarAviso(d, `${m.titulo}: ${m.texto}`));
    // Na reunião ele não fala nada em voz alta: o urgente aparece calado na tela e o resto espera o fim.
    if (m.tipo === 'aviso' && m.falar && this.reuniao.reuniao.ligada) { if (!m.urgente) return this.reuniao.reuniao.guardarAviso(`${m.titulo}: ${m.texto}`); this.celular.avisar(m.titulo, m.texto); return this.mandarATodos({ ...m, falar: false }); }
    // Só espera o que ele falaria sozinho no meio do jogo. Resposta e lembrete passam.
    if (m.tipo === 'aviso' && m.falar && !m.urgente && this.jogo.ligado) return this.jogo.guardar(`${m.titulo}: ${m.texto}`);
    if (m.tipo === 'aviso' && m.falar && !m.urgente && this.foco.atual) return this.foco.guardar(`${m.titulo}: ${m.texto}`);
    if (m.tipo === 'aviso' && m.falar) { this.celular.avisar(m.titulo, m.texto); this.elo.avisar(m); }
    // Uma janela que está fechando ainda está na lista, e não recebe mais nada.
    if (m.tipo === 'aviso' && this.o.nuvem && ![...this.clientes].some((c) => c.readyState === c.OPEN)) this.perdidos = [...this.perdidos, m].slice(-MAX_PERDIDOS);
    this.mandarATodos(m);
  }

  /** Com um programa de gravar ou transmitir aberto, o aviso não mostra o que diz. */
  private notificar(m: DoServidor): void {
    const c = this.o.deposito.ler().config;
    const a = this.avisos.ver(m, c, Date.now());
    if (!a || !this.o.notificar || (!c.notificacoes && !('fechar' in a))) return;
    // Um por vez: o cartão respondido na hora não pode fechar antes de aparecer.
    this.notificando = this.notificando.then(() => this.mostrarAviso(a)).catch(() => undefined);
  }

  private async mostrarAviso(a: ParaAvisar): Promise<void> {
    if ('fechar' in a) return this.o.notificar?.(a);
    const gravando = this.gravava || this.gravador.estado().etapa !== 'parado' || gravadorAberto(await (this.o.programas ?? pcDeVerdade.programas)().catch(() => '')) !== null;
    this.o.notificar?.({ avisar: gravando ? semTexto(a.avisar) : a.avisar });
  }

  private mandarATodos(m: DoServidor): void {
    this.notificar(m);
    const texto = JSON.stringify(m);
    for (const c of this.clientes) if (c.readyState === c.OPEN) c.send(texto);
  }
}
