import { limparPontas, normalizar, semGentileza } from './texto';

export interface EstadoJogo {
  ligado: boolean;
  /** Pedido da pessoa, ou um jogo em tela cheia que ele viu sozinho. */
  porque: '' | 'pedido' | 'tela_cheia';
  /** Quantos avisos esperam o fim do jogo. */
  avisos: number;
}
export const SEM_JOGO: EstadoJogo = { ligado: false, porque: '', avisos: 0 };

/** Alt+Tab rápido não é fim de jogo. */
export const SAIU_DO_JOGO_MS = 20_000;
/** Ninguém joga isto tudo sem parar: foi esquecido ligado. */
export const JOGO_ESQUECIDO_MS = 12 * 3_600_000;
const MAX_AVISOS = 30;

/** Mora só na memória do programa: ao abrir de novo, começa desligado. */
export class ModoJogo {
  private pedido: number | null = null;
  private visto: number | null = null;
  /** A pessoa saiu do modo com o jogo ainda aberto. Vale até o jogo fechar. */
  private dispensado = false;
  private guardados: string[] = [];
  private antes = false;
  /** Os avisos só vêm quando ele saiu sozinho. Se a pessoa pediu para sair, eles vão na resposta. */
  constructor(private readonly mudou: (oque: 'entrou' | 'saiu' | 'guardou', avisos: string[]) => void) {}

  get ligado(): boolean { return this.pedido !== null || (this.visto !== null && !this.dispensado); }
  estado(): EstadoJogo { return this.ligado ? { ligado: true, porque: this.pedido !== null ? 'pedido' : 'tela_cheia', avisos: this.guardados.length } : { ...SEM_JOGO }; }

  /** De tempos em tempos. `emJogo` é nulo quando ele não pode entrar sozinho. */
  olhar(emJogo: boolean | null, agora: number): void {
    if (emJogo) this.visto = agora;
    else if (this.visto !== null && (emJogo === null || agora - this.visto > SAIU_DO_JOGO_MS)) { this.visto = null; this.dispensado = false; }
    if (this.pedido !== null && agora - this.pedido > JOGO_ESQUECIDO_MS) this.pedido = null;
    this.conferir(true);
  }

  /** A pessoa pediu. Ao sair, devolve os avisos guardados. */
  mudar(ligar: boolean, agora: number): string[] {
    this.pedido = ligar ? agora : null;
    this.dispensado = !ligar && this.visto !== null;
    const avisos = ligar ? [] : this.guardados;
    if (!ligar) this.guardados = [];
    this.conferir(false);
    return avisos;
  }

  guardar(aviso: string): void {
    this.guardados = [...this.guardados, aviso.slice(0, 300)].slice(-MAX_AVISOS);
    this.mudou('guardou', []);
  }

  private conferir(sozinho: boolean): void {
    if (this.ligado === this.antes) return;
    this.antes = this.ligado;
    const avisos = sozinho && !this.ligado ? this.guardados : [];
    if (!this.ligado) this.guardados = [];
    this.mudou(this.ligado ? 'entrou' : 'saiu', avisos);
  }
}

const LIGA = /^(?:(?:(?:liga|ligue|ativa|ative|entra|entre|coloca|coloque|bota|bote|poe|ponha)(?: (?:o|no|em))? )?modo (?:de )?(?:jogo|gamer|game)|(?:eu )?(?:vou|comecei a|vou comecar a) jogar(?: agora| um pouco)?|(?:eu )?(?:estou|to) jogando(?: agora)?)$/;
const DESLIGA = /^(?:(?:pronto )?(?:eu )?(?:(?:terminei|acabei|parei) de jogar|(?:sai|fechei) (?:do |o )?jogo)|(?:desliga|desligue|desativa|desative|sai|saia|sair|encerra|encerre|para|pare|tira|tire)(?: (?:o|do|com o|de))? modo (?:de )?(?:jogo|gamer|game)|fim de jogo)$/;
const SOZINHO = /^(nao )?(?:pode |deixa de |para de |pare de )?(?:entra|entre|entrar|liga|ligue|ligar) (?:sozinho )?(?:no |o )?modo (?:de )?(?:jogo|gamer|game)(?: sozinho| automaticamente| quando eu (?:abrir|estiver|entrar)(?: em)?(?: um)?(?: jogo| jogando)?)*$/;
const AUTOMATICO = /^(liga|ligue|ativa|ative|desliga|desligue|desativa|desative|tira|tire) (?:o )?modo (?:de )?(?:jogo|gamer|game) (?:automatico|sozinho)$/;

type PedidoDeJogo = { acao: 'modo_jogo'; args: { ligar: boolean } } | { acao: 'ajustar'; args: { opcao: 'jogo_sozinho'; valor: string } };
export function interpretarJogo(texto: string): PedidoDeJogo | null {
  const n = normalizar(semGentileza(limparPontas(texto.normalize('NFC')), true)).replace(/,/g, '');
  const sozinho = (sim: boolean): PedidoDeJogo => ({ acao: 'ajustar', args: { opcao: 'jogo_sozinho', valor: sim ? 'sim' : 'não' } });
  const chave = AUTOMATICO.exec(n);
  if (chave) return sozinho(/^(?:lig|ativ)/.test(chave[1]!));
  // "Entra no modo jogo", sem dizer quando, é para agora.
  if (SOZINHO.test(n) && /\b(?:sozinho|automaticamente|quando)\b/.test(n)) return sozinho(!/^(?:nao|deixa de|para de|pare de)\b/.test(n));
  if (LIGA.test(n)) return { acao: 'modo_jogo', args: { ligar: true } };
  return DESLIGA.test(n) ? { acao: 'modo_jogo', args: { ligar: false } } : null;
}
