import { access, mkdir, readFile, rm, statfs, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';
import { GRAVADOR_PARADO, nomeDaCaptura, VIDEO, type ConfigGravador, type EstadoGravador } from '../nucleo/captura';
import type { Gravado, GravadorDeTela } from '../nucleo/ferramentas/captura';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { indexarMp4 } from './mp4';
import { gravadorAberto } from './webcam';

/** O Windows pode demorar para entregar a tela e o som. */
const ABRIR = 20_000;
const SALVAR = 20_000;
const OLHADA = 10_000;
/** Para começar e para continuar. Um disco cheio trava o Windows, não só o vídeo. */
export const LIVRE = { comecar: 3e9, continuar: 1e9 };
const MAX_MINI = 400_000;

interface Fontes {
  /** Fala com a parte do aplicativo que grava. Sem ela, não há gravação aqui. */
  pedir?(m: unknown): void;
  pasta(): Promise<string>;
  /** O microfone que a pessoa escolheu para falar com ele. Vazio é o do sistema. */
  nomeDoMicrofone?(): string;
  /** Os programas abertos, no formato do tasklist. */
  programas?(): Promise<string>;
  /** Bytes livres no disco dessa pasta. */
  livre?(pasta: string): Promise<number>;
  mudou?(): void;
  /** Todo vídeo que ficou pronto. */
  salvou?(caminho: string): void;
  /** Parou sem ninguém pedir pela conversa: o limite, o disco, um clique no aviso ou uma falha. */
  sozinho?(g: Gravado): void;
  agora?(): number;
  /** Onde fica anotado o vídeo que está sendo gravado, para terminar o índice dele se o aplicativo fechar no meio. */
  anotacao?: string;
  indexar?(caminho: string): Promise<boolean>;
}

interface Aberta { n: number; caminho: string; nome: string; pasta: string; minutos: number; desde: number; motivo: string; acabando?: boolean }
/** O monitor que ele está gravando. `lugar`: "da direita", "de cima". */
interface Onde { monitor: number; monitores: number; lugar: string }
interface DoAplicativo { n?: unknown; abriu?: { monitor?: unknown; monitores?: unknown; lugar?: unknown }; fim?: { bytes?: unknown; mini?: unknown; motivo?: unknown }; erro?: unknown; parar?: unknown }

/** Uma gravação de cada vez. Quem grava e escreve o arquivo é o aplicativo; aqui ficam as travas, o tempo e o fim. */
export class GravadorDaTela implements GravadorDeTela {
  private n = 0;
  private atual: Aberta | null = null;
  private agora: EstadoGravador = GRAVADOR_PARADO;
  private abrindo: { ok(m: Onde): void; falha(e: Error): void } | null = null;
  private salvando: { fim: Promise<Gravado>; ok(g: Gravado): void } | null = null;
  private relogio: NodeJS.Timeout | null = null;

  constructor(private readonly o: Fontes) {}

  get existe(): boolean { return this.o.pedir !== undefined; }
  estado(): EstadoGravador { return this.agora; }

  async conferir(): Promise<void> {
    if (!this.existe) throw new ErroFerramenta('Gravar a tela funciona no aplicativo para Windows.');
    if (this.atual) throw new ErroFerramenta('Já estou gravando a tela. Para parar, diga "para de gravar".');
    const outro = await this.outro();
    if (outro) throw new ErroFerramenta(`O ${outro} está aberto, e dois gravadores juntos deixam o PC pesado. Grave por ele, ou feche e peça de novo.`);
    if (await this.livre(await this.o.pasta()) < LIVRE.comecar) throw new ErroFerramenta('Tem menos de 3 GB livres no disco dos vídeos. Libere espaço e peça de novo.');
  }

  async comecar(q: ConfigGravador): Promise<Onde & { nome: string }> {
    await this.conferir();
    const pasta = await this.o.pasta();
    let caminho = '';
    try {
      await mkdir(pasta, { recursive: true });
      const quando = new Date(this.hora());
      for (let vez = 1; !caminho; vez++) { const c = join(pasta, nomeDaCaptura('Gravação', quando, 'mp4', vez)); if (await access(c).then(() => false, () => true)) caminho = c; }
    } catch { throw new ErroFerramenta('Não consegui criar a pasta Menoli dentro de Vídeos.'); }
    // Dois pedidos quase juntos passam pela conferência ao mesmo tempo: só o primeiro grava.
    if (this.atual) throw new ErroFerramenta('Já estou gravando a tela. Para parar, diga "para de gravar".');
    const v = VIDEO[q.qualidade];
    const n = ++this.n;
    this.atual = { n, caminho, nome: caminho.slice(pasta.length + 1), pasta, minutos: q.minutos, desde: 0, motivo: '' };
    this.mudar({ etapa: 'abrindo', desde: 0, ate: 0, som: q.som, microfone: q.microfone });
    let prazo: NodeJS.Timeout | undefined;
    try {
      const r = await new Promise<Onde>((ok, falha) => {
        this.abrindo = { ok, falha };
        prazo = setTimeout(() => falha(new ErroFerramenta('A gravação demorou demais para começar.')), ABRIR);
        this.o.pedir!({ fazer: 'gravar', n, caminho, monitor: q.monitor, som: q.som, microfone: q.microfone, qualMicrofone: q.microfone ? this.o.nomeDoMicrofone?.() ?? '' : '', lado: v.lado, quadros: v.quadros, taxa: v.taxa });
      });
      const desde = this.hora();
      this.atual.desde = desde;
      if (this.o.anotacao) await writeFile(this.o.anotacao, JSON.stringify({ caminho })).catch(() => undefined);
      this.mudar({ ...this.agora, etapa: 'gravando', desde, ate: desde + q.minutos * 60_000 });
      this.relogio = setInterval(() => void this.olhar(), OLHADA).unref();
      return { nome: this.atual.nome, ...r };
    } catch (e) {
      this.o.pedir!({ fazer: 'desistir', n });
      this.atual = null;
      this.mudar(GRAVADOR_PARADO);
      throw e;
    } finally { clearTimeout(prazo); this.abrindo = null; }
  }

  async parar(): Promise<Gravado | null> {
    if (!this.atual) return null;
    if (!this.atual.desde) { this.abrindo?.falha(new ErroFerramenta('Você parou antes de a gravação começar.')); return null; }
    return this.terminar('');
  }

  /** Um clique no aviso ou no menu perto do relógio: ninguém espera a resposta, então ele conta sozinho. */
  async pararPeloAviso(): Promise<void> { const g = await this.parar(); if (g) this.o.sozinho?.(g); }

  receber(m: unknown): void {
    const x = Object(m) as DoAplicativo;
    if (x.parar === true) return void this.pararPeloAviso();
    if (!this.atual || x.n !== this.atual.n) return;
    if (x.abriu) this.abrindo?.ok({ monitor: Number(x.abriu.monitor) || 1, monitores: Number(x.abriu.monitores) || 1, lugar: typeof x.abriu.lugar === 'string' ? x.abriu.lugar.slice(0, 20) : '' });
    else if (typeof x.erro === 'string') this.abrindo?.falha(new ErroFerramenta(x.erro.slice(0, 300)));
    else if (x.fim) this.acabou(x.fim);
  }

  /** O tempo, o disco e outro gravador. Chamado de tempos em tempos enquanto grava. */
  async olhar(): Promise<void> {
    const a = this.atual;
    if (!a?.desde || this.salvando) return;
    let motivo = this.hora() >= a.desde + a.minutos * 60_000 ? 'chegou no tempo limite.' : '';
    if (!motivo && await this.livre(a.pasta) < LIVRE.continuar) motivo = 'o disco está quase cheio.';
    if (!motivo) { const outro = await this.outro(); if (outro) motivo = `o ${outro} abriu, e dois gravadores juntos deixam o PC pesado.`; }
    if (motivo && this.atual === a && !this.salvando) this.o.sozinho?.(await this.terminar(motivo));
  }

  fechar(): void { if (this.relogio) clearInterval(this.relogio); this.relogio = null; }

  private hora(): number { return this.o.agora?.() ?? Date.now(); }
  private async outro(): Promise<string | null> { return gravadorAberto(await this.o.programas?.().catch(() => '') ?? ''); }

  /** A pasta pode não existir ainda: vale o disco dela. Sem resposta, não é motivo para recusar. */
  /** O aplicativo fechou antes de terminar o índice do último vídeo: termina agora. Só vale para o que ele mesmo anotou. */
  async retomar(): Promise<void> {
    const { anotacao } = this.o;
    if (!anotacao) return;
    const cru = await readFile(anotacao, 'utf8').catch(() => null);
    if (cru === null) return;
    let caminho: unknown;
    try { caminho = (JSON.parse(cru) as { caminho?: unknown }).caminho; } catch { /* anotação cortada */ }
    if (typeof caminho === 'string' && isAbsolute(caminho) && /^Gravação .+\.mp4$/.test(basename(caminho)) && this.atual?.caminho !== caminho) await this.indexar(caminho);
    if (!this.atual) await rm(anotacao, { force: true }).catch(() => undefined);
  }
  private async indexar(caminho: string): Promise<void> { await (this.o.indexar ?? indexarMp4)(caminho).catch(() => false); }

  private async livre(pasta: string): Promise<number> {
    if (this.o.livre) return this.o.livre(pasta);
    for (const p of [pasta, join(pasta, '..')]) try { const s = await statfs(p); return s.bavail * s.bsize; } catch { /* tenta a de cima */ }
    return Infinity;
  }

  private terminar(motivo: string): Promise<Gravado> {
    if (this.salvando) return this.salvando.fim;
    const a = this.atual!;
    a.motivo = motivo;
    let ok!: (g: Gravado) => void;
    const fim = new Promise<Gravado>((x) => { ok = x; });
    this.salvando = { fim, ok };
    this.mudar({ ...this.agora, etapa: 'salvando' });
    this.o.pedir!({ fazer: 'parar', n: a.n });
    // Sem resposta, o que já foi gravado está no arquivo: o vídeo é escrito aos pedaços.
    setTimeout(() => { if (this.atual === a) this.acabou({ bytes: 0 }, true); }, SALVAR).unref();
    return fim;
  }

  private acabou(x: NonNullable<DoAplicativo['fim']>, semResposta = false): void {
    const a = this.atual!;
    if (a.acabando) return;
    if (!a.desde) return this.abrindo?.falha(new ErroFerramenta(typeof x.motivo === 'string' && x.motivo ? x.motivo : 'A gravação não começou.'));
    this.fechar();
    const motivo = a.motivo || (typeof x.motivo === 'string' ? x.motivo.slice(0, 300) : '');
    const mini = typeof x.mini === 'string' && x.mini.length <= MAX_MINI && /^\/9j\/[A-Za-z0-9+/]+=*$/.test(x.mini) ? x.mini : '';
    const g: Gravado = { caminho: a.caminho, nome: a.nome, ms: Math.max(0, this.hora() - a.desde), bytes: Number(x.bytes) || 0, foto: { nome: a.nome, mini, abrir: true }, ...(motivo ? { motivo } : {}) };
    a.acabando = true;
    const entregar = () => {
      const pedida = this.salvando;
      this.atual = null;
      this.salvando = null;
      this.o.salvou?.(a.caminho);
      this.mudar(GRAVADOR_PARADO);
      if (pedida) pedida.ok(g); else this.o.sozinho?.(g);
    };
    // Sem resposta, o aplicativo ainda pode estar escrevendo no arquivo: o índice fica para a próxima abertura.
    if (semResposta) return entregar();
    if (this.agora.etapa !== 'salvando') this.mudar({ ...this.agora, etapa: 'salvando' });
    void this.indexar(a.caminho).then(async () => { if (this.o.anotacao) await rm(this.o.anotacao, { force: true }).catch(() => undefined); }).then(entregar);
  }

  private mudar(e: EstadoGravador): void { this.agora = e; this.o.mudou?.(); }
}
