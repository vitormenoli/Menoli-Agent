import { Script } from 'node:vm';

/** O que já existe em qualquer página, e pode aparecer em um onclick. */
const DE_CASA = new Set('if for while switch return new typeof void alert confirm prompt print close open focus blur scrollTo scrollBy setTimeout setInterval clearTimeout clearInterval requestAnimationFrame fetch parseInt parseFloat Number String Boolean Array Object Date Math JSON isNaN structuredClone localStorage document window this event menoli navigator console history location'.split(' '));
const DE_SCRIPT = /^(?:text\/javascript|application\/javascript|module)?$/i;
const MAX_DEFEITOS = 4;
const linhaDe = (html: string, i: number): number => html.slice(0, i).split('\n').length;
const curto = (t: string): string => t.trim().replace(/\s+/g, ' ').slice(0, 80);

/**
 * Uma página que a IA escreveu, olhada sem rodar: o JavaScript abre, e os botões chamam o que existe. Modelo pequeno põe o HTML dentro do
 * <script> e diz que ficou pronto. Só conta o que com certeza não funciona.
 */
export function defeitosDaPagina(html: string): string[] {
  const r: string[] = [], semComentario = html.replace(/<!--[\s\S]*?-->/g, (t) => t.replace(/[^\n]/g, ' '));
  const scripts = [...semComentario.matchAll(/<script\b([^>]*)>([\s\S]*?)(<\/script\s*>|$)/gi)].map((m) => ({ marca: m[1]!, codigo: m[2]!, fechou: m[3] !== '', onde: m.index + m[0].indexOf('>') + 1 }));
  let junto = '', quebrado = false;
  for (const s of scripts) {
    const tipo = /\btype\s*=\s*["']?([^"'\s>]*)/i.exec(s.marca)?.[1] ?? '';
    if (/\bsrc\s*=/i.test(s.marca) || !DE_SCRIPT.test(tipo)) continue;
    junto += `\n${s.codigo}`;
    if (!s.fechou) { r.push(`O <script> da linha ${linhaDe(html, s.onde)} não foi fechado com </script>.`); quebrado = true; continue; }
    const modulo = /^module$/i.test(tipo);
    // Só monta, não roda. Um módulo com import não dá para montar assim.
    if (modulo && /^\s*(?:import|export)\b/m.test(s.codigo)) continue;
    try { new Script(modulo ? `(async () => {${s.codigo}\n})` : s.codigo, { filename: 'pagina.js' }); } catch (e) {
      quebrado = true;
      const n = Number(/pagina\.js:(\d+)/.exec(e instanceof Error ? e.stack ?? '' : '')?.[1]) || 1, linha = linhaDe(html, s.onde) + n - 1, texto = curto(html.split('\n')[linha - 1] ?? '');
      r.push(/^<\/script/i.test(texto) ? `O JavaScript não abre: até a linha ${linha}, falta fechar uma chave, um parêntese ou umas aspas.` : /^<\/?[a-z][\w-]*[\s/>]/i.test(texto) ? `Há HTML dentro do <script>, na linha ${linha}: ${texto}. O HTML vai no <body>, fora do <script>.` : `O JavaScript não abre, por um erro na linha ${linha}: ${e instanceof Error ? e.message : 'erro'}. Ela é: ${texto}`);
    }
  }
  // Com o código quebrado, o resto seria só consequência.
  if (quebrado) return r.slice(0, MAX_DEFEITOS);
  const corpo = semComentario.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ''), deFora = scripts.some((s) => /\bsrc\s*=/i.test(s.marca)), existe = (nome: string): boolean => new RegExp(`(?:function\\*?\\s+|\\b(?:const|let|var|class)\\s[^;]*?\\b|window\\.|globalThis\\.)${nome.replace(/\$/g, '\\$')}\\b|(?:^|[;{}\\s])${nome.replace(/\$/g, '\\$')}\\s*=[^=]`, 'm').test(junto);
  if (!deFora) {
    for (const m of corpo.matchAll(/<([a-z][\w-]*)\b[^>]*?\bon[a-z]+\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      const falta = [...(m[2] ?? m[3] ?? '').matchAll(/(?<![.\w$'"])([A-Za-z_$][\w$]*)\s*\(/g)].map((x) => x[1]!).find((x) => !DE_CASA.has(x) && !existe(x));
      if (falta) r.push(`Um <${m[1]!.toLowerCase()}> chama ${falta}(), que não existe no JavaScript.`);
    }
    const temId = (id: string): boolean => new RegExp(`\\bid\\s*[=:]\\s*\\\\?["'\`]?${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])|["'\`]id["'\`]\\s*,\\s*["'\`]${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'\`]`).test(semComentario);
    // Quem pergunta antes se o elemento está lá sabe que ele pode faltar.
    const pergunta = (nome?: string): boolean => nome !== undefined && new RegExp(`\\b${nome.replace(/\$/g, '\\$')}\\s*(?:\\?\\.|&&)|\\bif\\s*\\(\\s*!?\\s*${nome.replace(/\$/g, '\\$')}\\b`).test(junto);
    for (const m of junto.matchAll(/(?:\b(?:const|let|var)\s+([\w$]+)\s*=\s*)?document\.getElementById\(\s*["'`]([\w-]+)["'`]\s*\)(?!\s*(?:\?\.|\)|&&|\|\|))/g)) if (!temId(m[2]!) && !pergunta(m[1])) r.push(`O JavaScript procura o elemento "${m[2]}", que não existe na página.`);
  }
  return [...new Set(r)].slice(0, MAX_DEFEITOS);
}
