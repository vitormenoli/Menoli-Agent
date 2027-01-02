import type { Achado } from '../../nucleo/atalhos';
import type { DoServidor } from '../../nucleo/protocolo';
import { ferramentasDeLeitura, leitorDeTextos, type LerPdf } from './leitura';
import { open, opendir, readFile, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, sep } from 'node:path';
import { tudoLiberado } from '../../nucleo/autonomo';
import { ehACaptura, pediuAPasta } from '../../nucleo/captura';
import { AVISO_IMAGEM } from '../../nucleo/anexos';
import type { Imagem } from '../../nucleo/provedores/tipos';
import { ErroDeDocumento, PdfSoDeFotos } from '../../nucleo/documentos/erro';
import { lerDocumento, lerPaginasDoPdf } from '../../nucleo/documentos/ler';
import { esquema } from '../../nucleo/esquema';
import { ErroFerramenta, type Ferramenta, type Resultado } from '../../nucleo/ferramentas/registro';
import { asPaginas, lerPaginas, paginasCitadas, pedeParaOlhar } from '../../nucleo/mexerPdf';
import { normalizar } from '../../nucleo/texto';
import { estaDentro } from '../caminhos';
import { lerDeUmaVez } from '../deUmaVez';
import { descomprimir } from '../documentos';
import { pastaDaVez, soPastas, type Acesso, type Lugares } from '../lugares';
import { PAGINAS_POR_VEZ, type OlharPdf } from '../pdfDigitalizado';
import { guardaSegredo } from '../segredo';
import { ferramentasDeAssunto, ListaVista } from './assunto';

export const PULAR = new Set(['node_modules', '$recycle.bin', 'system volume information', 'appdata', 'windows', 'program files', 'program files (x86)', 'programdata', '__pycache__', 'venv']);
/** No Mac, estes parecem arquivos, mas são pastas que rodam. */
const PASTA_QUE_RODA = /\.(?:app|workflow|m?pkg|action|prefpane|bundle|plugin|kext|saver|scptd|service|component|qlgenerator|wdgt|xcodeproj)$/i;
/** Abrir um destes não roda nada no PC: página abre presa no navegador. Programa, script, atalho e arquivo de Office com macro ficam de fora. */
export const ABRE = new Set('.html .htm .svg .txt .md .pdf .csv .json .log .srt .png .jpg .jpeg .webp .gif .bmp .mp4 .mkv .mov .webm .avi .mp3 .wav .m4a .ogg .flac .docx .xlsx .pptx .odt .ods .odp'.split(' '));
const LE = new Set('.txt .md .csv .json .log .srt .vtt .yml .yaml .toml .ini .xml .html .css .js .jsx .ts .tsx .mjs .py .java .c .cpp .h .cs .go .rs .rb .php .sql .sh .ps1'.split(' '));
/** Com macro também dá para ler: a macro não roda aqui. */
const DOCUMENTO: Record<string, string> = { '.docx': '.docx', '.docm': '.docx', '.xlsx': '.xlsx', '.xlsm': '.xlsx', '.pptx': '.pptx', '.pptm': '.pptx', '.pdf': '.pdf' };
const MAX_DOCUMENTO = 40 * 1024 * 1024;
const MAX_LER = 60_000;
/** Daqui para cima, um modelo pequeno perde o fim do arquivo: a página pedida vai na frente. */
const MUITO_TEXTO = 12_000;
/** Uma página que é imagem costuma ter só o número ou o cabeçalho escritos. */
const POUCAS_LETRAS = 60;
const PAGINA = /\.(?:html?|svg)$/i;
const MAX_PAGINA = 2_000_000;
async function comeco(caminho: string, max: number): Promise<string> {
  const f = await open(caminho, 'r');
  try { const { buffer, bytesRead } = await f.read(Buffer.alloc(max), 0, max, 0); return buffer.toString('utf8', 0, bytesRead); } finally { await f.close(); }
}
/** Dockerfile, .vue, .gradle: texto é o que não tem byte zero e é UTF-8 de verdade. */
async function pareceTexto(caminho: string): Promise<boolean> {
  const f = await open(caminho, 'r');
  try {
    const { buffer, bytesRead } = await f.read(Buffer.alloc(8000), 0, 8000, 0);
    const b = buffer.subarray(0, bytesRead);
    // A última letra pode ter ficado pela metade.
    return bytesRead > 0 && !b.includes(0) && !b.toString('utf8').slice(0, -2).includes('\ufffd');
  } finally { await f.close(); }
}
/** Um pedaço com as linhas numeradas, sem carregar um arquivo enorme na memória. */
async function linhasDe(linhas: AsyncIterable<string> | Iterable<string>, comeca: number, quantas: number): Promise<string> {
  const de = Math.max(1, Math.floor(comeca));
  const ate = de + Math.min(400, Math.max(1, Math.floor(quantas))) - 1;
  const saida: string[] = [];
  let n = 0;
  let letras = 0;
  let mais = false;
  for await (const l of linhas) {
    if (++n < de) continue;
    if (n > ate || letras > 11_000) { mais = true; break; }
    const t = `${n}: ${l.length > 1000 ? `${l.slice(0, 1000)}…` : l}`;
    letras += t.length + 1;
    saida.push(t);
  }
  if (!saida.length) throw new ErroFerramenta(`Esse arquivo só tem ${n} ${n === 1 ? 'linha' : 'linhas'}.`);
  return `${saida.join('\n')}${mais ? `\n(continua na linha ${de + saida.length})` : ''}`;
}
/** Link que a pessoa clica não conta, nem as fontes do Google. O resto que sai do PC ao abrir, conta. */
export function paginaFalaSozinha(html: string): boolean {
  const t = html.replace(/<a\s[^>]*>/gi, '').replace(/https?:\/\/(?:fonts\.(?:googleapis|gstatic)\.com|(?:www\.)?w3\.org)(?=[/"'\s)])/gi, '');
  return /\b(?:https?|wss?):|["'(=\s]\/\/[\w.-]+\.[a-z]{2,}|\b(?:fetch|sendBeacon|XMLHttpRequest|WebSocket|EventSource|RTCPeerConnection|importScripts|atob|fromCharCode|eval)\b|\bimport\s*\(|http-equiv\s*=\s*["']?refresh/i.test(t);
}

export async function buscar(termo: string, pastas: string[], sinal: AbortSignal, prazoMs = 5000, soPastas = false): Promise<{ achados: string[]; completo: boolean }> {
  const palavras = normalizar(termo).split(/\s+/).filter(Boolean);
  const fim = Date.now() + prazoMs;
  const fila = [...pastas];
  const vistas = new Set<string>();
  const achados: Array<{ caminho: string; quando: number }> = [];
  let completo = true;
  while (fila.length) {
    if (sinal.aborted || Date.now() > fim || achados.length >= 200) { completo = false; break; }
    const pasta = fila.shift()!;
    if (vistas.has(pasta.toLowerCase())) continue;
    vistas.add(pasta.toLowerCase());
    try {
      for await (const e of await opendir(pasta)) {
        if (Date.now() > fim) break;
        if (e.name.startsWith('.') || e.isSymbolicLink()) continue;
        const caminho = join(pasta, e.name);
        const ehPasta = e.isDirectory();
        if (ehPasta && PULAR.has(e.name.toLowerCase())) continue;
        if (ehPasta) fila.push(caminho); else if (soPastas) continue;
        const n = normalizar(e.name);
        // A barra no fim diz que é uma pasta.
        if (palavras.every((p) => n.includes(p))) achados.push({ caminho: ehPasta ? caminho + sep : caminho, quando: (await stat(caminho)).mtimeMs });
      }
    } catch { /* sem permissão ou sumiu no meio */ }
  }
  return { achados: achados.sort((a, b) => b.quando - a.quando).slice(0, 10).map((a) => a.caminho), completo };
}

/** Para o @ do campo: o que tem um nome parecido, sem mostrar o que guarda senha. */
export async function procurarNomes(busca: string, pastas: string[], lugares: Lugares, sinal: AbortSignal): Promise<Achado[]> {
  await lugares.preparar();
  const { achados } = await buscar(busca, pastas, sinal, 1500);
  return achados.filter((c) => !guardaSegredo(c) && !lugares.fechado(c)).map((c) => ({ caminho: c.endsWith(sep) ? c.slice(0, -1) : c, pasta: c.endsWith(sep) }));
}

/** O texto de um arquivo que a pessoa disse pelo nome. */
export const textoPeloNome = (lugares: Lugares, vista: ListaVista, lerPdf?: LerPdf): ReturnType<typeof leitorDeTextos> => leitorDeTextos(lugares, vista, buscar, lerPdf);

/** As páginas que já foram como imagem em cada pedido, para a mesma não ir de novo a cada pedaço lido. */
const jaOlhou = new WeakMap<AbortSignal, Set<string>>();
/** As páginas que a IA pediu pelo número, contando do zero. */
function paginasPedidas(dito: string, total: number): number[] {
  try { return [...new Set(lerPaginas(dito, total))]; } catch (e) { throw (e as Error).name === 'ErroDePdf' ? new ErroFerramenta((e as Error).message) : e; }
}
export function ferramentasDeArquivos(abrir: (caminho: string) => Promise<void>, lugares: Lugares, vista = new ListaVista(), emitir: (m: DoServidor) => void = () => undefined, criados: (busca: string) => string[] = () => [], olharPdf?: OlharPdf, lerPdf?: LerPdf): Ferramenta[] {
  const achar = async (pedido: string, acesso: Acesso): Promise<string> => {
    const r = await lugares.conferir(pedido, acesso);
    if (!r.existe) throw new ErroFerramenta('Não achei esse arquivo.');
    return r.caminho;
  };
  /** O texto de um PDF, dizendo de que página é cada parte. A página pedida que o texto não conta vai junto como imagem. */
  const lerOPdf = async (bytes: Buffer, nome: string, ve: boolean, pedaco: readonly [number, number] | null, pedido: string, sinal: AbortSignal, pagina = ''): Promise<Resultado> => {
    const paginas = lerPaginasDoPdf(bytes, descomprimir), total = paginas.length, so = pagina ? paginasPedidas(pagina, total) : null, vazias = (so ?? paginas.map((_, i) => i)).filter((i) => !paginas[i]);
    const marcadas = total === 1 ? paginas : paginas.map((p, i) => `[Página ${i + 1} de ${total}]\n${p || '(sem texto: é só imagem)'}`), inteiro = marcadas.join('\n\n');
    const citadas = so ?? (total > 1 ? paginasCitadas(pedido, total) : []), comeca = !so && !pedaco && inteiro.length > MUITO_TEXTO ? citadas[0] ?? 0 : 0, texto = (so ? so.map((i) => marcadas[i]!) : marcadas.slice(comeca)).join('\n\n');
    const r: Resultado = { externo: true, resumo: nome, texto: pedaco ? await linhasDe(inteiro.split('\n'), ...pedaco) : `${texto.slice(0, MAX_LER)}${texto.length > MAX_LER ? '\n(arquivo cortado)' : ''}` };
    if (comeca) r.texto += `\n(Aqui vai da página ${comeca + 1}, que é a do pedido, em diante. O começo vem com linha 1.)`;
    if (!ve || !olharPdf) return r;
    const ja = jaOlhou.get(sinal) ?? new Set<string>(), chave = (i: number): string => `${nome}|${bytes.length}|${i}`;
    jaOlhou.set(sinal, ja);
    const olhar = (citadas.length ? citadas : total === 1 ? [0] : []).filter((i) => !ja.has(chave(i))).filter((i) => paginas[i]!.replace(/[^\p{L}\p{N}]/gu, '').length < POUCAS_LETRAS || pedeParaOlhar(pedido)).slice(0, PAGINAS_POR_VEZ), vistas: number[] = [], imagens: Imagem[] = [];
    for (const i of olhar) {
      try { const v = await olharPdf(bytes, i + 1, 1, sinal); if (v.imagens[0]) { vistas.push(i); imagens.push(v.imagens[0]); ja.add(chave(i)); } } catch (e) { if (sinal.aborted) throw e; }
    }
    // "Sem texto: é só imagem" ao lado da imagem fazia uma IA pequena responder que não tinha nada escrito nela.
    for (const i of vistas) r.texto = r.texto.replace(new RegExp(`(\\[Página ${i + 1} de ${total}\\]\\n(?:\\d+: )?)\\(sem texto: é só imagem\\)`), '$1(o que está nesta página vai na imagem da próxima mensagem)');
    const faltam = vazias.filter((i) => !ja.has(chave(i)));
    const nota = [
      ...(imagens.length ? [`A imagem d${asPaginas(vistas)} vem na próxima mensagem: responda pelo que ela mostra.`] : []),
      ...(faltam.length ? [`${asPaginas(faltam).replace(/^a/, 'A')} ${faltam.length === 1 ? 'não tem' : 'não têm'} texto, só imagem. Não adivinhe o que está lá: olhe com ver_imagem, dizendo caminho e pagina, ou conte para a pessoa que ${faltam.length === 1 ? 'essa página ficou' : 'essas páginas ficaram'} de fora.`] : []),
      ...(imagens.length || faltam.length || pedaco ? [] : ['Daqui você só recebe o texto do PDF. Se a resposta depender de um gráfico, figura, carimbo ou de como a página ficou, olhe a página com ver_imagem, dizendo caminho e pagina.']),
    ].join(' ');
    return { ...r, ...(imagens.length ? { imagens, legenda: `${nome}: ${asPaginas(vistas)}${vistas.length > 1 ? ', na ordem' : ''}. ${AVISO_IMAGEM}` } : {}), ...(nota ? { notaDoApp: nota } : {}) };
  };
  /** Um PDF digitalizado: a IA olha as páginas, algumas de cada vez. */
  const olharPaginas = async (bytes: Buffer, nome: string, ve: boolean, pedaco: readonly [number, number] | null, sinal: AbortSignal): Promise<Resultado> => {
    if (!ve || !olharPdf) throw new ErroFerramenta('Esse PDF é digitalizado, só com a foto das páginas, e a IA em uso não recebe imagens. Escolha outra em Configurações, na aba Cérebro.');
    const de = Math.max(1, Math.round(pedaco?.[0] ?? 1)), r = await olharPdf(bytes, de, pedaco && pedaco[1] <= 8 ? pedaco[1] : PAGINAS_POR_VEZ, sinal);
    if (de > r.total) throw new ErroFerramenta(`Esse PDF tem ${r.total} ${r.total === 1 ? 'página' : 'páginas'}.`);
    const ultima = Math.max(...r.vistas, ...r.cegas), quais = asPaginas(r.vistas.map((p) => p - 1));
    return {
      externo: true, imagens: r.imagens, resumo: nome, legenda: `${nome}: ${quais}, na ordem. ${AVISO_IMAGEM}`,
      texto: [`${nome} é digitalizado: só tem a foto das páginas. São ${r.total}, e ${quais} ${r.vistas.length === 1 ? 'vem' : 'vêm'} na próxima mensagem. O que não der para ler com certeza, diga que não deu, sem adivinhar.`,
        ...(r.cegas.length ? [`Não consegui abrir ${asPaginas(r.cegas.map((p) => p - 1))}.`] : []), ...(ultima < r.total ? [`Para continuar, leia de novo com linha ${ultima + 1}: aqui, linha é a página.`] : de === 1 && !r.cegas.length ? ['O arquivo acaba aí: o que não estiver nessas páginas não está nele.'] : [])].join('\n'),
    };
  };
  /** O que ele mesmo criou, do mais novo para o mais antigo, se ainda estiver lá e em lugar liberado. */
  const criado = async (busca: string, acesso: Acesso, serve: (c: string) => boolean = () => true): Promise<string | null> => {
    for (const c of criados(busca).slice(0, 30)) {
      const r = serve(c) ? await lugares.conferir(c, acesso).catch(() => null) : null;
      if (r?.existe) return r.caminho;
    }
    return null;
  };
  /** "abre o print": o último, e não o que tiver a palavra no nome. */
  const criadoPor = (busca: string, acesso: Acesso) => { const captura = ehACaptura(busca); return captura ? criado('', acesso, (c) => captura(basename(c))) : criado(busca, acesso); };
  /** "abre a pasta dos prints" depois de apagar todos: a pasta continua lá. */
  const pastaDasCapturas = async (busca: string, acesso: Acesso): Promise<string | null> => {
    if (!ehACaptura(busca)) return null;
    const mae = (await lugares.deCostume()).find((l) => l.nome === (/^grava/i.test(busca) ? 'Vídeos' : 'Imagens'));
    const r = mae && await lugares.conferir(join(mae.caminho, 'Menoli'), acesso).catch(() => null);
    return r?.existe ? r.caminho : null;
  };
  const semFim = (c: string) => normalizar(basename(c, extname(c)));
  /** "abre a pasta do projeto menoli" ou "abre o padaria.html": sem caminho, procura pelo nome. */
  const procurarParaAbrir = async (pedido: string, acesso: Acesso): Promise<string> => {
    const r = await lugares.conferir(pedido, acesso).catch((e: unknown) => { if (/[\\/]/.test(pedido)) throw e; return null; });
    if (r?.existe) return r.caminho;
    if (/[\\/]/.test(pedido)) throw new ErroFerramenta('Não achei esse arquivo.');
    const mesmoNome = (c: string) => normalizar(basename(c)) === normalizar(pedido) || semFim(c) === normalizar(pedido);
    const meu = await criado('', acesso, mesmoNome);
    if (meu) return meu;
    const olhar = async (nome: string, onde: string[], pastas: boolean) => (await buscar(nome, onde, AbortSignal.timeout(5000), 4000, pastas)).achados;
    // "projeto" quase nunca faz parte do nome, então a segunda tentativa é sem ele. Quem tem ".pdf" no nome não é pasta.
    const nomes = extname(pedido).length > 1 ? [] : [...new Set([pedido, pedido.replace(/^projeto\s+(?:d[aeo]\s+)?/i, '')])];
    const pastas = async (onde: string[], soIguais: boolean): Promise<string[]> => {
      for (const nome of nomes) {
        const achadas = await olhar(nome, onde, true);
        const iguais = achadas.filter((c) => normalizar(basename(c)) === normalizar(nome));
        if (iguais.length || (!soIguais && achadas.length)) return iguais.length ? iguais : achadas;
      }
      return [];
    };
    const arquivos = async (onde: string[]) => (await olhar(pedido, onde, false)).filter(mesmoNome);
    // Primeiro Documentos, Downloads e as outras de costume. O disco inteiro leva segundos.
    const raizes = lugares.raizes(acesso);
    const perto = soPastas(acesso) ? raizes : (await lugares.deCostume()).map((p) => p.caminho);
    let [dirs, arqs] = await Promise.all([pastas(perto, true), arquivos(perto)]);
    if (!dirs.length && !arqs.length) [dirs, arqs] = await Promise.all([pastas(raizes, false), perto === raizes ? [] : arquivos(raizes)]);
    if (!dirs.length && arqs.length > 1) {
      vista.guardar(arqs.slice(0, 5));
      throw new ErroFerramenta(`Achei mais de um:\n${arqs.slice(0, 5).map((c, i) => `${i + 1}. ${c}`).join('\n')}\nDiga "abre o 1", por exemplo.`);
    }
    const boas = dirs.length ? dirs : arqs;
    if (!boas.length) throw new ErroFerramenta(`Não achei "${pedido.slice(0, 80)}".`);
    if (boas.length > 1) throw new ErroFerramenta('Achei mais de uma pasta com esse nome. Peça para eu procurar por ela e me diga qual é.');
    return (await lugares.conferir(boas[0]!, acesso)).caminho;
  };
  /** O cartão, a conferência e a ação perguntam o mesmo em seguida. Procurar no disco uma vez basta. */
  let ultimo: { chave: string; caminho: string; ate: number } | null = null;
  const acharParaAbrir = async (pedido: string, acesso: Acesso): Promise<string> => {
    const chave = JSON.stringify([pedido, pastaDaVez(), acesso.acessoArquivos, acesso.pastasBusca, tudoLiberado(acesso)]);
    if (ultimo?.chave === chave && Date.now() < ultimo.ate) {
      const r = await lugares.conferir(ultimo.caminho, acesso).catch(() => null);
      if (r?.existe) return r.caminho;
    }
    const caminho = await procurarParaAbrir(pedido, acesso);
    ultimo = { chave, caminho, ate: Date.now() + 120_000 };
    return caminho;
  };
  const podeRodar = async (real: string): Promise<boolean> => ((await stat(real)).isDirectory() ? PASTA_QUE_RODA.test(real) : !ABRE.has(extname(real).toLowerCase()));
  /** Pergunta até com "Permitir tudo": um site ou arquivo lido pode ter pedido para a IA abrir um programa, ou uma página que manda dados embora. */
  const rodarDeFora = async (real: string, externo: boolean): Promise<string | null> => {
    if (!externo) return null;
    if (await podeRodar(real)) return 'Esse arquivo pode rodar sozinho, e a conversa tem conteúdo de fora. Confira se foi você que pediu.';
    return PAGINA.test(real) && paginaFalaSozinha(await comeco(real, MAX_PAGINA)) ? 'Esta página conversa com a internet assim que abre, e a conversa tem conteúdo de fora. Confira se foi você que pediu.' : null;
  };
  const abrirSeguro = async (pedido: string, acesso: Acesso): Promise<string> => {
    const real = await acharParaAbrir(pedido, acesso);
    if (!tudoLiberado(acesso) && await podeRodar(real)) throw new ErroFerramenta('Esse tipo de arquivo eu só abro com o "Permitir tudo" ligado, porque ele pode rodar sozinho. Posso abrir a pasta dele.');
    await abrir(real);
    return real;
  };
  /** A pasta em que o arquivo está. Uma pasta abre ela mesma. */
  const abrirAPasta = async (real: string, acesso: Acesso): Promise<string> => {
    if ((await stat(real)).isDirectory()) return `Abrindo a pasta ${basename(await abrirSeguro(real, acesso))}.`;
    const pasta = await abrirSeguro(dirname(real), acesso);
    return `Abrindo a pasta ${basename(pasta) || pasta}, onde está ${basename(real)}.`;
  };
  const caminho = { type: 'string' as const, description: 'Caminho do arquivo, como veio da busca', maxLength: 1000 };
  return [
    {
      nome: 'buscar_arquivos', titulo: 'Procurar arquivos e pastas', grupo: 'arquivos', nivel: 'livre', soLeitura: true,
      descricao: 'Procura arquivos e pastas pelo nome, só onde a pessoa liberou. Se ela só souber o assunto, use achar_por_assunto.',
      parametros: esquema({ termo: { type: 'string', description: 'Palavras do nome', maxLength: 200 } }, ['termo']),
      executar: async (a, { deposito, sinal }) => {
        await lugares.preparar();
        const pastas = lugares.raizes(deposito.ler().config);
        if (!pastas.length) throw new ErroFerramenta('Escolha nas configurações em quais pastas eu posso procurar.');
        const { achados, completo } = await buscar(String(a.termo), pastas, sinal);
        vista.guardar(achados);
        const aviso = completo ? '' : ' Parei no tempo limite, então pode ter mais.';
        if (!achados.length) return { texto: `Não achei nada com o nome "${String(a.termo)}".${aviso}` };
        // Nome de arquivo também é escolhido por outra pessoa, então conta como conteúdo de fora.
        return { externo: true, fala: `${achados.length === 1 ? 'Achei 1 item' : `Achei ${achados.length} itens`}. Está na tela.`, texto: `Achei ${achados.length}:\n${achados.map((x, i) => { const r = pastas.find((p) => estaDentro(p, x))!; return `${i + 1}. ${basename(x)} (${join(basename(r) || r, relative(r, x))})\n${x}`; }).join('\n')}${aviso}` };
      },
    },
    {
      nome: 'abrir_arquivo', titulo: 'Abrir arquivo ou pasta', grupo: 'arquivos', nivel: 'confirmar', autonoma: 'sempre',
      descricao: 'Abre uma pasta, documento, página HTML, imagem, áudio ou vídeo no programa padrão, pelo caminho ou só pelo nome. Programas e scripts, só com "Permitir tudo" ligado.',
      parametros: esquema({ caminho }, ['caminho']), detalhe: (a, c) => acharParaAbrir(String(a.caminho), c),
      exigeSempre: async (a, c, q) => (q.externo ? rodarDeFora(await acharParaAbrir(String(a.caminho), c), true) : null),
      executar: async (a, { deposito, origem, pedido }) => {
        const { config } = deposito.ler();
        // Só da IA: na regra, "abre a pasta X" já traz o nome da pasta.
        if (origem === 'ia' && pediuAPasta(pedido)) return { texto: await abrirAPasta(await acharParaAbrir(String(a.caminho), config), config) };
        return { texto: `Abrindo ${basename(await abrirSeguro(String(a.caminho), config))}.` };
      },
    },
    {
      nome: 'ler_arquivo', titulo: 'Ler arquivo', grupo: 'arquivos', nivel: 'confirmar', nivelMinimo: 'confirmar', soLeitura: true, sigilosa: true, autonoma: 'sempre',
      descricao: 'Lê um arquivo de texto, de código, Word, Excel, PowerPoint ou PDF. Pede confirmação, porque o conteúdo vai para a IA escolhida. Para um arquivo grande, diga a linha em que começa: aí as linhas vêm numeradas.',
      parametros: esquema({ caminho, pagina: { type: 'string', description: 'Só estas páginas de um PDF, como 9 ou 2-4' }, linha: { type: 'number', description: 'Começa nesta linha' }, quantas: { type: 'number', description: 'Quantas linhas, até 400. Sem isto, 200' } }, ['caminho']),
      detalhe: (a, c) => achar(String(a.caminho), c),
      deUmaVez: async (a, c, trabalho) => lerDeUmaVez(await achar(String(a.caminho), c), trabalho),
      executar: async (a, { deposito, origem, pedido, sinal }) => {
        const real = await achar(String(a.caminho), deposito.ler().config);
        if (guardaSegredo(real)) throw new ErroFerramenta('Esse arquivo parece guardar senha ou chave, então eu não leio.');
        const tipo = extname(real).toLowerCase();
        const pagina = tipo === '.pdf' ? String(a.pagina ?? '') : '', pedaco = !pagina && (a.linha !== undefined || a.quantas !== undefined) ? [Number(a.linha ?? 1), Number(a.quantas ?? 200)] as const : null;
        if (DOCUMENTO[tipo]) {
          if ((await stat(real)).size > MAX_DOCUMENTO) throw new ErroFerramenta('Esse arquivo é grande demais para eu ler.');
          const bytes = await readFile(real);
          try {
            if (tipo === '.pdf') return await lerOPdf(bytes, basename(real), origem === 'ia' && deposito.ler().config.cerebro !== 'opencode', pedaco, origem === 'ia' ? pedido : '', sinal, pagina);
            const texto = lerDocumento(bytes, DOCUMENTO[tipo], descomprimir);
            return { externo: true, resumo: basename(real), texto: pedaco ? await linhasDe(texto.split('\n'), ...pedaco) : `${texto.slice(0, MAX_LER)}${texto.length > MAX_LER ? '\n(arquivo cortado)' : ''}` };
          } catch (e) {
            if (e instanceof PdfSoDeFotos) {
              // Ainda não se sabe quantas páginas ele tem: vai da primeira pedida até onde elas seguem uma à outra.
              const so = pagina ? paginasPedidas(pagina, 99_999) : [], pula = so.findIndex((p, i) => p !== so[0]! + i);
              return olharPaginas(bytes, basename(real), origem === 'ia' && deposito.ler().config.cerebro !== 'opencode', so.length ? [so[0]! + 1, pula < 0 ? so.length : pula] : pedaco, sinal);
            }
            if (e instanceof ErroDeDocumento) throw new ErroFerramenta(e.message);
            throw e;
          }
        }
        if (!LE.has(tipo) && !await pareceTexto(real)) throw new ErroFerramenta(/^\.(?:doc|xls|ppt)$/.test(tipo) ? `Esse é o formato antigo, que eu não abro. Abra o arquivo e salve como ${tipo}x.` : 'Eu leio textos, códigos, Word, Excel, PowerPoint e PDF. Esse tipo de arquivo, não.');
        const f = await open(real, 'r');
        try {
          if (pedaco) return { externo: true, resumo: basename(real), texto: await linhasDe(f.readLines({ encoding: 'utf8', autoClose: false }), ...pedaco) };
          const { size } = await f.stat();
          const { buffer, bytesRead } = await f.read(Buffer.alloc(Math.min(size, MAX_LER)), 0, Math.min(size, MAX_LER), 0);
          return { externo: true, resumo: basename(real), texto: `${buffer.subarray(0, bytesRead).toString('utf8')}${size > MAX_LER ? '\n(arquivo cortado)' : ''}` };
        } finally { await f.close(); }
      },
    },
    {
      nome: 'abrir_criado', titulo: 'Abrir o que eu criei', grupo: 'arquivos', nivel: 'livre', autonoma: 'sempre',
      descricao: 'Abre um arquivo ou pasta que você mesmo criou, desta ou de outra conversa. Use quando a pessoa disser "abre o arquivo que você criou" ou "abre ele" logo depois de criar. Se ela pedir a PASTA, mande pasta: true, e nunca abra o arquivo no lugar.',
      parametros: esquema({ busca: { type: 'string', description: 'Nome ou assunto. Vazio abre o último que você criou. "print" e "gravação" abrem o último da tela', maxLength: 200 }, pasta: { type: 'boolean', description: 'Abre a pasta em que ele está, em vez do arquivo' } }),
      exigeSempre: async (a, c, q) => { const qual = q.externo && a.pasta !== true ? await criadoPor(String(a.busca ?? '').trim(), c) : null; return qual ? rodarDeFora(qual, true) : null; },
      executar: async (a, { deposito, pedido }) => {
        const config = deposito.ler().config;
        const busca = String(a.busca ?? '').trim();
        const qual = await criadoPor(busca, config) ?? (a.pasta === true ? await pastaDasCapturas(busca, config) : null);
        if (!qual) throw new ErroFerramenta(busca ? `Não achei nada que eu tenha criado com "${busca.slice(0, 80)}". Diga "o que você já criou?" para ver a lista.` : 'Ainda não criei nenhum arquivo que continue no lugar.');
        // Mesmo que a IA esqueça: quem pediu a pasta não quer a foto aberta na cara.
        if (a.pasta === true || pediuAPasta(pedido)) return { texto: await abrirAPasta(qual, config) };
        return { texto: `Abrindo ${basename(await abrirSeguro(qual, config))}.` };
      },
    },
    ...ferramentasDeAssunto(lugares, abrirSeguro, vista, rodarDeFora),
    ...ferramentasDeLeitura(lugares, vista, buscar, emitir, lerPdf),
  ];
}
