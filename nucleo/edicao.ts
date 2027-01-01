import { limparPontas, normalizar, semGentileza } from './texto';

/**
 * Editar uma imagem é uma lista de mudanças, uma por linha. Quem lê e confere é este arquivo; quem desenha é a página.
 * Toda posição vai de 0 a 1000 e vale sempre na imagem ORIGINAL, mesmo que ela seja cortada ou girada antes: é a que a IA viu.
 */
export type Caixa = [x1: number, y1: number, x2: number, y2: number];
export const FORMATOS = ['png', 'jpg', 'webp'] as const;
export type Formato = (typeof FORMATOS)[number];
export type TamanhoDoTexto = 'pequeno' | 'medio' | 'grande';
type Filtro = 'brilho' | 'contraste' | 'saturacao' | 'preto_e_branco' | 'sepia' | 'inverter';
export type Mudanca =
  | { o: 'cortar'; caixa: Caixa }
  | { o: 'proporcao'; l: number; a: number }
  | { o: 'borrar'; caixa: Caixa }
  | { o: 'tapar' | 'retangulo' | 'circulo' | 'marcar' | 'seta' | 'linha'; caixa: Caixa; cor: string }
  | { o: 'texto'; x: number; y: number; texto: string; cor: string; tamanho: TamanhoDoTexto }
  | { o: 'girar'; graus: 90 | 180 | 270 }
  | { o: 'espelhar' | 'virar' }
  | { o: 'largura' | 'altura'; px: number }
  | { o: 'escala'; vezes: number }
  /** O lado maior fica no máximo com isto. Nunca aumenta. */
  | { o: 'caber'; px: number }
  | { o: 'filtro'; qual: Filtro; /** 1 deixa como está. */ quanto: number };

export interface Edicao { mudancas: Mudanca[]; formato: Formato; /** De 0 a 1, para JPG e WEBP. */ qualidade?: number }

export class ErroDeEdicao extends Error {}

/** Lado maior que uma imagem pronta pode ter. */
export const MAX_LADO = 12_000;
export const MAX_IMAGEM_PRONTA = 120 * 1024 * 1024;
export const MAX_MUDANCAS = 60;
const MAX_TEXTO = 300;

const CORES: Record<string, string> = {
  vermelho: '#ff3b30', laranja: '#ff9500', amarelo: '#ffd60a', verde: '#30d158', azul: '#0a84ff', ciano: '#40c8e0', roxo: '#bf5af2', rosa: '#ff4f9a', branco: '#ffffff', preto: '#000000', cinza: '#8e8e93', marrom: '#a2703f',
};
const NOMES_DE_COR = Object.keys(CORES).join('|').replace(/\b(\w+)o\b/g, '$1[oa]');
const COR = new RegExp(`^(?:${NOMES_DE_COR}|#[0-9a-f]{6})$`);
const corDe = (nome: string): string => (nome.startsWith('#') ? nome : CORES[nome] ?? CORES[nome.replace(/a$/, 'o')] ?? '#ff3b30');

/** Os nomes que a IA costuma inventar também valem. */
const APELIDOS: Array<[RegExp, string]> = [
  [/^(?:recortar|corte|crop)\b/, 'cortar'], [/^(?:desfocar|desfoque|borrao|blur|pixelar|censurar)\b/, 'borrar'], [/^(?:cobrir|esconder|tarja|ocultar)\b/, 'tapar'],
  [/^(?:quadrado em volta|caixa|contorno|moldura|contornar|destacar)\b/, 'retangulo'], [/^(?:elipse|oval|circular)\b/, 'circulo'], [/^(?:grifar|marca texto|realcar|highlight)\b/, 'marcar'],
  [/^flecha\b/, 'seta'], [/^(?:risco|traco|sublinhar)\b/, 'linha'], [/^(?:escrever|legenda)\b/, 'texto'], [/^(?:rodar|rotacionar|virar para)\b/, 'girar'], [/^(?:espelho|inverter horizontal)\b/, 'espelhar'],
  [/^(?:redimensionar para largura|redimensionar)\b/, 'largura'], [/^(?:tamanho|reduzir|diminuir|aumentar|ampliar)\b/, 'escala'], [/^(?:clarear)\b/, 'brilho'], [/^(?:pb|p&b|cinza|tons de cinza|escala de cinza|grayscale|preto branco)\b/, 'preto e branco'],
  [/^(?:cores|vivacidade)\b/, 'saturacao'], [/^(?:negativo|inverter cores)\b/, 'inverter'],
];

const limite = (n: number, de: number, ate: number): number => Math.min(ate, Math.max(de, n));

/** Uma linha do pedido. Nulo se não der para entender. */
function lerLinha(crua: string): Mudanca | null {
  const linha = crua.replace(/^[\s\-*•\d.)]*(?=\p{L})/u, '').trim();
  // O que é para escrever vem depois dos dois pontos, com acento e maiúscula do jeito que veio.
  const escrito = /^\s*(?:texto|escrever|legenda)\b([^:]*):\s*(.+)$/iu.exec(linha);
  let n = normalizar(escrito ? `texto ${escrito[1]}` : linha).replace(/[=(),;]/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [re, nome] of APELIDOS) if (re.test(n)) { n = n.replace(re, nome); break; }
  const [nome = '', ...resto] = n.split(' ');
  const numeros = resto.filter((p) => /^[+-]?\d+(?:\.\d+)?(?:px)?$/.test(p)).map((p) => Number.parseFloat(p));
  const cor = resto.find((p) => COR.test(p));
  const caixa = (): Caixa | null => {
    if (numeros.length !== 4 || numeros.some((v) => v < -50 || v > 1050)) return null;
    return numeros.map((v) => limite(v, 0, 1000) / 1000) as Caixa;
  };
  /** De canto a canto, em qualquer ordem, e com algum tamanho. */
  const area = (): Caixa | null => {
    if (/^(?:tudo|toda|inteira?|imagem toda)$/.test(resto.join(' '))) return [0, 0, 1, 1];
    const c = caixa();
    if (!c) return null;
    const r: Caixa = [Math.min(c[0], c[2]), Math.min(c[1], c[3]), Math.max(c[0], c[2]), Math.max(c[1], c[3])];
    return r[2] - r[0] >= 0.001 && r[3] - r[1] >= 0.001 ? r : null;
  };
  /** "+20" soma 20%, "-20" tira. */
  const quanto = (seVazio: number): number => limite(1 + (numeros[0] ?? seVazio) / 100, 0, 4);
  switch (nome) {
    case 'cortar': {
      const m = /\b(\d{1,2}) ?[:x/] ?(\d{1,2})\b/.exec(n);
      if (/\bquadrad[oa]\b/.test(n)) return { o: 'proporcao', l: 1, a: 1 };
      if (m && numeros.length < 4 && Number(m[1]) && Number(m[2])) return { o: 'proporcao', l: Number(m[1]), a: Number(m[2]) };
      const c = area();
      return c && { o: 'cortar', caixa: c };
    }
    case 'borrar': { const c = area(); return c && { o: 'borrar', caixa: c }; }
    case 'tapar': { const c = area(); return c && { o: 'tapar', caixa: c, cor: corDe(cor ?? 'preto') }; }
    case 'retangulo': case 'circulo': { const c = area(); return c && { o: nome, caixa: c, cor: corDe(cor ?? 'vermelho') }; }
    case 'marcar': { const c = area(); return c && { o: 'marcar', caixa: c, cor: corDe(cor ?? 'amarelo') }; }
    case 'seta': case 'linha': { const c = caixa(); return c && Math.hypot(c[2] - c[0], c[3] - c[1]) >= 0.005 ? { o: nome, caixa: c, cor: corDe(cor ?? 'vermelho') } : null; }
    case 'texto': {
      if (!escrito || numeros.length !== 2 || numeros.some((v) => v < -50 || v > 1050)) return null;
      const texto = escrito[2]!.trim().replace(/^["“'](.*)["”']$/, '$1').trim().slice(0, MAX_TEXTO);
      const tamanho = resto.some((p) => /^(?:grande|enorme)$/.test(p)) ? 'grande' : resto.some((p) => /^pequen[oa]$/.test(p)) ? 'pequeno' : 'medio';
      return texto ? { o: 'texto', x: limite(numeros[0]!, 0, 1000) / 1000, y: limite(numeros[1]!, 0, 1000) / 1000, texto, cor: corDe(cor ?? 'branco'), tamanho } : null;
    }
    case 'girar': {
      const g = /\besquerda\b|\banti/.test(n) ? 270 : /\bcabeca\b|\bponta\b/.test(n) ? 180 : ((Math.round(numeros[0] ?? 90) % 360) + 360) % 360;
      return g === 90 || g === 180 || g === 270 ? { o: 'girar', graus: g } : null;
    }
    case 'espelhar': return { o: 'espelhar' };
    case 'virar': return { o: 'virar' };
    case 'largura': case 'altura': return numeros[0] && numeros[0] >= 1 ? { o: nome, px: Math.round(limite(numeros[0], 1, MAX_LADO)) } : null;
    case 'escala': {
      const p = /(\d+(?:\.\d+)?) ?(?:%|por cento)/.exec(n);
      const v = p ? Number(p[1]) / 100 : /\bmetade\b/.test(n) ? 0.5 : /\bdobro\b/.test(n) ? 2 : (numeros[0] ?? 0);
      return v >= 0.01 && v <= 10 ? { o: 'escala', vezes: v } : null;
    }
    case 'brilho': return { o: 'filtro', qual: 'brilho', quanto: quanto(20) };
    case 'escurecer': return { o: 'filtro', qual: 'brilho', quanto: limite(1 - Math.abs(numeros[0] ?? 20) / 100, 0, 1) };
    case 'contraste': case 'saturacao': return { o: 'filtro', qual: nome, quanto: quanto(20) };
    case 'preto': return /^preto e branco\b/.test(n) ? { o: 'filtro', qual: 'preto_e_branco', quanto: 1 } : null;
    case 'sepia': case 'inverter': return { o: 'filtro', qual: nome, quanto: 1 };
    default: return null;
  }
}

/** Erro já vem escrito para a IA consertar ou para a pessoa entender. */
export function lerMudancas(texto: string): Mudanca[] {
  // Ponto e vírgula também separa, menos no meio do que é para escrever.
  const linhas = texto.split(/\r?\n/).flatMap((l) => (/^\s*(?:[-*•]\s*)?(?:texto|escrever|legenda)\b/i.test(l) ? [l] : l.split(';'))).map((l) => l.trim()).filter(Boolean);
  if (linhas.length > MAX_MUDANCAS) throw new ErroDeEdicao(`São mudanças demais de uma vez. O limite é ${MAX_MUDANCAS}.`);
  return linhas.map((l) => {
    const m = lerLinha(l);
    if (!m) throw new ErroDeEdicao(`Não entendi esta mudança: "${l.slice(0, 80)}". As posições vão de 0 a 1000, como em "borrar 100 200 400 300".`);
    return m;
  });
}

/** O que a IA lê quando a imagem vai com a régua. Sem ela, um modelo pequeno erra o lugar quase sempre. */
export const LEGENDA_DA_REGUA = 'As linhas vermelhas com números de 100 em 100 são uma régua que o app pôs por cima só para você medir: não estão na imagem de verdade. Leia nelas o X e o Y de cada canto antes de editar.';

/** Depois de cortar, girar ou espelhar, a posição na imagem pronta já não é a da original. */
export const mesmoLugar = (l: readonly Mudanca[]): boolean => !l.some((m) => ['cortar', 'proporcao', 'girar', 'espelhar', 'virar'].includes(m.o));

/** Quem mede no olho erra um pouco. No que é para esconder, sobrar beirada é pior que tapar um dedo a mais. */
export const comFolga = (l: readonly Mudanca[]): Mudanca[] => l.map((m) => {
  if (m.o !== 'tapar' && m.o !== 'borrar') return m;
  const [x1, y1, x2, y2] = m.caixa;
  return { ...m, caixa: [Math.max(0, Math.min(x1, x2) - 0.02), Math.max(0, Math.min(y1, y2) - 0.012), Math.min(1, Math.max(x1, x2) + 0.02), Math.min(1, Math.max(y1, y2) + 0.012)] };
});

export const escondeu = (l: readonly Mudanca[]): boolean => l.some((m) => m.o === 'tapar' || m.o === 'borrar');

/** Só estas precisam que alguém tenha olhado a imagem para acertar o lugar. */
export const temLugar = (l: readonly Mudanca[]): boolean => l.some((m) => 'caixa' in m || m.o === 'texto');

const por = (v: number): string => `${v >= 1 ? '+' : '-'}${Math.round(Math.abs(v - 1) * 100)}%`;
function contar(m: Mudanca): string {
  switch (m.o) {
    case 'cortar': return 'cortar um pedaço';
    case 'proporcao': return m.l === m.a ? 'cortar em quadrado' : `cortar em ${m.l}:${m.a}`;
    case 'borrar': return 'borrar uma parte';
    case 'tapar': return 'cobrir uma parte';
    case 'retangulo': return 'contornar uma parte';
    case 'circulo': return 'circular uma parte';
    case 'marcar': return 'grifar uma parte';
    case 'seta': return 'pôr uma seta';
    case 'linha': return 'pôr uma linha';
    case 'texto': return `escrever "${m.texto}"`;
    case 'girar': return m.graus === 180 ? 'virar de cabeça para baixo' : `girar para a ${m.graus === 90 ? 'direita' : 'esquerda'}`;
    case 'espelhar': return 'espelhar';
    case 'virar': return 'espelhar de cima para baixo';
    case 'largura': case 'altura': return `deixar com ${m.px} pixels de ${m.o}`;
    case 'escala': return `deixar em ${Math.round(m.vezes * 100)}% do tamanho`;
    case 'caber': return `deixar com até ${m.px} pixels`;
    case 'filtro': return { brilho: `brilho ${por(m.quanto)}`, contraste: `contraste ${por(m.quanto)}`, saturacao: `cores ${por(m.quanto)}`, preto_e_branco: 'preto e branco', sepia: 'tom de foto antiga', inverter: 'inverter as cores' }[m.qual];
  }
}
export const contarEdicao = (l: readonly Mudanca[], formato?: Formato): string => [...l.map(contar), ...(formato ? [`salvar em ${formato.toUpperCase()}`] : [])].join(', ');

/** O tipo de verdade, pelo começo do arquivo: quem montou a imagem foi a página. */
export function tipoDaImagem(b: Uint8Array): Formato | null {
  const eh = (...v: number[]) => v.every((x, i) => b[i] === x);
  if (eh(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  if (eh(0xff, 0xd8, 0xff)) return 'jpg';
  return eh(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 ? 'webp' : null;
}

const IMAGEM = '(?:(?:o|a|ess[ea]|est[ea]|ultim[oa]|minha|meu) )*(?:imagem|foto|print|figura|captura(?: de tela)?)(?: (?:que (?:voce|vc) (?:tirou|fez|editou)|aqui|ai))?';

/** Pedidos inteiros sobre a última imagem, que não precisam de ninguém olhando. O resto é com a IA. */
export function interpretarEdicao(texto: string): { acao: 'editar_imagem'; args: { mudancas?: string; formato?: Formato } } | null {
  const n = semGentileza(normalizar(limparPontas(texto))).replace(/^(?:me )?(?:pode|consegue) /, '');
  const muda = (mudancas: string) => ({ acao: 'editar_imagem' as const, args: { mudancas } });
  const m = new RegExp(`^(?:deixa|deixe|deixar|coloca|coloque|poe|bota|passa|passe|transforma|transforme|faz|vira|vire|muda|mude|converte|converta|converter|salva|salve|gira|gire|girar|roda|rode|espelha|espelhe|espelhar|corta|corte|cortar|recorta|recorte|diminui|diminua|reduz|reduza|aumenta|aumente|amplia|amplie|clareia|clareie|escurece|escureca|redimensiona|redimensione)\\b(?: ${IMAGEM})\\b ?(.*)$`).exec(n);
  if (!m) return null;
  const verbo = n.split(' ')[0]!;
  const fim = m[1]!.replace(/^(?:para|pra|pro|em|no|na|com|de) (?:a |o |formato |tamanho )*/, '').trim();
  const inteiro = m[1]!.trim();
  if (/^(?:deixa|deixe|deixar|coloca|coloque|poe|bota|passa|passe|transforma|transforme|faz|muda|mude|converte|converta|converter|salva|salve)$/.test(verbo)) {
    if (/^(?:preto e branco|p&b|pb|tons de cinza)$/.test(fim)) return muda('preto e branco');
    if (/^(?:sepia|tom de foto antiga)$/.test(fim)) return muda('sepia');
    if (/^(?:mais )?clar[oa]$/.test(fim)) return muda('brilho +20');
    if (/^(?:mais )?escur[oa]$/.test(fim)) return muda('escurecer 20');
    if (/^quadrad[oa]$/.test(fim)) return muda('cortar quadrado');
    const f = /^(?:um |uma )?(png|jpe?g|webp)$/.exec(fim)?.[1];
    if (f) return { acao: 'editar_imagem', args: { formato: f === 'jpeg' ? 'jpg' : f as Formato } };
    return null;
  }
  if (/^(?:gira|gire|girar|roda|rode|vira|vire)$/.test(verbo)) {
    if (/^(?:direita|lado direito)?$/.test(fim) || /^90(?: graus)?$/.test(fim)) return muda('girar direita');
    if (/^(?:esquerda|lado esquerdo)$/.test(fim)) return muda('girar esquerda');
    return /^(?:de )?(?:cabeca para baixo|ponta cabeca|180(?: graus)?)$/.test(inteiro.replace(/\bpra\b/, 'para')) ? muda('girar 180') : null;
  }
  if (/^espelh/.test(verbo)) return inteiro ? null : muda('espelhar');
  if (/^(?:re)?cort/.test(verbo)) {
    if (/^(?:um )?quadrad[oa]$|^1:1$/.test(fim)) return muda('cortar quadrado');
    return /^\d{1,2}[:x]\d{1,2}$/.test(fim) ? muda(`cortar ${fim}`) : null;
  }
  if (/^clare/.test(verbo)) return /^(?:um pouco|mais)?$/.test(inteiro) ? muda('brilho +20') : null;
  if (/^escure/.test(verbo)) return /^(?:um pouco|mais)?$/.test(inteiro) ? muda('escurecer 20') : null;
  const p = /(\d{1,3}) ?(?:%|por cento)$/.exec(inteiro);
  if (/^(?:pela )?metade$/.test(fim)) return muda('escala metade');
  if (/^(?:o )?dobro$/.test(fim)) return muda('escala dobro');
  const px = /^(\d{2,5}) ?(?:px|pixels?)?(?: de largura)?$/.exec(fim);
  if (px && !p) return muda(`largura ${px[1]}`);
  // "Diminui 30%" tira 30; "diminui para 30%" fica com 30.
  if (p) {
    const v = Number(p[1]);
    const final = /\b(?:para|pra|em)\b/.test(inteiro) ? v : /^(?:dimin|redu)/.test(verbo) ? 100 - v : /^(?:aumen|ampli)/.test(verbo) ? 100 + v : v;
    return final >= 1 ? muda(`escala ${final}%`) : null;
  }
  return null;
}

/** A pessoa pediu para mexer em uma imagem: como a edição sempre vira um arquivo novo, não precisa de cartão. */
export const pediuEdicao = (pedido: string): boolean => /\b(?:edit\w*|cort\w+|recort\w+|gir[aeo]\w*|rod[ae]|vir[ae]\w*|espelh\w+|borr\w+|desfoc\w+|tap[ae]\w*|cobr\w+|escond\w+|censur\w+|pinta\w*|desenh\w+|seta|flecha|circul\w+|contorn\w+|destac\w+|grif\w+|marc[ae]\w*|escrev\w+|texto|preto e branco|clare\w+|escure\w+|brilho|contraste|redimension\w+|diminu\w+|reduz\w*|aument\w+|convert\w+|transform\w+|png|jpe?g|webp|tarja|sepia|inverte\w*)\b/.test(normalizar(pedido));
