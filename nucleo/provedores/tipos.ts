import type { Anexo } from '../anexos';
import type { Esquema, EsquemaDeFora } from '../esquema';
import type { Momento } from '../momento';
import type { Opiniao } from '../opinioes';

export interface Imagem { tipo: 'image/jpeg'; dados: string }

export interface Chamada {
  id: string;
  nome: string;
  args: unknown;
}

export type Mensagem =
  /** Os anexos entram no texto em `abrirAnexos`, e o momento, em `comNotas`, antes de chegar ao provedor. */
  | { papel: 'usuario'; texto: string; anexos?: Anexo[]; imagens?: Imagem[]; momento?: Momento }
  /** `feito` lista as ações confirmadas de turnos passados. `nativo` guarda a resposta crua do provedor, que alguns exigem de volta no meio de um turno com ferramentas. `por` é quem respondeu, vazio quando foi uma regra. `opinioes` guarda o que cada IA disse, para pedir mais uma depois. */
  | { papel: 'assistente'; texto: string; chamadas: Chamada[]; nativo?: { provedor: string; dados: unknown }; feito?: string[]; por?: string; opinioes?: { pergunta: string; respostas: Opiniao[] } }
  | { papel: 'ferramentas'; resultados: Array<{ id: string; nome: string; texto: string; erro: boolean }> };

export interface DescricaoFerramenta { nome: string; descricao: string; parametros: Esquema | EsquemaDeFora }

/** `lido` e `guardado` são pedaços de `entrada` que a IA tirou da memória dela ou pôs lá: cada um tem o seu preço. */
export interface Uso { entrada: number; saida: number; custoUsd?: number; lido?: number; guardado?: number }

export interface PedidoPasso {
  sistema: string;
  mensagens: Mensagem[];
  ferramentas: DescricaoFerramenta[];
  /** Trabalho curto e repetido: raciocinar antes só atrasa. Quem não tem essa opção ignora. */
  semPensar?: true;
  /** Raciocinar menos ou mais do que o modelo já faz. Quem não tem essa opção ignora. */
  pensar?: 'rapido' | 'muito';
  sinal: AbortSignal;
  aoTexto(trecho: string): void;
}

export interface Passo {
  texto: string;
  chamadas: Chamada[];
  nativo?: unknown;
  uso?: Uso;
  /** Acabou o espaço antes de terminar. */
  cortado?: true;
}

/** Todo cérebro implementa isto. Um "passo" é uma ida e volta à IA; quem repete até acabar é o assistente. */
export interface Provedor {
  readonly id: string;
  passo(pedido: PedidoPasso): Promise<Passo>;
  /** Lê o começo do pedido, sem responder. Só nas IAs que rodam no PC. */
  adiantar?(pedido: PedidoPasso): Promise<void>;
  /** Põe o modelo na memória. Devolve se ele ainda não estava lá. */
  carregar?(sinal: AbortSignal): Promise<boolean>;
  /** Quanto do modelo está na placa de vídeo, de 0 a 1. Nulo quando ele não está aberto. */
  naPlaca?(sinal: AbortSignal): Promise<number | null>;
  listarModelos(sinal: AbortSignal): Promise<string[]>;
}

export type CodigoErro = 'chave' | 'credito' | 'limite' | 'modelo' | 'rede' | 'servidor' | 'recusa' | 'config' | 'resposta' | 'grande';

export class ErroProvedor extends Error {
  constructor(readonly codigo: CodigoErro, mensagem: string) {
    super(mensagem);
    this.name = 'ErroProvedor';
  }

  /** Recusa por segurança não troca de provedor: a decisão de reformular é da pessoa. */
  get tentaReserva(): boolean {
    return this.codigo !== 'recusa';
  }
}

/** Cada provedor diz de um jeito que a conversa não coube. */
export const naoCoube = (t: string): boolean => /context(?:[ _-]?(?:length|window|size|limit))|maximum context|too long|too large|too many (?:input )?tokens|reduce the length|exceeds?\b.{0,60}\btokens?\b/i.test(t);

export function erroPorStatus(status: number, detalhe: string): ErroProvedor {
  const fim = detalhe ? ` (${detalhe.slice(0, 200)})` : '';
  if ((status === 400 || status === 413 || status === 422 || status === 429 && /request too large/i.test(detalhe)) && (status === 413 || naoCoube(detalhe))) return new ErroProvedor('grande', `A conversa não coube nesta IA${fim}`);
  if (status === 401 || status === 403) return new ErroProvedor('chave', `A chave não foi aceita${fim}`);
  if (status === 402) return new ErroProvedor('credito', `Sem crédito nesse provedor${fim}`);
  if (status === 404) return new ErroProvedor('modelo', `Modelo ou endereço não encontrado${fim}`);
  if (status === 429) return new ErroProvedor('limite', `Limite de uso atingido${fim}`);
  if (status >= 500) return new ErroProvedor('servidor', `O provedor está com problema agora${fim}`);
  return new ErroProvedor('config', `O provedor recusou o pedido: erro ${status}${fim}`);
}
