import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readdir, realpath } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { esquema } from '../../nucleo/esquema';
import { lerEscolha, type Grupo } from '../../nucleo/faxina';
import { ErroFerramenta, type Ferramenta } from '../../nucleo/ferramentas/registro';
import type { Acesso, Lugares } from '../lugares';
import { guardaSegredo } from '../segredo';
import { PULAR } from './arquivos';
import { tamanho } from './mexer';

const lista = (t: string) => new Set(t.split(' '));
/** Vídeo nunca entra na faxina: pode ser a única cópia de uma gravação. */
const VIDEO = lista('.mp4 .mkv .mov .avi .webm .m4v .mts .m2ts .ts .mxf .wmv .flv .mpg .mpeg .3gp .braw .r3d .insv .vob .ogv');
const PROJETO_DE_EDITOR = lista('.prproj .drp .drt .dra .aep .aepx .aup .aup3 .blend .kdenlive .fcpxml .fcpbundle .imovielibrary .veg .vegas .mlt .osp .capcut .camproj .tscproj .wfp .als .flp .cpr .logicx .ptx .rpp .song .c4d .max .ma .mb .spp .xcf .kra .indd .psb');
/** O CapCut guarda o projeto em uma pasta com estes nomes. */
const NOME_DE_PROJETO = lista('draft_content.json draft_info.json draft_meta_info.json');
const MIDIA = lista('.jpg .jpeg .png .webp .gif .bmp .tif .tiff .heic .raw .cr2 .cr3 .nef .arw .dng .svg .psd .ai .exr .hdr .mp3 .wav .flac .m4a .aac .ogg .aif .aiff .srt .vtt .fbx .obj .glb .gltf .abc .cube');
/** Só estes contam como repetidos. Programa e código costumam precisar das cópias que têm. */
const PESSOAL = lista('.jpg .jpeg .png .webp .gif .bmp .tif .tiff .heic .raw .cr2 .cr3 .nef .arw .dng .psd .ai .mp3 .wav .flac .m4a .aac .ogg .pdf .doc .docx .xls .xlsx .ppt .pptx .odt .ods .odp .epub .zip .rar .7z .iso');
const INSTALADOR = lista('.exe .msi .msix .appx .dmg .pkg .deb .rpm .appimage .iso .zip .rar .7z .gz .tgz .xz .tar');
/** Disco virtual, banco de dados, caixa de e-mail e parte de programa: grandes, mas alguém está usando. */
const EM_USO = lista('.vhd .vhdx .vdi .vmdk .qcow2 .img .db .sqlite .sqlite3 .mdb .accdb .mdf .ldf .pst .ost .dll .sys .so .dylib .pak .ucas .utoc .wad .vpk .bundle .assets');
const PROGRAMA = /^(?:package\.json|pyproject\.toml|requirements\.txt|cargo\.toml|go\.mod|composer\.json|pom\.xml|build\.gradle|gemfile|unins\d+\.exe)$|\.(?:dll|dylib|so|sln|csproj|uproject|xcodeproj)$/i;

const DIA = 86_400_000;
const RECENTE = 7 * DIA;
const VELHO = 30 * DIA;
const VALE = 15 * 60_000;
const MIN_REPETIDO = 100 * 1024;
const MIN_GRANDE = 50 * 1024 * 1024;
const MAX_ITENS = 300_000;
const MAX_CANDIDATOS = 60_000;
const MOSTRA = 15;
const POR_GRUPO = 40;

interface Arquivo { caminho: string; bytes: number; mudou: number; /** Serve para ver se é o mesmo arquivo na hora de limpar. */ marca: string }
export interface Item extends Arquivo { grupo: Grupo; n: number; /** De um repetido, a cópia que continua no lugar. */ fica?: Arquivo }
export interface Relatorio { itens: Item[]; videos: number; completo: boolean; cortado: boolean }

interface Estado { size: number; mtimeMs: number; ctimeMs: number; birthtimeMs: number }
// Um arquivo baixado ou copiado hoje pode trazer a data antiga, então vale a mais nova.
const mudou = (s: Estado): number => Math.max(s.mtimeMs, s.ctimeMs, s.birthtimeMs);
const marca = (s: Estado): string => `${s.size}|${s.mtimeMs}|${s.ctimeMs}`;

type Cerca = 'git' | 'editor' | 'programa' | null;
function cercaDe(nomes: string[]): Cerca {
  if (nomes.some((n) => n.toLowerCase() === '.git')) return 'git';
  if (nomes.some((n) => PROJETO_DE_EDITOR.has(extname(n).toLowerCase()) || NOME_DE_PROJETO.has(n.toLowerCase()))) return 'editor';
  return nomes.some((n) => PROGRAMA.test(n)) ? 'programa' : null;
}
const pastaPulada = (nome: string): boolean => PULAR.has(nome.toLowerCase()) || nome.startsWith('.') || PROJETO_DE_EDITOR.has(extname(nome).toLowerCase()) || /\.(?:app|photoslibrary|bundle|framework)$/i.test(nome);

/** Documentos, Downloads, a casa e o começo dos discos juntam de tudo: um projeto solto ali não fecha o resto. */
async function pastasGerais(lugares: Lugares): Promise<Set<string>> {
  const l = [...lugares.raizes({ acessoArquivos: 'pc', pastasBusca: [] }), ...(await lugares.deCostume()).map((x) => x.caminho)];
  return new Set((await Promise.all(l.map((p) => realpath(p).catch(() => p)))).concat(l).map((p) => p.toLowerCase()));
}

const reaisDe = async (lugares: Lugares, acesso: Acesso): Promise<string[]> => (await Promise.all(lugares.raizes(acesso).map((p) => realpath(p).catch(() => null)))).filter((p): p is string => p !== null);

/**
 * O que impede de mexer neste item agora, olhando a pasta dele e todas as de cima. Acima do que a pessoa liberou,
 * só repositório e projeto de editor contam: um arquivo de programa solto lá em cima não diz nada sobre a pasta.
 */
async function protegido(caminho: string, gerais: Set<string>, vistas: Map<string, Cerca>, liberada: (p: string) => boolean): Promise<boolean> {
  for (let p = dirname(caminho), perto = true; ; perto = false) {
    if (!vistas.has(p)) vistas.set(p, cercaDe(await readdir(p).catch(() => [])));
    const c = vistas.get(p)!;
    if (c === 'git') return true;
    if (c && !gerais.has(p.toLowerCase()) && (c === 'editor' || liberada(p))) return true;
    if (c === 'editor' && perto && MIDIA.has(extname(caminho).toLowerCase())) return true;
    if (dirname(p) === p) return false;
    p = dirname(p);
  }
}

async function resumoDe(caminho: string, bytes: number, inteiro: boolean, sinal: AbortSignal): Promise<string> {
  const h = createHash('sha256');
  for await (const pedaco of createReadStream(caminho, { signal: sinal, ...(inteiro ? {} : { end: Math.min(bytes, 65_536) - 1 }) })) h.update(pedaco as Buffer);
  return h.digest('hex');
}

/** Só olha. Não segue atalhos, não abre o que está só na nuvem e para no prazo. */
export async function analisar(lugares: Lugares, acesso: Acesso, sinal: AbortSignal, agora = Date.now(), prazoMs = 20_000): Promise<Relatorio> {
  await lugares.preparar();
  const fim = Date.now() + prazoMs;
  const fimDaAndada = Date.now() + prazoMs * 0.6;
  const gerais = await pastasGerais(lugares);
  const downloads = await Promise.all((await lugares.deCostume()).filter((x) => x.nome === 'Downloads').map((x) => realpath(x.caminho).catch(() => x.caminho)));
  const reais = await reaisDe(lugares, acesso);
  const arquivos: Arquivo[] = [];
  const vazias: Arquivo[] = [];
  const pastasVistas = new Set<string>();
  let completo = true;
  let videos = 0;
  let vistos = 0;
  const acabou = () => { if (sinal.aborted || Date.now() > fimDaAndada || vistos > MAX_ITENS || arquivos.length > MAX_CANDIDATOS) completo = false; return !completo; };

  /** Devolve se a pasta está vazia de verdade, com todas as de dentro. */
  const andar = async (pasta: string, fundo: number): Promise<boolean> => {
    if (acabou() || fundo > 60 || pastasVistas.has(pasta)) return false;
    pastasVistas.add(pasta);
    let itens;
    try { itens = await readdir(pasta, { withFileTypes: true }); } catch { return false; }
    const geral = gerais.has(pasta.toLowerCase());
    const cerca = cercaDe(itens.map((e) => e.name));
    if (cerca === 'git' || (cerca && !geral)) return false;
    // Uma pasta que a pessoa liberou fica, mesmo vazia.
    let vazia = true;
    const vaziasDaqui: string[] = [];
    const soltos: string[] = [];
    for (const e of itens) {
      vistos++;
      const c = join(pasta, e.name);
      if (!e.isDirectory()) { vazia = false; if (e.isFile()) soltos.push(e.name); continue; }
      if (e.isSymbolicLink() || pastaPulada(e.name) || lugares.fechado(c)) { vazia = false; continue; }
      if (await andar(c, fundo + 1)) vaziasDaqui.push(c); else vazia = false;
    }
    for (let i = 0; i < soltos.length && !acabou(); i += 32) {
      await Promise.all(soltos.slice(i, i + 32).map(async (nome) => {
        const ext = extname(nome).toLowerCase();
        const caminho = join(pasta, nome);
        const s = await lstat(caminho).catch(() => null);
        if (!s?.isFile()) return;
        const naNuvem = s.blocks === 0 && s.size > 4096;
        if (VIDEO.has(ext)) { if (!naNuvem) videos += s.size; return; }
        if (naNuvem || s.size < MIN_REPETIDO || s.nlink > 1 || agora - mudou(s) < RECENTE) return;
        if (EM_USO.has(ext) || PROJETO_DE_EDITOR.has(ext) || nome.startsWith('.') || (cerca === 'editor' && MIDIA.has(ext)) || guardaSegredo(caminho) || lugares.fechado(caminho)) return;
        arquivos.push({ caminho, bytes: s.size, mudou: mudou(s), marca: marca(s) });
      }));
    }
    if (vazia && !geral && !reais.includes(pasta)) {
      const s = await lstat(pasta).catch(() => null);
      // Em uma pasta, a data de mudança também é a de quando algo saiu dela.
      if (s && agora - mudou(s) >= RECENTE) return true;
      vazia = false;
    }
    // Só a de cima entra: as vazias de dentro vão junto.
    for (const c of vaziasDaqui) { const s = await lstat(c).catch(() => null); if (s) vazias.push({ caminho: c, bytes: 0, mudou: mudou(s), marca: '' }); }
    return false;
  };

  for (const real of reais) {
    if (/^[\\/]{2}/.test(real) || lugares.fechado(real) || await protegido(join(real, 'x'), gerais, new Map(), (p) => p === real)) continue;
    await andar(real, 0);
  }

  // Repetidos: primeiro o tamanho, depois o começo e só então o arquivo inteiro. Os que liberam mais vão antes.
  const iguais: Arquivo[][] = [];
  const separar = async (l: Arquivo[], chave: (a: Arquivo) => Promise<string>): Promise<Arquivo[][]> => {
    const m = new Map<string, Arquivo[]>();
    for (const a of l) {
      if (sinal.aborted || Date.now() > fim) { completo = false; return []; }
      const k = await chave(a).catch(() => null);
      if (k !== null) m.set(k, [...(m.get(k) ?? []), a]);
    }
    return [...m.values()].filter((g) => g.length > 1);
  };
  const porTamanho = new Map<number, Arquivo[]>();
  for (const a of arquivos) if (PESSOAL.has(extname(a.caminho).toLowerCase())) { const g = porTamanho.get(a.bytes); if (g) g.push(a); else porTamanho.set(a.bytes, [a]); }
  const relogio = AbortSignal.any([sinal, AbortSignal.timeout(Math.max(1, fim - Date.now()))]);
  for (const g of [...porTamanho.values()].filter((x) => x.length > 1).sort((x, y) => y[0]!.bytes * (y.length - 1) - x[0]!.bytes * (x.length - 1))) {
    for (const parecidos of await separar(g, (a) => resumoDe(a.caminho, a.bytes, false, relogio))) {
      iguais.push(...(parecidos[0]!.bytes <= 65_536 ? [parecidos] : await separar(parecidos, (a) => resumoDe(a.caminho, a.bytes, true, relogio))));
    }
    if (relogio.aborted) { completo = false; break; }
  }

  const emDownloads = (c: string) => downloads.some((d) => lugares.dentro(d, c));
  const copia = (c: string) => /\(\d+\)|\bc[oó]pia\b|\bcopy\b/i.test(basename(c).normalize('NFC'));
  const usados = new Set<string>();
  const grupos: Record<Grupo, Array<Omit<Item, 'n' | 'grupo'>>> = { repetidos: [], instaladores: [], maiores: [], vazias };
  for (const g of iguais) {
    // Fica o que está fora de Downloads, sem "(1)" no nome, e o mais antigo.
    const [fica, ...saem] = [...g].sort((x, y) => Number(emDownloads(x.caminho)) - Number(emDownloads(y.caminho)) || Number(copia(x.caminho)) - Number(copia(y.caminho)) || x.mudou - y.mudou || x.caminho.length - y.caminho.length);
    for (const a of g) usados.add(a.caminho);
    for (const a of saem) grupos.repetidos.push({ ...a, fica: fica! });
  }
  for (const a of arquivos) {
    if (usados.has(a.caminho) || !INSTALADOR.has(extname(a.caminho).toLowerCase()) || !emDownloads(a.caminho) || agora - a.mudou < VELHO) continue;
    usados.add(a.caminho);
    grupos.instaladores.push(a);
  }
  grupos.maiores = arquivos.filter((a) => a.bytes >= MIN_GRANDE && !usados.has(a.caminho));
  const itens: Item[] = [];
  let cortado = false;
  for (const grupo of ['repetidos', 'instaladores', 'maiores', 'vazias'] as const) {
    const max = grupo === 'maiores' ? 10 : POR_GRUPO;
    const l = grupos[grupo].sort((x, y) => y.bytes - x.bytes || x.caminho.localeCompare(y.caminho));
    if (l.length > max && grupo !== 'maiores') cortado = true;
    for (const a of l.slice(0, max)) itens.push({ ...a, grupo, n: itens.length + 1 });
  }
  return { itens, videos, completo, cortado };
}

async function soTemPastasVazias(pasta: string): Promise<boolean> {
  for (const e of await readdir(pasta, { withFileTypes: true })) if (!e.isDirectory() || e.isSymbolicLink() || !(await soTemPastasVazias(join(pasta, e.name)))) return false;
  return true;
}

const TITULOS: Record<Grupo, string> = { repetidos: 'Repetidos idênticos', instaladores: 'Instaladores e compactados com mais de 30 dias em Downloads', maiores: 'Maiores arquivos', vazias: 'Pastas vazias' };
const soma = (l: Array<{ bytes: number }>): number => l.reduce((t, x) => t + x.bytes, 0);
const quantos = (n: number): string => (n === 1 ? '1 item' : `${n} itens`);

export interface Lixeira { mandar(caminhos: string[]): Promise<void>; medir(): Promise<{ bytes: number; itens: number } | null>; abrir(): Promise<void> }

export function ferramentasDeFaxina(lugares: Lugares, lixeira: Lixeira, agora = () => Date.now()): Ferramenta[] {
  let ultima: { itens: Item[]; ate: number } | null = null;
  /** A lista que a pessoa leu na confirmação. Só ela pode ir para a Lixeira. */
  const confirmadas = new Map<string, Item[]>();

  const escolher = (escolha: string): Item[] => {
    if (!ultima || agora() > ultima.ate) throw new ErroFerramenta('Não tenho uma faxina recente. Diga "faz uma faxina" para eu olhar de novo.');
    const e = lerEscolha(escolha);
    if (!e) throw new ErroFerramenta('Diga os grupos ou os números da lista, como "os repetidos e os instaladores" ou "o 2 e o 5".');
    if (e.grupos.includes('maiores')) throw new ErroFerramenta('Arquivo grande não é lixo por ser grande. Diga os números dos que você quer tirar.');
    const maior = ultima.itens.length;
    const errado = [...e.numeros, ...e.menos].find((n) => n < 1 || n > maior);
    if (errado !== undefined) throw new ErroFerramenta(maior ? `Não tem o número ${errado}. A lista vai de 1 a ${maior}.` : 'A última faxina não achou nada para limpar.');
    const l = ultima.itens.filter((i) => (e.grupos.includes(i.grupo) || e.numeros.includes(i.n)) && !e.menos.includes(i.n));
    if (!l.length) throw new ErroFerramenta('Não sobrou nada nessa escolha.');
    return l;
  };
  /** Confere tudo de novo, porque o disco pode ter mudado depois da lista. */
  const conferir = async (l: Item[], acesso: Acesso): Promise<void> => {
    const gerais = await pastasGerais(lugares);
    const vistas = new Map<string, Cerca>();
    const raizes = await reaisDe(lugares, acesso);
    const nova = 'Faça a faxina de novo para eu olhar como está agora.';
    for (const i of l) {
      if (await lugares.origem(i.caminho, acesso) !== i.caminho || await protegido(i.caminho, gerais, vistas, (p) => raizes.some((r) => lugares.dentro(r, p)))) throw new ErroFerramenta(`"${basename(i.caminho)}" agora faz parte de um projeto ou mudou de lugar. ${nova}`);
      if (i.grupo === 'vazias') {
        if (!(await soTemPastasVazias(i.caminho).catch(() => false))) throw new ErroFerramenta(`"${basename(i.caminho)}" não está mais vazia. ${nova}`);
        continue;
      }
      if (marca(await lstat(i.caminho)) !== i.marca) throw new ErroFerramenta(`"${basename(i.caminho)}" mudou depois da lista. ${nova}`);
      if (!i.fica) continue;
      const s = await lstat(i.fica.caminho).catch(() => null);
      if (!s || marca(s) !== i.fica.marca) throw new ErroFerramenta(`A cópia que ia ficar, "${basename(i.fica.caminho)}", mudou ou sumiu. ${nova}`);
    }
  };
  const textoDaLixeira = async (): Promise<string> => {
    const t = await lixeira.medir().catch(() => null);
    if (!t) return 'Não consegui medir a Lixeira.';
    return t.itens ? `A Lixeira tem ${quantos(t.itens)}, ${tamanho(t.bytes)}.` : 'A Lixeira está vazia.';
  };
  const base = { grupo: 'arquivos' as const, parametros: esquema({}) };

  return [
    {
      ...base, nome: 'analisar_espaco', titulo: 'Ver o que ocupa espaço', nivel: 'livre', soLeitura: true,
      descricao: 'Faxina: mostra repetidos idênticos, instaladores velhos, maiores arquivos e pastas vazias das pastas liberadas. Só olha, não apaga nada.',
      executar: async (_a, { deposito, sinal }) => {
        const acesso = deposito.ler().config;
        if (acesso.acessoArquivos === 'pastas' && !acesso.pastasBusca.length) throw new ErroFerramenta('Nenhuma pasta foi liberada ainda. Escolha as pastas nas configurações, em Arquivos e agentes.');
        const [r, daLixeira] = await Promise.all([analisar(lugares, acesso, sinal, agora()), textoDaLixeira()]);
        ultima = { itens: r.itens, ate: agora() + VALE };
        const facil = soma(r.itens.filter((i) => i.grupo === 'repetidos' || i.grupo === 'instaladores'));
        const blocos = (['repetidos', 'instaladores', 'maiores', 'vazias'] as const).flatMap((g) => {
          const l = r.itens.filter((i) => i.grupo === g);
          if (!l.length) return [];
          const linhas = l.slice(0, MOSTRA).map((i) => `${i.n}. ${g === 'vazias' ? '' : `${tamanho(i.bytes)}  `}${i.caminho}${i.fica ? `\n   fica: ${i.fica.caminho}` : ''}`);
          return [`${TITULOS[g]} (${quantos(l.length)}${g === 'vazias' ? '' : `, ${tamanho(soma(l))}`}):\n${linhas.join('\n')}${l.length > MOSTRA ? `\ne mais ${l.length - MOSTRA}, até o número ${l.at(-1)!.n}. Todos aparecem antes de limpar.` : ''}`];
        });
        const cabeca = !r.itens.length ? 'Não achei nada para limpar.' : facil ? `Dá para liberar ${tamanho(facil)} com repetidos e instaladores velhos.` : 'Não achei repetidos nem instaladores velhos.';
        const notas = [
          r.completo ? '' : 'Parei no limite de tempo ou de quantidade, então pode ter mais.',
          r.cortado ? `Mostro até ${POR_GRUPO} por grupo. Depois de limpar, peça de novo.` : '',
          r.videos ? `Vídeos ocupam ${tamanho(r.videos)} e nunca entram na faxina.` : '',
          daLixeira,
          r.itens.length ? 'Diga o que limpar, como "limpa os repetidos" ou "limpa o 2 e o 5". Vai para a Lixeira, e o espaço só volta quando você esvaziar.' : '',
        ].filter(Boolean).join('\n');
        return { externo: true, resumo: cabeca, fala: r.itens.length ? `${cabeca} A lista está na tela. O que eu limpo?` : cabeca, texto: [cabeca, ...blocos, notas].join('\n\n') };
      },
    },
    {
      ...base, nome: 'limpar_faxina', titulo: 'Limpar itens da faxina', nivel: 'confirmar', nivelMinimo: 'confirmar',
      descricao: 'Manda para a Lixeira os itens da última faxina que a pessoa escolheu. Use só o que ela disse. Nunca escolha por ela.',
      pronta: () => ultima !== null && agora() <= ultima.ate,
      parametros: esquema({ escolha: { type: 'string', description: 'Grupos (repetidos, instaladores, vazias) ou números, como "repetidos menos 3" ou "2 e 5"', maxLength: 300 } }, ['escolha']),
      detalhe: async (a, acesso) => {
        const l = escolher(String(a.escolha));
        await conferir(l, acesso);
        confirmadas.clear();
        confirmadas.set(String(a.escolha), l);
        return `${quantos(l.length)} para a Lixeira, ${tamanho(soma(l))}\n${l.map((i) => `${i.caminho}${i.grupo === 'vazias' ? ' (pasta vazia)' : ` (${tamanho(i.bytes)})`}${i.fica ? `\n   fica: ${i.fica.caminho}` : ''}`).join('\n')}`;
      },
      executar: async (a, { deposito }) => {
        const l = confirmadas.get(String(a.escolha));
        confirmadas.clear();
        if (!l) throw new ErroFerramenta('A lista mudou antes do seu ok, então não limpei nada. Peça de novo.');
        await conferir(l, deposito.ler().config);
        let falha = '';
        try { await lixeira.mandar(l.map((i) => i.caminho)); } catch (e) { falha = e instanceof ErroFerramenta ? e.message : 'Não consegui mandar tudo para a Lixeira.'; }
        const foram: Item[] = [];
        for (const i of l) if (!(await lstat(i.caminho).then(() => true, () => false))) foram.push(i);
        if (!foram.length) throw new ErroFerramenta(falha || 'Nada saiu do lugar.');
        const texto = foram.length === l.length ? `Mandei ${quantos(l.length)} para a Lixeira, ${tamanho(soma(l))}.` : `Mandei ${foram.length} de ${quantos(l.length)} para a Lixeira. ${falha}`;
        return { texto: `${texto} O espaço volta quando você esvaziar a Lixeira.` };
      },
    },
    {
      ...base, nome: 'ver_lixeira', titulo: 'Ver o tamanho da Lixeira', nivel: 'livre', soLeitura: true, descricao: 'Diz quantos itens e quanto espaço a Lixeira ocupa.',
      executar: async () => ({ texto: await textoDaLixeira() }),
    },
    {
      ...base, nome: 'abrir_lixeira', titulo: 'Abrir a Lixeira', nivel: 'livre', descricao: 'Abre a Lixeira para a pessoa conferir e esvaziar. O assistente nunca esvazia.',
      executar: async () => { await lixeira.abrir(); return { texto: 'Abri a Lixeira. Eu nunca apago de vez, então confira e esvazie você mesmo.' }; },
    },
  ];
}
