/**
 * Diagramas escritos em Mermaid: a IA escreve o texto, e o app desenha. Nada sai do aparelho.
 * O desenho é sempre tratado como imagem: um link, uma foto ou um estilo que venha dentro do texto não abre e não busca nada.
 */
export interface CoresDoDiagrama { cor: string; fundo: string; chapa: string; texto: string; suave: string }
export interface DesenhoPronto { svg: string; largura: number; altura: number }

/** Para o que vai para o papel, como um PDF. */
export const NO_PAPEL: CoresDoDiagrama = { cor: '#1f5fbf', fundo: '#ffffff', chapa: '#f3f6fb', texto: '#191919', suave: '#5b6472' };
export const MAX_DIAGRAMA = 20_000;

const TIPOS = 'flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|quadrantChart|mindmap|timeline|gitGraph|xychart(?:-beta)?|sankey(?:-beta)?|block(?:-beta)?|kanban|architecture(?:-beta)?|packet(?:-beta)?|radar(?:-beta)?|requirementDiagram|C4Context';
/** Sem o nome na cerca só vale o começo que ninguém escreveria em outro código. */
const SEM_NOME = /^\s*(?:(?:flowchart|graph)[ \t]+(?:TB|TD|BT|RL|LR)\b|(?:sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|mindmap|gitGraph|quadrantChart)[ \t]*(?:\n|$))/;
const DITO = /^[{.\s]*mermaid\b/i;
const TIPO_NA_CERCA = new RegExp(`^\\s*(${TIPOS})\\s*$`);

/** O texto do diagrama que um bloco de código tem, ou vazio quando é outro código. `dito` é o que vem depois das crases. */
export function diagramaDaCerca(dito: string, codigo: string): string {
  if (DITO.test(dito)) return codigo;
  // Modelos menores põem o tipo no lugar do nome: ```mindmap
  const tipo = TIPO_NA_CERCA.exec(dito)?.[1];
  if (tipo) return codigo.trimStart().startsWith(tipo) ? codigo : `${tipo}\n${codigo}`;
  return !dito.trim() && SEM_NOME.test(codigo) ? codigo : '';
}

type Rgb = [number, number, number];
const ler = (c: string): Rgb | null => {
  const h = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(c.trim())?.[1];
  if (!h) return null;
  const t = h.length === 3 ? [...h].map((x) => x + x).join('') : h;
  return [0, 2, 4].map((i) => parseInt(t.slice(i, i + 2), 16)) as Rgb;
};
const juntar = (a: string, b: string, quanto: number): string => {
  const [x, y] = [ler(a), ler(b)];
  return x && y ? `#${x.map((v, i) => Math.round(v * quanto + y[i]! * (1 - quanto)).toString(16).padStart(2, '0')).join('')}` : a;
};
export const ehEscuro = (c: string): boolean => { const r = ler(c); return !r || 0.299 * r[0] + 0.587 * r[1] + 0.114 * r[2] < 128; };

/** Oito cores que dá para separar também sem enxergar todas elas, nesta ordem. */
const SEPARADAS = {
  claro: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  escuro: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
};

const LETRA = 'Arial, "Liberation Sans", Helvetica, sans-serif';
function configurar(c: CoresDoDiagrama): Record<string, unknown> {
  const cores = SEPARADAS[ehEscuro(c.fundo) ? 'escuro' : 'claro'];
  const ramos: Record<string, string> = {};
  for (let i = 0; i < 12; i++) {
    const cor = cores[i % cores.length]!;
    // A letra fica sempre na cor do texto: por isso o fundo leva só um pouco da cor.
    Object.assign(ramos, { [`cScale${i}`]: juntar(cor, c.chapa, 0.28), [`cScaleLabel${i}`]: c.texto, [`cScalePeer${i}`]: cor, [`cScaleInv${i}`]: cor, [`pie${i + 1}`]: juntar(cor, c.fundo, 0.55), ...(i < 8 ? { [`git${i}`]: cor, [`gitBranchLabel${i}`]: ehEscuro(cor) ? '#ffffff' : '#0b0b0b' } : {}) });
  }
  return {
    theme: 'base', securityLevel: 'strict', fontFamily: LETRA, maxTextSize: MAX_DIAGRAMA, maxEdges: 400, gantt: { useWidth: 820 },
    themeVariables: {
      darkMode: ehEscuro(c.fundo), fontFamily: LETRA, background: c.fundo, primaryColor: c.chapa, primaryTextColor: c.texto, primaryBorderColor: c.cor, lineColor: c.suave, textColor: c.texto, titleColor: c.texto,
      secondaryColor: juntar(c.cor, c.chapa, 0.16), secondaryTextColor: c.texto, secondaryBorderColor: c.suave, tertiaryColor: c.fundo, tertiaryTextColor: c.texto, tertiaryBorderColor: c.suave,
      noteBkgColor: juntar(c.cor, c.chapa, 0.16), noteTextColor: c.texto, noteBorderColor: c.suave, edgeLabelBackground: c.fundo, pieSectionTextColor: c.texto, pieTitleTextColor: c.texto, pieLegendTextColor: c.texto, pieStrokeColor: c.fundo, pieOuterStrokeColor: c.fundo, pieOpacity: '1',
      ...ramos,
    },
  };
}

/** O que os modelos mais erram: parêntese, chave ou colchete solto dentro de um texto sem aspas. */
const COM_ASPAS = (t: string): string => `"${t.trim().replaceAll('"', '#quot;')}"`;
export function arrumarDiagrama(codigo: string): string {
  if (!/^\s*(?:flowchart|graph)\b/m.test(codigo)) return codigo;
  return codigo.split('\n').map((l) => (/^\s*(?:%%|style|classDef|class|linkStyle|click|subgraph)\b/.test(l) ? l : l
    .replace(/\[(?![[("/\\])([^\]"]*[(){}<>][^\]"]*)\](?!\])/g, (_, t: string) => `[${COM_ASPAS(t)}]`)
    .replace(/(?<![{(])\{(?![{"])([^{}"]*[()[\]<>][^{}"]*)\}(?!\})/g, (_, t: string) => `{${COM_ASPAS(t)}}`)
    .replace(/\|(?!")([^|"]*[(){}[\]<>][^|"]*)\|/g, (_, t: string) => `|${COM_ASPAS(t)}|`))).join('\n');
}

/** `["{Deu certo?}"]` desenha as chaves. Quem escreveu assim queria o losango da pergunta, ou só o texto. */
export function semChaveSobrando(codigo: string): string {
  if (!/^\s*(?:flowchart|graph)\b/m.test(codigo)) return codigo;
  const dentro = '"?\\s*\\{\\s*"?([^{}"\\[\\]|]+?)"?\\s*\\}\\s*"?';
  return codigo
    .replace(new RegExp(`(?<![\\[(])\\[\\s*${dentro}\\s*\\](?!\\])`, 'g'), (_, t: string) => (t.trim().endsWith('?') ? `{"${t.trim()}"}` : `["${t.trim()}"]`))
    .replace(new RegExp(`(?<![{(])\\{\\s*"\\s*\\{\\s*([^{}"]+?)\\s*\\}\\s*"\\s*\\}(?!\\})`, 'g'), (_, t: string) => `{"${t}"}`)
    .replace(new RegExp(`\\|\\s*${dentro}\\s*\\|`, 'g'), (_, t: string) => `|"${t.trim()}"|`);
}

const carregar = async () => (await import('mermaid')).default;
type Mermaid = Awaited<ReturnType<typeof carregar>>;

async function comConserto<T>(cru: string, fazer: (texto: string) => Promise<T>): Promise<T> {
  const codigo = semChaveSobrando(cru);
  if (codigo.length > MAX_DIAGRAMA) throw new Error('O diagrama ficou grande demais.');
  try { return await fazer(codigo); } catch (e) {
    const outro = arrumarDiagrama(codigo);
    if (outro === codigo) throw e;
    try { return await fazer(outro); } catch { throw e; }
  }
}

let vez = 0;
export async function desenharDiagrama(codigo: string, cores: CoresDoDiagrama): Promise<DesenhoPronto> {
  const m = await carregar();
  const config = configurar(cores);
  const r = await comConserto(codigo, (t) => m.render(`diagrama-${++vez}`, t, { config, placeholders: true }));
  const [largura, altura] = [Math.ceil(r.width), Math.ceil(r.height)];
  // Com a largura em porcentagem, uma imagem não sabe o próprio tamanho.
  return { svg: r.svg.replace(/^(<svg\b[^>]*?) width="[^"]*"/, `$1 width="${largura}" height="${altura}"`), largura, altura };
}

/** O que está escrito no desenho, para quem ouve a tela em vez de ver. */
export const palavrasDoDiagrama = (svg: string): string => [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((m) => m[1]!.replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ').slice(0, 400);

const EM_TEXTO = (colunas: number) => ({ format: 'ascii' as const, config: { maxTextSize: MAX_DIAGRAMA, maxEdges: 400 }, ascii: { charset: 'unicode' as const, padding: 'compact' as const, maxWidth: Math.max(40, colunas) } });
/** O mesmo diagrama feito de letras, para o terminal e para o que não mostra desenho. */
export async function diagramaEmTexto(codigo: string, colunas: number): Promise<string> {
  const m = await carregar();
  return (await comConserto(codigo, (t) => m.render(`diagrama-${++vez}`, t, EM_TEXTO(colunas)))).text;
}

/** Para quem não pode esperar: depois de pronto, desenha na hora. Nulo quando o texto tem erro ou o tipo não vira letras. */
export async function desenhistaDeTexto(): Promise<(codigo: string, colunas: number) => string | null> {
  const m: Mermaid = await carregar();
  await m.preload({ types: m.getRegisteredDiagramsMetadata().map((d) => d.id).filter((id) => m.supportsFormat(id, 'ascii')), formats: ['ascii'] });
  return (cru, colunas) => {
    const codigo = semChaveSobrando(cru);
    for (const t of new Set([codigo, arrumarDiagrama(codigo)])) {
      if (t.length > MAX_DIAGRAMA) return null;
      try { return m.renderSync(t, EM_TEXTO(colunas)).text; } catch { /* tenta o texto arrumado */ }
    }
    return null;
  };
}
