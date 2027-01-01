import { constants } from 'node:fs';
import { copyFile, cp, lstat, mkdir, opendir, readdir, readFile, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, parse, relative } from 'node:path';
import { ErroDeDocumento } from '../../nucleo/documentos/erro';
import { DOCUMENTOS } from '../../nucleo/documentos/ler';
import { mudarDocumento, type Modo } from '../../nucleo/documentos/mudar';
import { comparar, inteira, type MudouTexto } from '../../nucleo/diferenca';
import { esquema, type Args } from '../../nucleo/esquema';
import { ErroFerramenta, type Ferramenta, type Resultado } from '../../nucleo/ferramentas/registro';
import { novoId } from '../../nucleo/tipos';
import { estaDentro } from '../caminhos';
import { mudarDeUmaVez } from '../deUmaVez';
import { comprimir, descomprimir, fazerDocumento, type Imprimir } from '../documentos';
import type { Acesso, Lugares } from '../lugares';
import { guardaSegredo, segredoDentro } from '../segredo';

/** Estes rodam quando alguém abre. O assistente até escreve, mas sempre pergunta e nunca executa. */
const EXECUTA = new Set(('.exe .com .bat .cmd .ps1 .ps1xml .psm1 .psd1 .vb .vbs .vbe .js .jse .wsf .wsh .ws .wsc .sct .hta .msi .msp .msix .appx .appinstaller .scr .pif .cpl .dll .reg .lnk .url .scf .inf .jar .py .pyw .sh .bash .zsh .fish .run .bin .command .app .application .desktop .appref-ms .settingcontent-ms .diagcab .library-ms .search-ms .theme .chm .ahk .one .iso'
  + ' .docm .dotm .xlsm .xlam .xll .pptm .ppam .applescript .scpt .workflow .service .timer .plist').split(' '));
/** Outros programas leem estes sozinhos e fazem o que está escrito. */
const COMANDA = new Set(['package.json', 'makefile', 'dockerfile', 'justfile', 'claude.md', 'agents.md', 'gemini.md', 'desktop.ini', 'autorun.inf']);
const comanda = (c: string): boolean => c.split(/[\\/]/).some((p) => /^\.[^.]/.test(p)) || COMANDA.has(basename(c).toLowerCase());
const roda = (c: string): boolean => EXECUTA.has(extname(c).toLowerCase()) || comanda(c);
/** Formatos que não são texto: escrever letras neles só criaria um arquivo quebrado. */
const BINARIO = new Set('.png .jpg .jpeg .webp .gif .bmp .mp4 .mkv .mov .mp3 .wav .zip .rar .7z .exe .com .msi .dll .lnk .iso .jar .docm .xlsm .pptm'.split(' '));
const ANTIGO: Record<string, string> = { '.doc': '.docx', '.xls': '.xlsx', '.ppt': '.pptx' };
const tipoDe = (c: string): string => extname(c).toLowerCase();
const ehDocumento = (c: string): boolean => (DOCUMENTOS as readonly string[]).includes(tipoDe(c));
const MAX_DOCUMENTO = 40 * 1024 * 1024;
const MAX_EDITAR = 2 * 1024 * 1024;
const LOTE = 10;

export const existe = (c: string): Promise<boolean> => lstat(c).then(() => true, () => false);
export const tamanho = (b: number): string => {
  if (b < 1024) return b === 1 ? '1 byte' : `${b} bytes`;
  const [v, u] = b >= 1024 ** 3 ? [b / 1024 ** 3, 'GB'] : b >= 1024 ** 2 ? [b / 1024 ** 2, 'MB'] : [b / 1024, 'KB'];
  return `${v.toLocaleString('pt-BR', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${u}`;
};
const linhasDe = (v: unknown): string[] => [...new Set(String(v).split(/\r?\n/).map((x) => x.trim()).filter(Boolean))];
const plural = (n: number): string => (n === 1 ? '1 item' : `${n} itens`);

/** "nota.txt" ocupado vira "nota (2).txt". Nada é substituído. */
export async function nomeLivre(caminho: string): Promise<string> {
  const { dir, name, ext } = parse(caminho);
  for (let n = 1; n < 1000; n++) {
    const c = n === 1 ? caminho : join(dir, `${name} (${n})${ext}`);
    if (!(await existe(c))) return c;
  }
  throw new ErroFerramenta('Já existem arquivos demais com esse nome.');
}

async function lerTudo(caminho: string, maximo: number): Promise<Buffer> {
  const s = await stat(caminho);
  if (!s.isFile()) throw new ErroFerramenta('Isso é uma pasta, não um arquivo.');
  if (s.size > maximo) throw new ErroFerramenta('Esse arquivo é grande demais para eu editar.');
  return readFile(caminho);
}

function comoTexto(b: Buffer): string {
  try {
    const t = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b);
    if (!t.includes('\0')) return t;
  } catch { /* não é UTF-8 */ }
  throw new ErroFerramenta('Esse arquivo não é texto simples em UTF-8, então eu poderia estragar.');
}
const comDocumento = <T>(e: unknown): T => { if (e instanceof ErroDeDocumento) throw new ErroFerramenta(e.message); throw e; };

/** O que aparece em "Ver mudanças". Word, Excel e os outros não são texto, então ficam de fora. */
const textoMudado = (caminho: string, antes: Buffer | null, depois: Buffer): { mudou?: MudouTexto } => (ehDocumento(caminho) ? {} : { mudou: { caminho, ler: () => ({ antes: antes && comoTexto(antes), depois: depois.toString('utf8') }) } });

/** Tira a pasta e as de dentro só enquanto estiverem vazias. */
async function tirarVazias(pasta: string): Promise<void> {
  try {
    for (const e of await readdir(pasta, { withFileTypes: true })) if (e.isDirectory()) await tirarVazias(join(pasta, e.name));
    await rmdir(pasta);
  } catch { /* tem coisa dentro: fica */ }
}

async function copiar(de: string, para: string, sinal: AbortSignal): Promise<void> {
  try {
    if ((await stat(de)).isDirectory()) await cp(de, para, { recursive: true, force: false, errorOnExist: true, verbatimSymlinks: true, filter: () => { sinal.throwIfAborted(); return true; } });
    else await copyFile(de, para, constants.COPYFILE_EXCL);
  } catch (e) {
    // O destino não existia antes, então o pedaço que ficou é só desta cópia.
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') await rm(para, { recursive: true, force: true }).catch(() => undefined);
    throw e;
  }
}

async function pesar(caminho: string): Promise<{ arquivos: number; bytes: number }> {
  const s = await lstat(caminho);
  if (!s.isDirectory()) return { arquivos: 1, bytes: s.size };
  const total = { arquivos: 0, bytes: 0 };
  for (const e of await readdir(caminho)) { const p = await pesar(join(caminho, e)); total.arquivos += p.arquivos; total.bytes += p.bytes; }
  return total;
}

export function ferramentasDeMexer(lugares: Lugares, lixeira: (c: string[]) => Promise<void>, pastaVersoes: string, imprimir?: Imprimir): Ferramenta[] {
  const erroDoDisco = (e: unknown, oQue: string): never => {
    if (e instanceof ErroFerramenta) throw e;
    const c = (e as NodeJS.ErrnoException).code;
    throw new ErroFerramenta(c === 'ENOSPC' ? 'O disco está cheio.' : c === 'EBUSY' || c === 'EPERM' || c === 'EACCES' ? `O sistema não deixou ${oQue}. O arquivo pode estar aberto em outro programa.` : `Não consegui ${oQue}.`);
  };
  const achar = async (pedido: string, acesso: Acesso): Promise<string> => {
    const r = await lugares.conferir(pedido, acesso);
    if (!r.existe) throw new ErroFerramenta(`Não achei "${basename(r.caminho)}" em ${dirname(r.caminho)}.`);
    return r.caminho;
  };
  const origens = async (a: Args, acesso: Acesso): Promise<string[]> => {
    const l: string[] = [];
    for (const o of linhasDe(a.origem)) l.push(await lugares.origem(o, acesso));
    if (!l.length) throw new ErroFerramenta('Faltou dizer o que mover ou copiar.');
    return l;
  };
  /** Destino que já é pasta recebe dentro dela. Vários itens sempre vão para dentro de uma pasta. */
  const destinos = async (de: string[], a: Args, acesso: Acesso): Promise<Array<[string, string]>> => {
    const d = await lugares.conferir(String(a.destino), acesso);
    const pasta = d.existe && (await stat(d.caminho)).isDirectory();
    if (d.existe && !pasta && de.length > 1) throw new ErroFerramenta('O destino precisa ser uma pasta.');
    // "contrato.txt" para "backup", que ainda não existe: é uma pasta nova, e não um arquivo sem extensão que ninguém abre.
    const pastaNova = !d.existe && !extname(d.caminho) && de.length === 1 && extname(de[0]!) !== '' && (await stat(de[0]!)).isFile();
    const dentro = pasta || pastaNova || de.length > 1 || /[\\/]$/.test(String(a.destino).trim());
    return de.map((o) => {
      const para = dentro ? join(d.caminho, basename(o)) : d.caminho;
      if (estaDentro(o, para) && o !== para) throw new ErroFerramenta('Não dá para colocar uma pasta dentro dela mesma.');
      return [o, para];
    });
  };
  const novoTexto = async (a: Args, acesso: Acesso): Promise<string> => {
    const { caminho: c } = await lugares.conferir(String(a.caminho), acesso);
    if (guardaSegredo(c)) throw new ErroFerramenta('Esse nome é de arquivo que guarda senha ou chave, então eu não crio.');
    if (BINARIO.has(tipoDe(c))) throw new ErroFerramenta(`Eu crio textos, códigos, Word, Excel, PowerPoint e PDF. ${extname(c)} eu ainda não crio.`);
    // Os nomes antigos abrem com aviso de erro quando o que tem dentro é do formato novo.
    const novo = ANTIGO[tipoDe(c)];
    return nomeLivre(novo ? c.slice(0, -4) + novo : extname(c) ? c : `${c}.txt`);
  };
  const mudarOTexto = (antes: string, a: Args): Buffer => {
    const quebra = antes.includes('\r\n') ? '\r\n' : '\n';
    const ajustar = (v: unknown) => String(v ?? '').replace(/\r?\n/g, quebra);
    const novo = ajustar(a.novo);
    const trecho = ajustar(a.trecho);
    if (a.modo === 'acrescentar') return Buffer.from(antes + (antes && !antes.endsWith('\n') ? quebra : '') + novo);
    if (a.modo === 'trocar_todos') {
      if (!trecho || !antes.includes(trecho)) throw new ErroFerramenta('Não achei esse trecho no arquivo.');
      return Buffer.from(antes.split(trecho).join(novo));
    }
    if (a.modo === 'trocar') {
      const n = trecho ? antes.split(trecho).length - 1 : 0;
      if (n !== 1) throw new ErroFerramenta(n ? `Esse trecho aparece ${n} vezes. Preciso de um pedaço maior para saber qual é. Para mudar todas, use "trocar_todos".` : 'Não achei esse trecho no arquivo.');
      const i = antes.indexOf(trecho);
      return Buffer.from(antes.slice(0, i) + novo + antes.slice(i + trecho.length));
    }
    return Buffer.from(novo);
  };
  const mudarODocumento = async (alvo: string, antes: Buffer, a: Args): Promise<[Buffer, string]> => {
    const novo = String(a.novo ?? '');
    try {
      if (a.modo === 'tudo') return [Buffer.from(await fazerDocumento(tipoDe(alvo), parse(alvo).name, novo, imprimir)), ''];
      const r = mudarDocumento(new Uint8Array(antes), tipoDe(alvo), { modo: a.modo as Modo, trecho: String(a.trecho ?? ''), novo }, descomprimir, comprimir);
      return [Buffer.from(r.dados), r.conta];
    } catch (e) { return comDocumento(e); }
  };
  const listaCurta = (l: string[]): string => `${l.slice(0, 12).join('\n')}${l.length > 12 ? `\ne mais ${l.length - 12}` : ''}`;
  const detalheDePar = async (a: Args, acesso: Acesso): Promise<string> => {
    const pares = await destinos(await origens(a, acesso), a, acesso);
    if (pares.length === 1) return `De: ${pares[0]![0]}\nPara: ${pares[0]![1]}`;
    return `${pares.length} itens para ${dirname(pares[0]![1])}\n${listaCurta(pares.map((p) => p[0]))}`;
  };
  const loteGrande = (campo: string) => (a: Args) => { const n = linhasDe(a[campo]).length; return n > LOTE ? `São ${n} itens de uma vez.` : null; };
  const executavel = (campo: string) => (a: Args) => {
    const c = String(a[campo]).trim();
    if (EXECUTA.has(extname(c).toLowerCase())) return 'Esse tipo de arquivo roda quando é aberto. Eu não vou executar.';
    return comanda(c) ? 'Outros programas seguem o que está nesse arquivo ou pasta. Confira antes.' : null;
  };
  /** Uma pasta de projeto pode ter um .env dentro. Mexer nela pode, mas a pessoa fica sabendo antes. */
  const comSegredo = async (itens: string[]): Promise<string | null> => {
    for (const c of itens) {
      if (!(await stat(c)).isDirectory()) continue;
      const achado = await segredoDentro(c);
      if (achado) return `Dentro de "${basename(c)}" tem um arquivo que parece guardar senha ou chave: ${achado}.`;
      if (achado === undefined) return `"${basename(c)}" é grande demais para eu conferir tudo o que tem dentro.`;
    }
    return null;
  };

  /** Um a um. Se um falhar, conta o que já foi feito em vez de fingir que deu tudo certo. */
  const emLote = async (pares: Array<[string, string]>, sinal: AbortSignal, fazer: (de: string, para: string) => Promise<void>) => {
    const feitos: Array<[string, string]> = [];
    const pastasNovas: string[] = [];
    const falhas: string[] = [];
    for (const [de, querido] of pares) {
      if (sinal.aborted) break;
      try {
        const nova = await mkdir(dirname(querido), { recursive: true });
        if (nova) pastasNovas.push(nova);
        const para = await nomeLivre(querido);
        await fazer(de, para);
        feitos.push([de, para]);
      } catch (e) {
        if (pares.length === 1) throw e;
        falhas.push(basename(de));
      }
    }
    return { feitos, falhas, pastasNovas };
  };
  const contar = (verbo: string, r: { feitos: Array<[string, string]>; falhas: string[] }, total: number): string => {
    if (total === 1 && r.feitos[0]) return `${verbo} ${basename(r.feitos[0][0])} para ${r.feitos[0][1]}.`;
    return `${verbo} ${r.feitos.length} de ${total}.${r.falhas.length ? ` Não consegui: ${r.falhas.slice(0, 5).join(', ')}.` : ''}`;
  };
  const mover = async (de: string, para: string, sinal: AbortSignal): Promise<void> => {
    try { await rename(de, para); } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e;
      // Outro disco: copia, confere e só então manda o original para a Lixeira.
      await copiar(de, para, sinal);
      const [x, y] = [await pesar(de), await pesar(para)];
      if (x.arquivos !== y.arquivos || x.bytes !== y.bytes) throw new ErroFerramenta('A cópia não ficou igual, então deixei o original onde estava.');
      try { await lixeira([de]); } catch (falha) { throw new ErroFerramenta(`Copiei para ${para}, mas o original continua no lugar. ${falha instanceof Error ? falha.message : ''}`); }
    }
  };
  /** Move tudo e sabe voltar tudo, inclusive as pastas que nasceram agora. */
  const moverTodos = async (pares: Array<[string, string]>, sinal: AbortSignal): Promise<Resultado> => {
    const r = await emLote(pares, sinal, (x, y) => mover(x, y, sinal));
    const texto = contar('Movi', r, pares.length);
    if (!r.feitos.length) return { texto };
    return {
      texto, rastro: r.feitos.map(([de, caminho]) => ({ fez: 'moveu', caminho, de })),
      desfazer: async () => {
        let n = 0;
        for (const [x, y] of [...r.feitos].reverse()) {
          try { if ((await existe(x)) || !(await existe(y))) continue; await mkdir(dirname(x), { recursive: true }); await mover(y, x, new AbortController().signal); n++; } catch { /* conta como não voltou */ }
        }
        for (const p of r.pastasNovas) await tirarVazias(p);
        return `Coloquei de volta ${n} de ${plural(r.feitos.length)}.`;
      },
    };
  };
  /** "a.jpg => Fotos" em cada linha. O destino é sempre uma pasta, dentro da pasta organizada ou com caminho completo. */
  const planejar = async (a: Args, acesso: Acesso): Promise<{ raiz: string; pares: Array<[string, string]> }> => {
    const raiz = await achar(String(a.pasta), acesso);
    const pares: Array<[string, string]> = [];
    for (const l of linhasDe(a.plano)) {
      const m = /^(.+?)\s*(?:=>|->|→)\s*(.+)$/.exec(l);
      if (!m) throw new ErroFerramenta(`Não entendi esta linha do plano: "${l.slice(0, 80)}". Use "arquivo => pasta".`);
      const inteiro = (c: string) => (isAbsolute(c) ? c : join(raiz, c));
      const de = await lugares.origem(inteiro(m[1]!), acesso);
      const pasta = await lugares.conferir(inteiro(m[2]!), acesso);
      if (pasta.existe && !(await stat(pasta.caminho)).isDirectory()) throw new ErroFerramenta(`"${basename(pasta.caminho)}" é um arquivo, não uma pasta.`);
      if (estaDentro(de, pasta.caminho)) throw new ErroFerramenta('Não dá para colocar uma pasta dentro dela mesma.');
      if (pares.some(([x]) => estaDentro(x, de) || estaDentro(de, x))) throw new ErroFerramenta(`"${basename(de)}" aparece duas vezes no plano.`);
      if (dirname(de) !== pasta.caminho) pares.push([de, join(pasta.caminho, basename(de))]);
    }
    return { raiz, pares };
  };

  const caminho = { type: 'string' as const, description: 'Caminho completo, ou começando por Documentos, Desktop, Downloads, Imagens, Videos ou Musicas. Só o nome vai para Documentos.', maxLength: 1000 };
  const varios = { type: 'string' as const, description: 'Caminho do arquivo ou pasta. Para vários, um por linha.', maxLength: 30_000 };
  const base = { grupo: 'arquivos' as const, nivel: 'confirmar' as const };

  return [
    {
      ...base, autonoma: 'sempre', nome: 'criar_arquivo', titulo: 'Criar arquivo',
      descricao: 'Cria um arquivo de texto, de código, Word (.docx), Excel (.xlsx), PowerPoint (.pptx) ou PDF (.pdf). Nunca substitui: se o nome existir, usa outro. Nesses quatro, escreva o conteúdo em Markdown, sem HTML. Planilha: uma tabela para cada título, que vira uma aba; conta começa com =, como =SOMA(B2:B9). Slides: um título # para cada slide, e "Notas:" para o que só quem apresenta vê. Um bloco ```mermaid vira diagrama no PDF e no Word.',
      parametros: esquema({ caminho, conteudo: { type: 'string', description: 'Texto completo do arquivo', maxLength: 200_000 } }, ['caminho']),
      exige: executavel('caminho'),
      deUmaVez: async (a, c, trabalho) => mudarDeUmaVez(await novoTexto(a, c), trabalho),
      detalhe: async (a, c) => {
        const livre = await novoTexto(a, c);
        const t = String(a.conteudo ?? '');
        // O que roda ao abrir aparece inteiro: a parte perigosa pode estar no fim.
        if (roda(livre)) return `${livre}\n\n${t}`.trim();
        return `${livre}\n\n${t.slice(0, 600)}${t.length > 600 ? `\n(mais ${t.length - 600} letras)` : ''}`.trim();
      },
      executar: async (a, { deposito }) => {
        const livre = await novoTexto(a, deposito.ler().config);
        const texto = String(a.conteudo ?? '');
        const dados = ehDocumento(livre) ? await fazerDocumento(tipoDe(livre), parse(livre).name, texto, imprimir).then((d) => Buffer.from(d), comDocumento<Buffer>) : Buffer.from(texto);
        try {
          await mkdir(dirname(livre), { recursive: true });
          // Falha se alguém criar o mesmo nome neste instante.
          await writeFile(livre, dados, { flag: 'wx' });
          return {
            texto: `Criei ${livre}.`, rastro: [{ fez: 'criou', caminho: livre }], ...textoMudado(livre, null, dados),
            desfazer: async () => {
              if (!(await existe(livre))) return 'Esse arquivo já não está mais lá.';
              if (!dados.equals(await readFile(livre))) throw new ErroFerramenta('O arquivo mudou depois que eu criei, então deixei como está.');
              await lixeira([livre]);
              return `Mandei ${basename(livre)} para a Lixeira.`;
            },
          };
        } catch (e) { return erroDoDisco(e, 'criar o arquivo'); }
      },
    },
    {
      ...base, autonoma: 'sempre', nome: 'editar_arquivo', titulo: 'Editar arquivo',
      descricao: 'Muda um arquivo de texto, Word, Excel ou PowerPoint que já existe. "trocar" substitui um trecho que aparece uma única vez; "trocar_todos" muda todas as vezes que ele aparece; "acrescentar" põe no fim; "tudo" troca o arquivo inteiro. Em planilha, trecho pode ser a célula, como B5 ou Gastos!B5, e acrescentar põe linhas novas antes do total. A versão anterior fica guardada.',
      parametros: esquema({
        caminho, modo: { type: 'string', description: 'O tipo de mudança', enum: ['trocar', 'trocar_todos', 'acrescentar', 'tudo'] },
        trecho: { type: 'string', description: 'Só para trocar: o texto exato que sai, ou a célula', maxLength: 50_000 },
        novo: { type: 'string', description: 'O texto que entra', maxLength: 200_000 },
      }, ['caminho', 'modo']),
      exige: executavel('caminho'),
      deUmaVez: async (a, c, trabalho) => mudarDeUmaVez(await achar(String(a.caminho), c), trabalho),
      detalhe: async (a, c) => {
        const alvo = await achar(String(a.caminho), c);
        const curto = (v: unknown) => { const t = String(v ?? ''); return t.length > 400 && !roda(alvo) ? `${t.slice(0, 400)}…` : t; };
        const vezes = a.modo === 'trocar_todos' && !ehDocumento(alvo) ? comoTexto(await lerTudo(alvo, MAX_EDITAR)).split(String(a.trecho ?? '').replace(/\r?\n/g, '\n')).length - 1 : 0;
        return `${alvo}\n\n${a.modo === 'trocar' || a.modo === 'trocar_todos' ? `Sai${vezes > 1 ? ` (${vezes} vezes)` : ''}:\n${curto(a.trecho)}\n\nEntra:\n${curto(a.novo) || '(nada)'}` : `${a.modo === 'tudo' ? 'O arquivo inteiro vira' : 'Entra no fim'}:\n${curto(a.novo) || '(nada)'}`}`;
      },
      diferenca: async (a, c) => {
        const alvo = await achar(String(a.caminho), c);
        if (ehDocumento(alvo) || guardaSegredo(alvo)) return null;
        const antes = comoTexto(await lerTudo(alvo, MAX_EDITAR));
        const d = comparar(alvo, antes, mudarOTexto(antes, a).toString('utf8'), 300);
        // No que roda ao abrir, a parte perigosa não pode ficar cortada: aí vale o detalhe, que mostra tudo.
        return roda(alvo) && !inteira(d) ? null : d;
      },
      executar: async (a, { deposito }) => {
        const alvo = await achar(String(a.caminho), deposito.ler().config);
        if (guardaSegredo(alvo)) throw new ErroFerramenta('Esse arquivo parece guardar senha ou chave, então eu não mexo.');
        if (ANTIGO[tipoDe(alvo)]) throw new ErroFerramenta(`Esse é o formato antigo, e eu só mexo em ${ANTIGO[tipoDe(alvo)]}. Abra o arquivo, salve como ${ANTIGO[tipoDe(alvo)]} e peça de novo.`);
        const antes = await lerTudo(alvo, ehDocumento(alvo) ? MAX_DOCUMENTO : MAX_EDITAR);
        const [depois, conta] = ehDocumento(alvo) ? await mudarODocumento(alvo, antes, a) : [mudarOTexto(comoTexto(antes), a), ''];
        if (depois.equals(antes)) return { texto: 'O arquivo já estava assim.' };
        try {
          await mkdir(pastaVersoes, { recursive: true, mode: 0o700 });
          const copia = join(pastaVersoes, `${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}-${novoId()}-${basename(alvo)}`);
          await writeFile(copia, antes, { flag: 'wx', mode: 0o600 });
          await writeFile(alvo, depois);
          return {
            texto: `Editei ${basename(alvo)}. ${conta ? `${conta} ` : ''}A versão anterior ficou guardada.`, resumo: alvo, rastro: [{ fez: 'editou', caminho: alvo }], ...textoMudado(alvo, antes, depois),
            desfazer: async () => {
              if (!(await existe(alvo)) || !depois.equals(await readFile(alvo))) throw new ErroFerramenta(`O arquivo mudou depois da minha edição, então não mexi. A versão anterior está em ${copia}.`);
              await writeFile(alvo, antes);
              return `Voltei ${basename(alvo)} para como estava.`;
            },
          };
        } catch (e) { return erroDoDisco(e, 'editar o arquivo'); }
      },
    },
    {
      ...base, autonoma: 'sempre', nome: 'criar_pasta', titulo: 'Criar pasta', descricao: 'Cria uma pasta.',
      parametros: esquema({ caminho }, ['caminho']),
      detalhe: async (a, c) => (await lugares.conferir(String(a.caminho), c)).caminho,
      executar: async (a, { deposito }) => {
        const { caminho: alvo, existe: ja } = await lugares.conferir(String(a.caminho), deposito.ler().config);
        if (ja) return { texto: `A pasta ${basename(alvo)} já existe.` };
        try { await mkdir(alvo, { recursive: true }); } catch (e) { erroDoDisco(e, 'criar a pasta'); }
        return { texto: `Criei a pasta ${alvo}.`, rastro: [{ fez: 'criou', caminho: alvo, pasta: true }], desfazer: () => rmdir(alvo).then(() => 'Tirei a pasta que eu tinha criado.', () => 'A pasta já tem coisas dentro, então deixei.') };
      },
    },
    {
      grupo: 'arquivos', nivel: 'livre', soLeitura: true, nome: 'listar_pasta', titulo: 'Ver uma pasta',
      descricao: 'Lista o que tem em uma pasta, com tamanhos.',
      parametros: esquema({ caminho, ordem: { type: 'string', description: 'Padrão: nome', enum: ['nome', 'tamanho', 'recentes'] } }, ['caminho']),
      executar: async (a, { deposito, sinal }) => {
        const acesso = deposito.ler().config;
        const alvo = await achar(String(a.caminho), acesso).catch(async (e: unknown) => {
          // "o que tem na pasta fotos da viagem": a pessoa diz o nome, e não onde ela fica.
          const achada = await lugares.pastaPeloNome(String(a.caminho), acesso);
          if (achada) return achada;
          throw e;
        });
        const itens: Array<{ nome: string; pasta: boolean; bytes: number; quando: number }> = [];
        let mais = false;
        try {
          for await (const e of await opendir(alvo)) {
            if (itens.length >= 2000 || sinal.aborted) { mais = true; break; }
            const s = await lstat(join(alvo, e.name)).catch(() => null);
            if (s) itens.push({ nome: e.name, pasta: e.isDirectory(), bytes: s.size, quando: s.mtimeMs });
          }
        } catch (e) { erroDoDisco(e, 'abrir essa pasta'); }
        itens.sort((x, y) => (a.ordem === 'tamanho' ? y.bytes - x.bytes : a.ordem === 'recentes' ? y.quando - x.quando : Number(y.pasta) - Number(x.pasta) || x.nome.localeCompare(y.nome, 'pt-BR', { numeric: true })));
        const pastas = itens.filter((i) => i.pasta).length;
        const cabeca = `${basename(alvo) || alvo} tem ${pastas === 1 ? '1 pasta' : `${pastas} pastas`} e ${itens.length - pastas === 1 ? '1 arquivo' : `${itens.length - pastas} arquivos`}${mais ? ', pelo menos' : ''}.`;
        return { externo: true, resumo: alvo, fala: `${cabeca} A lista está na tela.`, texto: `${cabeca}\n${itens.slice(0, 100).map((i) => (i.pasta ? `${i.nome} (pasta)` : `${i.nome} (${tamanho(i.bytes)})`)).join('\n')}${itens.length > 100 ? `\ne mais ${itens.length - 100}` : ''}\nCaminho: ${alvo}` };
      },
    },
    {
      grupo: 'arquivos', nivel: 'livre', soLeitura: true, nome: 'arquivos_grandes', titulo: 'Achar arquivos grandes',
      descricao: 'Mostra os maiores arquivos dentro de uma pasta e das pastas dela.',
      parametros: esquema({ caminho }, ['caminho']),
      executar: async (a, { deposito, sinal }) => {
        const raiz = await achar(String(a.caminho), deposito.ler().config);
        const fim = Date.now() + 15_000;
        const fila = [raiz];
        let maiores: Array<{ c: string; b: number }> = [];
        let completo = true;
        while (fila.length) {
          if (sinal.aborted || Date.now() > fim) { completo = false; break; }
          const p = fila.pop()!;
          try {
            for await (const e of await opendir(p)) {
              const c = join(p, e.name);
              if (e.isSymbolicLink() || lugares.fechado(c)) continue;
              if (e.isDirectory()) fila.push(c);
              else if (e.isFile()) maiores.push({ c, b: (await lstat(c)).size });
            }
          } catch { /* sem permissão */ }
          if (maiores.length > 500) maiores = maiores.sort((x, y) => y.b - x.b).slice(0, 15);
        }
        maiores = maiores.sort((x, y) => y.b - x.b).slice(0, 15);
        if (!maiores.length) return { texto: 'Não achei arquivos aí.' };
        return { externo: true, fala: `O maior é ${basename(maiores[0]!.c)}, com ${tamanho(maiores[0]!.b)}. A lista está na tela.`, texto: `${completo ? 'Os maiores' : 'Os maiores que achei em 15 segundos'}:\n${maiores.map((m) => `${tamanho(m.b)}  ${m.c}`).join('\n')}` };
      },
    },
    {
      ...base, autonoma: 'sempre', nome: 'organizar_arquivos', titulo: 'Organizar arquivos',
      descricao: 'Organiza muitos arquivos de uma pasta com um plano só, criando as pastas que faltam. A pessoa vê e aprova o plano inteiro uma vez, e um desfazer volta tudo.',
      parametros: esquema({ pasta: { ...caminho, description: 'A pasta a organizar' }, plano: { type: 'string', description: 'Uma linha por item, no formato: arquivo.jpg => Fotos', maxLength: 60_000 } }, ['pasta', 'plano']),
      exige: async (a, c) => loteGrande('plano')(a) ?? comSegredo((await planejar(a, c)).pares.map((p) => p[0])),
      detalhe: async (a, c) => {
        const { raiz, pares } = await planejar(a, c);
        if (!pares.length) throw new ErroFerramenta('Já está tudo no lugar.');
        const grupos = new Map<string, string[]>();
        for (const [de, para] of pares) grupos.set(dirname(para), [...grupos.get(dirname(para)) ?? [], relative(raiz, de)]);
        return `${raiz}\n${plural(pares.length)}\n\n${[...grupos].map(([p, l]) => `${estaDentro(raiz, p) ? relative(raiz, p) || '(aqui mesmo)' : p}\n${l.map((x) => `  ${x}`).join('\n')}`).join('\n\n')}`;
      },
      executar: async (a, { deposito, sinal }) => {
        const { pares } = await planejar(a, deposito.ler().config);
        if (!pares.length) return { texto: 'Já está tudo no lugar.' };
        try { return await moverTodos(pares, sinal); } catch (e) { return erroDoDisco(e, 'organizar'); }
      },
    },
    {
      ...base, autonoma: 'sempre', nome: 'mover_arquivo', titulo: 'Mover arquivos',
      descricao: 'Move arquivos ou pastas. Se o destino for uma pasta, vai para dentro dela. Nunca substitui o que já existe.',
      parametros: esquema({ origem: varios, destino: { ...caminho, description: 'Pasta de destino, ou caminho com nome novo' } }, ['origem', 'destino']),
      exige: async (a, c) => loteGrande('origem')(a) ?? executavel('destino')(a) ?? (linhasDe(a.origem).some(comanda) ? 'Outros programas seguem o que está nesse arquivo ou pasta. Confira antes.' : comSegredo(await origens(a, c))), detalhe: detalheDePar,
      executar: async (a, { deposito, sinal }) => {
        const c = deposito.ler().config;
        const pares = (await destinos(await origens(a, c), a, c)).filter(([x, y]) => x !== y);
        if (!pares.length) return { texto: 'Já está nesse lugar.' };
        try {
          return await moverTodos(pares, sinal);
        } catch (e) { return erroDoDisco(e, 'mover'); }
      },
    },
    {
      ...base, autonoma: 'sempre', nome: 'copiar_arquivo', titulo: 'Copiar arquivos',
      descricao: 'Copia arquivos ou pastas. Nunca substitui o que já existe.',
      parametros: esquema({ origem: varios, destino: { ...caminho, description: 'Pasta de destino, ou caminho com nome novo' } }, ['origem', 'destino']),
      exige: async (a, c) => loteGrande('origem')(a) ?? executavel('destino')(a) ?? (linhasDe(a.origem).some(comanda) ? 'Outros programas seguem o que está nesse arquivo ou pasta. Confira antes.' : comSegredo(await origens(a, c))), detalhe: detalheDePar,
      executar: async (a, { deposito, sinal }) => {
        const c = deposito.ler().config;
        const pares = await destinos(await origens(a, c), a, c);
        try {
          const r = await emLote(pares, sinal, (x, y) => copiar(x, y, sinal));
          return { texto: contar('Copiei', r, pares.length), ...(r.feitos.length ? { desfazer: async () => { await lixeira(r.feitos.map((p) => p[1])); return `Mandei as cópias para a Lixeira (${plural(r.feitos.length)}).`; } } : {}) };
        } catch (e) { return erroDoDisco(e, 'copiar'); }
      },
    },
    {
      ...base, autonoma: 'sempre', nome: 'renomear_arquivo', titulo: 'Renomear',
      descricao: 'Troca o nome de um arquivo ou pasta, no mesmo lugar. Sem extensão no nome novo, mantém a atual.',
      parametros: esquema({ caminho, nome: { type: 'string', description: 'Só o nome novo', maxLength: 200 } }, ['caminho', 'nome']),
      detalhe: async (a, c) => `${await lugares.origem(String(a.caminho), c)}\nNome novo: ${String(a.nome)}`,
      exige: async (a, c) => executavel('nome')(a) ?? executavel('caminho')(a) ?? comSegredo([await lugares.origem(String(a.caminho), c)]),
      executar: async (a, { deposito }) => {
        const c = deposito.ler().config;
        const de = await lugares.origem(String(a.caminho), c);
        const nome = String(a.nome).trim();
        if (/[\\/]/.test(nome) || nome === '.' || nome === '..') throw new ErroFerramenta('O nome novo não pode ter barras.');
        const pasta = (await stat(de)).isDirectory();
        const para = lugares.absoluto(join(dirname(de), pasta || extname(nome) ? nome : nome + extname(de)), c);
        await lugares.conferir(para, c);
        // No Windows, trocar só maiúsculas aponta para o mesmo arquivo, e isso pode.
        if (de.toLowerCase() !== para.toLowerCase() && await existe(para)) throw new ErroFerramenta(`Já existe "${basename(para)}" nessa pasta.`);
        try { await rename(de, para); } catch (e) { erroDoDisco(e, 'renomear'); }
        return { texto: `Agora se chama ${basename(para)}.`, resumo: `${basename(de)} virou ${basename(para)}`, rastro: [{ fez: 'moveu', caminho: para, de }], desfazer: async () => { if (de.toLowerCase() !== para.toLowerCase() && await existe(de)) return 'Já existe outro com o nome antigo, então não mexi.'; await rename(para, de); return `Voltou a se chamar ${basename(de)}.`; } };
      },
    },
    {
      ...base, nome: 'apagar_arquivo', titulo: 'Mandar para a Lixeira', nivelMinimo: 'confirmar',
      descricao: 'Manda arquivos ou pastas para a Lixeira. Nunca apaga de vez.',
      parametros: esquema({ origem: varios }, ['origem']),
      exige: async (a, c) => comSegredo(await origens(a, c)),
      detalhe: async (a, c) => {
        const l = await origens(a, c);
        let bytes = 0;
        let arquivos = 0;
        for (const o of l) { const p = await pesar(o); bytes += p.bytes; arquivos += p.arquivos; }
        return `${plural(l.length)} para a Lixeira, ${arquivos === 1 ? '1 arquivo' : `${arquivos} arquivos`}, ${tamanho(bytes)}\n${listaCurta(l)}`;
      },
      executar: async (a, { deposito }) => {
        const l = await origens(a, deposito.ler().config);
        await lixeira(l);
        return { rastro: l.map((c) => ({ fez: 'apagou', caminho: c })), texto: l.length === 1 ? `Mandei ${basename(l[0]!)} para a Lixeira.` : `Mandei ${l.length} itens para a Lixeira.` };
      },
    },
  ];
}
