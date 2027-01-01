import { cpus, freemem, totalmem, uptime } from 'node:os';
import { statfs } from 'node:fs/promises';
import { basename } from 'node:path';
import { ErroFerramenta } from '../../nucleo/ferramentas/registro';
import type { Computador } from '../../nucleo/ferramentas/pc';
import { normalizar } from '../../nucleo/texto';
import type { EstadoPc } from '../../nucleo/tipos';
import { iniciar, rodar } from '../processos';
import { ListaDeProgramas, type Programa } from '../programasInstalados';
import { homedir } from 'node:os';

const REMOVEDOR = /\b(?:uninstall|desinstalar|remover|remove)\b/i;

/** Quantas letras é preciso trocar, pôr ou tirar para ir de um texto ao outro. */
function distancia(a: string, b: string): number {
  let linha = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const nova = [i];
    for (let j = 1; j <= b.length; j++) nova[j] = Math.min(linha[j]! + 1, nova[j - 1]! + 1, linha[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    linha = nova;
  }
  return linha[b.length]!;
}

/** O nome mais próximo, só para sugerir. Compara com o nome inteiro e com o começo dele. Longe demais, não sugere nada. */
function maisParecido(itens: Array<{ p: Programa; n: string }>, alvo: string): Programa | null {
  const curto = alvo.slice(0, 40);
  if (curto.length < 3 || REMOVEDOR.test(alvo)) return null;
  const quantas = curto.split(' ').length;
  let melhor: { p: Programa; d: number } | null = null;
  for (const { p, n } of itens) {
    const d = Math.min(distancia(curto, n.slice(0, 60)), distancia(curto, n.split(' ').slice(0, quantas).join(' ')));
    if (!melhor || d < melhor.d || (d === melhor.d && p.nome.length < melhor.p.nome.length)) melhor = { p, d };
  }
  return melhor && melhor.d <= Math.max(1, Math.floor(curto.length / 3)) ? melhor.p : null;
}

const simples = (t: string): string => normalizar(t).replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();

const ONDE = process.platform === 'win32' ? 'no menu Iniciar' : 'neste computador';

/** Escolhe o programa pelo nome falado: igual, começo, todas as palavras. Empate vira pergunta. */
export function escolherPrograma(lista: Programa[], pedido: string, onde = 'no menu Iniciar'): Programa {
  const alvo = simples(pedido);
  const itens = lista.filter((p) => !REMOVEDOR.test(p.nome)).map((p) => ({ p, n: simples(p.nome) }));
  const junto = alvo.replace(/ /g, '');
  if (!junto) throw new ErroFerramenta('Qual programa?');
  const testes: Array<(n: string) => boolean> = [
    (n) => n === alvo || n.replace(/ /g, '') === junto,
    (n) => n.startsWith(`${alvo} `),
    (n) => alvo.split(' ').every((x) => n.split(' ').includes(x)),
    (n) => junto.length >= 4 && n.replace(/ /g, '').includes(junto),
  ];
  for (const t of testes) {
    const achados = itens.filter((i) => t(i.n));
    if (achados.length === 1 || (achados.length > 1 && t === testes[0])) return achados[0]!.p;
    if (achados.length > 1) {
      const nomes = achados.sort((a, b) => a.n.length - b.n.length).slice(0, 4).map((i) => i.p.nome);
      throw new ErroFerramenta(`Achei mais de um: ${nomes.join(', ')}. Qual deles?`);
    }
  }
  // "Calculator" em um sistema em português, que mostra "Calculadora".
  const deFabrica = lista.filter((p) => p.original);
  if (deFabrica.length) try { const q = escolherPrograma(deFabrica.map((p) => ({ nome: p.original!, id: p.id })), pedido, onde); return lista.find((p) => p.id === q.id)!; } catch { /* segue para a sugestão */ }
  const parecido = maisParecido(itens, alvo);
  throw new ErroFerramenta(`Não achei o programa "${pedido.slice(0, 60)}" ${onde}.${parecido ? ` Você quis dizer "${parecido.nome}"?` : ''}`);
}

export class PcDeVerdade implements Computador {
  private readonly programas: ListaDeProgramas;
  private antes = cpus();
  private semGpu = 0;
  constructor(ler?: () => Promise<Programa[]>) { this.programas = new ListaDeProgramas(ler); }

  /** Entrega ao sistema sem esperar: o explorer.exe devolve código 1 mesmo quando dá certo. */
  private soltar(programa: string, args: string[]): Promise<void> {
    return new Promise((ok, falha) => {
      const p = iniciar(programa, args, homedir());
      p.once('error', () => falha(new ErroFerramenta('O sistema não deixou abrir.')));
      p.once('spawn', () => ok());
      p.stdout?.resume();
      p.stderr?.resume();
    });
  }

  abrirEndereco(url: string): Promise<void> {
    if (process.platform === 'win32') return this.soltar('rundll32.exe', ['url.dll,FileProtocolHandler', url]);
    return this.soltar(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]);
  }

  /** Abre um arquivo no programa padrão. Quem chama já conferiu a pasta e a extensão. */
  abrirArquivo(caminho: string): Promise<void> {
    if (process.platform === 'win32') return this.soltar('explorer.exe', [caminho]);
    return this.soltar(process.platform === 'darwin' ? 'open' : 'xdg-open', [caminho]);
  }

  /** Só mostra. Quem esvazia é a pessoa. */
  abrirLixeira(): Promise<void> {
    if (process.platform === 'win32') return this.soltar('explorer.exe', ['shell:RecycleBinFolder']);
    if (process.platform === 'darwin') return this.soltar('open', [`${homedir()}/.Trash`]);
    return this.soltar('xdg-open', ['trash:///']);
  }

  /** Deixa a lista de programas pronta antes do primeiro "abre o...". */
  aquecer(): void { this.programas.aquecer(); }

  private async abrir(p: Programa): Promise<string> {
    if (process.platform === 'darwin') await rodar('open', [p.id]);
    else if (process.platform !== 'win32') await this.soltar('gio', ['launch', p.id]).catch(() => this.soltar('gtk-launch', [basename(p.id, '.desktop')]));
    else if (/^https?:\/\//i.test(p.id)) await this.abrirEndereco(p.id);
    else await this.soltar('explorer.exe', [`shell:AppsFolder\\${p.id}`]);
    return p.nome;
  }

  async abrirPrograma(nome: string): Promise<string> {
    const escolher = (): Promise<Programa> => this.programas.procurar((lista) => escolherPrograma(lista, nome, ONDE));
    if (process.platform !== 'darwin') return this.abrir(await escolher());
    let p: Programa;
    try { p = await escolher(); } catch (e) {
      // O Mac ainda acha pelo nome traduzido, e em pastas que eu não olho.
      if (!/^[\p{L}\p{N} ._-]+$/u.test(nome) || nome.startsWith('-')) throw e;
      return rodar('open', ['-a', nome]).then(() => nome, () => { throw e; });
    }
    return this.abrir(p);
  }

  /** "Abre o Spotify" com ele instalado. Só com o nome igual: "Claude" não pode abrir "Claude Code". */
  async abrirInstalado(nome: string): Promise<string | null> {
    const p = await this.programas.seJaSei((x) => simples(x.nome) === simples(nome));
    return p ? this.abrir(p) : null;
  }

  async estado(): Promise<EstadoPc> {
    const agora = cpus();
    let ocupado = 0;
    let total = 0;
    agora.forEach((c, i) => {
      const a = this.antes[i]?.times;
      if (!a) return;
      const t = Object.keys(c.times).reduce((s, k) => s + c.times[k as keyof typeof c.times] - a[k as keyof typeof a], 0);
      total += t;
      ocupado += t - (c.times.idle - a.idle);
    });
    this.antes = agora;
    const [discos, gpu] = await Promise.all([this.discos(), this.gpu()]);
    return { cpu: total ? (100 * ocupado) / total : 0, ramUsada: totalmem() - freemem(), ramTotal: totalmem(), discos, gpu, ligadoHa: uptime() };
  }

  private async discos(): Promise<EstadoPc['discos']> {
    const raizes = process.platform === 'win32' ? [...'CDEFGH'].map((l) => `${l}:\\`) : ['/'];
    const lidos = await Promise.all(raizes.map(async (r) => {
      try {
        const s = await statfs(r);
        return { nome: r.replace('\\', ''), livre: s.bavail * s.bsize, total: s.blocks * s.bsize };
      } catch { return null; }
    }));
    return lidos.filter((d) => d !== null && d.total > 0) as EstadoPc['discos'];
  }

  private async gpu(): Promise<EstadoPc['gpu']> {
    if (Date.now() < this.semGpu) return null;
    try {
      const saida = await rodar('nvidia-smi', ['--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu', '--format=csv,noheader,nounits'], { prazoMs: 4000 });
      const [nome, uso, usada, total, graus] = saida.trim().split('\n')[0]!.split(',').map((x) => x.trim());
      const mb = 1024 ** 2;
      return { nome: nome!, uso: Number(uso) || 0, memoriaUsada: Number(usada) * mb || 0, memoriaTotal: Number(total) * mb || 0, temperatura: Number(graus) || 0 };
    } catch {
      this.semGpu = Date.now() + 60_000;
      return null;
    }
  }
}
