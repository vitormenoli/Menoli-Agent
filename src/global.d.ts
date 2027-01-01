/// <reference types="vite/client" />
declare const __DEMO__: boolean;
declare module '*.css';

interface ResultadoFala { readonly isFinal: boolean; readonly 0: { readonly transcript: string } }
interface EventoFala extends Event { readonly resultIndex: number; readonly results: ArrayLike<ResultadoFala> }
interface Reconhecimento extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  onresult: ((e: EventoFala) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: Event & { error: string }) => void) | null;
  start(): void;
  abort(): void;
}
interface OpcoesFala { langs: string[]; processLocally: boolean }
interface ConstrutorReconhecimento {
  new (): Reconhecimento;
  /** Quem abre o microfone é o aplicativo do celular, e não a página. */
  doAparelho?: true;
  available?(o: OpcoesFala): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  install?(o: OpcoesFala): Promise<boolean>;
}
interface Window { menoliApp?: { nuvem?: { contar(endereco: string): void; testar(endereco: string, casa: boolean): Promise<import('../nucleo/hospedar').TesteDaNuvem>; abrir(): void }; aoFalarAgora(f: () => void): void; aoMudarJanela(f: (visivel: boolean) => void): void; aoFicarLonge?(f: (longe: boolean) => void): void; aoAlternarEscuta(f: () => void): void; contarEscuta(e: { ouvindo: boolean; pode: boolean; mutado: boolean }): void; contarTela(vendo: boolean): void; aoPararDeVer(f: () => void): void; abrirRegistro(): void; contarErro(texto: string): void; sair(): void; iniciarSozinho(ligar: boolean): void; comoInicia(): Promise<boolean | null>; aoMudarInicio(f: () => void): void; telaCheia?(sim: boolean): void; /** O tamanho de tudo na janela grande. */ letra?(quanto: number): void; mini?(pedido: import('../nucleo/mini').PedidoDaMini): void; aoGirarNucleo?(f: (g: { dx: number; dy: number; f: number } | null) => void): void; contarMini?(e: import('../nucleo/mini').EstadoMini): void; contarLegenda?(e: import('../nucleo/legenda').EstadoDaFaixa | null): void; aoPararLegenda?(f: () => void): void; aoPararDitado?(f: () => void): void; aoMandarNaReuniao?(f: (fazer: 'pausar' | 'continuar' | 'terminar') => void): void; /** Libera um único pedido do som do PC. Só existe no Windows. */ somDoPc?(): Promise<boolean>; aoMudarMini?(f: (pequeno: boolean) => void): void; /** A barra rápida, que pede por esta janela. */ barra?: { contar(e: import('../nucleo/barra').EstadoDaBarra): void; aoPedir(f: (m: import('../nucleo/barra').PedidoDaBarra | { tipo: 'aberta'; sim: boolean }) => void): void } }; menoliBarra?: { aoMudar(f: (e: import('../nucleo/barra').EstadoDaBarra) => void): void; aoAbrir(f: () => void): void; mandar(m: import('../nucleo/barra').PedidoDaBarra): void }; menoliLegenda?: { aoMudar(f: (e: import('../nucleo/legenda').EstadoDaFaixa & { escala: number }) => void): void }; menoliMini?: { aoMudar(f: (e: unknown) => void): void; voltar(): void; pararDitado(): void; pararGravacao(): void; reuniao(fazer: 'pausar' | 'continuar' | 'terminar'): void; arrastar(fase: 'comeca' | 'move' | 'fim'): void }; SpeechRecognition?: ConstrutorReconhecimento; webkitSpeechRecognition?: ConstrutorReconhecimento }
/** A ponte da mãozinha que mostra ele usando a tela. */
interface Window { menoliNavegador?: { aoMudar(f: (m: unknown) => void): void; fazer(qual: string, valor?: string | number): void } }
interface Window { menoliMaozinha?: { aoMudar(f: (m: import('./maozinha/maozinha').ParaAMaozinha) => void): void; parar(): void } }
/** A ponte da página que grava a tela, e a função que o aplicativo chama nela. */
interface Window { menoliGravador?: { pedaco(b: ArrayBuffer): void; abriu(): void; fim(mini: string, motivo: string): void; falhou(texto: string): void; aoParar(f: () => void): void }; gravarATela?: (o: import('./gravador/gravador').OrdemDeGravar) => void }
/** A ponte da câmera e do cursor da mão. */
interface Window { menoliMao?: {
  aoMudar(f: (m: { tipo: 'config'; config: import('../nucleo/mao').ConfigMao } | { tipo: 'alvo'; alvo: string } | { tipo: 'cursor'; jeito: string } | { tipo: 'foto' | 'ligar'; camera: number } | { tipo: 'mostrar'; naTela: boolean }) => void): void;
  foto(dados: string): void; pronta(): void; /** A largura dividida pela altura da imagem. */ abriu(proporcao?: number): void; esconder(): void; arrastar(fase: 'comeca' | 'move' | 'fim'): void; falhou(texto: string): void; desligar(): void; quadro(q: import('../nucleo/mao').Quadro): void;
} }
