import type { Ponte } from './ponte';

/** Uma voz instalada no celular. `local`: fala sem internet. No Android elas não têm nome, então ganham um número. */
interface VozDoAparelho { id: string; nome: string; lang: string; local: boolean }
type EventoDaFala = { id: number; ev: 'comecou' | 'palavra' | 'acabou' | 'cortou' | 'erro' };
type EventoDoOuvido = { n: number; ev: 'comecou' | 'parcial' | 'final' | 'fim' | 'erro'; texto?: string; erro?: 'nao_ouvi' | 'negado' | 'rede' | 'ocupado' | 'falhou' };

/** O jeito de falar e de ouvir do próprio sistema, com a mesma cara do que o navegador oferece. O resto do aplicativo não percebe a diferença. */
export async function ligarVozDoAparelho(ponte: Ponte, deveOuvir: { agora(): boolean; aoMudar(fn: () => void): () => void }, temOuvido: boolean): Promise<void> {
  const vozes: SpeechSynthesisVoice[] = [];
  const sintese = new EventTarget();
  const lerVozes = async () => {
    const lista = await ponte.pedir<VozDoAparelho[]>('vozes').catch(() => []);
    vozes.splice(0, vozes.length, ...lista.map((v, i) => ({ voiceURI: v.id, name: v.nome || `Voz ${lista.filter((x) => x.lang === v.lang).indexOf(v) + 1}${v.local ? '' : ' (internet)'}`, lang: v.lang, localService: v.local, default: i === 0 })));
    sintese.dispatchEvent(new Event('voiceschanged'));
  };

  let ultimo = 0;
  const falas = new Map<number, Frase>();
  class Frase {
    lang = 'pt-BR'; rate = 1; pitch = 1; volume = 1;
    voice: SpeechSynthesisVoice | null = null;
    onstart: (() => void) | null = null;
    onboundary: (() => void) | null = null;
    onend: (() => void) | null = null;
    onerror: ((e: { error: string }) => void) | null = null;
    constructor(readonly text: string) {}
  }
  ponte.em<EventoDaFala>('fala', (e) => {
    const f = falas.get(e.id);
    if (!f) return;
    if (e.ev === 'comecou') return f.onstart?.();
    if (e.ev === 'palavra') return f.onboundary?.();
    falas.delete(e.id);
    if (e.ev === 'acabou') f.onend?.(); else f.onerror?.({ error: e.ev === 'cortou' ? 'canceled' : 'synthesis-failed' });
  });
  Object.assign(sintese, {
    getVoices: () => vozes,
    speak: (f: Frase) => {
      const id = ++ultimo;
      falas.set(id, f);
      ponte.pedir('falar', { id, texto: f.text, voz: f.voice?.voiceURI ?? '', lang: f.lang, ritmo: f.rate, tom: f.pitch, volume: f.volume })
        .catch(() => { if (falas.delete(id)) f.onerror?.({ error: 'synthesis-failed' }); });
    },
    cancel: () => { falas.clear(); void ponte.pedir('calar').catch(() => undefined); },
  });
  Object.defineProperty(window, 'speechSynthesis', { value: sintese, configurable: true });
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Frase, configurable: true });
  ponte.em('vozes', () => void lerVozes());
  await lerVozes();
  if (!temOuvido) { Object.defineProperty(window, 'SpeechRecognition', { value: undefined, configurable: true }); Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined, configurable: true }); return; }

  let vez = 0;
  /**
   * Fica "ligado" como o do navegador, mas só abre o microfone de verdade quando a pessoa pode falar.
   * No celular cada abertura faz um som e o microfone ouviria a própria resposta dele.
   */
  class Ouvido extends EventTarget {
    static readonly doAparelho = true;
    lang = 'pt-BR'; continuous = false; interimResults = false; processLocally = false;
    onresult: ((e: EventoFala) => void) | null = null;
    onend: (() => void) | null = null;
    onerror: ((e: Event & { error: string }) => void) | null = null;
    private vivo = false;
    private aberto = 0;
    private espera = 0;
    private falhas = 0;
    private largar: Array<() => void> = [];

    static async available(o: { processLocally: boolean }): Promise<'available' | 'unavailable'> { return !o.processLocally || await ponte.pedir<boolean>('ouvido_local').catch(() => false) ? 'available' : 'unavailable'; }

    start(): void {
      if (this.vivo) throw new Error('Já está ouvindo.');
      this.vivo = true;
      this.largar = [ponte.em<EventoDoOuvido>('ouvido', (e) => this.evento(e)), deveOuvir.aoMudar(this.conferir)];
      this.conferir();
    }

    private readonly conferir = (): void => {
      if (!this.vivo) return;
      const quer = deveOuvir.agora();
      if (quer && !this.aberto && !this.espera) this.abrir();
      else if (!quer && this.aberto) { this.aberto = 0; void ponte.pedir('parar_de_ouvir').catch(() => undefined); }
    };

    private abrir(): void {
      const n = this.aberto = ++vez;
      ponte.pedir('ouvir', { n, lang: this.lang, local: this.processLocally }).catch((e: { motivo?: string }) => { if (this.aberto === n) this.evento({ n, ev: 'erro', erro: e.motivo === 'negado' ? 'negado' : 'falhou' }); });
    }

    private evento(e: EventoDoOuvido): void {
      if (!this.vivo || e.n !== this.aberto) return;
      if (e.ev === 'parcial' || e.ev === 'final') {
        this.falhas = 0;
        if (e.texto?.trim()) this.onresult?.({ resultIndex: 0, results: [{ isFinal: e.ev === 'final', 0: { transcript: e.texto } }] } as unknown as EventoFala);
        if (e.ev === 'parcial') return;
      } else if (e.ev === 'comecou') return;
      this.aberto = 0;
      if (e.ev === 'erro' && e.erro !== 'nao_ouvi') {
        this.falhas++;
        const error = e.erro === 'negado' ? 'not-allowed' : e.erro === 'rede' ? 'network' : '';
        if (error) this.onerror?.(Object.assign(new Event('error'), { error }));
        if (!this.vivo) return;
      }
      // Reabre com calma: um serviço de voz que falha na hora não pode ficar piscando o microfone.
      this.espera = window.setTimeout(() => { this.espera = 0; this.conferir(); }, Math.min(15_000, 250 * 2 ** Math.min(this.falhas, 6)));
    }

    abort(): void {
      if (!this.vivo) return;
      this.vivo = false;
      clearTimeout(this.espera);
      this.espera = 0;
      this.largar.forEach((f) => f());
      if (this.aberto) { this.aberto = 0; void ponte.pedir('parar_de_ouvir').catch(() => undefined); }
      queueMicrotask(() => this.onend?.());
    }
  }
  Object.defineProperty(window, 'SpeechRecognition', { value: Ouvido, configurable: true });
}
