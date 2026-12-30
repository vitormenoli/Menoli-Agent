import type { DoServidor } from '../../nucleo/protocolo';
import { ferramentasDeLeitura } from './leitura';
import { open, opendir, stat } from 'node:fs/promises';
import { basename, extname, join, relative, sep } from 'node:path';
import { esquema } from '../../nucleo/esquema';
import { ErroFerramenta, type Ferramenta } from '../../nucleo/ferramentas/registro';
import { normalizar } from '../../nucleo/texto';
import { estaDentro } from '../caminhos';
import type { Acesso, Lugares } from '../lugares';
import { guardaSegredo } from '../segredo';
import { ferramentasDeAssunto, ListaVista } from './assunto';

export const PULAR = new Set(['node_modules', '$recycle.bin', 'system volume information', 'appdata', 'windows', 'program files', 'program files (x86)', 'programdata', '__pycache__', 'venv']);
/** No Mac, estes parecem arquivos, mas são pastas que rodam. */
const PASTA_QUE_RODA = /\.(?:app|workflow|m?pkg|action|prefpane|bundle|plugin|kext|saver|scptd|service|component|qlgenerator|wdgt|xcodeproj)$/i;
/** Abrir um destes não executa nada. Programa, script, atalho e arquivo de Office com macro ficam de fora. */
const ABRE = new Set('.txt .md .pdf .csv .json .log .srt .png .jpg .jpeg .webp .gif .bmp .mp4 .mkv .mov .webm .avi .mp3 .wav .m4a .ogg .flac .docx .xlsx .pptx .odt .ods .odp'.split(' '));
const LE = new Set('.txt .md .csv .json .log .srt .vtt .yml .yaml .toml .ini .xml .html .css .js .jsx .ts .tsx .mjs .py .java .c .cpp .h .cs .go .rs .rb .php .sql .sh .ps1'.split(' '));
const MAX_LER = 60_000;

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

export function ferramentasDeArquivos(abrir: (caminho: string) => Promise<void>, lugares: Lugares, emitir: (m: DoServidor) => void = () => undefined): Ferramenta[] {
  const achar = async (pedido: string, acesso: Acesso): Promise<string> => {
    const r = await lugares.conferir(pedido, acesso);
    if (!r.existe) throw new ErroFerramenta('Não achei esse arquivo.');
    return r.caminho;
  };
  /** "abre a pasta do projeto menoli": sem caminho, procura uma pasta com esse nome. */
  const acharParaAbrir = async (pedido: string, acesso: Acesso): Promise<string> => {
    const r = await lugares.conferir(pedido, acesso).catch((e: unknown) => { if (/[\\/]/.test(pedido)) throw e; return null; });
    if (r?.existe) return r.caminho;
    if (/[\\/]/.test(pedido)) throw new ErroFerramenta('Não achei esse arquivo.');
    const comNome = async (nome: string): Promise<string[]> => {
      const { achados } = await buscar(nome, lugares.raizes(acesso), AbortSignal.timeout(5000), 4000, true);
      const iguais = achados.filter((c) => normalizar(basename(c)) === normalizar(nome));
      return iguais.length ? iguais : achados;
    };
    // "projeto" quase nunca faz parte do nome, então a segunda tentativa é sem ele.
    const semProjeto = pedido.replace(/^projeto\s+(?:d[aeo]\s+)?/i, '');
    let boas = await comNome(pedido);
    if (!boas.length && semProjeto !== pedido) boas = await comNome(semProjeto);
    if (!boas.length) throw new ErroFerramenta(`Não achei "${pedido.slice(0, 80)}".`);
    if (boas.length > 1) throw new ErroFerramenta('Achei mais de uma pasta com esse nome. Peça para eu procurar por ela e me diga qual é.');
    return (await lugares.conferir(boas[0]!, acesso)).caminho;
  };
  const abrirSeguro = async (pedido: string, acesso: Acesso): Promise<string> => {
    const real = await acharParaAbrir(pedido, acesso);
    if ((await stat(real)).isDirectory() ? PASTA_QUE_RODA.test(real) : !ABRE.has(extname(real).toLowerCase())) throw new ErroFerramenta('Esse tipo de arquivo eu não abro, por segurança.');
    await abrir(real);
    return real;
  };
  const vista = new ListaVista();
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
      descricao: 'Abre uma pasta, ou um documento, imagem, áudio ou vídeo no programa padrão. Não abre programas nem scripts.',
      parametros: esquema({ caminho }, ['caminho']), detalhe: (a, c) => acharParaAbrir(String(a.caminho), c),
      executar: async (a, { deposito }) => ({ texto: `Abrindo ${basename(await abrirSeguro(String(a.caminho), deposito.ler().config))}.` }),
    },
    {
      nome: 'ler_arquivo', titulo: 'Ler arquivo', grupo: 'arquivos', nivel: 'confirmar', nivelMinimo: 'confirmar', soLeitura: true, sigilosa: true, autonoma: 'sempre',
      descricao: 'Lê um arquivo de texto. Pede confirmação, porque o conteúdo vai para a IA escolhida.',
      parametros: esquema({ caminho }, ['caminho']),
      detalhe: (a, c) => achar(String(a.caminho), c),
      executar: async (a, { deposito }) => {
        const real = await achar(String(a.caminho), deposito.ler().config);
        if (guardaSegredo(real)) throw new ErroFerramenta('Esse arquivo parece guardar senha ou chave, então eu não leio.');
        if (!LE.has(extname(real).toLowerCase())) throw new ErroFerramenta('Só leio arquivos de texto.');
        const f = await open(real, 'r');
        try {
          const { size } = await f.stat();
          const { buffer, bytesRead } = await f.read(Buffer.alloc(Math.min(size, MAX_LER)), 0, Math.min(size, MAX_LER), 0);
          return { externo: true, resumo: basename(real), texto: `${buffer.subarray(0, bytesRead).toString('utf8')}${size > MAX_LER ? '\n(arquivo cortado)' : ''}` };
        } finally { await f.close(); }
      },
    },
    ...ferramentasDeAssunto(lugares, abrirSeguro, vista),
    ...ferramentasDeLeitura(lugares, vista, buscar, emitir),
  ];
}
