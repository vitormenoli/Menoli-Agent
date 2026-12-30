import { cpus, freemem, totalmem, uptime } from 'node:os';
import { statfs } from 'node:fs/promises';
import { ErroFerramenta } from '../../nucleo/ferramentas/registro';
import type { Computador } from '../../nucleo/ferramentas/pc';
import { normalizar } from '../../nucleo/texto';
import type { EstadoPc } from '../../nucleo/tipos';
import { iniciar, powershell, rodar } from '../processos';
import { homedir } from 'node:os';

interface Programa { nome: string; id: string }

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

/** Escolhe o programa pelo nome falado: igual, começo, todas as palavras. Empate vira pergunta. */
export function escolherPrograma(lista: Programa[], pedido: string): Programa {
  const alvo = normalizar(pedido).replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
  const itens = lista.filter((p) => !REMOVEDOR.test(p.nome)).map((p) => ({ p, n: normalizar(p.nome).replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim() }));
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
  const parecido = maisParecido(itens, alvo);
  throw new ErroFerramenta(`Não achei o programa "${pedido.slice(0, 60)}" no menu Iniciar.${parecido ? ` Você quis dizer "${parecido.nome}"?` : ''}`);
}

export class PcDeVerdade implements Computador {
  private programas: { quando: number; lista: Programa[] } | null = null;
  private antes = cpus();
  private semGpu = 0;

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

  async abrirPrograma(nome: string): Promise<string> {
    if (process.platform === 'darwin') {
      if (!/^[\p{L}\p{N} ._-]+$/u.test(nome) || nome.startsWith('-')) throw new ErroFerramenta('Nome de programa inválido.');
      try { await rodar('open', ['-a', nome]); } catch { throw new ErroFerramenta(`Não achei o programa "${nome}".`); }
      return nome;
    }
    if (process.platform !== 'win32') throw new ErroFerramenta('Abrir programas pelo nome ainda só funciona no Windows e no Mac.');
    if (!this.programas || Date.now() - this.programas.quando > 5 * 60_000) {
      const cru = JSON.parse(await powershell('ConvertTo-Json -Compress -InputObject @(Get-StartApps | Select-Object Name,AppID)')) as Array<{ Name: string; AppID: string }>;
      this.programas = { quando: Date.now(), lista: cru.map((x) => ({ nome: x.Name, id: x.AppID })) };
    }
    const p = escolherPrograma(this.programas.lista, nome);
    // O identificador vem do próprio Windows, nunca do que foi falado.
    if (/^https?:\/\//i.test(p.id)) await this.abrirEndereco(p.id);
    else await this.soltar('explorer.exe', [`shell:AppsFolder\\${p.id}`]);
    return p.nome;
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
