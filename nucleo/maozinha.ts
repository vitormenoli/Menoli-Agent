import type { Imagem } from './provedores/tipos';

/** Tudo aqui é em pixels do monitor de verdade, contando a área de trabalho inteira: um monitor à esquerda tem x negativo. */
export interface Lugar { x: number; y: number }
export interface Area extends Lugar { l: number; a: number }

/** Algo em que dá para clicar ou escrever, contado pelo próprio Windows. */
export interface Alvo {
  tipo: 'botao' | 'link' | 'campo' | 'caixa' | 'opcao' | 'aba' | 'menu' | 'item' | 'lista' | 'texto' | 'outro';
  /** Vem de fora: a página escolhe. Serve para achar e para avisar, nunca como ordem. */
  nome: string;
  area: Area;
  /** O que está escrito em um campo ou se uma caixa está marcada. Nunca vem de um campo de senha. */
  valor?: string;
  /** Campo de senha, código, cartão. Só a pessoa mexe. */
  segredo?: true;
}

export interface JanelaVista {
  id: string;
  pid: number;
  /** Nome do executável, sem ".exe". */
  programa: string;
  titulo: string;
  /** Do sistema ou aberta como administrador. */
  protegida: boolean;
  /** Do próprio Menoli: ele nunca mexe nela, senão poderia aceitar os próprios cartões. */
  eu: boolean;
  area: Area;
}

export interface Vista {
  imagem: Imagem;
  monitor: number;
  monitores: number;
  /** O monitor inteiro. */
  area: Area;
  /** Todas as visíveis neste monitor, da frente para trás. */
  janelas: JanelaVista[];
  /** Só da primeira janela que não é do Menoli. Vazio em jogos e programas que não contam nada ao Windows. */
  alvos: Alvo[];
}

export type Clique = 'um' | 'dois' | 'direito';

/** O que há em um ponto agora, para conferir antes de clicar. */
export interface NoPonto {
  janela: JanelaVista | null;
  alvo: Alvo | null;
  /** Só no foco, e só nas caixas de diálogo do próprio Windows: o botão que o Enter aperta. */
  padrao?: string;
}

/** Por que a mão não mexeu. */
export type Recusa = 'mudou' | 'protegida' | 'eu' | 'segredo' | 'terminal' | 'sem_campo' | 'ocupado' | 'barrado' | 'acao' | 'caiu';
export class ErroDaMao extends Error { constructor(readonly motivo: Recusa) { super(motivo); this.name = 'ErroDaMao'; } }

/**
 * A mão no Windows. Cada ação recebe o id da janela que a IA viu, confere se é ela mesma que está debaixo do ponto e recusa se não for.
 * O mouse da pessoa volta para onde estava depois de cada ação.
 */
export interface Mexedor {
  preparar(): void;
  /** Sem número, o monitor da primeira janela que não é do Menoli. */
  olhar(monitor?: number, comAlvos?: boolean): Promise<Vista>;
  ponto(p: Lugar): Promise<NoPonto>;
  /** A janela da frente e o que está em foco nela: é o que o Enter e o espaço vão apertar. */
  foco(): Promise<NoPonto>;
  /** Põe a janela na frente, sem mudar o tamanho nem o lugar. Restaura se estiver minimizada. */
  trazer(janela: string): Promise<void>;
  clicar(p: Lugar, jeito: Clique, janela: string): Promise<void>;
  /** Segura, leva pelo caminho em `ms` e solta. */
  arrastar(de: Lugar, ate: Lugar, ms: number, janela: string): Promise<void>;
  /** Positivo desce. Uma volta da roda por passo. */
  rolar(p: Lugar, passos: number, deLado: boolean, janela: string): Promise<void>;
  /** Escreve no campo em foco. Recusa senha, terminal e lugar que não é campo de texto. */
  escrever(texto: string, janela: string): Promise<void>;
  /** Uma tecla da lista, sozinha ou com Ctrl ou Shift, segurada por `ms`. */
  tecla(tecla: string, ms: number, janela: string): Promise<void>;
  /** Solta mouse e teclas, se algo ficou preso. */
  soltar(): Promise<void>;
  encerrar(): void;
}

/** Só estas teclas existem. Nada de Windows, Alt+F4, Ctrl+W nem atalho que apague ou feche. */
export const TECLAS = [
  'enter', 'shift+enter', 'esc', 'tab', 'shift+tab', 'espaco', 'backspace', 'delete', 'cima', 'baixo', 'esquerda', 'direita', 'home', 'end', 'pageup', 'pagedown', 'shift',
  'ctrl+a', 'ctrl+c', 'ctrl+v', 'ctrl+x', 'ctrl+z', 'ctrl+y', 'ctrl+f', 'ctrl+s', 'ctrl+tab', 'ctrl+shift+tab',
  ...'abcdefghijklmnopqrstuvwxyz0123456789',
] as const;

/** Os botões do Android. `enter` é o botão do teclado: enviar, buscar ou pular de linha. */
export const TECLAS_DO_CELULAR = ['enter', 'voltar', 'inicio', 'recentes', 'backspace'] as const;
