import { open, opendir, realpath, stat } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative } from 'node:path';
import { esquema } from '../../nucleo/esquema';
import { ErroFerramenta, type Ferramenta } from '../../nucleo/ferramentas/registro';
import { normalizar } from '../../nucleo/texto';
import { estaDentro } from '../caminhos';

const PULAR = new Set(['node_modules', '$recycle.bin', 'system volume information', 'appdata', 'windows', 'program files', 'program files (x86)', 'programdata', '__pycache__', 'venv']);
/** Abrir um destes não executa nada. Programa, script, atalho e arquivo de Office com macro ficam de fora. */
const ABRE = new Set('.txt .md .pdf .csv .json .log .srt .png .jpg .jpeg .webp .gif .bmp .mp4 .mkv .mov .webm .avi .mp3 .wav .m4a .ogg .flac .docx .xlsx .pptx .odt .ods .odp'.split(' '));
const LE = new Set('.txt .md .csv .json .log .srt .vtt .yml .yaml .toml .ini .xml .html .css .js .jsx .ts .tsx .mjs .py .java .c .cpp .h .cs .go .rs .rb .php .sql .sh .ps1'.split(' '));
const SEGREDO = /^\.env|credential|secret|senha|password|token|id_(?:rsa|ed25519|ecdsa)|\.(?:pem|key|p12|pfx|kdbx)$/i;
const MAX_LER = 60_000;

/** Resolve atalhos e links antes de conferir: um link dentro da pasta não pode levar para fora dela. */
export async function dentroDasPastas(caminho: string, pastas: string[]): Promise<string> {
  if (!pastas.length) throw new ErroFerramenta('Nenhuma pasta foi liberada ainda. Escolha as pastas nas configurações.');
  const tentativas = isAbsolute(caminho) ? [caminho] : pastas.map((p) => join(p, caminho));
  for (const t of tentativas) {
    // Confere o texto antes de tocar no disco: só olhar um caminho de rede já conecta no outro computador.
    if (!pastas.some((p) => estaDentro(p, t))) throw new ErroFerramenta('Esse arquivo está fora das pastas liberadas.');
    let real: string;
    try { real = await realpath(t); } catch { continue; }
    for (const p of pastas) {
      try { if (estaDentro(await realpath(p), real)) return real; } catch { /* pasta sumiu */ }
    }
    throw new ErroFerramenta('Esse arquivo está fora das pastas liberadas.');
  }
  throw new ErroFerramenta('Não achei esse arquivo.');
}

export async function buscar(termo: string, pastas: string[], sinal: AbortSignal, prazoMs = 5000): Promise<{ achados: string[]; completo: boolean }> {
  const palavras = normalizar(termo).split(/\s+/).filter(Boolean);
  const fim = Date.now() + prazoMs;
  const fila = [...pastas];
  const achados: Array<{ caminho: string; quando: number }> = [];
  let completo = true;
  while (fila.length) {
    if (sinal.aborted || Date.now() > fim || achados.length >= 200) { completo = false; break; }
    const pasta = fila.shift()!;
    try {
      for await (const e of await opendir(pasta)) {
        if (Date.now() > fim) break;
        if (e.name.startsWith('.') || e.isSymbolicLink()) continue;
        const caminho = join(pasta, e.name);
        if (e.isDirectory()) { if (!PULAR.has(e.name.toLowerCase())) fila.push(caminho); continue; }
        const n = normalizar(e.name);
        if (palavras.every((p) => n.includes(p))) achados.push({ caminho, quando: (await stat(caminho)).mtimeMs });
      }
    } catch { /* sem permissão ou sumiu no meio */ }
  }
  return { achados: achados.sort((a, b) => b.quando - a.quando).slice(0, 10).map((a) => a.caminho), completo };
}

export function ferramentasDeArquivos(abrir: (caminho: string) => Promise<void>): Ferramenta[] {
  const caminho = { type: 'string' as const, description: 'Caminho do arquivo, como veio da busca', maxLength: 1000 };
  return [
    {
      nome: 'buscar_arquivos', titulo: 'Procurar arquivos', grupo: 'arquivos', nivel: 'livre', soLeitura: true,
      descricao: 'Procura arquivos pelo nome, só dentro das pastas que a pessoa liberou.',
      parametros: esquema({ termo: { type: 'string', description: 'Palavras do nome do arquivo', maxLength: 200 } }, ['termo']),
      executar: async (a, { deposito, sinal }) => {
        const pastas = deposito.ler().config.pastasBusca;
        if (!pastas.length) throw new ErroFerramenta('Escolha nas configurações em quais pastas eu posso procurar.');
        const { achados, completo } = await buscar(String(a.termo), pastas, sinal);
        const aviso = completo ? '' : ' Parei no tempo limite, então pode ter mais.';
        if (!achados.length) return { texto: `Não achei nenhum arquivo com "${String(a.termo)}".${aviso}` };
        // Nome de arquivo também é escolhido por outra pessoa, então conta como conteúdo de fora.
        return { externo: true, texto: `Achei ${achados.length}:\n${achados.map((x) => { const r = pastas.find((p) => estaDentro(p, x))!; return `${basename(x)} (${join(basename(r) || r, relative(r, x))})\n${x}`; }).join('\n')}${aviso}` };
      },
    },
    {
      nome: 'abrir_arquivo', titulo: 'Abrir arquivo', grupo: 'arquivos', nivel: 'confirmar',
      descricao: 'Abre um documento, imagem, áudio ou vídeo no programa padrão. Não abre programas nem scripts.',
      parametros: esquema({ caminho }, ['caminho']), detalhe: (a) => String(a.caminho),
      executar: async (a, { deposito }) => {
        const real = await dentroDasPastas(String(a.caminho), deposito.ler().config.pastasBusca);
        if (!ABRE.has(extname(real).toLowerCase())) throw new ErroFerramenta('Esse tipo de arquivo eu não abro, por segurança.');
        await abrir(real);
        return { texto: `Abrindo ${basename(real)}.` };
      },
    },
    {
      nome: 'ler_arquivo', titulo: 'Ler arquivo', grupo: 'arquivos', nivel: 'confirmar', nivelMinimo: 'confirmar', soLeitura: true, sigilosa: true,
      descricao: 'Lê um arquivo de texto. Pede confirmação, porque o conteúdo vai para a IA escolhida.',
      parametros: esquema({ caminho }, ['caminho']),
      detalhe: (a) => String(a.caminho),
      executar: async (a, { deposito }) => {
        const real = await dentroDasPastas(String(a.caminho), deposito.ler().config.pastasBusca);
        if (SEGREDO.test(basename(real))) throw new ErroFerramenta('Esse arquivo parece guardar senha ou chave, então eu não leio.');
        if (!LE.has(extname(real).toLowerCase())) throw new ErroFerramenta('Só leio arquivos de texto.');
        const f = await open(real, 'r');
        try {
          const { size } = await f.stat();
          const { buffer, bytesRead } = await f.read(Buffer.alloc(Math.min(size, MAX_LER)), 0, Math.min(size, MAX_LER), 0);
          return { externo: true, resumo: basename(real), texto: `${buffer.subarray(0, bytesRead).toString('utf8')}${size > MAX_LER ? '\n(arquivo cortado)' : ''}` };
        } finally { await f.close(); }
      },
    },
  ];
}
