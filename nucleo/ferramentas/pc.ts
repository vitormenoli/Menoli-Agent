import { esquema } from '../esquema';
import { nomesSeparados, SITES } from '../intencoes';
import { enderecosNoTexto, mesmoEndereco } from '../internet';
import { normalizar } from '../texto';
import type { EstadoPc } from '../tipos';
import { ErroFerramenta, type Ferramenta, type Quando } from './registro';

/** O que muda entre o app (PC de verdade) e a demonstração. */
export interface Computador {
  abrirEndereco(url: string): Promise<void> | void;
  /** Devolve o nome do programa aberto. */
  abrirPrograma(nome: string): Promise<string>;
  /** Abre só se houver um programa com este nome exato. */
  abrirInstalado?(nome: string): Promise<string | null>;
  estado(): Promise<EstadoPc>;
}

export const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(bytes < 10 * 1024 ** 3 ? 1 : 0).replace('.', ',')} GB`;

/** Uma página pode mandar a IA abrir um endereço com dados da pessoa dentro dele. */
export const ENDERECO_ESTRANHO = 'Este endereço não veio da pesquisa nem de você. Confira ele inteiro: um endereço pode levar dados seus embora.';
/** A IA às vezes chuta o endereço pelo nome do site, e um parecido pode ser golpe. */
export const ENDERECO_ADIVINHADO = 'Você não disse este endereço, e eu posso ter errado. Confira antes de abrir, ainda mais se for de banco ou loja.';

/** Não veio da pessoa nem de uma pesquisa. */
function deQuemNinguemDisse(url: string, { pedido, vistos }: Quando): boolean {
  const alvo = mesmoEndereco(url);
  return alvo !== null && !vistos.has(alvo) && !soOSite(url, pedido) && !enderecosNoTexto(pedido).some((e) => mesmoEndereco(e) === alvo);
}

/** Só http(s), sem usuário e senha escondidos no endereço. */
export function enderecoSeguro(valor: string): URL | null {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(valor) ? valor : `https://${valor}`);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password && (u.hostname.includes('.') || u.hostname === 'localhost') ? u : null;
  } catch { return null; }
}

/** "Entra no kabum" e a IA abre kabum.com.br: só o nome do site, que a pessoa falou. Um endereço assim não leva dado nenhum. */
export function soOSite(url: string, pedido: string): boolean {
  const u = enderecoSeguro(url);
  if (!u || u.pathname !== '/' || u.search || u.hash || u.port) return false;
  const [nome = '', ...resto] = u.hostname.replace(/^www\./, '').split('.');
  const limpo = nome.replace(/-/g, '');
  return limpo.length > 2 && resto.length > 0 && resto.length < 3 && resto.every((r) => r.length < 7) && normalizar(pedido).replace(/[^a-z0-9]/g, '').includes(limpo);
}

/** Tudo que vai para fora ou abre veio da boca da pessoa, e não de algo que a IA leu. */
export function foiDito(texto: string, pedido: string): boolean {
  const palavras = (t: string) => normalizar(t).match(/[\p{L}\p{N}]+/gu) ?? [];
  const dito = new Set(palavras(pedido));
  const quer = palavras(texto).filter((p) => !/^(?:de|da|do|das|dos|e|o|a|os|as|em|no|na|para|pra|com|um|uma)$/.test(p));
  return quer.length > 0 && quer.every((p) => dito.has(p));
}

const TEM_PROGRAMA: ReadonlySet<string> = new Set(['spotify', 'whatsapp', 'claude', 'chatgpt', 'netflix', 'youtube', 'instagram', 'tiktok', 'twitch', 'reddit']);
export const PEDE_SITE = /\b(?:sites?|paginas?|n[ao] (?:internet|web|navegador|chrome|edge|firefox|brave|opera))\b/;

/** No Mac e no Linux, o disco do sistema se chama só "/". */
const oDisco = (nome: string, artigo = false): string => (nome === '/' ? `${artigo ? 'o ' : 'O '}disco` : artigo ? `o disco ${nome}` : nome);

/** Só avisa quando falta pouco de verdade. */
export function discoCheio(e: EstadoPc): string {
  const cheios = e.discos.filter((d) => d.total > 32 * 1024 ** 3 && d.livre < Math.min(20 * 1024 ** 3, d.total * 0.05));
  return cheios.length ? `Atenção: ${cheios.map((d) => `${oDisco(d.nome, true)} só tem ${gb(d.livre)} livres`).join(' e ')}. Diga "faz uma faxina" se quiser ajuda.` : '';
}

export function falarEstado(e: EstadoPc): string {
  const partes = [`Processador em ${Math.round(e.cpu)}%`, `memória em ${Math.round((e.ramUsada / e.ramTotal) * 100)}%, com ${gb(e.ramTotal - e.ramUsada)} livres`];
  if (e.gpu) partes.push(`placa de vídeo em ${Math.round(e.gpu.uso)}%, a ${Math.round(e.gpu.temperatura)} graus, usando ${gb(e.gpu.memoriaUsada)} de ${gb(e.gpu.memoriaTotal)}`);
  const cheio = e.discos.filter((d) => d.livre / d.total < 0.1);
  return `${partes.join('; ')}. ${e.discos.map((d) => `${oDisco(d.nome)} tem ${gb(d.livre)} livres`).join(' e ')}.${cheio.length ? ` Atenção: ${cheio.map((d) => oDisco(d.nome, true)).join(' e ')} está quase cheio.` : ''}`;
}

export function ferramentasDoPc(pc: Computador): Ferramenta[] {
  return [
    {
      nome: 'abrir_programa', titulo: 'Abrir programa', grupo: 'pc', nivel: 'livre',
      descricao: 'Abre um programa instalado, pelo nome que aparece no menu Iniciar.',
      parametros: esquema({ nome: { type: 'string', description: 'Nome do programa', maxLength: 100 } }, ['nome']),
      liberada: (a, _config, { pedido }) => foiDito(String(a.nome), pedido),
      executar: async (a) => {
        // O nome inteiro vem antes: "A Bela e a Fera" pode ser um programa só.
        const primeiro = await pc.abrirPrograma(String(a.nome)).catch((e: unknown) => e as Error);
        if (typeof primeiro === 'string') return { texto: `Abrindo ${primeiro}.` };
        const nomes = nomesSeparados(String(a.nome));
        if (nomes.length < 2 || !(primeiro instanceof ErroFerramenta)) throw primeiro;
        const [abertos, erros]: [string[], string[]] = [[], []];
        for (const n of nomes) await pc.abrirPrograma(n).then((x) => abertos.push(x), (e: unknown) => { if (!(e instanceof ErroFerramenta)) throw e; erros.push(e.message); });
        if (!abertos.length) throw primeiro;
        return { texto: [`Abrindo ${new Intl.ListFormat('pt-BR').format(abertos)}.`, ...erros].join(' ') };
      },
    },
    {
      nome: 'abrir_site', titulo: 'Abrir site conhecido', sai: true, grupo: 'pc', nivel: 'livre',
      descricao: `Abre um destes, no programa se ele estiver instalado: ${Object.keys(SITES).join(', ')}.`,
      parametros: esquema({ site: { type: 'string', description: 'Nome do site', maxLength: 60 } }, ['site']),
      liberada: (a, _config, { pedido }) => foiDito(String(a.site), pedido),
      executar: async (a, { pedido }) => {
        const nome = normalizar(String(a.site));
        if (!Object.hasOwn(SITES, nome)) throw new ErroFerramenta('Esse site não está na lista dos conhecidos. Use o endereço completo.');
        // "Abre o Spotify" é o programa, para quem tem. "Abre o site do Spotify" é o site.
        const instalado = TEM_PROGRAMA.has(nome) && !PEDE_SITE.test(normalizar(pedido ?? '')) ? await pc.abrirInstalado?.(nome).catch(() => null) : null;
        if (instalado) return { texto: `Abrindo ${instalado}.` };
        await pc.abrirEndereco(SITES[nome]!);
        return { texto: `Abrindo ${String(a.site)}.` };
      },
    },
    {
      nome: 'abrir_endereco', titulo: 'Abrir endereço', sai: true, grupo: 'pc', nivel: 'confirmar', autonoma: 'sem-externo',
      descricao: 'Abre um endereço da internet no navegador. Nunca adivinhe: só com o nome do site, use pesquisar.',
      parametros: esquema({ url: { type: 'string', description: 'Endereço completo', maxLength: 2000 } }, ['url']),
      detalhe: (a) => String(a.url),
      liberada: (a, _config, { pedido }) => soOSite(String(a.url), pedido),
      exigeSempre: (a, _config, quando) => (quando.externo && deQuemNinguemDisse(String(a.url), quando) ? ENDERECO_ESTRANHO : null),
      // Aqui o risco é só um engano dela, e não alguém de fora mandando: com "Permitir tudo", vai direto.
      exige: (a, _config, quando) => (quando?.ia && deQuemNinguemDisse(String(a.url), quando) ? ENDERECO_ADIVINHADO : null),
      executar: async (a) => {
        const u = enderecoSeguro(String(a.url));
        if (!u) throw new ErroFerramenta('Esse endereço não parece válido.');
        await pc.abrirEndereco(u.href);
        return { texto: `Abrindo ${u.hostname}.` };
      },
    },
    {
      nome: 'pesquisar', titulo: 'Abrir uma pesquisa no navegador', sai: true, grupo: 'pc', nivel: 'livre',
      descricao: 'Abre uma pesquisa no navegador, só quando a pessoa pedir para abrir. Você não vê o resultado: para responder, use pesquisar_na_web.',
      parametros: esquema({
        termo: { type: 'string', description: 'O que pesquisar', maxLength: 300 },
        onde: { type: 'string', description: 'Onde pesquisar', enum: ['google', 'youtube'] },
      }, ['termo']),
      liberada: (a, _config, { pedido }) => foiDito(String(a.termo), pedido),
      executar: async (a) => {
        const q = encodeURIComponent(String(a.termo));
        await pc.abrirEndereco(a.onde === 'youtube' ? `https://www.youtube.com/results?search_query=${q}` : `https://www.google.com/search?q=${q}`);
        return { texto: `Pesquisando ${String(a.termo)}.` };
      },
    },
    {
      nome: 'estado_pc', titulo: 'Estado do PC', grupo: 'pc', nivel: 'livre', soLeitura: true,
      descricao: 'Uso do processador, memória, placa de vídeo e espaço nos discos.', parametros: esquema(),
      executar: async () => ({ texto: falarEstado(await pc.estado()) }),
    },
  ];
}
