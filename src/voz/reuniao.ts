import type { Canal } from '../../nucleo/reuniao';
import { enviar, recado, useEstado } from '../estado';
import { abrirMicrofone, gravarFluxo } from './audio';

interface Fonte { fechar(): void }

/** O Windows deixa ouvir o que o PC toca. No navegador e nos outros sistemas, só dá para usar o microfone. */
export const temSomDoPc = (): boolean => __DEMO__ || typeof window.menoliApp?.somDoPc === 'function';

/**
 * O som da reunião. A aba em que a pessoa clicou em Começar abre o microfone e o som do PC e manda os dois, em conexões
 * separadas, para a escuta deste PC. Nada aqui é gravado.
 */
export class SomDaReuniao {
  private fontes: Partial<Record<Canal, Fonte>> = {};
  private linhas: Partial<Record<Canal, WebSocket>> = {};
  private ctx: AudioContext | null = null;
  /** O que a pessoa escolheu no cartão desta vez. */
  private quer: Record<Canal, boolean> = { voce: false, outros: false };
  private usando = false;
  private limite = 0;
  private religar = 0;

  constructor(private readonly token: string) {
    useEstado.subscribe((s, antes) => {
      if (s.retrato !== antes.retrato && this.usando) this.acompanhar();
    });
  }

  private get etapa() { return useEstado.getState().retrato?.reuniao.etapa ?? 'parado'; }
  private get mutado(): boolean { return useEstado.getState().retrato?.config.voz.mutado === true; }

  /** Precisa de um clique: sem ele, o sistema não entrega o som do PC. Vazio quando deu certo. */
  async abrir(mic: boolean, pc: boolean): Promise<string> {
    this.fechar();
    this.quer = { voce: mic, outros: pc };
    this.usando = true;
    try {
      // O som do PC primeiro: ele depende do clique, que vale por poucos segundos.
      if (pc) await this.abrirPc();
      if (mic && !this.mutado) await this.abrirMic();
    } catch (e) {
      this.fechar();
      return e instanceof ErroDeSom ? e.message : 'Não consegui abrir o som.';
    }
    // O servidor pode recusar. Aí o som não fica aberto à toa.
    this.limite = window.setTimeout(() => { if (!this.ativa()) this.fechar(); }, 8000);
    return '';
  }

  /** O som continua aberto nesta aba, ou precisa de um clique para abrir de novo. */
  get aberto(): boolean { return this.usando; }

  fechar(): void {
    this.usando = false;
    clearTimeout(this.limite);
    clearTimeout(this.religar);
    for (const l of Object.values(this.linhas)) { l.onclose = null; l.close(); }
    for (const f of Object.values(this.fontes)) f.fechar();
    this.linhas = {};
    this.fontes = {};
    void this.ctx?.close();
    this.ctx = null;
  }

  private ativa(): boolean { return this.etapa === 'anotando' || this.etapa === 'pausada'; }

  private acompanhar(): void {
    if (this.ativa()) {
      clearTimeout(this.limite);
      this.limite = 0;
      for (const canal of ['voce', 'outros'] as const) if (this.quer[canal]) this.ligar(canal);
      if (this.mutado && this.fontes.voce) { this.fontes.voce.fechar(); delete this.fontes.voce; }
      else if (!this.mutado && this.quer.voce && !this.fontes.voce) void this.abrirMic().catch(() => recado('Reunião', 'Não consegui abrir o microfone de novo.', 'erro'));
    } else if (!this.limite || this.etapa === 'fechando' || this.etapa === 'revisar') this.fechar();
  }

  private mandar(canal: Canal, bloco: Float32Array): void {
    const l = this.linhas[canal];
    // Pausada, o som é jogado fora aqui mesmo.
    if (!l || l.readyState !== l.OPEN || l.bufferedAmount > 640_000 || this.etapa !== 'anotando') return;
    const pcm = new Int16Array(bloco.length);
    for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-1, Math.min(1, bloco[i]!)) * 0x7fff;
    l.send(pcm.buffer);
  }

  private contexto(): AudioContext {
    this.ctx ??= new AudioContext({ sampleRate: 16_000 });
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private abrindoMic = false;
  private async abrirMic(): Promise<void> {
    if (this.abrindoMic) return;
    this.abrindoMic = true;
    try {
      const v = useEstado.getState().retrato!.config.voz;
      const m = await abrirMicrofone(v.microfone, v.microfoneNome, (b) => this.mandar('voce', b), this.contexto()).catch((e: unknown) => {
        throw new ErroDeSom(e instanceof DOMException && e.name === 'NotAllowedError' ? 'O microfone está bloqueado. Libere ou desligue a chave "O seu microfone".' : 'Não consegui abrir o microfone. Confira se ele está ligado ou desligue a chave "O seu microfone".');
      });
      // Mutou ou acabou enquanto abria.
      if (!this.usando || this.mutado) m.fechar(); else this.fontes.voce = m;
    } finally { this.abrindoMic = false; }
  }

  private async abrirPc(): Promise<void> {
    const falhou = new ErroDeSom('Não consegui ouvir o som do PC. Desligue a chave "O som do PC" para anotar só o microfone.');
    if (!(await window.menoliApp?.somDoPc?.())) throw falhou;
    const fluxo = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).catch(() => { throw falhou; });
    // A imagem só veio porque o pedido exige. Para de chegar já.
    for (const v of fluxo.getVideoTracks()) { v.stop(); fluxo.removeTrack(v); }
    const trilha = fluxo.getAudioTracks()[0];
    if (!trilha) throw falhou;
    if (!this.usando) { trilha.stop(); return; }
    trilha.addEventListener('ended', () => {
      if (!this.usando || !this.ativa()) return;
      recado('Reunião', 'O som do PC parou de chegar. Pause e continue para eu tentar de novo.', 'erro');
      this.fontes.outros?.fechar();
      delete this.fontes.outros;
    });
    this.fontes.outros = await gravarFluxo(fluxo, this.contexto(), (b) => this.mandar('outros', b)).catch(() => { trilha.stop(); throw falhou; });
  }

  /** O clique em Continuar também conserta o som que caiu. */
  async retomar(): Promise<string> {
    const r = useEstado.getState().retrato!.reuniao;
    const falta = !this.usando || (r.pc && !this.fontes.outros) || (r.mic && !this.mutado && !this.fontes.voce);
    return falta && !__DEMO__ ? this.abrir(r.mic, r.pc) : '';
  }

  private ligar(canal: Canal): void {
    if (this.linhas[canal]) return;
    const l = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/reuniao`);
    this.linhas[canal] = l;
    l.onopen = () => l.send(JSON.stringify({ tipo: 'entrar', token: this.token, canal }));
    l.onclose = () => {
      if (this.linhas[canal] === l) delete this.linhas[canal];
      // Tenta de novo enquanto a reunião existir para o servidor.
      clearTimeout(this.religar);
      if (this.usando) this.religar = window.setTimeout(() => { if (this.usando && useEstado.getState().ligado === 'sim') this.acompanhar(); }, 1500);
    };
  }
}

class ErroDeSom extends Error {}

let som: SomDaReuniao | null = null;
export const prepararReuniao = (token: string): void => { som = new SomDaReuniao(token); };

/** Os dois só saem de um clique da pessoa. */
export async function comecarReuniao(mic: boolean, pc: boolean): Promise<string> {
  const erro = __DEMO__ ? '' : await som!.abrir(mic, pc);
  if (!erro) enviar({ tipo: 'reuniao', fazer: 'comecar', mic, pc });
  return erro;
}
export async function continuarReuniao(): Promise<void> {
  const erro = await som?.retomar();
  if (erro) return recado('Reunião', erro, 'erro');
  enviar({ tipo: 'reuniao', fazer: 'continuar' });
}
