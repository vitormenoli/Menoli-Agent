import { paraFalar } from '../../nucleo/texto';
import type { ConfigVoz } from '../../nucleo/tipos';
import { audio, nivel } from './audio';

const LIMITE = 900;

export interface Boca {
  cfg(): ConfigVoz | null;
  token: string;
  aoMudar(falando: boolean): void;
  aoErro(texto: string): void;
}

/** Fala frase por frase, para começar antes de a resposta inteira chegar. */
export class Falante {
  /** Tudo que foi falado nesta resposta, para separar eco de interrupção. */
  dito = '';
  private fila: string[] = [];
  private sobra = '';
  private tocando = false;
  private geracao = 0;
  private parada: (() => void) | null = null;

  constructor(private readonly b: Boca) {}

  get falando(): boolean { return this.tocando; }

  adicionar(texto: string): void {
    this.sobra += texto;
    // Bloco de código aberto: espera fechar, para não ler código em voz alta.
    if ((this.sobra.match(/```/g)?.length ?? 0) % 2) return;
    const corte = /[\s\S]*(?:[.!?…:](?=\s)|\n)/.exec(this.sobra);
    if (!corte || corte[0].trim().length < 12) return;
    this.sobra = this.sobra.slice(corte[0].length);
    this.enfileirar(corte[0]);
  }

  terminar(): void {
    this.enfileirar(this.sobra);
    this.sobra = '';
  }

  falar(texto: string): void { this.adicionar(`${texto}\n`); this.terminar(); }

  calar(): void {
    this.geracao++;
    this.fila = [];
    this.sobra = '';
    this.parada?.();
    this.parada = null;
    this.mudar(false);
    this.dito = '';
  }

  private enfileirar(cru: string): void {
    const c = this.b.cfg();
    let texto = paraFalar(cru);
    if (!texto || !c || c.falar === 'desligado' || this.dito.length > LIMITE) return;
    if (this.dito.length + texto.length > LIMITE) texto = `${texto.slice(0, Math.max(0, LIMITE - this.dito.length)).replace(/\s+\S*$/, '')}. O resto está na tela.`;
    this.dito = `${this.dito} ${texto}`;
    if (this.dito.length > LIMITE) this.dito = this.dito.padEnd(LIMITE + 1);
    this.fila.push(texto);
    if (!this.tocando) void this.tocar();
  }

  private mudar(v: boolean): void {
    if (this.tocando === v) return;
    this.tocando = v;
    if (!v) nivel.fala = 0;
    this.b.aoMudar(v);
  }

  private async tocar(): Promise<void> {
    const g = this.geracao;
    this.mudar(true);
    while (this.fila.length && g === this.geracao) {
      const texto = this.fila.shift()!;
      const c = this.b.cfg();
      if (!c) break;
      try { await (c.falar === 'local' ? this.local(texto) : this.navegador(texto, c)); } catch (e) {
        if (g === this.geracao) this.b.aoErro(e instanceof Error ? e.message : 'A voz falhou.');
        this.fila = [];
      }
    }
    if (g !== this.geracao) return;
    this.mudar(false);
    this.dito = '';
  }

  private navegador(texto: string, c: ConfigVoz): Promise<void> {
    if (!('speechSynthesis' in window)) return Promise.reject(new Error('Este navegador não sabe falar.'));
    return new Promise((ok, falha) => {
      const f = new SpeechSynthesisUtterance(texto);
      const voz = escolherVoz(c.vozNavegador);
      f.lang = voz?.lang ?? 'pt-BR';
      if (voz) f.voice = voz;
      f.rate = c.velocidade;
      // O navegador não entrega o som da voz dele, então o movimento segue as palavras.
      let vivo = true;
      let impulso = 0;
      const mexer = () => {
        if (!vivo) return;
        impulso *= 0.9;
        nivel.fala = Math.min(1, 0.25 + impulso + 0.18 * Math.abs(Math.sin(performance.now() / 90)));
        requestAnimationFrame(mexer);
      };
      const seguranca = setTimeout(() => fim(), 4000 + texto.length * 160);
      const fim = (erro?: string) => { if (!vivo) return; vivo = false; clearTimeout(seguranca); nivel.fala = 0; if (erro) falha(new Error(erro)); else ok(); };
      f.onstart = mexer;
      f.onboundary = () => { impulso = 0.55; };
      f.onend = () => fim();
      f.onerror = (e) => fim(e.error === 'not-allowed' ? 'Clique na tela uma vez para eu poder falar.' : e.error === 'canceled' || e.error === 'interrupted' ? undefined : 'A voz do navegador falhou.');
      this.parada = () => { fim(); speechSynthesis.cancel(); };
      speechSynthesis.speak(f);
    });
  }

  private async local(texto: string): Promise<void> {
    const corte = new AbortController();
    this.parada = () => corte.abort();
    const g = this.geracao;
    const r = await fetch('/api/falar', { method: 'POST', headers: { authorization: `Bearer ${this.b.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ texto }), signal: corte.signal });
    if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { erro?: string }).erro ?? 'O servidor de voz falhou.');
    const ctx = audio();
    const som = await ctx.decodeAudioData(await r.arrayBuffer());
    if (g !== this.geracao) return;
    await new Promise<void>((ok) => {
      const fonte = ctx.createBufferSource();
      const medidor = ctx.createAnalyser();
      medidor.fftSize = 512;
      const dados = new Float32Array(medidor.fftSize);
      fonte.buffer = som;
      fonte.connect(medidor).connect(ctx.destination);
      let vivo = true;
      const mexer = () => {
        if (!vivo) return;
        medidor.getFloatTimeDomainData(dados);
        nivel.fala = Math.min(1, Math.sqrt(dados.reduce((s, x) => s + x * x, 0) / dados.length) * 5);
        requestAnimationFrame(mexer);
      };
      const fim = () => { if (!vivo) return; vivo = false; ok(); };
      this.parada = () => { fim(); fonte.stop(); };
      fonte.onended = fim;
      fonte.start();
      mexer();
    });
  }
}

/** Prefere a voz escolhida; senão, as vozes naturais em português do Brasil. */
export function escolherVoz(nome: string): SpeechSynthesisVoice | undefined {
  const vozes = speechSynthesis.getVoices();
  const pt = vozes.filter((v) => /^pt[-_]BR/i.test(v.lang));
  return vozes.find((v) => v.voiceURI === nome) ?? pt.find((v) => /natural|online/i.test(v.name)) ?? pt.find((v) => /google/i.test(v.name)) ?? pt[0] ?? vozes.find((v) => /^pt/i.test(v.lang));
}
