import { CAMERA_DESLIGADA, cameraSempre, pediuCamera, type EstadoDaCamera, type Webcam } from '../nucleo/ferramentas/camera';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { IA_QUE_VE, semOlhos } from '../nucleo/ferramentas/tela';
import type { Imagem } from '../nucleo/provedores/tipos';
import type { Config } from '../nucleo/tipos';

/** A pessoa pode demorar para liberar a câmera no Windows, e algumas levam segundos para acender. */
const PRAZO = 25_000;
const MAX_FOTO = 6_000_000;
const OLHADA = 5_000;
/** Uma câmera que não abriu é tentada de novo, cada vez com mais calma. */
const TENTAR = { primeira: 10_000, maxima: 60_000 };
/** Gravadores costumam precisar da câmera só para eles. */
const GRAVADOR = /^(?:(obs)(?:64|32)?|(streamlabs).*|(xsplit).*|(camtasia).*|(bandicam)|(windowscamera))\.exe$/i;
const NOMES: Record<string, string> = { obs: 'OBS', streamlabs: 'Streamlabs', xsplit: 'XSplit', camtasia: 'Camtasia', bandicam: 'Bandicam', windowscamera: 'aplicativo Câmera' };

/** O gravador que está aberto, se houver, a partir da lista do tasklist. */
export function gravadorAberto(lista: string): string | null {
  const achado = lista.split('\n').map((l) => GRAVADOR.exec(l.slice(1, l.indexOf('"', 1)))).find(Boolean);
  return achado ? NOMES[achado.slice(1).find(Boolean)!.toLowerCase()]! : null;
}

interface Fontes {
  /** Fala com a parte do aplicativo que abre a câmera. Sem ela, não há câmera aqui. */
  pedir?(m: unknown): void;
  /** 0 é a primeira câmera, a mesma do controle com a mão. */
  qual(): number;
  prazoMs?: number;
  cfg?(): Readonly<Config>;
  /** Agora não é hora de câmera ligada, mesmo com a opção ligada: no modo sem censura ele não vê nada. */
  semVez?(): boolean;
  /** Os programas abertos, no formato do tasklist. */
  programas?(): Promise<string>;
  mudou?(): void;
  /** A pessoa desligou a câmera pelo ícone perto do relógio. */
  desligou?(): void;
  /** A pessoa clicou em Esconder na imagem do canto. */
  escondeu?(): void;
}

/** Pede a foto ao aplicativo, uma de cada vez, e cuida da câmera que fica ligada. A imagem passa pela memória e não é guardada. */
export class WebcamDoPc implements Webcam {
  private n = 0;
  private espera: { n: number; fim(r: { foto?: string; erro?: string }): void } | null = null;
  private agora: EstadoDaCamera = CAMERA_DESLIGADA;
  /** Qual câmera foi pedida ao aplicativo, e quando. */
  private aberta: { camera: number; em: number; naTela: boolean } | null = null;
  private relogio: NodeJS.Timeout | null = null;
  private olhando: Promise<void> | null = null;
  private insiste = false;
  /** O aplicativo já sabe abrir a câmera. Antes disso, o pedido se perderia. */
  private pronta = false;
  private falhas = 0;
  private tentarEm = 0;

  constructor(private readonly o: Fontes) {}

  get existe(): boolean { return this.o.pedir !== undefined; }
  estado(): EstadoDaCamera { return this.agora; }

  /** Abre, troca ou fecha a câmera que fica ligada. Chamado a cada mudança que pode mexer com ela. */
  ajustar(): void {
    if (!this.quer()) {
      if (this.relogio) clearInterval(this.relogio);
      this.relogio = null;
      this.insiste = false;
      this.falhas = this.tentarEm = 0;
      this.largar();
      this.mudar(CAMERA_DESLIGADA);
      return;
    }
    if (this.aberta && this.aberta.camera !== this.o.qual()) this.abrir();
    else if (this.aberta && this.aberta.naTela !== this.naTela) { this.aberta.naTela = this.naTela; this.o.pedir!({ fazer: 'mostrar', naTela: this.naTela }); }
    this.relogio ??= setInterval(() => void this.olhar(), OLHADA).unref();
    void this.olhar();
  }

  /** "Liga a câmera" com ela já ligada: vale mais do que o gravador que está aberto. */
  insistir(): void { this.insiste = true; this.falhas = this.tentarEm = 0; void this.olhar(); }

  /** Cede a câmera para um gravador que abriu, e abre de novo quando dá. */
  olhar(): Promise<void> { return (this.olhando ??= this.conferir().finally(() => { this.olhando = null; })); }

  /** A foto que vai junto com um pedido sobre a pessoa ou sobre o que ela mostra. */
  async junto(texto: string, sinal: AbortSignal): Promise<{ imagem: Imagem } | { nao: string } | null> {
    if (!this.quer() || !pediuCamera(texto)) return null;
    if (this.agora.etapa === 'esperando') return { nao: this.agora.motivo };
    return { imagem: await this.tirar(sinal) };
  }

  async tirar(sinal: AbortSignal): Promise<Imagem> {
    if (this.espera) throw new ErroFerramenta('Já estou olhando pela câmera. Espere essa foto terminar.');
    const n = ++this.n;
    const r = await new Promise<{ foto?: string; erro?: string }>((ok) => {
      const desistir = () => fim({ erro: 'Cancelado.' });
      const fim = (x: { foto?: string; erro?: string }) => {
        if (this.espera?.n !== n) return;
        this.espera = null;
        clearTimeout(prazo);
        sinal.removeEventListener('abort', desistir);
        // Sem foto, a janelinha não pode ficar com a câmera aberta.
        if (!x.foto) this.o.pedir!({ fazer: 'fechar', n });
        ok(x);
      };
      const prazo = setTimeout(() => fim({ erro: 'A câmera demorou demais para abrir.' }), this.o.prazoMs ?? PRAZO);
      this.espera = { n, fim };
      sinal.addEventListener('abort', desistir);
      if (sinal.aborted) return desistir();
      this.o.pedir!({ fazer: 'foto', n, camera: this.o.qual() });
    });
    if (!r.foto) throw new ErroFerramenta(r.erro || 'Não consegui olhar pela câmera.');
    return { tipo: 'image/jpeg', dados: r.foto };
  }

  receber(m: unknown): void {
    const x = Object(m) as { n?: unknown; foto?: unknown; erro?: unknown; sempre?: unknown };
    if (x.sempre !== undefined) return this.daLigada(x.sempre, x.erro);
    if (!this.espera || x.n !== this.espera.n) return;
    if (typeof x.foto === 'string' && x.foto.length <= MAX_FOTO && /^\/9j\/[A-Za-z0-9+/]+=*$/.test(x.foto)) this.espera.fim({ foto: x.foto });
    else this.espera.fim({ erro: typeof x.erro === 'string' ? x.erro.slice(0, 300) : '' });
  }

  fechar(): void { if (this.relogio) clearInterval(this.relogio); this.relogio = null; this.largar(); }

  private quer(): boolean { return this.pronta && this.existe && this.o.cfg !== undefined && cameraSempre(this.o.cfg()) && !this.o.semVez?.(); }

  private get naTela(): boolean { return this.o.cfg?.().cameraNaTela === true; }

  private async conferir(): Promise<void> {
    const lista = await this.o.programas?.().catch(() => '') ?? '';
    if (!this.quer()) return;
    if (semOlhos(this.o.cfg!())) { this.largar(); return this.mudar({ etapa: 'esperando', motivo: `A IA em uso não entende imagens. Escolha outra em Configurações, na aba Cérebro, como ${IA_QUE_VE}.` }); }
    const achado = gravadorAberto(lista);
    if (!achado) this.insiste = false;
    else if (!this.insiste) {
      this.largar();
      this.falhas = this.tentarEm = 0;
      return this.mudar({ etapa: 'esperando', motivo: `Deixei a câmera livre para o ${achado}. Ligo de novo quando ele fechar, ou se você disser "liga a câmera".` });
    }
    if (this.aberta) {
      if (this.agora.etapa === 'abrindo' && Date.now() - this.aberta.em > (this.o.prazoMs ?? PRAZO)) this.falhou('A câmera demorou demais para abrir.');
      return;
    }
    if (Date.now() >= this.tentarEm) this.abrir();
  }

  private abrir(): void {
    const { naTela } = this;
    this.aberta = { camera: this.o.qual(), em: Date.now(), naTela };
    this.o.pedir!({ fazer: 'ligar', camera: this.aberta.camera, naTela });
    // Uma nova tentativa não troca o motivo na tela por um "abrindo" a cada vez.
    if (!this.falhas) this.mudar({ etapa: 'abrindo', motivo: '' });
  }

  private largar(): void { if (this.aberta) { this.aberta = null; this.o.pedir!({ fazer: 'desligar' }); } }

  private daLigada(o: unknown, erro: unknown): void {
    if (o === 'pronto') { this.pronta = true; return this.ajustar(); }
    if (o === 'desligou') return this.o.desligou?.();
    if (o === 'escondeu') return this.o.escondeu?.();
    if (!this.aberta) return;
    if (o === 'abriu') { this.falhas = this.tentarEm = 0; this.mudar({ etapa: 'ligada', motivo: '' }); }
    else if (o === 'falhou') this.falhou(typeof erro === 'string' && erro ? erro.slice(0, 300) : 'Não consegui abrir a câmera.');
  }

  private falhou(motivo: string): void {
    this.largar();
    this.tentarEm = Date.now() + Math.min(TENTAR.maxima, TENTAR.primeira * 2 ** this.falhas++);
    this.mudar({ etapa: 'esperando', motivo });
  }

  private mudar(e: EstadoDaCamera): void {
    if (e.etapa === this.agora.etapa && e.motivo === this.agora.motivo) return;
    this.agora = e;
    this.o.mudou?.();
  }
}
