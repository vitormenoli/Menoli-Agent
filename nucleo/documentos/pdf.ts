import { inflar, type Inflar } from './inflar';

/** Um arquivo pequeno pode abrir em gigabytes, de propósito ou não. */
const MAX_ABERTO = 8_000_000;
const MAX_TEXTO = 400_000;
const MAX_PAGINAS = 60;
const MAX_OBJETO = 200_000;
const MAX_OBJETOS = 50_000;
/** A leitura segura o programa enquanto roda, então um PDF estranho não pode passar disto. */
const PRAZO = 800;
/** Uma letra para cada byte. O TextDecoder troca algumas. */
function letrasDe(b: Uint8Array): string {
  let r = '';
  for (let i = 0; i < b.length; i += 32_768) r += String.fromCharCode.apply(null, b.subarray(i, i + 32_768) as unknown as number[]);
  return r;
}

function deHex(b: Uint8Array): Uint8Array {
  const t = letrasDe(b).split('>')[0]!.replace(/[^0-9a-f]/gi, '');
  return Uint8Array.from({ length: Math.ceil(t.length / 2) }, (_, i) => parseInt(t.slice(i * 2, i * 2 + 2).padEnd(2, '0'), 16));
}
/** Cinco letras guardam quatro bytes. "z" são quatro zeros, e "~>" é o fim. */
function deBase85(b: Uint8Array): Uint8Array {
  const saida = new Uint8Array(b.length * 4);
  let n = 0; let v = 0; let k = 0;
  const por = (quantos: number): void => { for (let i = 0; i < quantos; i++) saida[n++] = Math.floor(v / 256 ** (3 - i)) & 255; v = 0; k = 0; };
  for (const c of b) {
    if (c === 126) break;
    if (c === 122 && !k) { n += 4; continue; }
    if (c < 33 || c > 117) continue;
    v = v * 85 + c - 33;
    if (++k === 5) por(4);
  }
  if (k > 1) { const sobra = k - 1; for (; k < 5; k++) v = v * 85 + 84; por(sobra); }
  return saida.subarray(0, n);
}

const MAX_LETRAS = 140_000;

interface Fonte { bytes: number; /** Nulo: o código já é a letra. */ letras: Map<number, string> | null; /** Em milésimos da altura da letra. */ largura(codigo: number): number | undefined }

/** Lê o texto dos PDFs comuns (Word, navegador, bancos). PDF digitalizado é só imagem, e aí não tem texto nenhum. */
export const textoDePdf = (...a: Parameters<typeof paginasDePdf>): string => paginasDePdf(...a).filter(Boolean).join('\n\n');
/** O mesmo texto, uma parte por página. A página que é só imagem vem vazia, no lugar dela. */
export function paginasDePdf(b: Uint8Array, prazoMs = PRAZO, descomprimir: Inflar = inflar, ateAPagina = MAX_PAGINAS): string[] {
  const limite = Date.now() + prazoMs;
  const passou = () => Date.now() > limite;
  const cru = letrasDe(b);
  if (/\/Encrypt\s/.test(cru)) return [];
  let resta = MAX_ABERTO;
  const objetos = new Map<number, { texto: string; de: number }>();
  const abrir = (o: { texto: string; de: number } | undefined): string => {
    if (!o || o.de < 0 || resta <= 0 || passou()) return '';
    const fim = cru.indexOf('endstream', o.de);
    if (fim < 0) return '';
    // Até quatro filtros, um depois do outro. Imagem e o que eu não conheço ficam de fora.
    const filtros = /\/Filter\s{0,20}(?:\/(\w{1,30})|\[([^\]]{0,200})\])/.exec(o.texto);
    if (!filtros && /\/Filter/.test(o.texto)) return '';
    let dados: Uint8Array = b.subarray(o.de, fim);
    for (const f of (filtros?.[1] ?? filtros?.[2] ?? '').split(/[\s/]+/).filter(Boolean).slice(0, 4)) {
      if (f === 'ASCII85Decode' || f === 'A85') dados = deBase85(dados);
      else if (f === 'ASCIIHexDecode' || f === 'AHx') dados = deHex(dados);
      else if (f === 'FlateDecode' || f === 'Fl') {
        const r = descomprimir(dados, resta, true);
        // O que abre até acabar o espaço foi feito para isso.
        if (r.dados.length >= resta || (!r.inteiro && r.dados.length > MAX_ABERTO / 2)) { resta = 0; return ''; }
        dados = r.dados;
      } else return '';
    }
    resta -= dados.length;
    return letrasDe(dados);
  };

  const marca = /(\d{1,9})\s{1,3}\d{1,5}\s{1,3}obj\b/g;
  for (let m = marca.exec(cru); m && objetos.size < MAX_OBJETOS && !passou(); m = marca.exec(cru)) {
    const inicio = m.index + m[0].length;
    const fim = cru.indexOf('endobj', inicio);
    const s = cru.indexOf('stream', inicio);
    const temDados = s >= 0 && (fim < 0 || s < fim);
    const texto = cru.slice(inicio, Math.min(temDados ? s : fim < 0 ? cru.length : fim, inicio + MAX_OBJETO));
    objetos.set(Number(m[1]), { texto, de: temDados ? s + (cru[s + 6] === '\r' ? 8 : 7) : -1 });
    if (temDados) { const depois = cru.indexOf('endstream', s); if (depois < 0) break; marca.lastIndex = depois; }
  }
  // Os PDFs mais novos guardam vários objetos juntos, dentro de um só.
  for (const o of [...objetos.values()]) {
    if (passou()) break;
    if (!/\/Type\s*\/ObjStm\b/.test(o.texto)) continue;
    const primeiro = Number(/\/First\s+(\d+)/.exec(o.texto)?.[1] ?? NaN);
    const dentro = abrir(o);
    const pares = dentro.slice(0, Math.min(primeiro, MAX_OBJETO)).trim().split(/\s+/).map(Number);
    for (let i = 0; i + 1 < pares.length && objetos.size < MAX_OBJETOS; i += 2) {
      const de = primeiro + pares[i + 1]!;
      const ate = i + 3 < pares.length ? primeiro + pares[i + 3]! : dentro.length;
      objetos.set(pares[i]!, { texto: dentro.slice(de, Math.min(ate, de + MAX_OBJETO)), de: -1 });
    }
  }

  const seguir = (texto: string, chave: string): string => {
    const m = new RegExp(`/${chave}\\s*(?:(\\d{1,9})\\s+\\d{1,5}\\s+R|(?=<<))`).exec(texto);
    return !m ? '' : m[1] ? objetos.get(Number(m[1]))?.texto ?? '' : texto.slice(m.index);
  };
  const fontes = new Map<number, Fonte>();
  const fonte = (n: number): Fonte => {
    let f = fontes.get(n);
    if (!f) {
      const texto = objetos.get(n)?.texto ?? '';
      const mapa = /\/ToUnicode\s+(\d{1,9})/.exec(texto);
      const lido = mapa ? lerMapa(abrir(objetos.get(Number(mapa[1]))), passou) : null;
      f = { bytes: lido?.bytes ?? 1, letras: lido?.letras ?? null, largura: larguras(texto, lista) };
      fontes.set(n, f);
    }
    return f;
  };
  /** Uma lista que pode estar escrita ali mesmo ou em outro objeto. */
  const lista = (chave: string, de: string): string => {
    const m = new RegExp(`/${chave}\\s*(?:(\\d{1,9})\\s+\\d{1,5}\\s+R|(?=\\[))`).exec(de);
    return !m ? '' : m[1] ? objetos.get(Number(m[1]))?.texto ?? '' : de.slice(m.index + m[0].length);
  };

  /** O que a pessoa digitou em um formulário, ou escreveu por cima, fica fora do texto da página. */
  const preenchidos = (pagina: string): Campo[] => [...lista('Annots', pagina).split(']')[0]!.matchAll(/(\d{1,9})\s+\d{1,5}\s+R/g)].slice(0, MAX_CAMPOS).flatMap((m): Campo[] => {
    if (passou()) return [];
    const a = objetos.get(Number(m[1]))?.texto ?? '', pai = seguir(a, 'Parent'), rect = (/\/Rect\s*\[([^\]]{1,200})\]/.exec(a)?.[1] ?? '').trim().split(/\s+/).map(Number), tipo = (/\/FT\s*\/(\w+)/.exec(a) ?? /\/FT\s*\/(\w+)/.exec(pai))?.[1];
    // Escondido ou que nunca aparece: a pessoa também não vê.
    if (rect.length !== 4 || !rect.every(Number.isFinite) || (Number(/\/F\s+(\d+)/.exec(a)?.[1] ?? 0) & 34) !== 0) return [];
    const [x1, y1, x2, y2] = rect as [number, number, number, number], onde = { x: Math.min(x1, x2), baixo: Math.min(y1, y2), cima: Math.max(y1, y2) };
    // Campo de senha mostra só bolinhas na tela.
    if (Number((/\/Ff\s+(\d+)/.exec(a) ?? /\/Ff\s+(\d+)/.exec(pai))?.[1] ?? 0) & 8192 && tipo === 'Tx') return [];
    if (tipo === 'Btn') { const estado = /\/AS\s*\/([^\s/<>[\]()]+)/.exec(a)?.[1]; return estado ? [{ ...onde, texto: estado === 'Off' ? '[ ]' : '[x]', marca: true }] : []; }
    const texto = (tipo ? valorDe(a, 'V') || valorDe(pai, 'V') : /\/Subtype\s*\/FreeText\b/.test(a) ? valorDe(a, 'Contents') : '').replace(/\s*[\r\n]+\s*/g, ' / ').trim();
    return texto ? [{ ...onde, texto, marca: false }] : [];
  });

  const partes: string[] = [];
  let paginas = 0;
  for (const { texto } of naOrdem(objetos, passou)) {
    if (passou()) break;
    if (++paginas > ateAPagina || resta <= 0) break;
    const recursos = seguir(texto, 'Resources') || seguir(seguir(texto, 'Parent'), 'Resources');
    const nomes = new Map<string, number>();
    for (const m of seguir(recursos, 'Font').matchAll(/\/([^\s/<>[\]()]{1,60})\s+(\d{1,9})\s+\d{1,5}\s+R/g)) if (!nomes.has(m[1]!)) nomes.set(m[1]!, Number(m[2]));
    const conteudo = /\/Contents\s*(\[[^\]]{0,20000}\]|\d{1,9}\s+\d{1,5}\s+R)/.exec(texto)?.[1] ?? '';
    const cenas = [...conteudo.matchAll(/(\d{1,9})\s+\d{1,5}\s+R/g)].map((m) => abrir(objetos.get(Number(m[1]))));
    const escrito = textoDaPagina(cenas.join('\n'), (nome) => (nomes.has(nome) ? fonte(nomes.get(nome)!) : null), passou, preenchidos(texto));
    // Sem tempo ou sem espaço para abrir, "vazia" seria um chute.
    if (!escrito.trim() && (passou() || resta <= 0)) break;
    partes.push(escrito);
  }
  return partes.map((x) => x.split('\n').map((l) => l.trim()).filter(Boolean).join('\n'));
}

const PAGINA = /\/Type\s*\/Page\b/;
/** As páginas na ordem em que a pessoa vê. O arquivo costuma guardar em outra. */
function naOrdem(objetos: Map<number, { texto: string; de: number }>, passou: () => boolean): Array<{ texto: string }> {
  const saida = new Set<{ texto: string }>();
  const vistos = new Set<number>();
  const andar = (n: number, fundo: number): void => {
    const o = objetos.get(n);
    if (!o || vistos.has(n) || fundo > 40 || passou()) return;
    vistos.add(n);
    if (PAGINA.test(o.texto)) { saida.add(o); return; }
    for (const m of (/\/Kids\s*\[([^\]]*)\]/.exec(o.texto)?.[1] ?? '').matchAll(/(\d{1,9})\s+\d{1,5}\s+R/g)) andar(Number(m[1]), fundo + 1);
  };
  for (const [n, o] of objetos) if (passou()) break; else if (/\/Type\s*\/Pages\b/.test(o.texto) && !/\/Parent\s/.test(o.texto)) andar(n, 0);
  for (const o of objetos.values()) if (passou()) break; else if (PAGINA.test(o.texto)) saida.add(o);
  return [...saida];
}

/** Quanto cada letra ocupa. É o que diz se entre dois pedaços tem um espaço, uma coluna de tabela ou nada. */
function larguras(fonte: string, lista: (chave: string, de: string) => string): (codigo: number) => number | undefined {
  const tabela = new Map<number, number>();
  if (/\/Subtype\s*\/Type0\b/.test(fonte)) {
    const filhas = lista('DescendantFonts', fonte);
    const outra = /^\s*\[\s*(\d{1,9}\s+\d{1,5}\s+R)/.exec(filhas)?.[1];
    const dela = outra ? lista('X', `/X ${outra}`) : filhas;
    if (!dela) return () => undefined;
    const padrao = Number(/\/DW\s+(\d{1,5})/.exec(dela)?.[1] ?? 1000);
    for (const m of lista('W', dela).replace('[', '').matchAll(/(\d{1,6})\s*(?:\[([^\]]{0,60000})\]|\s(\d{1,6})\s+([\d.]{1,12}))|\]/g)) {
      if (m[0] === ']' || tabela.size > 70_000) break;
      const de = Number(m[1]);
      if (m[2] !== undefined) m[2].trim().split(/\s+/).forEach((x, i) => tabela.set(de + i, Number(x)));
      else for (let c = de; c <= Math.min(Number(m[3]), de + 65_535); c++) tabela.set(c, Number(m[4]));
    }
    return (c) => tabela.get(c) ?? padrao;
  }
  const de = Number(/\/FirstChar\s+(\d{1,3})/.exec(fonte)?.[1] ?? 0);
  (/\[([^\]]{0,20000})\]/.exec(lista('Widths', fonte))?.[1] ?? '').trim().split(/\s+/).forEach((x, i) => { if (x) tabela.set(de + i, Number(x)); });
  // Fonte de desenho mede de outro jeito.
  return tabela.size && !/\/Subtype\s*\/Type3\b/.test(fonte) ? (c) => tabela.get(c) : () => undefined;
}

/** De código para letra: é o que o leitor de PDF usa quando você copia um texto. */
function lerMapa(t: string, passou: () => boolean): { bytes: number; letras: Map<number, string> } | null {
  if (!t) return null;
  const letras = new Map<number, string>();
  const letra = (hex: string) => { let r = ''; for (let i = 0; i + 3 < hex.length; i += 4) r += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16)); return r; };
  const blocos = (nome: string) => t.split(`begin${nome}`).slice(1).map((b) => b.slice(0, Math.max(0, b.indexOf(`end${nome}`))));
  let postas = 0;
  for (const bloco of blocos('bfchar')) for (const m of bloco.matchAll(/<([0-9a-f]{1,8})>\s*<([0-9a-f]{1,40})>/gi)) {
    if (++postas > MAX_LETRAS || passou()) break;
    letras.set(parseInt(m[1]!, 16), letra(m[2]!));
  }
  for (const bloco of blocos('bfrange')) {
    for (const m of bloco.matchAll(/<([0-9a-f]{1,8})>\s*<([0-9a-f]{1,8})>\s*(?:<([0-9a-f]{1,40})>|\[([^\]]{0,20000})\])/gi)) {
      if (postas > MAX_LETRAS || passou()) break;
      const de = parseInt(m[1]!, 16);
      const ate = Math.min(parseInt(m[2]!, 16), de + 65535);
      if (m[4] !== undefined) [...m[4].matchAll(/<([0-9a-f]{1,40})>/gi)].forEach((x, i) => { postas++; letras.set(de + i, letra(x[1]!)); });
      else { const base = letra(m[3]!); for (let c = de; c <= ate && postas++ < MAX_LETRAS; c++) letras.set(c, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + c - de)); }
    }
  }
  const espaco = /begincodespacerange\s*<([0-9a-f]+)>/i.exec(t)?.[1];
  return { bytes: (espaco?.length ?? 4) > 2 ? 2 : 1, letras };
}

type Matriz = [number, number, number, number, number, number];
const vezes = (a: Matriz, b: Matriz): Matriz => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];

const SEM_FONTE: Fonte = { bytes: 1, letras: null, largura: () => undefined };
function textoDaPagina(t: string, fonte: (nome: string) => Fonte | null, passou: () => boolean, campos: Campo[] = []): string {
  const pedacos: Pedaco[] = [];
  let pecas = 0;
  let saida = '';
  let atual: Fonte | null = null;
  let nome = '';
  let pendente = '';
  let numeros: number[] = [];
  let tamanho = 10;
  let entre = 0;
  // Onde cada pedaço fica na página: a mesma altura é a mesma linha.
  let folha: Matriz = [1, 0, 0, 1, 0, 0];
  let linha: Matriz = folha;
  let texto: Matriz = folha;
  const guardadas: Matriz[] = [];
  let largo = 0;
  let certo = true;
  let solta = 0;
  let solto = 0;
  let ultimo: { x: number; y: number; letra: number; certo: boolean } | null = null;
  const andar = (x: number, y: number): void => { linha = vezes([1, 0, 0, 1, x, y], linha); texto = linha; };
  const limpar = (): void => { pendente = ''; largo = 0; certo = true; };
  const mostrar = (): void => {
    const m = vezes(texto, folha);
    texto = vezes([1, 0, 0, 1, largo, 0], texto);
    if (!pendente) return;
    const letra = Math.abs(tamanho * Math.hypot(m[2], m[3])) || 10;
    if (ultimo) {
      const longe = m[4] - ultimo.x;
      const colado = /\s$/.test(saida.slice(-1)) || /^\s/.test(pendente);
      if (Math.abs(m[5] - ultimo.y) > Math.max(letra, ultimo.letra) * 0.4) saida += '\n';
      else if (longe > letra * 1.5) saida += '\t';
      // Sem a medida da letra não dá para saber, e uma palavra partida atrapalha menos que duas grudadas.
      else if (!colado && (ultimo.certo ? longe > letra * 0.15 || longe < -letra : longe !== 0)) saida += ' ';
    }
    if (campos.length) { if (pedacos.length) pedacos.at(-1)!.fim = saida.endsWith('\n'); pedacos.push({ x: m[4], y: m[5], de: saida.length, fim: false }); }
    saida += pendente;
    ultimo = { x: vezes(texto, folha)[4], y: m[5], letra, certo };
  };
  const traduzir = (b: string): string => {
    const { bytes, letras, largura } = atual ?? SEM_FONTE;
    let r = '';
    for (let i = 0; i < b.length; i += bytes) {
      const c = bytes === 2 ? (b.charCodeAt(i) << 8) | (b.charCodeAt(i + 1) || 0) : b.charCodeAt(i);
      const w = largura(c);
      if (w === undefined) certo = false;
      largo += ((w ?? 500) / 1000) * tamanho + solta + (bytes === 1 && c === 32 ? solto : 0);
      r += letras ? letras.get(c) ?? '' : b[i]!;
    }
    return r;
  };
  const peca = /\/([^\s/<>[\]()]+)|<([0-9A-Fa-f\s]*)>|(-?[\d.]+)|([A-Za-z'"][A-Za-z*]*|T\*)|\(/g;
  for (let m = peca.exec(t); m && saida.length < MAX_TEXTO; m = peca.exec(t)) {
    if (++pecas % 500 === 0 && passou()) break;
    if (m[1] !== undefined) nome = m[1];
    else if (m[2] !== undefined) pendente += traduzir(m[2].replace(/\s/g, '').replace(/..?/g, (x) => String.fromCharCode(parseInt(x.padEnd(2, '0'), 16))));
    else if (m[3] !== undefined) { const n = Number(m[3]) || 0; if (pendente || largo) { largo -= (n / 1000) * tamanho; if (n < -200 && !pendente.endsWith(' ')) pendente += ' '; } if (numeros.length < 8) numeros.push(n); }
    else if (m[4] !== undefined) {
      const [n0 = 0, n1 = 0, n2 = 0, n3 = 0, n4 = 0, n5 = 0] = numeros;
      switch (m[4]) {
        case 'Tf': atual = fonte(nome); tamanho = n0; break;
        case 'BT': linha = texto = [1, 0, 0, 1, 0, 0]; break;
        case 'q': if (guardadas.length < 200) guardadas.push(folha); break;
        case 'Q': folha = guardadas.pop() ?? folha; break;
        case 'cm': folha = vezes([n0, n1, n2, n3, n4, n5], folha); break;
        case 'Tm': linha = texto = [n0, n1, n2, n3, n4, n5]; break;
        case 'Tc': solta = n0; break;
        case 'Tw': solto = n0; break;
        case 'Td': andar(n0, n1); break;
        case 'TD': entre = -n1; andar(n0, n1); break;
        case 'TL': entre = n0; break;
        case 'T*': andar(0, -entre); break;
        case "'": case '"': andar(0, -entre); mostrar(); break;
        case 'Tj': case 'TJ': mostrar(); break;
      }
      limpar();
      numeros = [];
    } else {
      const s = lerParenteses(t, peca.lastIndex);
      pendente += traduzir(s.texto);
      peca.lastIndex = s.fim;
    }
  }
  // Folha digitalizada e preenchida por cima: só os valores, sem os nomes dos campos, enganariam. Ela continua sendo foto, e a IA olha.
  return campos.length && saida.trim() ? comCampos(saida, pedacos, campos, passou) : saida;
}

interface Campo { x: number; baixo: number; cima: number; texto: string; /** Uma caixinha de marcar. */ marca: boolean }
/** O que já foi escrito na página. `fim`: depois dele a linha acaba. */
interface Pedaco { x: number; y: number; de: number; fim: boolean }
const MAX_CAMPOS = 2000;
/** Cada campo entra na linha que está do lado dele, e na coluna certa: "Nome:" vira "Nome: Maria". Sem linha perto, vira uma. */
function comCampos(saida: string, pedacos: ReadonlyArray<Pedaco>, campos: readonly Campo[], passou: () => boolean): string {
  const linhas: Array<{ y: number; pedacos: Array<{ x: number; texto: string }> }> = [], soltas: string[] = [];
  for (const [i, p] of pedacos.entries()) {
    const texto = saida.slice(p.de, pedacos[i + 1]?.de ?? saida.length), nova = !i || pedacos[i - 1]!.fim;
    if (nova) linhas.push({ y: p.y, pedacos: [] });
    linhas.at(-1)!.pedacos.push({ x: p.x, texto: texto.replace(/\n$/, '') });
  }
  for (const c of [...campos].sort((a, b) => b.cima - a.cima || a.x - b.x)) {
    if (passou()) break;
    // A letra se apoia um pouco acima do fundo da caixa.
    const longe = (y: number): number => Math.abs(y + 3 - (c.baixo + c.cima) / 2), l = linhas.filter((x) => x.y >= c.baixo - 4 && x.y <= c.cima).sort((a, b) => longe(a.y) - longe(b.y))[0];
    if (!l) { if (!c.marca) soltas.push(c.texto); continue; }
    const depois = l.pedacos.findIndex((p) => p.x > c.x + 1);
    if (depois < 0) l.pedacos.push({ x: c.x, texto: ` ${c.texto}` }); else l.pedacos.splice(depois, 0, { x: c.x, texto: `${c.texto}${c.marca ? ' ' : '\t'}` });
  }
  return [...linhas.map((l) => l.pedacos.map((p) => p.texto).join('')), ...soltas].join('\n');
}
/** Um texto guardado em um objeto: entre parênteses ou em hexadecimal, com uma ou duas letras de cada vez. */
function valorDe(t: string, chave: string): string {
  const m = new RegExp(`/${chave}\\s*(?:<([0-9A-Fa-f\\s]*)>|(\\())`).exec(t);
  if (!m) return '';
  const b = m[2] ? lerParenteses(t, m.index + m[0].length).texto : m[1]!.replace(/\s/g, '').replace(/..?/g, (x) => String.fromCharCode(parseInt(x.padEnd(2, '0'), 16)));
  return b.startsWith('\u00fe\u00ff') ? Array.from({ length: Math.floor(b.length / 2) - 1 }, (_, i) => String.fromCharCode((b.charCodeAt(2 * i + 2) << 8) | b.charCodeAt(2 * i + 3))).join('') : b;
}

function lerParenteses(t: string, i: number): { texto: string; fim: number } {
  let texto = '';
  for (let fundo = 1; i < t.length; i++) {
    const c = t[i]!;
    if (c === '\\') {
      const octal = /^[0-7]{1,3}/.exec(t.slice(i + 1, i + 4))?.[0];
      if (octal) { texto += String.fromCharCode(parseInt(octal, 8) & 255); i += octal.length; continue; }
      const e = t[++i] ?? '';
      texto += ({ n: '\n', r: '\r', t: '\t', b: '', f: '', '\n': '', '\r': '' } as Record<string, string>)[e] ?? e;
      continue;
    }
    if (c === '(') fundo++;
    else if (c === ')' && --fundo === 0) return { texto, fim: i + 1 };
    texto += c;
  }
  return { texto, fim: t.length };
}
