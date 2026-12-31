import type { Trecho } from '../marcas';

const TROCAS: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** Tira o que o XML não aceita: um único caractere de controle já faz o Word dizer que o arquivo está corrompido. */
// eslint-disable-next-line no-control-regex
export const escapar = (t: string): string => t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/[&<>"]/g, (c) => TROCAS[c]!);
export const abrirEntidades = (t: string): string => t.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(lt|gt|quot|apos|amp));/gi, (tudo, d: string, h: string, n: string) => {
  if (n) return ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[n.toLowerCase()]!;
  const c = d ? Number(d) : parseInt(h, 16);
  return c <= 0x10ffff ? String.fromCodePoint(c) : tudo;
});
/** Passa pelo XML uma vez só, do começo ao fim: um arquivo quebrado de propósito não prende o programa. */
export function andarNoXml(xml: string, com: { abre?: (nome: string, atributos: string, vazia: boolean, de: number, ate: number) => void; fecha?: (nome: string, de: number, ate: number) => void; texto?: (t: string, de: number) => void }): void {
  let i = 0;
  for (let a = xml.indexOf('<'); a >= 0; a = xml.indexOf('<', i)) {
    if (a > i) com.texto?.(xml.slice(i, a), i);
    if (xml.startsWith('<!--', a)) { const f = xml.indexOf('-->', a); if (f < 0) return; i = f + 3; continue; }
    const b = xml.indexOf('>', a);
    if (b < 0) return;
    i = b + 1;
    const c = xml[a + 1];
    if (c === '?' || c === '!') continue;
    if (c === '/') { com.fecha?.(xml.slice(a + 2, b).trimEnd(), a, i); continue; }
    const vazia = xml[b - 1] === '/';
    const dentro = xml.slice(a + 1, vazia ? b - 1 : b);
    const corte = dentro.search(/\s/);
    com.abre?.(corte < 0 ? dentro : dentro.slice(0, corte), corte < 0 ? '' : dentro.slice(corte), vazia, a, i);
    if (vazia) com.fecha?.(corte < 0 ? dentro : dentro.slice(0, corte), i, i);
  }
}
export interface Troca { de: number; ate: number; por: string }
/** Troca pedaços do texto sem mexer no resto: o que o Word e o Excel escreveram e eu não conheço continua lá. */
export function aplicarTrocas(xml: string, trocas: Troca[]): string {
  let saida = ''; let i = 0;
  for (const t of [...trocas].sort((a, b) => a.de - b.de || a.ate - b.ate)) { saida += xml.slice(i, t.de) + t.por; i = t.ate; }
  return saida + xml.slice(i);
}
const PROCURAS = new Map<string, RegExp>();
export function atributo(atributos: string, nome: string): string | null {
  let r = PROCURAS.get(nome);
  if (!r) PROCURAS.set(nome, r = new RegExp(`\\s${nome}=(?:"([^"]*)"|'([^']*)')`));
  const m = r.exec(atributos);
  return m ? abrirEntidades(m[1] ?? m[2]!) : null;
}
/** Os atributos de cada elemento com esse nome. */
export function todosOs(xml: string, nome: string): string[] { const l: string[] = []; andarNoXml(xml, { abre: (n, a) => { if (n === nome) l.push(a); } }); return l; }

export const CABECA = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** O texto sem as marcas: para planilha, nome de aba e conta de largura. */
export const semMarcas = (ts: Trecho[]): string => ts.map((t) => ('texto' in t ? t.texto : semMarcas(t.dentro))).join('');

export interface Corrido { texto: string; forte?: true; inclinado?: true; riscado?: true; codigo?: true; endereco?: string }
/** Os trechos dentro de trechos viram uma fila só: é assim que os três formatos guardam o texto. */
export function corridos(ts: Trecho[], com: Omit<Corrido, 'texto'> = {}): Corrido[] {
  return ts.flatMap((t): Corrido[] => {
    if ('texto' in t) return [{ ...com, ...(t.tipo === 'codigo' ? { codigo: true } : {}), texto: t.texto }];
    return corridos(t.dentro, t.tipo === 'link' ? { ...com, endereco: t.endereco } : { ...com, [t.tipo]: true });
  });
}

/** O que vai para um arquivo aponta para fora dele: os tipos e as ligações são iguais nos três formatos. */
export const TIPOS = (partes: Array<[string, string]>): string => `${CABECA}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${partes.map(([n, t]) => `<Override PartName="/${n}" ContentType="application/vnd.openxmlformats-${t}+xml"/>`).join('')}</Types>`;
export const LIGACOES = (partes: Array<{ tipo: string; alvo: string; fora?: boolean }>): string => `${CABECA}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${partes.map((p, i) => `<Relationship Id="rId${i + 1}" Type="${p.tipo.startsWith('http') ? p.tipo : `http://schemas.openxmlformats.org/officeDocument/2006/relationships/${p.tipo}`}" Target="${escapar(p.alvo)}"${p.fora ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
export const FICHA = (titulo: string, quando: Date): string => `${CABECA}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escapar(titulo)}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${quando.toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`;
export const RAIZ = (principal: string): string => LIGACOES([{ tipo: 'officeDocument', alvo: principal }, { tipo: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', alvo: 'docProps/core.xml' }]);
/** Igual nos três: assim um Word, um Excel e uma apresentação feitos juntos combinam. */
export const COR = { titulo: '14532D', forte: '15803D', fundo: 'E8F5EC', borda: 'C9D6CE', link: '0B6E99', texto: '1F2937' };
