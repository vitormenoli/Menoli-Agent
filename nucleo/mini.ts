import type { Chamada } from './chamada';
import { limparPontas, normalizar, semGentileza } from './texto';
import type { EstadoNucleo } from './tipos';

/** `ver`: algo precisa da janela grande agora. `aparecer`: volta de "some da tela". */
export const PEDIDOS_DA_MINI = ['mini', 'sumir', 'aparecer', 'grande', 'ver'] as const;
export type PedidoDaMini = (typeof PEDIDOS_DA_MINI)[number];
export type ModoDaJanela = 'grande' | 'mini' | 'sumida';

/** Tudo que a janelinha sabe. Ela não tem o token nem fala com o servidor. */
export interface EstadoMini {
  estado: EstadoNucleo;
  /** A última frase, já cortada. */
  frase: string;
  microfone: 'aberto' | 'mutado' | 'fechado';
  cor: string;
  nome: string;
  /** O corpo que a pessoa escolheu: "personagem" ou o id de uma forma. */
  forma: string;
  /** Só em um desenho do próprio assistente. */
  pecas: string;
  /** Há um cartão esperando a resposta da pessoa. */
  cartao: boolean;
  jogo: boolean;
  /** Nulo com o ditado desligado. */
  ditado: { programa: string; aviso: string } | null;
  /** Nulo sem reunião. `desde` em 0: pausada. */
  reuniao: { tempo: number; desde: number } | null;
  /** Nulo sem chamada por voz. `ultima`: quando alguém falou, para o aviso de silêncio. */
  chamada: Chamada | null;
  /** Quando o vídeo da tela começou. Zero sem gravação. */
  gravando: number;
  /** Quanto já foi usado, de 0 a 1. Nulo com a bolinha escondida ou sem número nenhum. */
  limites: { nome: string; sessao: number | null; semana: number | null } | null;
}
export const MINI_VAZIA: EstadoMini = { estado: 'dormindo', frase: '', microfone: 'fechado', cor: '#77dd77', nome: 'Menoli', forma: 'esfera', pecas: '', cartao: false, jogo: false, ditado: null, reuniao: null, chamada: null, gravando: 0, limites: null };

const MAX_FRASE = 90;
const ESTADOS: ReadonlySet<string> = new Set<EstadoNucleo>(['dormindo', 'ouvindo', 'pensando', 'trabalhando', 'falando', 'erro']);

/** Uma linha só, sem as marcas de formatação que a IA põe. */
export function cortarFrase(texto: string, max = MAX_FRASE): string {
  // Uma resposta comprida não precisa ser limpa inteira para mostrar o começo.
  const limpo = texto.slice(0, max * 6).replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#>|]+/g, '').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
  if (limpo.length <= max) return limpo;
  const corte = limpo.slice(0, max - 1);
  const espaco = corte.lastIndexOf(' ');
  return `${(espaco > max / 2 ? corte.slice(0, espaco) : corte).replace(/[\s,.;:]+$/, '').replace(/[\ud800-\udbff]$/, '')}…`;
}

/** Confere o que veio da página antes de guardar no aplicativo e mandar para a janelinha. */
export function lerEstadoMini(m: unknown): EstadoMini {
  const o = Object(m) as Record<string, unknown>;
  const texto = (v: unknown, max: number) => (typeof v === 'string' ? cortarFrase(v, max) : '');
  const r = o.reuniao && typeof o.reuniao === 'object' ? o.reuniao as Record<string, unknown> : null;
  const ch = o.chamada && typeof o.chamada === 'object' ? o.chamada as Record<string, unknown> : null;
  const numero = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  const l = o.limites && typeof o.limites === 'object' ? o.limites as Record<string, unknown> : null;
  const usado = (v: unknown) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : null);
  const d = o.ditado && typeof o.ditado === 'object' ? o.ditado as Record<string, unknown> : null;
  return {
    estado: typeof o.estado === 'string' && ESTADOS.has(o.estado) ? o.estado as EstadoNucleo : 'dormindo',
    frase: texto(o.frase, MAX_FRASE),
    microfone: o.microfone === 'aberto' || o.microfone === 'mutado' ? o.microfone : 'fechado',
    cor: typeof o.cor === 'string' && /^#[\da-f]{6}$/i.test(o.cor) ? o.cor : MINI_VAZIA.cor,
    nome: texto(o.nome, 40) || MINI_VAZIA.nome,
    forma: typeof o.forma === 'string' && /^[a-z0-9-]{1,40}$/.test(o.forma) ? o.forma : MINI_VAZIA.forma,
    // As peças são lidas de novo, uma a uma, na hora de desenhar.
    pecas: typeof o.pecas === 'string' && o.pecas.length <= 20_000 ? o.pecas : '',
    cartao: o.cartao === true, jogo: o.jogo === true,
    ditado: d && { programa: texto(d.programa, 40), aviso: texto(d.aviso, MAX_FRASE) },
    reuniao: r && { tempo: numero(r.tempo), desde: numero(r.desde) },
    chamada: ch && { desde: numero(ch.desde), mudo: ch.mudo === true, ultima: numero(ch.ultima) },
    gravando: numero(o.gravando),
    limites: l && { nome: texto(l.nome, 40), sessao: usado(l.sessao), semana: usado(l.semana) },
  };
}

/** Quem aparece agora. `grande` nulo deixa a janela principal como a pessoa deixou. `naTela`: a mãozinha está trabalhando, e ela já é o Menoli em miniatura. */
export function quemAparece(modo: ModoDaJanela, e: Pick<EstadoMini, 'cartao' | 'jogo' | 'ditado' | 'reuniao'> & Partial<Pick<EstadoMini, 'chamada'>>, pedidaNoJogo = false, naTela = false): { grande: boolean | null; mini: boolean } {
  // Ninguém aprova nada sem ler: o cartão só existe na janela grande.
  // Com a mãozinha em outro programa, a janela grande pode estar atrás dele.
  if ((modo !== 'grande' || naTela) && e.cartao) return { grande: true, mini: false };
  // O ditado escreve em outro programa e a reunião anota o que se fala: a faixa deles precisa estar sempre à vista.
  // Na chamada o microfone fica aberto: com a janela grande escondida, a faixa aparece na pequena.
  const mini = e.ditado !== null || e.reuniao !== null || (modo !== 'grande' && !naTela && !!e.chamada) || (modo === 'mini' && !naTela && (!e.jogo || pedidaNoJogo));
  return { grande: modo === 'grande' ? null : false, mini };
}

export interface Retangulo { x: number; y: number; width: number; height: number }
export interface Monitor { id: number; workArea: Retangulo }
/** O canto mais perto e a distância até ele: continua certo se a resolução mudar. */
export interface LugarDaMini { tela: number; area: Retangulo; direita: boolean; baixo: boolean; dx: number; dy: number }

const prender = (v: number, de: number, ate: number) => Math.round(Math.max(de, Math.min(v, Math.max(de, ate))));
export const LUGAR_PADRAO = { direita: true, baixo: true, dx: 16, dy: 16 };

export function lerLugar(m: unknown): LugarDaMini | null {
  const o = Object(m) as Partial<LugarDaMini>;
  const a = Object(o.area) as Partial<Retangulo>;
  const numeros = [o.tela, o.dx, o.dy, a.x, a.y, a.width, a.height];
  return numeros.every((n) => typeof n === 'number' && Number.isFinite(n)) && typeof o.direita === 'boolean' && typeof o.baixo === 'boolean' ? o as LugarDaMini : null;
}

type Tamanho = Pick<Retangulo, 'width' | 'height'>;
const medir = (t: number | Tamanho): Tamanho => (typeof t === 'number' ? { width: t, height: t } : t);

/** Sem o monitor de antes, vai para o principal, que é o primeiro da lista. */
export function ondeFica(lugar: LugarDaMini | null, monitores: readonly Monitor[], tamanho: number | Tamanho, padrao = LUGAR_PADRAO): { x: number; y: number } {
  const { width: w, height: h } = medir(tamanho);
  const mesma = (a: Retangulo, b: Retangulo) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
  // O Windows pode trocar o número do monitor ao reiniciar.
  const m = (lugar && (monitores.find((x) => x.id === lugar.tela) ?? monitores.find((x) => mesma(x.workArea, lugar.area)))) || monitores[0]!;
  const { direita, baixo, dx, dy } = lugar ?? padrao;
  const a = m.workArea;
  return {
    x: prender(direita ? a.x + a.width - w - dx : a.x + dx, a.x, a.x + a.width - w),
    y: prender(baixo ? a.y + a.height - h - dy : a.y + dy, a.y, a.y + a.height - h),
  };
}

export function guardarLugar(p: { x: number; y: number }, m: Monitor, tamanho: number | Tamanho): LugarDaMini {
  const a = m.workArea;
  const { width: w, height: h } = medir(tamanho);
  const direita = p.x + w / 2 > a.x + a.width / 2;
  const baixo = p.y + h / 2 > a.y + a.height / 2;
  return { tela: m.id, area: { ...a }, direita, baixo, dx: Math.max(0, direita ? a.x + a.width - w - p.x : p.x - a.x), dy: Math.max(0, baixo ? a.y + a.height - h - p.y : p.y - a.y) };
}

const MINI = /^(?:(?:(?:liga|ligue|ativa|ative|entra|entre|abre|abra|coloca|coloque|bota|bote|poe|ponha)(?: (?:o|no|em|a))? )?(?:modo mini|mini menoli|janelinha|modo janelinha)|(?:fica|fique|vira|vire)(?: (?:bem|mais))? (?:pequen[oa]|pequenin[oa]|pequenininh[oa]|mini)(?: no canto)?|fi(?:ca|que) no cant(?:o|inho)(?: da tela)?)$/;
const GRANDE = /^(?:(?:fica|fique|volta a (?:ser|ficar)|volte a (?:ser|ficar)) grande|(?:sai|saia|sair|desliga|desligue|desativa|desative|fecha|feche|tira|tire)(?: (?:o|do|a|da))? (?:modo mini|mini menoli|janelinha|modo janelinha)|(?:abre|abra|mostra|mostre)(?: a)?(?: sua)? janela (?:grande|principal))$/;
const SOME = /^(?:some|suma|desaparece|desapareca)(?: (?:da|dessa|desta) tela)?$/;
const APARECE = /^(?:(?:pode )?(?:aparece|apareca|aparecer)(?: (?:de novo|na tela|de novo na tela))?|(?:volta|volte) (?:pra|para a|a) tela)$/;

/** Só pequeno: com a janela grande, "volta ao normal" pode ser sobre qualquer coisa. */
export const querVoltar = (texto: string): boolean => /^(?:volta|volte|voltar) (?:ao|para o|pro) normal$/.test(normalizar(semGentileza(limparPontas(texto.normalize('NFC')), true)));

export function interpretarMini(texto: string): { acao: 'ajustar'; args: { opcao: 'janela'; valor: PedidoDaMini } } | null {
  const n = normalizar(semGentileza(limparPontas(texto.normalize('NFC')), true)).replace(/,/g, '');
  const valor = MINI.test(n) ? 'mini' : GRANDE.test(n) ? 'grande' : SOME.test(n) ? 'sumir' : APARECE.test(n) ? 'aparecer' : null;
  return valor && { acao: 'ajustar', args: { opcao: 'janela', valor } };
}
