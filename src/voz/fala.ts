import { emFrases, paraFalar } from '../../nucleo/texto';
import type { ConfigVoz } from '../../nucleo/tipos';
import { audio, nivel } from './audio';

const LIMITE = 900;

export interface Boca {
  cfg(): ConfigVoz | null;
  token: string;
  aoMudar(falando: boolean): void;
  aoErro(texto: string): void;
}

/** Nestes modos o som toca dentro da página, então dá para pausar e o navegador tira o eco do microfone. */
const porArquivo = (c: ConfigVoz | null): boolean => c?.falar === 'local' || c?.falar === 'embutido';

interface Frase { texto: string; som?: Promise<AudioBuffer>; corte?: AbortController }

/** Fala frase por frase, para começar antes de a resposta inteira chegar. */
export class Falante {
  /** Tudo que foi falado nesta resposta, para separar eco de interrupção. */
  dito = '';
  private fila: Frase[] = [];
  private sobra = '';
  private tocando = false;
  private geracao = 0;
  private parada: (() => void) | null = null;
  private pausado = false;
  private aoPausar: (() => void) | null = null;
  private aoRetomar: (() => void) | null = null;

  constructor(private readonly b: Boca) {}

  get falando(): boolean { return this.tocando; }
  get emPausa(): boolean { return this.pausado; }
  /** Só dá para pausar o som que a própria página toca. */
  get podePausar(): boolean { return this.tocando && porArquivo(this.b.cfg()); }

  pausar(): void {
    if (!this.podePausar || this.pausado) return;
    this.pausado = true;
    this.aoPausar?.();
  }

  retomar(): void {
    if (!this.pausado) return;
    this.pausado = false;
    this.aoRetomar?.();
  }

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
    this.fila.forEach((f) => f.corte?.abort());
    this.fila = [];
    this.pausado = false;
    this.sobra = '';
    this.parada?.();
    this.parada = null;
    this.aoPausar = null;
    this.aoRetomar?.();
    this.aoRetomar = null;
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
    this.fila.push(...(porArquivo(c) ? emFrases(texto) : [texto]).map((t) => ({ texto: t })));
    if (!this.tocando) void this.tocar();
    else this.adiantar();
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
      const frase = this.fila.shift()!;
      const c = this.b.cfg();
      if (!c) break;
      try { await (porArquivo(c) ? this.local(frase) : this.navegador(frase.texto, c)); } catch (e) {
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

  /** Pede a próxima frase enquanto a atual toca, para não ficar um buraco entre elas. */
  private adiantar(): void {
    const f = this.fila[0];
    if (f && !f.som && porArquivo(this.b.cfg())) this.gerar(f).catch(() => undefined);
  }

  private gerar(f: Frase): Promise<AudioBuffer> {
    const corte = new AbortController();
    f.corte = corte;
    f.som ??= pedirFala(this.b.token, f.texto, corte.signal);
    return f.som;
  }

  private async local(f: Frase): Promise<void> {
    const g = this.geracao;
    this.parada = () => f.corte?.abort();
    const som = await (f.som ?? this.gerar(f));
    if (g !== this.geracao) return;
    if (this.pausado) await new Promise<void>((ok) => { this.aoRetomar = ok; });
    if (g !== this.geracao) return;
    this.adiantar();
    const ctx = audio();
    await new Promise<void>((ok) => {
      const medidor = ctx.createAnalyser();
      medidor.fftSize = 512;
      medidor.connect(ctx.destination);
      const dados = new Float32Array(medidor.fftSize);
      let fonte: AudioBufferSourceNode | null = null;
      let ini = 0;
      let vivo = true;
      const tocarDe = (posicao: number) => {
        fonte = ctx.createBufferSource();
        fonte.buffer = som;
        fonte.connect(medidor);
        const esta = fonte;
        fonte.onended = () => { if (fonte === esta) fim(); };
        ini = ctx.currentTime - posicao;
        fonte.start(0, posicao);
      };
      const mexer = () => {
        if (!vivo) return;
        medidor.getFloatTimeDomainData(dados);
        nivel.fala = Math.min(1, Math.sqrt(dados.reduce((s, x) => s + x * x, 0) / dados.length) * 5);
        requestAnimationFrame(mexer);
      };
      const soltar = () => { const s = fonte; fonte = null; try { s?.stop(); } catch { /* já parou */ } };
      const fim = () => { if (!vivo) return; vivo = false; this.aoPausar = null; this.aoRetomar = null; medidor.disconnect(); ok(); };
      let parouEm = 0;
      this.aoPausar = () => { parouEm = ctx.currentTime - ini; soltar(); };
      this.aoRetomar = () => tocarDe(voltarParaPausa(som.getChannelData(0), som.sampleRate, parouEm));
      this.parada = () => { soltar(); fim(); };
      tocarDe(0);
      mexer();
    });
  }
}

export async function pedirFala(token: string, texto: string, sinal?: AbortSignal, voz?: string): Promise<AudioBuffer> {
  const r = await fetch('/api/falar', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ texto, ...(voz ? { voz } : {}) }), ...(sinal ? { signal: sinal } : {}) });
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { erro?: string }).erro ?? 'O servidor de voz falhou.');
  return audio().decodeAudioData(await r.arrayBuffer());
}

/** Acha a última pausa curta antes do ponto em que ele parou, para voltar no começo de uma palavra. */
export function voltarParaPausa(som: Float32Array, taxa: number, segundos: number): number {
  const passo = Math.floor(taxa * 0.02);
  const fim = Math.min(som.length, Math.floor(segundos * taxa));
  const limite = Math.max(0, fim - taxa * 2);
  for (let i = fim - Math.floor(taxa * 0.25); i > limite; i -= passo) {
    let soma = 0;
    for (let k = i; k < i + passo; k++) soma += (som[k] ?? 0) ** 2;
    if (Math.sqrt(soma / passo) < 0.008) return i / taxa;
  }
  return limite / taxa;
}

/** Prefere a voz escolhida; senão, as vozes naturais em português do Brasil. */
export function escolherVoz(nome: string): SpeechSynthesisVoice | undefined {
  const vozes = speechSynthesis.getVoices();
  const pt = vozes.filter((v) => /^pt[-_]BR/i.test(v.lang));
  return vozes.find((v) => v.voiceURI === nome) ?? pt.find((v) => /natural|online/i.test(v.name)) ?? pt.find((v) => /google/i.test(v.name)) ?? pt[0] ?? vozes.find((v) => /^pt/i.test(v.lang));
}
