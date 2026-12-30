import { emFrases, paraFalar } from '../../nucleo/texto';
import type { ConfigVoz } from '../../nucleo/tipos';
import { TEXTO_REFERENCIA } from '../../nucleo/vozes';
import { audio, nivel } from './audio';
import { AjusteDeSom } from './tom';
import { VELOCIDADE } from '../../nucleo/ajustes';

const LIMITE = 900;

export interface Boca {
  cfg(): ConfigVoz | null;
  token: string;
  aoMudar(falando: boolean): void;
  aoErro(texto: string): void;
}

/** Nestes modos o som toca dentro da página, então dá para pausar e o navegador tira o eco do microfone. */
const porArquivo = (c: ConfigVoz | null): boolean => c?.falar === 'local' || c?.falar === 'embutido' || c?.falar === 'google';
/** Cada pedido ao Google gasta da cota: as frases que ainda esperam vão juntas, até este tamanho. */
const JUNTAS = 600;

/** O servidor não tem voz para pôr no lugar: esta frase sai pela voz do sistema. */
class SemVozNoServidor extends Error {}

/** Entrega um texto longo aos poucos, para a voz não precisar dele inteiro na fila. */
export interface FonteDeLeitura { proxima(): string | null; comecou(): void; acabou(): void; calou(): void }

interface Frase { texto: string; lida?: true; som?: Promise<Som>; corte?: AbortController }

/** Fala frase por frase, para começar antes de a resposta inteira chegar. */
export class Falante {
  /** Tudo que foi falado nesta resposta, para separar eco de interrupção. */
  dito = '';
  private fila: Frase[] = [];
  private fonte: FonteDeLeitura | null = null;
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

  /** Toca prévias gravadas na mesma fila da fala, para o "para" e o filtro de eco valerem também aqui. */
  previas(vozes: Array<{ id: number; nome: string }>): void {
    for (const v of vozes) {
      const texto = vozes.length > 1 ? `Voz ${v.nome}.` : '';
      if (texto) this.enfileirar(texto);
      this.dito = `${this.dito} ${TEXTO_PREVIA}`;
      const f: Frase = { texto: TEXTO_PREVIA, som: pegarPrevia(v.id, this.b.cfg()) };
      // Quem toca trata o erro; sem isto, uma prévia que falha antes da vez dela vira erro solto.
      f.som!.catch(() => undefined);
      this.fila.push(f);
      if (!this.tocando) void this.tocar();
    }
  }

  falar(texto: string): void { this.adicionar(`${texto}\n`); this.terminar(); }

  /** Lê do começo ao fim, um pedaço por vez, sem o limite das respostas. */
  ler(fonte: FonteDeLeitura): void {
    this.calar();
    this.fonte = fonte;
    void this.tocar();
  }

  /** Mantém só a próxima frase na fila, além da que está tocando. */
  private encher(): void {
    while (this.fonte && this.fila.length < 1) {
      const texto = this.fonte.proxima();
      if (texto === null) return;
      this.fila.push({ texto, lida: true });
    }
  }

  calar(): void {
    this.geracao++;
    const fonte = this.fonte;
    this.fonte = null;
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
    fonte?.calou();
  }

  private enfileirar(cru: string): void {
    const c = this.b.cfg();
    let texto = paraFalar(cru);
    if (!texto || !c || c.falar === 'desligado' || this.dito.length > LIMITE) return;
    if (this.dito.length + texto.length > LIMITE) texto = `${texto.slice(0, Math.max(0, LIMITE - this.dito.length)).replace(/\s+\S*$/, '')}. O resto está na tela.`;
    this.dito = `${this.dito} ${texto}`;
    if (this.dito.length > LIMITE) this.dito = this.dito.padEnd(LIMITE + 1);
    const ultima = this.fila.at(-1);
    if (c.falar === 'google' && ultima && !ultima.lida && !ultima.som && ultima.texto.length + texto.length < JUNTAS) { ultima.texto += ` ${texto}`; return; }
    this.fila.push(...(c.falar === 'google' ? [texto] : porArquivo(c) ? emFrases(texto) : [texto]).map((t) => ({ texto: t })));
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
    while ((this.encher(), this.fila.length) && g === this.geracao) {
      const frase = this.fila.shift()!;
      const c = this.b.cfg();
      if (!c) break;
      if (frase.lida) {
        this.dito = `${this.dito} ${frase.texto}`.slice(-Math.max(300, frase.texto.length));
        this.fonte?.comecou();
        this.encher();
      }
      try {
        await (frase.som || porArquivo(c) ? this.local(frase).catch((e: unknown) => { if (e instanceof SemVozNoServidor && g === this.geracao) return this.navegador(frase.texto, c); throw e; }) : this.navegador(frase.texto, c));
      } catch (e) {
        if (g === this.geracao) this.b.aoErro(e instanceof Error ? e.message : 'A voz falhou.');
        if (g === this.geracao && this.fonte) return this.calar();
        this.fila = [];
      }
    }
    if (g !== this.geracao) return;
    const fonte = this.fonte;
    this.fonte = null;
    fonte?.acabou();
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
      f.pitch = 2 ** (c.tom / 12);
      f.volume = Math.min(1, c.volume);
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

  private gerar(f: Frase): Promise<Som> {
    const corte = new AbortController();
    f.corte = corte;
    f.som ??= pedirFala(this.b.token, f.texto, this.b.cfg(), corte.signal);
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
    await new Promise<void>((ok, falha) => {
      const t = tocarSom(som, (e) => { this.aoPausar = null; this.aoRetomar = null; if (e) falha(e); else ok(); }, this.b.cfg()?.volume);
      this.aoPausar = t.pausar;
      this.aoRetomar = t.retomar;
      this.parada = () => { f.corte?.abort(); t.parar(); };
    });
  }
}

/** O que as prévias dizem, para o microfone não confundir com a pessoa chamando. */
const TEXTO_PREVIA = `${TEXTO_REFERENCIA} Como posso te ajudar? Menoli`;
/** A prévia da voz em uso sai com o tom e a velocidade escolhidos; as outras, como elas são. */
export async function pegarPrevia(id: number, c: ConfigVoz | null): Promise<Som> {
  const p = await fetch(`previas/${id}.mp3`);
  if (!p.ok) throw new Error('Não achei a prévia desta voz.');
  const b = await audio().decodeAudioData(await p.arrayBuffer());
  return inteiro(b, c && c.falar === 'embutido' && c.vozEmbutida === id ? new AjusteDeSom(b.sampleRate, c.tom, c.velocidade / VELOCIDADE.normal) : null);
}

function inteiro(b: AudioBuffer, ajuste: AjusteDeSom | null): Som {
  const som = new Som(b.sampleRate, ajuste && !ajuste.parado ? undefined : b.getChannelData(0), ajuste);
  if (!som.completo) { som.juntar(b.getChannelData(0)); som.acabar(); }
  return som;
}

const RESERVA_S = 0.12;

/** Toca um som que ainda pode estar chegando, com pausa e volta. */
export function tocarSom(som: Som, aoFim: (e?: Error) => void, volume = 1): { pausar(): void; retomar(): void; parar(): void } {
  const ctx = audio();
  const medidor = ctx.createAnalyser();
  medidor.fftSize = 512;
  const ganho = ctx.createGain();
  ganho.gain.value = volume;
  medidor.connect(ganho);
  let limite: DynamicsCompressorNode | null = null;
  if (volume > 1) {
    // Acima do normal, segura os picos para o som não estourar.
    limite = ctx.createDynamicsCompressor();
    limite.threshold.value = -6;
    limite.ratio.value = 12;
    ganho.connect(limite).connect(ctx.destination);
  } else ganho.connect(ctx.destination);
  const dados = new Float32Array(medidor.fftSize);
  let trechos: Array<{ fonte: AudioBufferSourceNode; em: number; de: number; n: number }> = [];
  let agendado = 0;
  let livre = 0;
  let vivo = true;
  let parado = false;
  const fim = (e?: Error) => {
    if (!vivo) return;
    vivo = false;
    som.aoChegar = null;
    soltar();
    medidor.disconnect();
    ganho.disconnect();
    limite?.disconnect();
    aoFim(e);
  };
  const soltar = () => { const t = trechos; trechos = []; for (const x of t) { x.fonte.onended = null; try { x.fonte.stop(); } catch { /* já parou */ } } };
  const agendar = () => {
    if (!vivo || parado) return;
    const falta = som.n - agendado;
    // Começar com um pouco guardado evita engasgo se o próximo pedaço atrasar.
    if (falta > 0 && (som.completo || trechos.length > 0 || falta >= som.taxa * RESERVA_S)) {
      const b = ctx.createBuffer(1, falta, som.taxa);
      b.copyToChannel(som.dados.subarray(agendado, som.n) as Float32Array<ArrayBuffer>, 0);
      const fonte = ctx.createBufferSource();
      fonte.buffer = b;
      fonte.connect(medidor);
      const em = Math.max(livre, ctx.currentTime + 0.02);
      const t = { fonte, em, de: agendado, n: falta };
      fonte.onended = () => {
        trechos = trechos.filter((x) => x !== t);
        agendar();
      };
      fonte.start(em);
      trechos.push(t);
      livre = em + falta / som.taxa;
      agendado = som.n;
    }
    if (som.completo && agendado >= som.n && !trechos.length) fim(som.erro);
  };
  const mexer = () => {
    if (!vivo) return;
    medidor.getFloatTimeDomainData(dados);
    nivel.fala = Math.min(1, Math.sqrt(dados.reduce((s, x) => s + x * x, 0) / dados.length) * 5);
    requestAnimationFrame(mexer);
  };
  som.aoChegar = agendar;
  agendar();
  mexer();
  return {
    pausar: () => {
      if (parado || !vivo) return;
      parado = true;
      const agora = ctx.currentTime;
      const t = trechos.filter((x) => x.em <= agora).pop();
      const onde = t ? t.de + Math.min(t.n, Math.floor((agora - t.em) * som.taxa)) : trechos[0]?.de ?? agendado;
      soltar();
      agendado = Math.floor(voltarParaPausa(som.dados.subarray(0, som.n), som.taxa, onde / som.taxa) * som.taxa);
    },
    retomar: () => { if (!parado) return; parado = false; livre = 0; agendar(); },
    parar: () => fim(),
  };
}

/** Som inteiro ou ainda chegando do servidor. */
export class Som {
  dados: Float32Array;
  n = 0;
  completo = false;
  erro: Error | undefined;
  aoChegar: (() => void) | null = null;
  constructor(readonly taxa: number, inteiro?: Float32Array, private readonly ajuste: AjusteDeSom | null = null) {
    this.dados = inteiro ?? new Float32Array(taxa * 10);
    if (inteiro) { this.n = inteiro.length; this.completo = true; }
  }

  juntar(cru: Int16Array | Float32Array): void {
    const f = cru instanceof Float32Array ? cru : Float32Array.from(cru, (x) => x / 32768);
    this.guardar(this.ajuste ? this.ajuste.processar(f) : f);
  }

  private guardar(p: Float32Array): void {
    if (!p.length) return;
    if (this.n + p.length > this.dados.length) { const maior = new Float32Array(Math.max(this.dados.length * 2, this.n + p.length)); maior.set(this.dados.subarray(0, this.n)); this.dados = maior; }
    this.dados.set(p, this.n);
    this.n += p.length;
    this.aoChegar?.();
  }

  acabar(erro?: Error): void { if (this.ajuste) this.guardar(this.ajuste.terminar()); this.erro = erro; this.completo = true; this.aoChegar?.(); }
}

/** O tom muda aqui na página. A velocidade também, quando a voz não sabe fazer isso sozinha. */
export async function pedirFala(token: string, texto: string, c: ConfigVoz | null, sinal?: AbortSignal, voz?: string): Promise<Som> {
  const r = await fetch('/api/falar', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ texto, ...(voz ? { voz } : {}) }), ...(sinal ? { signal: sinal } : {}) });
  if (!r.ok) {
    const j = (await r.json().catch(() => ({}))) as { erro?: string; reserva?: string };
    throw new (j.reserva === 'navegador' ? SemVozNoServidor : Error)(j.erro ?? 'O servidor de voz falhou.');
  }
  const taxa = Number(r.headers.get('x-taxa'));
  const ajuste = (t: number) => (c ? new AjusteDeSom(t, c.tom, r.headers.get('x-ritmo') ? c.velocidade / VELOCIDADE.normal : 1) : null);
  if (!taxa || !r.body) { const b = await audio().decodeAudioData(await r.arrayBuffer()); return inteiro(b, ajuste(b.sampleRate)); }
  const som = new Som(taxa, undefined, ajuste(taxa));
  void receber(r.body.getReader(), som);
  return som;
}

async function receber(leitor: ReadableStreamDefaultReader<Uint8Array>, som: Som): Promise<void> {
  // Um pedaço pode terminar no meio de uma amostra de 16 bits.
  let sobra = new Uint8Array(0);
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) return som.acabar();
      const tudo = new Uint8Array(sobra.length + value.length);
      tudo.set(sobra); tudo.set(value, sobra.length);
      const par = tudo.length & ~1;
      sobra = tudo.slice(par);
      if (par) som.juntar(new Int16Array(tudo.buffer, 0, par / 2));
    }
  } catch (e) { som.acabar(e instanceof Error && e.name !== 'AbortError' ? new Error('A voz parou no meio.') : undefined); }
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
