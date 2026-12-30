import { ordemDoDitado, type EstadoDitado, type OrdemDoDitado } from '../nucleo/ditado';
import { ErroFerramenta } from '../nucleo/ferramentas/registro';
import { pedeSilencio, separarAtivacao } from '../nucleo/texto';

/** Por que ele não escreve ali. */
export type Bloqueio = 'senha' | 'admin' | 'terminal' | 'sistema' | 'eu' | 'sem_campo';
export interface Foco { programa: string; /** Muda quando a pessoa troca de campo. */ campo: string; bloqueio: Bloqueio | '' }

/** Quem escreve de verdade. Cada ação confere o campo de novo, porque a pessoa pode ter saído dele. */
export interface Escritor {
  /** Só o programa em foco, sem olhar o campo. */
  janela(): Promise<Pick<Foco, 'programa' | 'bloqueio'>>;
  foco(): Promise<Foco>;
  /** `junta`: faz parte do trecho anterior, e sai junto com ele. */
  escrever(campo: string, texto: string, junta: boolean): Promise<void>;
  linha(campo: string, quantas: number): Promise<void>;
  /** Sem dizer quantas letras, apaga o último trecho inteiro. Recusa se alguém mexeu no texto depois dele. */
  apagar(campo: string, letras?: number): Promise<void>;
  encerrar(): void;
}

export class ErroDitado extends Error {}

const AVISOS: Readonly<Record<string, string>> = {
  senha: 'Esse campo parece ser de senha, então não escrevi.',
  admin: 'Não escrevo em programa aberto como administrador.',
  terminal: 'Não escrevo em terminal.',
  sistema: 'Não escrevo no Executar, no Explorador nem em janelas do sistema.',
  eu: 'Clique no campo do programa onde quer escrever.',
  sem_campo: 'Não achei onde escrever. Clique no campo de texto e repita.',
  mudou: 'Você trocou de campo na hora. Repita a frase.',
  teclas: 'Solte Ctrl, Shift, Alt e Windows e repita a frase.',
  mexeu: 'O texto mudou depois que escrevi, então não apaguei.',
  nada: 'Não tenho nada meu para apagar nesse campo.',
  barrado: 'O Windows não deixou escrever nesse programa.',
};
const FALHOU = 'O Windows não respondeu. Repita a frase.';
const FIM_DE_FRASE = /[.,!?…]$/;

interface Fontes {
  escritor: Escritor;
  sistema?: NodeJS.Platform;
  /** O motivo de não dar para ouvir agora, ou vazio. */
  semOuvir(): string;
  nome(): { nome: string; grafias: readonly string[] };
  aoMudar(): void;
  /** Desligou sem a pessoa pedir. */
  aoDesligar(motivo: string): void;
  silencioMs?: number;
  olharMs?: number;
}

/**
 * Escreve o que a pessoa fala no programa em foco. Só recebe texto da escuta deste PC: nenhuma mensagem da tela,
 * ferramenta, plugin ou IA tem como mandar um texto para cá. Nada do que passa por aqui é guardado nem registrado.
 */
export class Ditado {
  private vez = 0;
  private aceso = false;
  private programa = '';
  private avisoDaJanela = '';
  private avisoDaFala = '';
  private fila: Promise<void> = Promise.resolve();
  /** O último trecho, para juntar com o próximo e para "apaga isso". */
  private ultimo: { campo: string; texto: string; antes: boolean } | null = null;
  private silencio: NodeJS.Timeout | null = null;
  private olheiro: NodeJS.Timeout | null = null;

  constructor(private readonly f: Fontes) {}

  get ligado(): boolean { return this.aceso; }
  private get noWindows(): boolean { return (this.f.sistema ?? process.platform) === 'win32'; }

  estado(): EstadoDitado {
    return { pode: this.noWindows && !this.f.semOuvir(), ligado: this.aceso, programa: this.programa, aviso: this.avisoDaFala || this.avisoDaJanela };
  }

  ligar(): string {
    if (!this.noWindows) throw new ErroFerramenta('Por enquanto o ditado só funciona no Windows.');
    if (this.aceso) return 'O ditado já está ligado. Para parar, diga "para o ditado".';
    const falta = this.f.semOuvir();
    if (falta) throw new ErroFerramenta(falta);
    this.aceso = true;
    this.vez++;
    this.programa = this.avisoDaJanela = this.avisoDaFala = '';
    this.ultimo = null;
    this.contarSilencio();
    this.olhar(this.vez);
    this.f.aoMudar();
    return 'Ditado ligado. Clique onde quer escrever e fale. Diga "nova linha", "apaga isso" ou "para o ditado".';
  }

  /** Falso se já estava desligado. Com motivo, a pessoa não pediu e precisa saber. */
  desligar(motivo = ''): boolean {
    if (!this.aceso) return false;
    this.aceso = false;
    this.vez++;
    this.ultimo = null;
    if (this.silencio) clearTimeout(this.silencio);
    if (this.olheiro) clearTimeout(this.olheiro);
    this.f.escritor.encerrar();
    this.f.aoMudar();
    if (motivo) this.f.aoDesligar(motivo);
    return true;
  }

  /** Uma fala que o reconhecedor terminou. */
  ouvir(fala: string): Promise<void> {
    if (!this.aceso) return this.fila;
    const { nome, grafias } = this.f.nome();
    const { chamou, resto } = separarAtivacao(fala, nome, grafias);
    const ordem: OrdemDoDitado | null = chamou && pedeSilencio(resto) ? { tipo: 'desligar' } : (chamou && ordemDoDitado(resto)?.tipo === 'desligar' ? { tipo: 'desligar' } : ordemDoDitado(fala));
    if (!ordem) return this.fila;
    if (ordem.tipo === 'desligar') { this.desligar(); return this.fila; }
    this.contarSilencio();
    const vez = this.vez;
    this.fila = this.fila.then(async () => {
      if (vez !== this.vez) return;
      let aviso = '';
      try { await this.fazer(ordem, vez); } catch (e) {
        aviso = (e instanceof ErroDitado && AVISOS[e.message]) || FALHOU;
        // Só o código do erro: o texto ditado nunca vai para o registro.
        if (aviso === FALHOU) console.error('[ditado]', ordem.tipo, e instanceof ErroDitado ? e.message : 'falhou');
      }
      if (vez !== this.vez || aviso === this.avisoDaFala) return;
      this.avisoDaFala = aviso;
      this.f.aoMudar();
    });
    return this.fila;
  }

  private async fazer(ordem: Exclude<OrdemDoDitado, { tipo: 'desligar' }>, vez: number): Promise<void> {
    const { escritor } = this.f;
    const foco = await escritor.foco();
    if (vez !== this.vez) return;
    this.mostrar(foco.programa);
    if (foco.bloqueio) throw new ErroDitado(foco.bloqueio);
    const { campo } = foco;
    const u = this.ultimo?.campo === campo ? this.ultimo : null;
    if (ordem.tipo === 'apagar') {
      if (!u?.texto) throw new ErroDitado('nada');
      this.ultimo = null;
      await escritor.apagar(campo);
      this.ultimo = { campo, texto: '', antes: u.antes };
      return;
    }
    if (ordem.tipo === 'linha') {
      this.ultimo = null;
      await escritor.linha(campo, ordem.quantas);
      this.ultimo = { campo, texto: '\n'.repeat(ordem.quantas), antes: false };
      return;
    }
    if (ordem.tipo === 'sinal' && u?.texto.trim()) {
      const { sinal } = ordem;
      if (u.texto.endsWith(sinal)) return;
      this.ultimo = null;
      // O reconhecedor já fecha cada fala com um ponto. "Vírgula" troca esse ponto.
      const tira = FIM_DE_FRASE.test(u.texto);
      if (tira) await escritor.apagar(campo, 1);
      if (vez !== this.vez) return;
      await escritor.escrever(campo, sinal, true);
      this.ultimo = { ...u, texto: (tira ? u.texto.slice(0, -1) : u.texto) + sinal };
      return;
    }
    const antes = ordem.tipo === 'texto' && u !== null && (u.texto ? !u.texto.endsWith('\n') : u.antes);
    const texto = (antes ? ' ' : '') + (ordem.tipo === 'texto' ? ordem.texto : ordem.sinal);
    this.ultimo = null;
    await escritor.escrever(campo, texto, false);
    this.ultimo = { campo, texto, antes };
  }

  private mostrar(programa: string): void {
    if (programa === this.programa) return;
    this.programa = programa;
    this.f.aoMudar();
  }

  private contarSilencio(): void {
    if (this.silencio) clearTimeout(this.silencio);
    const ms = this.f.silencioMs ?? 3 * 60_000;
    this.silencio = setTimeout(() => this.desligar('Fiquei 3 minutos sem ouvir nada para escrever.'), ms);
    this.silencio.unref();
  }

  /** Mantém na faixa o nome do programa que vai receber o texto. */
  private olhar(vez: number): void {
    const ver = async () => {
      const j = await this.f.escritor.janela().catch(() => null);
      if (vez !== this.vez) return;
      const aviso = j?.bloqueio ? AVISOS[j.bloqueio]! : '';
      if (j && (j.programa !== this.programa || aviso !== this.avisoDaJanela)) {
        // Trocou de programa: o aviso do outro não vale mais.
        if (j.programa !== this.programa) this.avisoDaFala = '';
        this.programa = j.programa;
        this.avisoDaJanela = aviso;
        this.f.aoMudar();
      }
      this.olheiro = setTimeout(() => void ver(), this.f.olharMs ?? 1000);
      this.olheiro.unref();
    };
    void ver();
  }
}
