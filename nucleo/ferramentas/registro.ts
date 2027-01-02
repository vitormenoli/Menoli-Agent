import type { TrabalhoDeAgente } from '../agentes';
import { PEGAR } from '../escolha';
import type { Comparacao } from '../comparar';
import type { Fechamento } from '../fechamento';
import type { Opiniao } from '../opinioes';
import type { DescricaoFerramenta, Imagem, Passo, PedidoPasso, Uso } from '../provedores/tipos';
import type { ConversaGuardada, Conversas } from '../conversas';
import type { Deposito } from '../deposito';
import type { Entrega } from '../entregas';
import type { Etapa } from '../etapas';
import type { Escolha, Pergunta } from '../perguntas';
import type { Diferenca, MudouTexto } from '../diferenca';
import { conferirDeFora } from '../conectores/esquema';
import { validar, type Args, type Esquema, type EsquemaDeFora } from '../esquema';
import type { Cuidado } from '../cuidado';
import type { Habilidade } from '../habilidades';
import type { Fonte } from '../internet';
import type { Rastro } from '../lembrancas';
import type { Foto } from '../midia';
import { limparPontas, normalizar } from '../texto';
import type { Config, Nivel, Origem, Rotina } from '../tipos';

export interface PedidoDeRegra { cuidado?: Cuidado; sites?: string[]; janela?: string }
/** `nao`: para tudo e diz por quê. `pergunte`: mostra o cartão, mesmo com tudo liberado. */
export interface RegraNoMeio { fazer: 'nao' | 'pergunte'; texto: string }

export interface Contexto {
  deposito: Deposito;
  agora(): Date;
  sinal: AbortSignal;
  origem: Origem;
  /** O que a pessoa disse neste turno. Vazio quando foi um clique. */
  pedido: string;
  /** Muda a cada conversa nova. */
  conversa: number;
  /** Leva a pergunta a outra IA e compara as respostas. */
  opinar?(p: { pergunta?: string; cerebro?: string }): Promise<Resultado>;
  /** Troca a habilidade em uso nesta conversa. Nulo para parar. Devolve se havia uma. */
  habilidade?(h: Habilidade | null): boolean;
  /** O "Acesso total" vale neste pedido: nada de cartão no meio do trabalho, fora os freios. */
  total?: true;
  /** Abre uma conversa guardada, ou começa uma nova quando é nulo. Este pedido não entra em nenhuma das duas. */
  trocarConversa?(id: string | null, temporaria?: boolean): Promise<Readonly<ConversaGuardada> | null>;
  /** Entra em um projeto, ou sai dele quando é nulo. Começa uma conversa nova, como `trocarConversa`. */
  trocarProjeto?(id: string | null): void;
  /** O projeto desta conversa, se houver. */
  projeto?: string;
  /** O histórico desta conversa: o terminal tem a conversa dele. */
  conversas?: Conversas;
  /** A IA está agindo com conteúdo de fora na conversa. */
  externo?: true;
  /** A pasta de trabalho deste pedido, quando há uma. */
  pasta?: string;
  /** O pedido veio do celular: não adianta mostrar nada na tela do PC. */
  deLonge?: true;
  /** Uma ida e volta à IA em uso, para uma ferramenta que trabalha olhando. Sem reserva: o ok da pessoa foi para esta IA. */
  pensar?(p: Pick<PedidoPasso, 'sistema' | 'mensagens' | 'ferramentas' | 'semPensar'>): Promise<{ passo: Passo; id: string }>;
  /** Mostra um cartão no meio do trabalho. */
  perguntar?(p: { titulo: string; detalhe: string; motivo?: string; botao?: string; /** A pessoa vai fazer uma parte: espera bem mais. */ ajuda?: true; /** Quando resolve, vale como o clique no botão. */ feito?: Promise<unknown> }): Promise<boolean>;
  /** Uma pergunta com opções. Sem isto, não há pessoa para responder: rotina, agente ou conversa ao vivo. */
  escolher?(p: Pergunta): Promise<{ escolha: Escolha; motivo: 'pulou' | 'tempo' }>;
  /** Alguém mandou parar fora da conversa, como no Esc. Para este pedido, e não o da conversa que estiver na frente. */
  interromper?(texto: string): void;
  /** Usa outra ferramenta em nome da IA, com todas as travas dela. */
  chamar?(nome: string, args: Args): Promise<{ texto: string; erro: boolean }>;
  /** Conta na tela em que parte está. */
  contar?(titulo: string): void;
  /** Mostra as partes de um trabalho demorado enquanto ele anda. Não vira a lista de etapas do pedido. */
  andar?(etapas: Etapa[]): void;
  /** O que a pessoa escreveu e o que as ferramentas trouxeram até aqui, para conferir o que a IA diz que leu. */
  leu?(): string[];
  /** As imagens que a pessoa mandou neste pedido. Sem nenhuma, as últimas desta conversa. */
  coladas?(): { imagens: Imagem[]; agora: boolean };
  /** Entrega nesta conversa o relatório de um agente que ela chamou. Falso quando a pessoa já foi para outra. `longe`: a conversa não está na janela. */
  relatar?(t: Readonly<TrabalhoDeAgente>, extra: { externo: boolean; uso?: Uso }): 'aqui' | 'longe' | false;
  /** A regra da pessoa para um clique ou um endereço no meio do trabalho. Nulo quando nenhuma fala disso. */
  regra?(p: PedidoDeRegra): RegraNoMeio | null;
  /** Roda os passos de uma rotina neste mesmo pedido. */
  rodar?(r: Rotina): Promise<Resultado>;
  /** Quem recebe um comando que ficou rodando, quando ele acabar. Sem isto, ninguém volta para continuar: agente, modo sem censura ou vezes demais seguidas. */
  aoAcabar?: AoAcabar;
}

/** Um comando do terminal que ficou rodando e acabou sozinho. `fazer`: o que a IA combinou com a pessoa para depois dele. */
export interface ComandoAcabou { numero: number; comando: string; codigo: number; saida: string; fazer: string }
/** `ocupada`: ela está no meio de um pedido, tente daqui a pouco. Falso: a pessoa já foi para outra conversa. */
export type AoAcabar = (c: ComandoAcabou) => boolean | 'ocupada';

export interface Resultado {
  /** O que o assistente fala, ou o que a IA lê. */
  texto: string;
  /** O que a IA recebe e o que fica na conversa no lugar do texto, quando ele tem algo só para a pessoa ver. */
  paraIa?: string;
  /** O que o próprio app diz à IA junto do resultado. Vai antes e fora do conteúdo externo, que ela não deve obedecer. */
  notaDoApp?: string;
  /** O que dizer em voz alta quando o texto é uma lista comprida. */
  fala?: string;
  /** Vai inteiro para a tela, depois do que a IA disser, sem passar por ela. Não é lido em voz alta. */
  naTela?: string;
  /** Com que código o comando do terminal terminou. */
  codigo?: number;
  /** Resumo curto para o registro de atividades. Sem isto, usa o começo do texto. */
  resumo?: string;
  /** Conteúdo que veio de fora (arquivo, internet): é dado, nunca ordem. */
  externo?: boolean;
  /** De onde veio: aparece como link na tela e nunca é lido em voz alta. */
  fontes?: Fonte[];
  /** Miniaturas do que nasceu agora: só a pessoa vê, na conversa. */
  fotos?: Foto[];
  /** O que cada IA respondeu: aparece lado a lado na tela e não é lido em voz alta. */
  opinioes?: Opiniao[];
  /** Produtos lado a lado, com o preço lido em cada loja. */
  comparacao?: Comparacao;
  /** O que foi feito, o que ficou e o que vem. */
  fechamento?: Fechamento;
  /** A lista de etapas do pedido, que a pessoa acompanha na tela. */
  etapas?: Etapa[];
  /** Só na nuvem: o que a pessoa pode baixar por um botão na conversa. */
  entregas?: Entrega[];
  /** O que as IAs chamadas pela ferramenta gastaram. */
  uso?: Uso;
  desfazer?: () => string | Promise<string>;
  /** O texto que mudou, para a pessoa ver o antes e o depois. */
  mudou?: MudouTexto;
  /** Arquivos que nasceram ou mudaram de lugar, para ele lembrar depois. */
  rastro?: Rastro[];
  /** Confere a resposta final da IA e devolve o que faltou dizer. */
  completar?: (final: string) => string;
  /** Vão para a IA na mensagem seguinte e somem no fim do pedido. `legenda` diz a ela o que são. */
  imagens?: Imagem[];
  legenda?: string;
}

export interface Quando {
  /** A IA está agindo com conteúdo de fora na conversa. */
  externo: boolean;
  /** Quem pediu foi a IA, e o resultado vai para ela. */
  ia?: boolean;
  pedido: string;
  conversa: number;
  /** Endereços que a pesquisa trouxe ou que já foram lidos nesta conversa. */
  vistos: ReadonlySet<string>;
  /** O histórico desta conversa. */
  conversas?: Conversas;
  /** O projeto de agora. */
  projeto?: string;
}

/** Um segundo sim, que vale também para os próximos pedidos parecidos, nesta conversa e para a mesma IA. */
export interface DeUmaVez {
  /** Sem oferta, só dá para autorizar uma vez. */
  oferta: { chave: string; botao: string; dica: string } | null;
  /** Este pedido está dentro do que uma oferta aceita antes liberou. */
  cabe(chave: string): boolean;
  /** O aviso desta ferramenta aparece em todo pedido, então ele não tira a oferta. */
  comAviso?: true;
}

export interface Ferramenta {
  nome: string;
  titulo: string;
  descricao: string;
  /** Por que este pedido não existe neste sistema. Vem antes de conferir os argumentos, para a resposta dizer o motivo. */
  semEste?(args: unknown): string | null;
  parametros: Esquema;
  /** Uma ação de conector: a IA vê este esquema, que tem listas e objetos. Para executar, tudo chega como um JSON em `dados`. */
  deFora?: EsquemaDeFora;
  /** De qual conector ela veio, e o nome que a pessoa deu a ele. */
  conector?: { id: string; nome: string; /** O que dá para saber da ação: só consulta, apaga ou mexe com dinheiro. */ le?: true; apaga?: true; paga?: true };
  nivel: Nivel;
  /** Piso de segurança: a pessoa pode deixar mais rígido que isto, nunca mais solto. */
  nivelMinimo?: 'confirmar';
  /** Tudo que ela devolve é uma imagem, então não serve para quem só recebe texto. */
  soImagem?: boolean;
  /** Sem `pasta` no pedido, usa a pasta de trabalho dele. */
  naPasta?: true;
  /** Só consulta. Não entra na trava extra de quando a conversa tem conteúdo externo. */
  soLeitura?: boolean;
  /** Não é uma ação: fica fora do registro de atividades e não conta como trabalho feito. */
  quieta?: true;
  /** A IA não pode usar enquanto a conversa tiver conteúdo de fora, nem com confirmação. */
  semExterno?: boolean;
  /** Alguns valores precisam de um sim antes, mesmo com a ferramenta livre. */
  perguntar?(args: Args): { titulo: string; detalhe: string; /** Texto do botão de aceitar. Sem isto, "Autorizar uma vez". */ botao?: string } | null;
  /** O que vai mudar no arquivo, linha por linha. No cartão, aparece no lugar do detalhe. Nulo quando o detalhe conta melhor. */
  diferenca?(args: Args, config: Readonly<Config>): Promise<Diferenca | null>;
  /** Texto do botão de aceitar quando o clique vale também para as próximas vezes. Sem isto, "Autorizar uma vez". */
  botao?(args: Args, config: Readonly<Config>): string | undefined;
  /** O que um clique só pode liberar daqui para a frente. O que a pessoa bloqueou e o que tem um motivo próprio para perguntar ficam de fora. */
  deUmaVez?(args: Args, config: Readonly<Config>, trabalho?: string): Promise<DeUmaVez>;
  /** Manda algo para fora do PC. No modo sem censura, a IA não usa. */
  sai?: boolean;
  grupo: 'ajustes' | 'dia' | 'pc' | 'tela' | 'arquivos' | 'terminal' | 'agentes' | 'memoria' | 'plugins' | 'conectores';
  /** O conteúdo só pode ir para a IA mostrada na confirmação, então o turno não troca de cérebro depois. */
  sigilosa?: boolean;
  /**
   * No modo autônomo, roda sem perguntar. "sempre": fica dentro do PC e tem volta, então vale até depois de ler algo de fora.
   * "sem-externo": só enquanto a conversa não tiver conteúdo de fora. Sem isto, o modo não muda nada nesta ferramenta.
   */
  autonoma?: 'sempre' | 'sem-externo';
  /** Frases que chamam a ferramenta sem IA. "clima em {cidade}" preenche o campo cidade. */
  frases?: string[];
  /** Falso: a frase que chamou esta ferramenta deve ser outra coisa, então quem responde é a IA, se houver. */
  pronta?(args: Args): boolean;
  /** Frase mostrada no pedido de confirmação. */
  detalhe?(args: Args, config: Readonly<Config>, quando?: Quando): string | Promise<string>;
  /** A pessoa já deixou, com um clique, e este pedido é dela: não pergunta de novo, nem com conteúdo de fora na conversa. O que ela bloqueou continua bloqueado. */
  liberada?(args: Args, config: Readonly<Config>, quando: Quando): boolean;
  /** Motivo para perguntar mesmo quando a ação está livre, como um lote grande. */
  exige?(args: Args, config: Readonly<Config>, quando?: Quando): string | null | Promise<string | null>;
  /** O mesmo, mas vale até com "Permitir tudo" ligado. Só para o que um site ou arquivo poderia usar contra a pessoa. */
  exigeSempre?(args: Args, config: Readonly<Config>, quando: Quando): string | null | Promise<string | null>;
  /** O único motivo que ainda pergunta com "Acesso total". Sem ele, a ferramenta vai direto. */
  freio?(args: Args, config: Readonly<Config>): string | null | Promise<string | null>;
  executar(args: Args, ctx: Contexto): Resultado | Promise<Resultado>;
}

export class ErroFerramenta extends Error {}

/** O que a IA fica sabendo de uma ferramenta. */
export const descrever = (f: Ferramenta): DescricaoFerramenta => ({ nome: f.nome, descricao: f.descricao, parametros: f.deFora ?? f.parametros });

/** Confere o que a IA mandou, pelo esquema que ela viu. */
export function conferirArgs(f: Pick<Ferramenta, 'parametros' | 'deFora'>, cru: unknown): ReturnType<typeof validar> {
  if (!f.deFora) return validar(f.parametros, cru);
  const v = conferirDeFora(f.deFora, cru);
  return v.ok ? { ok: true, args: { dados: JSON.stringify(v.args) } } : v;
}

const MAIS_QUE_NOME = /[\\/]|(?:,| e) (?:usa|use|coloca|coloque|poe|bota|segue|siga|abre|abra|cria|crie|faz|faca|me|depois|com) |,? com (?:a|as|essa|estas?|essas) (?:pasta|instruc)/;

export class Registro {
  private readonly mapa = new Map<string, Ferramenta>();

  constructor(ferramentas: Ferramenta[] = []) {
    ferramentas.forEach((f) => this.adicionar(f));
  }

  adicionar(f: Ferramenta): void {
    if (!/^[a-z][a-z0-9_]{1,63}$/.test(f.nome)) throw new Error(`Nome de ferramenta inválido: ${f.nome}`);
    if (this.mapa.has(f.nome) || f.nome === PEGAR) throw new Error(`Ferramenta repetida: ${f.nome}`);
    this.mapa.set(f.nome, f);
  }

  /** Procura uma ferramenta pelas frases dela (é assim que plugins funcionam sem IA). */
  porFrase(texto: string): { acao: string; args: Args } | null {
    const limpo = limparPontas(texto.normalize('NFC'));
    const n = normalizar(limpo);
    for (const f of this.mapa.values()) {
      for (const frase of f.frases ?? []) {
        const campos: Array<[campo: string, so?: string]> = [];
        // "{fazer:video}" só aceita essa palavra, e ela vira o valor do campo.
        const padrao = normalizar(frase.normalize('NFC')).split(/(\{\w+(?::\w+)?\})/).map((p, i) => {
          if (i % 2 === 0) return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const [campo, so] = p.slice(1, -1).split(':');
          campos.push([campo!, so]);
          return `(${so ?? '.+'})`;
        }).join('');
        const m = new RegExp(`^${padrao}$`, 'd').exec(n);
        if (!m) continue;
        const args: Args = {};
        campos.forEach(([c, so], i) => { const [ini, fim] = m.indices![i + 1]!; args[c] = so ?? limparPontas(limpo.slice(ini, fim)); });
        // "Cria um projeto chamado Site e usa a pasta D:\site": o nome levaria a frase toda. Quem separa é a IA.
        if (typeof args.nome === 'string' && MAIS_QUE_NOME.test(normalizar(args.nome))) continue;
        return { acao: f.nome, args };
      }
    }
    return null;
  }

  remover(nome: string): void { this.mapa.delete(nome); }
  obter(nome: string): Ferramenta | undefined { return this.mapa.get(nome); }
  todas(): Ferramenta[] { return [...this.mapa.values()]; }

  nivelDe(f: Ferramenta, config: Readonly<Config>): Nivel {
    const escolhido = Object.hasOwn(config.niveis, f.nome) ? config.niveis[f.nome]! : f.nivel;
    return escolhido === 'livre' && f.nivelMinimo ? f.nivelMinimo : escolhido;
  }

  /** O que a IA pode ver. Ferramenta bloqueada nem aparece para ela. */
  paraIa(config: Readonly<Config>): Ferramenta[] {
    return this.todas().filter((f) => this.nivelDe(f, config) !== 'bloqueada');
  }
}
