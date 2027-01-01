/** As cores de um código, linha por linha. Só separa o texto em pedaços: nunca muda uma letra, e o que ela não conhece fica sem cor. */
export type Cor = '' | 'comentario' | 'texto' | 'numero' | 'palavra' | 'nome' | 'entra' | 'sai';
export interface Pedaco { cor: Cor; texto: string }
/** `aberto` é o que a linha deixou por fechar, como um comentário de várias linhas. A seguinte começa por ele. */
export interface LinhaPintada { texto: string; antes: string; aberto: string; pedacos: Pedaco[] }

/** Acima disso o texto aparece sem cor, para a tela nunca travar. */
const MAX_LETRAS = 100_000;
const MAX_NA_LINHA = 2_000;

interface Lingua {
  /** Comentário até o fim da linha. */
  linha?: string;
  /** Comentários e textos que passam de uma linha: como abrem e como fecham. */
  bloco?: ReadonlyArray<readonly [abre: string, fecha: string]>;
  longo?: ReadonlyArray<readonly [abre: string, fecha: string]>;
  aspas: string;
  /** O que ganha a cor de nome, além de uma função sendo chamada. */
  nome?: string;
  palavras: string;
  /** As letras de um nome, quando não são as de sempre. */
  letras?: string;
  semCaixa?: true;
  /** Uma palavra antes de ( não é uma função. */
  semFuncao?: true;
}

const DUPLAS = '"(?:\\\\.|[^"\\\\])*"?', SIMPLES = "'(?:\\\\.|[^'\\\\])*'?", UMA_LETRA = "'(?:\\\\.[^']{0,8}|[^'\\\\])'";
const C = [['/*', '*/']] as const;
const DO_C = 'if else for while do switch case default break continue return goto sizeof struct union enum typedef static const extern volatile register void int long short char float double signed unsigned bool true false NULL';
const DO_JS = 'abstract any as asserts async await bigint boolean break case catch class const continue debugger declare default delete do else enum export extends false finally for from function get if implements import in infer instanceof interface is keyof let namespace never new null number object of override package private protected public readonly return satisfies set static string super switch symbol this throw true try type typeof undefined unique unknown var void while with yield';

const LINGUAS: Record<string, Lingua> = {
  js: { linha: '//', bloco: C, longo: [['`', '`']], aspas: `${DUPLAS}|${SIMPLES}|(?<=^\\s*|[=(,:[!&|?{};]\\s*|return\\s+)/(?![*/])(?:\\\\.|\\[(?:\\\\.|[^\\]\\\\])*\\]|[^/\\\\[])+/[a-z]*`, nome: '(?<![\\w)\\]])</?[A-Za-z][\\w.:-]*|@[A-Za-z]\\w*', palavras: DO_JS },
  json: { linha: '//', bloco: C, aspas: DUPLAS, nome: `"(?:\\\\.|[^"\\\\])*"(?=\\s*:)`, palavras: 'true false null', semFuncao: true },
  css: { linha: '(?<!:)//', bloco: C, aspas: `${DUPLAS}|${SIMPLES}`, nome: '[\\w-]+(?=\\s*:\\s*[^:{;]{0,200}(?:;|$))', palavras: '@media @import @supports @keyframes @font-face @layer @container @property @use @mixin @include @extend @if @else @each @for @return @function @theme @apply important from to', letras: '[@A-Za-z_-][\\w-]*' },
  py: { linha: '#', longo: [['"""', '"""'], ["'''", "'''"]], aspas: `[fFrRbBuU]{0,2}(?:${DUPLAS}|${SIMPLES})`, nome: '@[A-Za-z][\\w.]*', palavras: 'False None True and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return self try while with yield extends func var const signal onready export extends_name null true false' },
  sh: { linha: '(?<=^|\\s)#', aspas: `${DUPLAS}|'[^']*'?`, nome: '\\$\\{[^}]*\\}?|\\$[\\w@#?*!-]+|(?<=^\\s*|[|;&(]\\s*|\\b(?:do|then|else)\\s+)[A-Za-z][\\w./-]*(?![\\w./=-])', palavras: 'if then else elif fi for while until do done case esac in function select return break continue exit local export readonly declare unset set shift source trap sudo', semFuncao: true },
  ps: { linha: '#', bloco: [['<#', '#>']], longo: [["@'", "'@"], ['@"', '"@']], aspas: '"(?:`.|[^"`])*"?|\'[^\']*\'?', nome: '\\$\\{[^}]*\\}?|\\$[\\w:?]+|[A-Za-z]+-[A-Za-z]+\\b', palavras: 'begin break catch class continue data do dynamicparam else elseif end enum exit filter finally for foreach from function if in param process return switch throw trap try until using while', semCaixa: true },
  bat: { linha: '(?:^|(?<=&\\s*))\\s*(?:rem\\b|::)', aspas: '"[^"]*"?', nome: '%[\\w~:]+%?|%%\\w', palavras: 'call cd cls copy defined del do echo else endlocal errorlevel exist exit for goto if in md mkdir move not off on pause rd ren set setlocal shift start title type', semCaixa: true, semFuncao: true },
  sql: { linha: '--', bloco: C, aspas: "'(?:''|[^'])*'?|\"[^\"]*\"?", palavras: 'add all alter and as asc between begin by cascade case check column commit constraint create cross database default delete desc distinct drop else end except exists foreign from full function group having if in index inner insert integer intersect into is join key left like limit not null numeric offset on or order outer primary references replace returning right rollback select set table text then timestamp transaction trigger true false union unique update using values varchar view when where with int bigint boolean date', semCaixa: true },
  java: { linha: '//', bloco: C, longo: [['"""', '"""']], aspas: `${DUPLAS}|${UMA_LETRA}`, nome: '@[A-Za-z]\\w*', palavras: `${DO_C} abstract assert boolean byte catch class data extends final finally fun implements import in instanceof interface internal is lateinit native new null object open operator out override package permits private protected public record sealed super suspend synchronized this throw throws try val var when companion by init` },
  cs: { linha: '//', bloco: C, longo: [['@"', '"'], ['"""', '"""']], aspas: `\\$?${DUPLAS}|${UMA_LETRA}`, palavras: `${DO_C} abstract as async await base byte catch checked class decimal delegate event explicit finally fixed foreach get implicit in init interface internal is lock namespace new null object operator out override params partial private protected public readonly record ref required sbyte sealed set string this throw try typeof uint ulong using var virtual when where yield` },
  c: { linha: '//', bloco: C, aspas: `${DUPLAS}|${UMA_LETRA}`, nome: '^\\s*#\\s*[a-z]+', palavras: `${DO_C} alignas auto catch class concept consteval constexpr constinit co_await co_return co_yield decltype delete explicit final friend inline mutable namespace new noexcept nullptr operator override private protected public requires static_cast dynamic_cast reinterpret_cast template this throw try typename using virtual include uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t size_t in out inout uniform varying attribute precision highp mediump lowp vec2 vec3 vec4 mat2 mat3 mat4 sampler2D` },
  go: { linha: '//', bloco: C, longo: [['`', '`']], aspas: `${DUPLAS}|${UMA_LETRA}`, palavras: 'any bool break byte case chan const continue default defer else error fallthrough false float32 float64 for func go goto if import int int32 int64 interface iota map nil package range return rune select string struct switch true type uint uint64 var' },
  rs: { linha: '//', bloco: C, aspas: `b?${DUPLAS}|${UMA_LETRA}`, nome: "#!?\\[[^\\]]*\\]?|'[a-z_]\\w*\\b(?!')|[a-z_]\\w*!", palavras: 'Self as async await bool break char const continue crate dyn else enum extern f32 f64 false fn for i8 i16 i32 i64 i128 if impl in isize let loop match mod move mut pub ref return self static str struct super trait true type u8 u16 u32 u64 u128 unsafe use usize where while' },
  php: { linha: '(?://|#(?!\\[))', bloco: C, aspas: `${DUPLAS}|${SIMPLES}`, nome: '\\$\\w+|<\\?(?:php|=)?|\\?>', palavras: 'abstract and array as bool break callable case catch class clone const continue declare default do echo else elseif enum extends false final finally float fn for foreach function global if implements include instanceof int interface isset match mixed namespace new null or private protected public readonly require require_once return self static string switch this throw trait true try unset use var void while yield' },
  rb: { linha: '#', bloco: [['=begin', '=end']], aspas: `${DUPLAS}|${SIMPLES}`, nome: '@{1,2}\\w+|(?<![:\\w]):[A-Za-z_]\\w*', palavras: 'alias and attr_accessor attr_reader begin break case class def do else elsif end ensure extend false for if in include module next nil not or private protected public puts raise redo require require_relative rescue retry return self super then true undef unless until when while yield' },
  swift: { linha: '//', bloco: C, longo: [['"""', '"""']], aspas: DUPLAS, nome: '[@#][A-Za-z]\\w*', palavras: 'Any Bool Double Float Int Self String actor as async associatedtype await break case catch class continue default defer do else enum extension false fileprivate final for func get guard if import in init inout internal is let lazy mutating nil open override private protocol public repeat required return self set some static struct super switch throw throws true try typealias var weak where while' },
  dart: { linha: '//', bloco: C, longo: [["'''", "'''"], ['"""', '"""']], aspas: `${DUPLAS}|${SIMPLES}`, nome: '@[A-Za-z]\\w*', palavras: 'abstract as assert async await bool break case catch class const continue default do double dynamic else enum export extends extension external factory false final finally for get if implements import in int interface is late library mixin new null num on operator part required rethrow return sealed set static String super switch sync this throw true try typedef var void while with yield' },
  lua: { linha: '--(?!\\[\\[)', bloco: [['--[[', ']]']], longo: [['[[', ']]']], aspas: `${DUPLAS}|${SIMPLES}`, palavras: 'and break do else elseif end false for function goto if in local nil not or repeat return self then true until while' },
  yaml: { linha: '(?<=^|\\s)#', aspas: `${DUPLAS}|'(?:''|[^'])*'?`, nome: '(?<=^\\s*(?:-\\s+)?)[\\w.$/][\\w.$/ -]{0,80}(?=:(?:\\s|$))', palavras: 'true false null yes no on off', semFuncao: true },
  ini: { linha: '(?<=^|\\s)[#;]', longo: [['"""', '"""']], aspas: `${DUPLAS}|${SIMPLES}`, nome: '(?<=^\\s*)(?:\\[{1,2}[^\\]]*\\]{0,2}|(?:export\\s+)?[\\w.-]+(?=\\s*=))', palavras: 'true false', semFuncao: true },
  docker: { linha: '(?<=^\\s*)#', aspas: `${DUPLAS}|${SIMPLES}`, nome: '\\$\\{[^}]*\\}?|\\$\\w+', palavras: 'FROM AS RUN CMD LABEL EXPOSE ENV ADD COPY ENTRYPOINT VOLUME USER WORKDIR ARG ONBUILD STOPSIGNAL HEALTHCHECK SHELL', semFuncao: true },
  html: { aspas: '', palavras: '' },
  diff: { aspas: '', palavras: '' },
};

const APELIDOS: Record<string, string> = Object.fromEntries(Object.entries({
  js: 'javascript jsx mjs cjs ts typescript tsx mts cts node', json: 'jsonc json5 webmanifest', css: 'scss sass less', py: 'python python3 pyw gd gdscript', sh: 'bash shell zsh console shellsession',
  ps: 'powershell ps1 psm1 pwsh', bat: 'cmd batch dos', sql: 'mysql postgres postgresql sqlite plsql', java: 'kotlin kt kts groovy gradle scala', cs: 'csharp c#', c: 'h cpp c++ cc cxx hpp hh ino arduino glsl hlsl wgsl',
  go: 'golang', rs: 'rust', rb: 'ruby', lua: 'luau', yaml: 'yml', ini: 'toml env dotenv conf cfg properties editorconfig', docker: 'dockerfile', html: 'htm xml svg vue svelte xhtml astro', diff: 'patch',
}).flatMap(([l, outros]) => [l, ...outros.split(' ')].map((a) => [a, l])).concat([['php', 'php'], ['swift', 'swift'], ['dart', 'dart']]));

/** A linguagem de uma cerca ("ts", "{.python}", "js title=x") ou de um arquivo. Vazio quando não conhece. */
export function linguaDe(dito: string): string {
  const d = /^[{.\s]*([\w+#-]+)/.exec(dito.toLowerCase())?.[1] ?? '';
  return Object.hasOwn(APELIDOS, d) ? APELIDOS[d]! : '';
}
export function linguaDoArquivo(caminho: string): string {
  const nome = caminho.split(/[\\/]/).at(-1)!.toLowerCase();
  return linguaDe(nome.startsWith('dockerfile') ? 'dockerfile' : /^\.env(?:\.|$)/.test(nome) ? 'env' : nome.includes('.') ? nome.slice(nome.lastIndexOf('.') + 1) : '');
}

const fugir = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
interface Pronta { l: Lingua; busca: RegExp; palavras: Set<string> }
const prontas = new Map<string, Pronta>();
function aprontar(qual: string): Pronta {
  const ja = prontas.get(qual);
  if (ja) return ja;
  const l = LINGUAS[qual]!;
  const abre = (lista: Lingua['bloco']) => (lista ?? []).map(([a]) => fugir(a)).join('|') || '(?!)';
  const busca = new RegExp([
    `(?<bloco>${abre(l.bloco)})`, `(?<linha>${l.linha ? `(?:${l.linha}).*` : '(?!)'})`, `(?<longo>${abre(l.longo)})`, `(?<nome>${l.nome ?? '(?!)'})`, `(?<texto>${l.aspas || '(?!)'})`,
    '(?<numero>(?<![\\w$])(?:0[xX][\\da-fA-F_]+|0[bB][01_]+|\\d[\\d_]*(?:\\.\\d[\\d_]*)?(?:[eE][+-]?\\d+)?[A-Za-z%]{0,4}|#[\\da-fA-F]{3,8}\\b))', `(?<palavra>${l.letras ?? '[\\p{L}_$][\\p{L}\\p{N}_$]*'})`,
  ].join('|'), 'gu');
  const p = { l, busca, palavras: new Set(l.semCaixa ? l.palavras.toLowerCase().split(' ') : l.palavras.split(' ')) };
  prontas.set(qual, p);
  return p;
}

/** Junta os vizinhos da mesma cor. */
function por(saida: Pedaco[], cor: Cor, texto: string): void {
  if (!texto) return;
  const ultimo = saida.at(-1);
  if (ultimo?.cor === cor) ultimo.texto += texto; else saida.push({ cor, texto });
}

/** Onde o que está aberto fecha, sem contar um fecho com barra antes. */
function fim(linha: string, fecha: string, de: number): number {
  for (let i = linha.indexOf(fecha, de); i >= 0; i = linha.indexOf(fecha, i + 1)) {
    let barras = 0;
    while (fecha === '`' && linha[i - 1 - barras] === '\\') barras++;
    if (barras % 2 === 0) return i + fecha.length;
  }
  return -1;
}

/** `aberto` começa com a cor: c de comentário, t de texto. O resto é o que fecha. */
function pintarCodigo(linha: string, qual: string, aberto: string, saida: Pedaco[]): string {
  const { l, busca, palavras } = aprontar(qual);
  let de = 0;
  const seguir = (estado: string, desde: number): string => {
    const ate = fim(linha, estado.slice(1), desde);
    por(saida, estado[0] === 'c' ? 'comentario' : 'texto', linha.slice(de, ate < 0 ? undefined : ate));
    de = ate < 0 ? linha.length : ate;
    return ate < 0 ? estado : '';
  };
  if (aberto) { const resta = seguir(aberto, 0); if (resta) return resta; }
  for (;;) {
    busca.lastIndex = de;
    const m = busca.exec(linha);
    if (!m || !m[0]) break;
    por(saida, '', linha.slice(de, m.index));
    de = m.index;
    const g = m.groups!, abriu = g.bloco ?? g.longo;
    if (abriu !== undefined) {
      const fecha = (g.bloco !== undefined ? l.bloco! : l.longo!).find(([a]) => a === abriu)![1];
      const resta = seguir((g.bloco !== undefined ? 'c' : 't') + fecha, de + abriu.length);
      if (resta) return resta;
      continue;
    }
    de += m[0].length;
    const ehPalavra = (t: string) => palavras.has(l.semCaixa ? t.toLowerCase() : t);
    const cor: Cor = g.linha !== undefined ? 'comentario' : g.texto !== undefined ? 'texto' : g.numero !== undefined ? 'numero'
      : ehPalavra(m[0]) ? 'palavra' : g.nome !== undefined ? 'nome' : !l.semFuncao && linha[de] === '(' ? 'nome' : '';
    por(saida, cor, m[0]);
  }
  por(saida, '', linha.slice(de));
  return '';
}

/** Página: etiquetas, atributos, e o que está dentro de script e style com as cores deles. */
function pintarPagina(linha: string, aberto: string, saida: Pedaco[]): string {
  let de = 0, modo = aberto;
  while (de < linha.length) {
    const dentro = /^(js|css)\|(.*)$/s.exec(modo);
    if (dentro) {
      const ate = linha.slice(de).search(dentro[1] === 'js' ? /<\/script/i : /<\/style/i);
      const resta = pintarCodigo(ate < 0 ? linha.slice(de) : linha.slice(de, de + ate), dentro[1]!, dentro[2]!, saida);
      if (ate < 0) return `${dentro[1]}|${resta}`;
      de += ate; modo = '';
    } else if (modo === '-->') {
      const ate = fim(linha, '-->', de);
      por(saida, 'comentario', linha.slice(de, ate < 0 ? undefined : ate));
      if (ate < 0) return modo;
      de = ate; modo = '';
    } else if (modo.startsWith('<')) {
      const m = /"[^"]*"?|'[^']*'?|\/?>|[^\s"'>=/]+(?=\s*=)|[^"'>]/gy;
      m.lastIndex = de;
      const [t] = m.exec(linha) ?? [linha.slice(de)];
      de += t.length;
      if (t.endsWith('>') && t.length < 3) { por(saida, 'nome', t); modo = t === '>' && modo === '<script' ? 'js|' : t === '>' && modo === '<style' ? 'css|' : ''; }
      else por(saida, /^["']/.test(t) ? 'texto' : t.length > 1 ? 'palavra' : '', t);
    } else {
      const m = /<!--|<\/?[A-Za-z!?][\w:.-]*/.exec(linha.slice(de));
      if (!m) { por(saida, '', linha.slice(de)); return ''; }
      por(saida, '', linha.slice(de, de + m.index));
      de += m.index;
      if (m[0] === '<!--') { modo = '-->'; continue; }
      por(saida, 'nome', m[0]);
      de += m[0].length;
      modo = /^<(?:script|style)$/i.test(m[0]) ? m[0].toLowerCase() : '<';
    }
  }
  // Uma linha vazia, ou uma etiqueta que acabou de abrir, continua do mesmo jeito.
  return modo;
}

export function pintarLinha(texto: string, qual: string, antes = ''): LinhaPintada {
  const pedacos: Pedaco[] = [];
  let aberto = '';
  if (!qual || texto.length > MAX_NA_LINHA) { por(pedacos, '', texto); aberto = antes; }
  else if (qual === 'html') aberto = pintarPagina(texto, antes, pedacos);
  else if (qual === 'diff') por(pedacos, /^(?:\+\+\+|---|@@|diff |index )/.test(texto) ? 'comentario' : texto[0] === '+' ? 'entra' : texto[0] === '-' ? 'sai' : '', texto);
  else aberto = pintarCodigo(texto, qual, antes, pedacos);
  return { texto, antes, aberto, pedacos };
}

/**
 * O bloco inteiro. `ja` é o resultado de antes: a linha que não mudou volta a mesma, então uma resposta que ainda está
 * chegando só pinta o fim. Nulo quando é para mostrar sem cor.
 */
export function pintar(texto: string, qual: string, ja: readonly LinhaPintada[] = []): LinhaPintada[] | null {
  if (!qual || texto.length > MAX_LETRAS) return null;
  let antes = '';
  return texto.split('\n').map((t, i) => {
    const velha = ja[i];
    const l = velha && velha.texto === t && velha.antes === antes ? velha : pintarLinha(t, qual, antes);
    antes = l.aberto;
    return l;
  });
}

/** O pedaço de uma linha entre duas letras, com as cores dele. */
export function recortar(pedacos: readonly Pedaco[], de: number, ate = Infinity): Pedaco[] {
  let onde = 0;
  return pedacos.flatMap((p) => {
    const a = Math.max(de - onde, 0), b = Math.min(ate - onde, p.texto.length);
    onde += p.texto.length;
    return b > a ? [{ cor: p.cor, texto: p.texto.slice(a, b) }] : [];
  });
}

const COMECA_CERCA = /^\s*(?:`{1,2}$|~{1,2}$|$|`{3,}|~{3,})/;
/**
 * Pinta o código de uma resposta que chega aos pedaços no terminal. Fora de um bloco, a letra passa na hora. Dentro dele,
 * a linha espera ficar inteira. `cor` põe a cor de verdade.
 */
export class PintorDeResposta {
  private linha = '';
  /** Quanto da linha já saiu, sem cor. */
  private saiu = 0;
  private cerca = '';
  private lingua = '';
  private aberto = '';
  /** As linhas de um diagrama, guardadas até ele fechar. */
  private diagrama: string[] | null = null;
  /** `desenhar` troca um bloco de Mermaid pelo desenho feito de letras. Nulo deixa o texto como veio. */
  constructor(private readonly cor: (cor: Cor, texto: string) => string, private readonly desenhar?: (codigo: string) => string | null) {}

  juntar(t: string): string {
    let saida = '';
    const partes = t.split('\n');
    partes.forEach((p, i) => {
      this.linha += p;
      if (i < partes.length - 1) { const l = this.fecharLinha(); if (l !== null) saida += `${l}\n`; }
      else if (this.saiu || (!this.cerca && !COMECA_CERCA.test(this.linha))) saida += this.soltar();
    });
    return saida;
  }
  /** O que ainda esperava a linha acabar. */
  soltar(): string {
    if (this.diagrama) return '';
    const s = this.linha.slice(this.saiu);
    this.saiu = this.linha.length;
    return s;
  }
  /** Acabou a resposta: a próxima começa do zero. */
  acabar(): string {
    let s = this.cerca && !this.saiu ? this.fecharLinha() : this.soltar();
    // Cortada no meio, a resposta deixa o diagrama aberto: desenha o que veio.
    if (this.diagrama) s = this.fecharDiagrama();
    this.linha = ''; this.saiu = 0; this.cerca = this.lingua = this.aberto = '';
    return s ?? '';
  }

  private fecharDiagrama(fim?: string): string {
    const linhas = this.diagrama ?? [];
    this.diagrama = null;
    return this.desenhar!(linhas.slice(1).join('\n')) ?? [...linhas, ...(fim === undefined ? [] : [fim])].join('\n');
  }

  /** Nulo: nada a mostrar por enquanto, nem a linha vazia. */
  private fecharLinha(): string | null {
    const { linha, saiu } = this;
    const resto = linha.slice(saiu), marca = /^\s*(`{3,}|~{3,})(.*)$/.exec(linha);
    this.linha = ''; this.saiu = 0;
    if (this.cerca) {
      if (marca && marca[1]!.startsWith(this.cerca)) {
        this.cerca = ''; this.aberto = '';
        return this.diagrama ? this.fecharDiagrama(linha) : resto;
      }
      if (this.diagrama) { this.diagrama.push(linha); return null; }
      const l = pintarLinha(linha, this.lingua, this.aberto);
      this.aberto = l.aberto;
      return recortar(l.pedacos, saiu).map((p) => (p.cor ? this.cor(p.cor, p.texto) : p.texto)).join('');
    }
    if (marca && !marca[2]!.includes(marca[1]!)) {
      this.cerca = marca[1]!; this.lingua = linguaDe(marca[2]!);
      if (this.desenhar && !saiu && /^[{.\s]*mermaid\b/i.test(marca[2]!)) { this.diagrama = [linha]; return null; }
    }
    return resto;
  }
}
