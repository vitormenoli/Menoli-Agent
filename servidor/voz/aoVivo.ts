import WebSocket from 'ws';
import { ENCERRAR, MINUTOS_POR_CONVERSA, montarInicio, PROVEDOR_AO_VIVO, porqueCaiu, somarUso, TAXA_ENTRA, TAXA_SAI, usadoHoje, type DoAoVivo, type DoGoogle } from '../../nucleo/aoVivo';
import type { AoVivoNoAssistente, Assistente } from '../../nucleo/assistente';
import type { Deposito } from '../../nucleo/deposito';

export interface TemposAoVivo { passo: number; silencio: number; devendo: number; falando: number; conversa: number; abrir: number; pulo: number }
const TEMPOS: TemposAoVivo = { passo: 1000, silencio: 12_000, devendo: 30_000, falando: 60_000, conversa: MINUTOS_POR_CONVERSA * 60_000, abrir: 10_000, pulo: 10_000 };
/** Som guardado enquanto o Google ainda está abrindo: 5 segundos. */
const MAX_ESPERA = TAXA_ENTRA * 2 * 5;
const MAX_ATRASO = 512 * 1024;
/** Quantas ações ele pode pedir a cada fala da pessoa. */
const MAX_ACOES = 12;

/**
 * Uma conversa ao vivo, do nome até o silêncio. A chave fica aqui no servidor: a página só manda e recebe som.
 * Quem abre é sempre uma pessoa, e nada fica conectado esperando.
 */
export class ConversaAoVivo {
  private google: WebSocket | null = null;
  private assistente: AoVivoNoAssistente | null = null;
  private pronta = false;
  private acabou = false;
  private espera: Buffer[] = [];
  private guardado = 0;
  private relogio: NodeJS.Timeout | undefined;
  private inicio = 0;
  private ultimo = 0;
  private contado = 0;
  private atividade = 0;
  private tocandoAte = 0;
  private falandoDesde = 0;
  /** A pessoa já falou e ele ainda não respondeu. */
  private devendo = false;
  private acoes = 0;
  private fila = Promise.resolve();
  private pendentes = new Map<string, AbortController>();
  private ouvido = '';
  private falado = '';
  private readonly t: TemposAoVivo;

  constructor(private readonly o: {
    tela: { mandar(m: DoAoVivo): void; som(b: Buffer): void };
    assistente: Assistente; deposito: Deposito; endereco: string; chave: string | undefined; aoFim(): void; tempos?: Partial<TemposAoVivo>;
  }) { this.t = { ...TEMPOS, ...o.tempos }; }

  private get limite(): number { return this.o.deposito.ler().config.voz.aoVivoMinutos * 60; }

  comecar(texto: string): void {
    // "Volume 40%" não precisa ir para o Google: o que este PC resolve sozinho fica aqui.
    if (texto && this.o.assistente.resolveSozinho(texto)) { this.o.tela.mandar({ tipo: 'local' }); return this.soltar(); }
    if (!this.o.chave) return this.encerrar('Falta a chave do Google Gemini, em Configurações, na aba Cérebro.', true);
    if (usadoHoje(this.o.deposito.ler(), new Date()) >= this.limite) return this.encerrar(this.fimDoDia(), true);
    const { voz } = this.o.deposito.ler().config;
    this.assistente = this.o.assistente.comecarAoVivo(PROVEDOR_AO_VIVO);
    this.assistente.sinal.addEventListener('abort', () => this.encerrar());
    // A documentação só aceita a chave no endereço. Por isso nenhum erro desta conexão vai cru para o log.
    const g = this.google = new WebSocket(`${this.o.endereco}?key=${encodeURIComponent(this.o.chave)}`, { handshakeTimeout: this.t.abrir, perMessageDeflate: false, maxPayload: 16 * 1024 * 1024 });
    const { sistema, ferramentas } = this.assistente;
    g.on('open', () => {
      this.inicio = this.ultimo = this.atividade = Date.now();
      this.relogio = setInterval(() => this.tique(), this.t.passo);
      g.send(JSON.stringify(montarInicio({ sistema, ferramentas, interromper: voz.interromper })));
    });
    g.on('error', (e) => this.encerrar(porqueCaiu(e.message), true));
    g.on('close', (_, razao) => this.encerrar(porqueCaiu(razao.toString()), true));
    g.on('message', (cru) => {
      if (this.acabou) return;
      let m: DoGoogle;
      try { m = Object(JSON.parse(cru.toString())) as DoGoogle; } catch { return; }
      if (m.setupComplete && !this.pronta) this.abrir(texto);
      this.receber(m);
    });
  }

  /** Um bloco do microfone. Enquanto a pessoa decide na tela, vai silêncio: um barulho cancelaria a pergunta. */
  som(b: Buffer): void {
    if (this.acabou || !b.length || b.length % 2) return;
    if (!this.pronta) {
      this.espera.push(b);
      for (this.guardado += b.length; this.guardado > MAX_ESPERA;) this.guardado -= this.espera.shift()!.length;
      return;
    }
    if (this.google!.bufferedAmount > MAX_ATRASO) return;
    const vai = this.o.assistente.esperandoResposta ? Buffer.alloc(b.length) : b;
    this.mandar({ realtimeInput: { audio: { data: vai.toString('base64'), mimeType: `audio/pcm;rate=${TAXA_ENTRA}` } } });
  }

  /** `texto` aparece na tela. `falhou` faz a tela continuar com a escuta deste PC. */
  encerrar(texto?: string, falhou = false): void {
    if (this.acabou) return;
    this.contar();
    this.guardarTurno();
    this.o.tela.mandar({ tipo: 'fim', falhou, ...(texto ? { texto } : {}) });
    this.soltar();
  }

  private soltar(): void {
    this.acabou = true;
    clearInterval(this.relogio);
    this.espera = [];
    for (const c of this.pendentes.values()) c.abort();
    this.assistente?.fim();
    const g = this.google;
    if (g?.readyState === WebSocket.OPEN) { g.close(1000); setTimeout(() => g.terminate(), 1000).unref(); } else g?.terminate();
    this.o.aoFim();
  }

  private mandar(m: object): void { if (this.google?.readyState === WebSocket.OPEN) this.google.send(JSON.stringify(m)); }

  private abrir(texto: string): void {
    this.pronta = true;
    this.atividade = Date.now();
    this.o.tela.mandar({ tipo: 'pronto', hoje: usadoHoje(this.o.deposito.ler(), new Date()), limite: this.limite });
    if (texto) {
      this.ouvi(texto);
      this.mandar({ clientContent: { turns: [{ role: 'user', parts: [{ text: texto }] }], turnComplete: true } });
    }
    const espera = this.espera;
    this.espera = [];
    for (const b of espera) this.som(b);
  }

  private ouvi(texto: string): void {
    // Ele já tinha respondido: começou outra troca.
    if (this.falado) this.guardarTurno();
    this.ouvido += texto;
    this.acoes = 0;
    this.devendo = true;
    this.assistente!.ouviu(this.ouvido.trim());
    this.o.tela.mandar({ tipo: 'ouviu', texto });
  }

  private receber(m: DoGoogle): void {
    const agora = Date.now();
    const c = m.serverContent;
    if (m.voiceActivity?.type) { this.falandoDesde = m.voiceActivity.type === 'ACTIVITY_START' ? agora : 0; this.atividade = agora; }
    if (c?.inputTranscription?.text) { this.atividade = agora; this.ouvi(c.inputTranscription.text); }
    if (c?.interrupted) { this.tocandoAte = 0; this.o.tela.mandar({ tipo: 'interrompeu' }); }
    for (const p of c?.modelTurn?.parts ?? []) {
      if (!p.inlineData?.data) continue;
      const som = Buffer.from(p.inlineData.data, 'base64');
      this.devendo = false;
      this.tocandoAte = Math.max(this.tocandoAte, agora) + (som.length / 2 / TAXA_SAI) * 1000;
      this.o.tela.som(som);
    }
    if (c?.outputTranscription?.text) { this.falado += c.outputTranscription.text; this.o.tela.mandar({ tipo: 'falou', texto: c.outputTranscription.text }); }
    if (c?.turnComplete) { this.devendo = false; this.atividade = agora; this.guardarTurno(); this.o.tela.mandar({ tipo: 'turno' }); }
    for (const id of m.toolCallCancellation?.ids ?? []) this.pendentes.get(id)?.abort();
    for (const f of m.toolCall?.functionCalls ?? []) this.chamar(String(f.id ?? ''), String(f.name ?? ''), f.args ?? {});
    if (m.goAway) this.encerrar('O Google encerrou a conversa. É só me chamar de novo.');
  }

  /** Uma ação por vez, pelo mesmo caminho e com as mesmas perguntas de sempre. */
  private chamar(id: string, nome: string, args: unknown): void {
    if (nome === ENCERRAR) return this.encerrar();
    const corte = new AbortController();
    this.pendentes.set(id, corte);
    this.fila = this.fila.then(async () => {
      if (this.acabou || corte.signal.aborted) return;
      this.o.tela.mandar({ tipo: 'agindo' });
      const r = ++this.acoes > MAX_ACOES
        ? { texto: 'Foram ações demais para um pedido só. Pare e pergunte se a pessoa quer continuar.', erro: true }
        : await this.assistente!.usar(nome, args, corte.signal);
      if (this.acabou || corte.signal.aborted) return;
      this.devendo = true;
      this.mandar({ toolResponse: { functionResponses: [{ id, name: nome, response: r.erro ? { error: r.texto } : { result: r.texto } }] } });
    }).catch(() => undefined).finally(() => { this.pendentes.delete(id); this.atividade = Date.now(); });
  }

  private guardarTurno(): void {
    const [ouvido, falado] = [this.ouvido.trim(), this.falado.trim()];
    if (!ouvido && !falado) return;
    this.ouvido = this.falado = '';
    const falta = this.assistente?.fimDaTroca(ouvido, falado);
    if (falta) this.o.tela.mandar({ tipo: 'falou', texto: `\n\n${falta}` });
  }

  /** Guarda o tempo usado aos poucos, para fechar de repente não zerar a conta do dia. */
  private contar(): void {
    if (!this.inicio) return;
    const total = Math.round((Date.now() - this.inicio) / 1000);
    const novos = total - this.contado;
    if (novos <= 0) return;
    this.contado = total;
    this.o.deposito.mudar((d) => somarUso(d, novos, new Date()));
  }

  private fimDoDia(): string { return `Os ${this.limite / 60} minutos de conversa ao vivo de hoje acabaram. Dá para mudar o limite em Configurações, na aba Voz.`; }

  private tique(): void {
    const agora = Date.now();
    const pulo = agora - this.ultimo;
    this.ultimo = agora;
    // O PC dormiu: ninguém está mais conversando, e esse tempo não conta.
    if (pulo > this.t.passo + this.t.pulo) { this.inicio += pulo; return this.encerrar('O computador dormiu, então encerrei a conversa ao vivo.'); }
    if (!this.pronta) { if (agora - this.inicio > this.t.abrir) this.encerrar('O Google demorou demais para responder.', true); return; }
    const total = Math.round((agora - this.inicio) / 1000);
    if (total - this.contado >= 10) this.contar();
    if (usadoHoje(this.o.deposito.ler(), new Date()) + total - this.contado >= this.limite) return this.encerrar(this.fimDoDia());
    if (agora - this.inicio >= this.t.conversa) return this.encerrar(`Encerrei porque a conversa chegou a ${MINUTOS_POR_CONVERSA} minutos. É só me chamar de novo.`);
    if (this.pendentes.size || (this.falandoDesde && agora - this.falandoDesde < this.t.falando)) return;
    if (agora - Math.max(this.atividade, this.tocandoAte) >= (this.devendo ? this.t.devendo : this.t.silencio)) this.encerrar();
  }
}
