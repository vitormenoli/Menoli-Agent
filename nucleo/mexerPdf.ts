import { tamanhoDito } from './conversao';
import type { Imagem } from './provedores/tipos';
import { limparPontas, normalizar, semGentileza } from './texto';

/** `montar`: a lista final das páginas, já giradas. `ver`: abre as páginas em miniatura para a pessoa mexer. `texto`: o que está escrito vai para um Word, um Excel ou um texto. */
export const FAZERES_DO_PDF = ['juntar', 'separar', 'tirar', 'girar', 'ordenar', 'diminuir', 'numerar', 'montar', 'ver', 'texto'] as const;
export type FazerNoPdf = (typeof FAZERES_DO_PDF)[number];
export const MAX_ARQUIVOS = 200;
export const MAX_PAGINAS = 5000;
/** "Cada página em um arquivo", de um livro inteiro, encheria a pasta. */
export const MAX_PARTES = 300;
/** O que dá para pôr em um PDF além de outro PDF. */
export const FOTOS = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif'];

/** As páginas de um PDF que é só foto, prontas para a IA olhar. `cegas`: as que não abriram. */
export interface PaginasVistas { total: number; imagens: Imagem[]; vistas: number[]; cegas: number[] }

export class ErroDePdf extends Error { override name = 'ErroDePdf'; }
const QUANTAS: Readonly<Record<string, number>> = { duas: 2, dois: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };

/** As páginas pedidas, contando do zero e na ordem em que foram ditas. `partes`: uma lista para cada arquivo novo. */
export function lerPaginas(dito: string, total: number): number[] {
  const n = normalizar(dito).replace(/(\d) ?(?:a|ate|ao) ?(?:a |o )?(?=\d)/g, '$1-').replace(/\b(?:as|os|a|o|so|somente|apenas|pagina|paginas|pag|pags|folha|folhas|p)\b\.?/g, ' ').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
  if (!n || /^(?:tod[ao]s?|tudo|inteir[ao]|document\w*|arquivo|pdf)$/.test(n)) return Array.from({ length: total }, (_, i) => i);
  if (/^(?:invert\w*|ao contrario|de tras (?:para|pra) (?:a )?frente|ordem inversa|na ordem inversa)$/.test(n)) return Array.from({ length: total }, (_, i) => total - 1 - i);
  const ORDEM: Record<string, number> = { primeira: 1, segunda: 2, terceira: 3, quarta: 4, quinta: 5, sexta: 6, setima: 7, oitava: 8, nona: 9, decima: 10, capa: 1, ultima: total, penultima: total - 1, final: total, fim: total, comeco: 1, inicio: 1 };
  const uma = (t: string): number => {
    const x = t.trim(), v = /^\d{1,5}$/.test(x) ? Number(x) : ORDEM[x];
    if (v === undefined) throw new ErroDePdf(`Não entendi as páginas "${dito.trim().slice(0, 60)}". Diga como "1-3, 7" ou "a última".`);
    if (v < 1 || v > total) throw new ErroDePdf(`Esse PDF tem ${total} ${total === 1 ? 'página' : 'páginas'}, e a ${x} não existe.`);
    return v;
  };
  const faixa = (de: number, ate: number): number[] => Array.from({ length: Math.abs(ate - de) + 1 }, (_, i) => (ate >= de ? de + i : de - i));
  const r: number[] = [];
  for (const pedaco of n.split(/\s*(?:[,;]|\be\b(?! meia))\s*/).filter(Boolean)) {
    const pontas = /^(primeiras|ultimas|primeiros|ultimos) (\d{1,4}|[a-z]+)$|^(\d{1,4}|[a-z]+) (primeiras|ultimas|primeiros|ultimos)$/.exec(pedaco);
    const aPartir = /^(?:d[ae] )?(\S+)(?: em diante| ?-| ate (?:fim|final|ultima))$|^a partir d[ae] (\S+)$|^(?:depois d[ae]) (\S+)$/.exec(pedaco), ate = /^(?:ate|-) ?(\S+)$/.exec(pedaco), entre = /^(?:de |da )?(\S+?) ?(?:-| a | ate | ao )(?: ?)(\S+)$/.exec(pedaco);
    if (/^pares$/.test(pedaco)) r.push(...faixa(1, total).filter((x) => x % 2 === 0));
    else if (/^impares$/.test(pedaco)) r.push(...faixa(1, total).filter((x) => x % 2 === 1));
    else if (pontas) {
      const q = pontas[2] ?? pontas[3]!, v = Math.min(total, /^\d+$/.test(q) ? Number(q) : QUANTAS[q] ?? 0);
      if (!v) throw new ErroDePdf('Não entendi quantas páginas. Diga o número.');
      r.push(...((pontas[1] ?? pontas[4])!.startsWith('pri') ? faixa(1, v) : faixa(total - v + 1, total)));
    } else if (aPartir) { const de = uma((aPartir[1] ?? aPartir[2] ?? aPartir[3])!) + (aPartir[3] ? 1 : 0); if (de > total) throw new ErroDePdf(`Não tem nada depois da página ${total}.`); r.push(...faixa(de, total)); }
    else if (ate) r.push(...faixa(1, uma(ate[1]!)));
    else if (entre) { const [de, para] = [uma(entre[1]!), entre[2] !== undefined && /^\d+$/.test(entre[2]) && Number(entre[2]) > total && Number(entre[2]) - total <= 1 ? total : uma(entre[2]!)]; r.push(...faixa(de, para)); }
    else r.push(uma(pedaco));
    if (r.length > MAX_PAGINAS) throw new ErroDePdf('São páginas demais de uma vez.');
  }
  return r.map((x) => x - 1);
}

/** As páginas que a pessoa citou no pedido, contando do zero: "o gráfico da página 6", "a última página". */
export function paginasCitadas(pedido: string, total: number): number[] {
  const r = new Set<number>();
  for (const m of normalizar(pedido).matchAll(/\b(primeira|segunda|terceira|quarta|quinta|penultima|ultima) pagina\b|\b(?:paginas?|pags?\.?|pg\.?) ?(?:n\w?\.? ?|numero )?(\d{1,4}(?: ?(?:,|\be\b|\ba\b|\bate\b) ?\d{1,4}\b)*)/g)) {
    try { for (const p of lerPaginas((m[1] ?? m[2])!, total)) if (r.size < MAX_PAGINAS) r.add(p); } catch { /* uma página que não existe */ }
  }
  return [...r].sort((a, b) => a - b);
}
/** O que o texto de uma página não conta. */
export const pedeParaOlhar = (pedido: string): boolean => /\b(?:graficos?|figuras?|fotos?|imagem|imagens|ilustra\w+|desenh\w+|diagramas?|esquemas?|mapas?|carimb\w+|assina\w+|rubric\w+|plantas?|logotipos?|logos?|cor|cores|aparencia|layout|visual\w*|mostra\w*|aparece\w*|olh[ae]r?|vej[ao]|v[eê])\b/.test(normalizar(pedido));

/** "o que tem na página 9?" pede uma resposta, e não outro arquivo. Na dúvida, é falso. */
export const soPergunta = (pedido: string): boolean => {
  const n = normalizar(pedido).trim();
  return /^(?:menoli,? )?(?:e )?(?:o que|o q|oq|qual|quais|quant[oa]s?|quem|quando|onde|por ?que|como (?:esta|e|foi|ficou)|resum\w+|explic\w+|me (?:diz|diga|fala|fale|conta|conte|explica|explique) |leia|le |what|how (?:much|many)|who|when|where|summar\w+|explain)\b/.test(n)
    && !/\b(?:pass[ae]r?|convert\w*|transform\w*|vira\w*|word|excel|planilhas?|docx?|xlsx?|csv|markdown|md|txt|arquivos? (?:novo|de texto)|salv\w+|export\w*|cri[ae]r?|ger[ae]r?|faz|faca|fazer|copi\w+|save|create|make|write)\b/.test(n);
};

/** Uma página do arquivo novo. `pagina` conta do zero, `giro` é para a direita, além do que ela já tinha. */
export interface PaginaMontada { pagina: number; giro: 0 | 90 | 180 | 270 }
/** "3, 1-2, 5@90": a ordem final, com o giro de cada uma. */
export function lerMontagem(dito: string, total: number): PaginaMontada[] {
  const r: PaginaMontada[] = [];
  for (const t of dito.split(',').map((x) => x.replace(/\s/g, '')).filter(Boolean)) {
    const m = /^(\d{1,5})(?:-(\d{1,5}))?(?:@(90|180|270))?$/.exec(t);
    if (!m) throw new ErroDePdf(`Não entendi "${t.slice(0, 30)}". Diga a lista final, como "3, 1-2, 5@90".`);
    const [de, ate] = [Number(m[1]), Number(m[2] ?? m[1])];
    for (const x of [de, ate]) if (x < 1 || x > total) throw new ErroDePdf(`Esse PDF tem ${total} ${total === 1 ? 'página' : 'páginas'}, e a ${x} não existe.`);
    for (let p = de; ; p += ate >= de ? 1 : -1) { r.push({ pagina: p - 1, giro: Number(m[3] ?? 0) as PaginaMontada['giro'] }); if (p === ate) break; }
    if (r.length > MAX_PAGINAS) throw new ErroDePdf('São páginas demais de uma vez.');
  }
  return r;
}
export function escreverMontagem(l: readonly PaginaMontada[]): string {
  const p: string[] = [];
  for (let i = 0; i < l.length; i++) {
    let j = i;
    const passo = l[i + 1]?.pagina === l[i]!.pagina - 1 ? -1 : 1;
    while (l[j + 1]?.pagina === l[j]!.pagina + passo && l[j + 1]!.giro === l[i]!.giro) j++;
    p.push(`${l[i]!.pagina + 1}${j > i ? `-${l[j]!.pagina + 1}` : ''}${l[i]!.giro ? `@${l[i]!.giro}` : ''}`);
    i = j;
  }
  return p.join(', ');
}
/** O que a montagem fez, para o nome do arquivo e a resposta dizerem isso. */
export function comoFicou(l: readonly PaginaMontada[], total: number): { fazer: 'separar' | 'tirar' | 'girar' | 'montar'; paginas: number[] } | null {
  const paginas = l.map((x) => x.pagina), giradas = l.filter((x) => x.giro).map((x) => x.pagina), emOrdem = paginas.every((p, i) => !i || p > paginas[i - 1]!);
  if (!emOrdem || (giradas.length && l.length < total)) return { fazer: 'montar', paginas };
  if (giradas.length) return { fazer: 'girar', paginas: giradas };
  if (l.length === total) return null;
  const fora = Array.from({ length: total }, (_, i) => i).filter((i) => !paginas.includes(i));
  return l.length * 2 <= total ? { fazer: 'separar', paginas } : { fazer: 'tirar', paginas: fora };
}

/** "Cada página em um arquivo" ou "de 5 em 5". Nulo quando é um pedaço só. */
export function lerPartes(dito: string): number | null {
  const n = normalizar(dito).trim();
  if (/^(?:cada(?: uma)?|cada pagina|uma por uma|uma a uma|separad[ao]s|todas separadas|uma (?:em|por) cada arquivo|cada pagina em um arquivo|1 em 1|de 1 em 1)$/.test(n)) return 1;
  const m = /^(?:a )?cada (\d{1,4})(?: paginas?)?$|^(?:de )?(\d{1,4}) em (\d{1,4})(?: paginas?)?$/.exec(n);
  return m ? Math.max(1, Number(m[1] ?? m[2])) : null;
}

export type FormatoDoTexto = '.docx' | '.xlsx' | '.txt' | '.md';
/** Para onde vai o texto de um PDF. Nulo: não é um desses. */
export function lerFormato(dito: string): FormatoDoTexto | null {
  const n = normalizar(dito).replace(/^(?:(?:um |uma )?(?:arquivo|documento|planilha|texto) (?:d[oe] |em |no )?|um |uma |o |a |\.)/, '').trim();
  if (!n || /^(?:word|docx?|documento|(?:google )?docs?|editavel|texto editavel)$/.test(n)) return '.docx';
  if (/^(?:excel|xlsx?|planilhas?|sheets|tabelas?)$/.test(n)) return '.xlsx';
  if (/^(?:txt|texto(?: puro| simples)?|bloco de notas)$/.test(n)) return '.txt';
  return /^(?:markdown|md)$/.test(n) ? '.md' : null;
}

/** 90 é para a direita. */
export function lerGraus(dito: string): 90 | 180 | 270 {
  const n = normalizar(dito).trim(), g = ((Number(/-?\d+/.exec(n)?.[0] ?? 0) % 360) + 360) % 360, esquerda = /esquerda|anti/.test(n);
  if (!n || (/direita|horario/.test(n) && !esquerda && !g)) return 90;
  if (/ponta|cabeca|180|contrario/.test(n)) return 180;
  if (esquerda) return g === 270 ? 270 : g === 0 || g === 90 ? 270 : 180;
  if (g === 90 || g === 180 || g === 270) return g;
  throw new ErroDePdf('Dá para girar 90 graus para a direita, 90 para a esquerda ou 180.');
}

/** [0,1,2,6] vira "1 a 3 e 7". */
export function paginasDitas(l: readonly number[]): string {
  const p: string[] = [];
  for (let i = 0; i < l.length; i++) { let j = i; while (l[j + 1] === l[j]! + 1) j++; p.push(j - i > 1 ? `${l[i]! + 1} a ${l[j]! + 1}` : j > i ? `${l[i]! + 1}, ${l[j]! + 1}` : String(l[i]! + 1)); i = j; }
  const partes = p.join(', ').split(', ');
  if (partes.length > 12) return `${partes.slice(0, 10).join(', ')} e outras`;
  return partes.length > 1 ? `${partes.slice(0, -1).join(', ')} e ${partes.at(-1)!}` : partes[0] ?? '';
}
export const asPaginas = (l: readonly number[]): string => `${l.length === 1 ? 'a página' : 'as páginas'} ${paginasDitas(l)}`;

const curto = (t: string): string => (t.length > 60 ? t.slice(0, 59).trimEnd() + '…' : t);
/** O nome do arquivo novo, sem o final: diz o que mudou, para não confundir com o original. */
export function nomeDoPdf(fazer: FazerNoPdf, base: string, paginas: readonly number[], quantos = 1, soFotos = false): string {
  const quais = curto(paginasDitas(paginas).replace(/ a /g, '-'));
  switch (fazer) {
    case 'juntar': return soFotos ? (quantos === 1 ? base : 'Fotos') : `${base} (junto)`;
    case 'separar': return `${base} (${paginas.length === 1 ? 'página' : 'páginas'} ${quais})`;
    case 'tirar': return `${base} (sem ${paginas.length === 1 ? 'a página' : 'as páginas'} ${quais})`;
    case 'girar': return `${base} (girado)`;
    case 'ordenar': return `${base} (outra ordem)`;
    case 'diminuir': return `${base} (menor)`;
    case 'numerar': return `${base} (numerado)`;
    case 'montar': case 'ver': return `${base} (arrumado)`;
    case 'texto': return base;
  }
}

export interface PdfPronto { nome: string; paginas: number; bytes: number }
/** O resultado, em uma ou duas frases. `antes`: o tamanho do original, para o que foi diminuído. */
export function contarPdf(fazer: FazerNoPdf, r: readonly PdfPronto[], extra: { entraram?: number; fotos?: number; antes?: number; paginas?: readonly number[]; alvoMb?: number } = {}): string {
  const [um] = r, conta = (n: number, a: string, b = `${a}s`): string => `${n} ${n === 1 ? a : b}`;
  if (!um) return '';
  if (r.length > 1) return `Separei em ${conta(r.length, 'arquivo')}, de **${um.nome}** a **${r.at(-1)!.nome}**.`;
  const fim = `${conta(um.paginas, 'página')}, ${tamanhoDito(um.bytes)}`;
  switch (fazer) {
    case 'juntar': { const fotos = extra.fotos ?? 0, pdfs = (extra.entraram ?? 0) - fotos; return `**${um.nome}**: ${[...(pdfs ? [conta(pdfs, 'PDF')] : []), ...(fotos ? [conta(fotos, 'imagem', 'imagens')] : [])].join(' e ')} em um arquivo só, com ${fim}.`; }
    case 'separar': return `**${um.nome}**: só ${asPaginas(extra.paginas ?? [])}. ${fim}.`;
    case 'tirar': return `**${um.nome}**: sem ${asPaginas(extra.paginas ?? [])}. Ficou com ${fim}.`;
    case 'girar': return `**${um.nome}**: girei ${extra.paginas && extra.paginas.length < um.paginas ? asPaginas(extra.paginas) : 'todas as páginas'}. ${fim}.`;
    case 'ordenar': return `**${um.nome}**: a ordem agora é ${paginasDitas(extra.paginas ?? [])}. ${fim}.`;
    case 'numerar': return `**${um.nome}**: numerei as páginas, embaixo. ${fim}.`;
    case 'montar': case 'ver': case 'texto': return `**${um.nome}**: as páginas ficaram do jeito que você montou. ${fim}.`;
    case 'diminuir': {
      const antes = extra.antes ?? 0, alvo = extra.alvoMb;
      const quanto = `de ${tamanhoDito(antes)} para ${tamanhoDito(um.bytes)}`;
      return `**${um.nome}**: foi ${quanto}.${alvo && um.bytes > alvo * 1_000_000 ? ` Não chegou a ${alvo < 1 ? `${Math.round(alvo * 1000)} KB` : `${String(alvo).replace('.', ',')} MB`}: foi o menor que consegui sem estragar as imagens.` : ''}`;
    }
  }
}

/** O nome, a pasta ou "último PDF", um por linha. Aceita também "a.pdf e b.pdf" e "a.pdf, b.pdf". */
export function lerArquivos(dito: string): string[] {
  const linhas = dito.split(/\r?\n|;/).map((l) => l.replace(/^\s*(?:[-*•]|\d{1,3}[.)])\s+/, '').replace(/^["“'`]|["”'`]$/g, '').trim()).filter(Boolean);
  const FIM = '(?:pdf|jpe?g|png|webp|gif|bmp|avif|heic)';
  return linhas.flatMap((l) => (new RegExp(`\\.${FIM}["”']?\\s*(?:,|\\be\\b|\\+)`, 'i').test(l) ? l.split(new RegExp(`(?<=\\.${FIM}["”']?)\\s*(?:,\\s*(?:e\\s+)?|\\s+e\\s+|\\+)\\s*`, 'i')) : [l])).map((l) => l.replace(/^["“']|["”']$/g, '').replace(/^(?:[oa]|com [oa]) (?=\S+\.\w{3,4}$)/i, '').trim()).filter(Boolean);
}

/** O que uma linha dos arquivos quer dizer, quando não é um nome. */
export type Dito = { o: 'pasta'; nome: string; so: 'pdf' | 'foto' | null } | { o: 'nome' } | { o: 'pdf' } | { o: 'fotos'; quantas: number } | { o: 'colada'; qual: number | null };
export function lerDito(linha: string): Dito {
  const n = normalizar(linha).replace(/^(?:[oa]s?|ess[ea]s?|minhas?|meus?) /, '').trim();
  const colada = /^(?:(?:foto|imagem|print) )?colad[oa](?: (\d{1,2}))?$/.exec(n);
  if (colada) return { o: 'colada', qual: Number(colada[1] ?? 1) };
  if (/^(?:(?:fotos|imagens|prints) )?colad[oa]s$|^(?:fotos|imagens) (?:que )?(?:eu )?(?:mandei|colei)$/.test(n)) return { o: 'colada', qual: null };
  if (/^(?:ultimo|mais (?:recente|novo)) (?:arquivo )?pdf$|^pdf (?:mais (?:recente|novo)|que (?:eu )?(?:acabei de )?baix(?:ei|ar))$/.test(n)) return { o: 'pdf' };
  const q = /^(?:(\d{1,3}|\w+) )?(?:ultim[ao]s?|mais recentes?) (?:(\d{1,3}|\w+) )?(?:fotos?|imagens|imagem|prints?)$|^(\d{1,3}|\w+) (?:fotos|imagens) mais recentes$/.exec(n), dito = q?.[1] ?? q?.[2] ?? q?.[3];
  const p = /^(?:(pdfs?|fotos|imagens) )?(?:d?[ao] |n[ao] )?(?:minha )?pasta (?:chamada )?["“']?(.+?)["”']?$/.exec(n);
  if (p) return { o: 'pasta', nome: p[2]!, so: !p[1] ? null : p[1].startsWith('pdf') ? 'pdf' : 'foto' };
  const quantas = !q ? 0 : !dito ? (/^ultim[ao] /.test(n) ? 1 : 0) : /^\d+$/.test(dito) ? Number(dito) : QUANTAS[dito] ?? 0;
  return quantas ? { o: 'fotos', quantas: Math.min(quantas, MAX_ARQUIVOS) } : { o: 'nome' };
}

// ---------------------------------------------------------------- O que a pessoa fala

export interface PdfDito { acao: 'mexer_pdf'; args: { fazer: FazerNoPdf; arquivos: string; paginas?: string; /** O lado para girar, ou o tamanho para diminuir. */ como?: string } }
const PDF = '(?:o |do |no |meu |desse |deste )?(?:arquivo |pdf )?(.+?\\.pdf|ultimo pdf)';
const DE_ARQUIVO = ' (?:do|no|desse|deste|de) (?:arquivo |meu |pdf )?(.+?\\.pdf|ultimo pdf)';
const NUMERO = '\\d{1,4}(?:[.,]\\d{1,2})? ?(?:kb|mb|megas?)';
/**
 * "Junta a.pdf e b.pdf", "separa as páginas 1 a 3 do contrato.pdf", "tira a última página do livro.pdf", "gira o scan.pdf", "diminui o contrato.pdf pra 5 MB", "transforma foto.jpg em pdf".
 * O que não ficar claro é com a IA.
 */
export function interpretarPdf(texto: string): PdfDito | null {
  const cru = semGentileza(limparPontas(texto.normalize('NFC')), true), n = normalizar(cru);
  if (cru.length !== n.length || n.length > 400 || !/pdf/.test(n)) return null;
  // O nome do arquivo sai com os acentos e as maiúsculas de quem escreveu.
  const ler = (r: RegExp): string[] | null => { const m = new RegExp(r.source, `${r.flags}d`).exec(n); return m ? m.map((v, i) => { const onde = m.indices?.[i]; return v === undefined || !onde ? '' : cru.slice(...onde).trim(); }) : null; };
  const limpo = (a: string): string => a.replace(/^["“']|["”']$/g, '').trim(), 
    // "Separa o capítulo 2 do livro.pdf" não é um arquivo com esse nome.
    serve = (a: string): boolean => a.length > 0 && a.length < 200 && !/\.pdf\b.*\S.*\.pdf/i.test(a) && !/^(?:as |os |a |o )?(?:paginas?|folhas?|capitulos?|partes?|trechos?|textos?|tabelas?|imagens|imagem|fotos?|figuras?|senha|nome|titulo|anexos?|secao|primeir\w+|ultim[ao]s?|duas|tres)\b.* d[oe]s? /.test(normalizar(a));
  const um = (fazer: FazerNoPdf, arquivo: string, mais: Partial<PdfDito['args']> = {}): PdfDito | null => (serve(limpo(arquivo)) ? { acao: 'mexer_pdf', args: { fazer, arquivos: limpo(arquivo), ...mais } } : null);
  let m = ler(/^(?:junta|junte|juntar|une|una|unir|combina|combine|mescla|mescle|transforma|transforme|(?:faz|faca|cria|crie|monta|monte|gera|gere) (?:um )?pdf com) (?:tod[ao]s )?(?:[oa]s )?((?:pdfs|fotos|imagens) d[ao] (?:minha )?pasta .{1,80}?|(?:\w{1,6} )?ultim[ao]s (?:\w{1,6} )?(?:fotos|imagens|prints)|(?:fotos|imagens) (?:coladas|que eu (?:colei|mandei)))(?: (?:em|num|para|pra)(?: um)?(?: so)?(?: pdf)?(?: so)?)?$/);
  if (m && lerDito(m[1]!).o !== 'nome') return { acao: 'mexer_pdf', args: { fazer: 'juntar', arquivos: m[1]! } };
  m = ler(/^(?:junta|junte|juntar|une|una|unir|combina|combine|combinar|mescla|mescle|mesclar) (?:os (?:arquivos |pdfs )?|o (?:arquivo |pdf )?|a )?(.+\.(?:pdf|jpe?g|png|webp|gif|bmp|avif))(?: (?:em|num|e faz) (?:um|so um)?(?: so)?(?: arquivo)?(?: pdf)?(?: so)?)?$/);
  if (m) { const l = lerArquivos(m[1]!); return l.length > 1 && l.every((a) => /\.(?:pdf|jpe?g|png|webp|gif|bmp|avif)$/i.test(a)) ? { acao: 'mexer_pdf', args: { fazer: 'juntar', arquivos: l.join('\n') } } : null; }
  m = ler(/^(?:transforma|transforme|converte|converta|passa|passe|poe|coloca|bota|junta) (?:as |a |o |os )?(?:fotos? |imagens? |imagem )?(.+\.(?:jpe?g|png|webp|gif|bmp)) (?:em|para|pra|num|dentro de)(?: um)?(?: so)? pdf(?: so)?$/);
  if (m) { const l = lerArquivos(m[1]!); return l.every((a) => /\.\w{3,4}$/.test(a)) ? { acao: 'mexer_pdf', args: { fazer: 'juntar', arquivos: l.join('\n') } } : null; }
  m = ler(new RegExp(`^(?:diminui|diminua|diminuir|comprime|comprima|comprimir|reduz|reduza|reduzir|compacta|compacte|encolhe) (?:o tamanho d[oe] )?${PDF}(?:,? (?:(?:para|pra|ate|com|em|a|menos|de|que|abaixo|no maximo|caber|ficar) )+(${NUMERO}))?$`));
  if (m) return um('diminuir', m[1]!, { como: m[2] || 'menor' });
  m = ler(new RegExp(`^(?:deixa|deixe|deixar) ${PDF} (?:(?:com|menor|ate|menos|de|que|abaixo|no maximo) )+(${NUMERO})$`));
  if (m) return um('diminuir', m[1]!, { como: m[2]! });
  m = ler(new RegExp(`^(?:numera|numere|numerar|poe (?:o )?numero (?:nas|em todas as) paginas|coloca (?:o )?numero (?:nas|em todas as) paginas) (?:as paginas )?${PDF}$`));
  if (m) return um('numerar', m[1]!);
  // "As páginas 1 a 3", "a última": o resto é com a IA.
  const sao = (t: string): boolean => { try { return /\d|ultim|primeir|segund|terceir|quart|quint|par|cap/.test(normalizar(t)) && lerPaginas(t, MAX_PAGINAS - 1).length > 0; } catch { return false; } };
  m = ler(new RegExp(`^(?:separa|separe|separar|extrai|extraia|extrair|pega|salva|quero|copia|guarda) (?:so )?(.{1,80}?)${DE_ARQUIVO}(?: (?:em|num) (?:outro|um) (?:arquivo|pdf)(?: novo)?)?$`));
  if (m && sao(m[1]!)) return um('separar', m[2]!, { paginas: m[1]! });
  m = ler(new RegExp(`^(?:separa|separe|separar|divide|divida|dividir|quebra) (?:cada pagina |todas as paginas |as paginas )?${PDF}(?: (?:em (?:paginas|varios arquivos|arquivos separados)|(?:em )?uma (?:pagina )?por (?:arquivo|uma)|pagina por pagina))?$`));
  if (m) return um('separar', m[1]!, { paginas: 'cada' });
  m = ler(new RegExp(`^(?:tira|tire|tirar|remove|remova|remover|apaga|apague|exclui|deleta) (.{1,80}?)${DE_ARQUIVO}$`));
  if (m && sao(m[1]!)) return um('tirar', m[2]!, { paginas: m[1]! });
  const LADO = '(?: (?:em |para |pra |de )?(?:a |o )?((?:90|180|270) ?(?:graus|°)?(?: (?:para|pra) (?:a )?(?:direita|esquerda))?|direita|esquerda|ponta[- ]cabeca|cabeca (?:para|pra) baixo))?';
  const GIRA = '^(?:gira|gire|girar|roda|rode|vira|vire|rotaciona|desvira) ';
  m = ler(new RegExp(`${GIRA}(.{1,80}?)${DE_ARQUIVO}${LADO}$`));
  if (m && sao(m[1]!)) return um('girar', m[2]!, { paginas: m[1]!, ...(m[3] ? { como: m[3] } : {}) });
  m = ler(new RegExp(`${GIRA}(?:as paginas )?${PDF}${LADO}$`));
  if (m) return um('girar', m[1]!, m[2] ? { como: m[2] } : {});
  // "Passa o contrato.pdf para word", "transforma as páginas 2 e 3 do extrato.pdf em excel", "extrai as tabelas do extrato.pdf".
  const PARA = ' (?:em|para|pra|pro|para o|no|num|como)(?: um| uma)? ((?:arquivo |documento |planilha )?(?:d[oe] |em |no )?(?:word|docx?|documento|google docs|excel|xlsx|planilha|txt|texto(?: puro| simples| editavel)?|bloco de notas|markdown|md))';
  const PASSA = '^(?:passa|passe|passar|transforma|transforme|transformar|converte|converta|converter|exporta|exporte|salva|salve|vira|copia|copie|poe|coloca) ';
  m = ler(new RegExp(`${PASSA}(.{1,80}?)${DE_ARQUIVO}${PARA}$`));
  if (m && lerFormato(m[3]!) && (sao(m[1]!) || /^(?:[oa]s? )?(?:textos?|tabelas?|conteudo|letras|tudo)$/.test(normalizar(m[1]!)))) return um('texto', m[2]!, { como: lerFormato(m[3]!)!.slice(1), ...(sao(m[1]!) ? { paginas: m[1]! } : {}) });
  m = ler(new RegExp(`${PASSA}${PDF}${PARA}$`));
  if (m && lerFormato(m[2]!)) return um('texto', m[1]!, { como: lerFormato(m[2]!)!.slice(1) });
  m = ler(new RegExp(`^(?:extrai|extraia|extrair|tira|tire|pega|pegue|copia|copie|salva|salve) (?:[oa]s? |tod[oa]s? [oa]s? )?(textos?|tabelas?)${DE_ARQUIVO}(?:${PARA})?$`));
  if (m) return um('texto', m[2]!, { como: (m[3] ? lerFormato(m[3])! : /^tab/.test(normalizar(m[1]!)) ? '.xlsx' : '.docx').slice(1) });
  m = ler(new RegExp(`^(?:inverte|inverta|inverter) a ordem (?:das paginas )?${PDF}$`));
  if (m) return um('ordenar', m[1]!, { paginas: 'inverter' });
  m = ler(new RegExp(`^(?:(?:mostra|mostre|abre|abra|ve|ver|quero (?:ver|escolher|arrumar|organizar)|escolhe|escolher|escolha|arruma|arrume|arrumar|organiza|organize|organizar) (?:todas )?(?:as )?paginas)${DE_ARQUIVO.replace('|de)', ')')}(?: (?:em miniatura|(?:para|pra) (?:eu )?(?:escolher|arrumar|mexer|organizar)))?$`));
  return m ? um('ver', m[1]!) : null;
}
