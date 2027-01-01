import type { FonteDaLegenda } from '../../nucleo/legenda';
import type { Retrato } from '../../nucleo/protocolo';
import { enviar, recado, useEstado } from '../estado';
import { abrirMicrofone, gravarFluxo } from './audio';
import { abrirSomDoPc, em16Bits } from './somDoPc';

/** Quem usa o som: a legenda ou o intérprete. */
export interface DonoDoSom {
  rota: '/legenda' | '/interprete';
  cancelou: string;
  ligado(r: Retrato): boolean;
  /** Agora vai silêncio no lugar do som, para fechar a frase que estava no meio. */
  calar(qual: FonteDaLegenda): boolean;
  /** O som do PC parou de chegar. */
  acabou(): void;
}

/**
 * A tela em que a pessoa clicou em Começar abre uma fonte só, o PC ou o microfone, e manda para a escuta deste PC. Nada
 * aqui é gravado.
 */
export class SomAoVivo {
  private fonte: { fechar(): void } | null = null;
  private linha: WebSocket | null = null;
  private ctx: AudioContext | null = null;
  private qual: FonteDaLegenda = 'pc';
  private usando = false;
  private limite = 0;

  constructor(private readonly token: string, private readonly dono: DonoDoSom) {
    useEstado.subscribe((s, antes) => {
      if (!this.usando || (s.retrato === antes.retrato && s.ligado === antes.ligado)) return;
      const ligada = s.retrato !== null && dono.ligado(s.retrato);
      if (ligada && !this.linha && this.limite) this.ligar();
      else if (!ligada && !this.limite) this.fechar();
      if (this.usando && s.ligado === 'caiu') this.fechar();
    });
  }

  /** Vazio quando deu certo. O som do PC só vem com o clique, então ele abre antes de avisar o servidor. */
  async abrir(qual: FonteDaLegenda): Promise<string> {
    this.fechar();
    this.usando = true;
    this.qual = qual;
    const ctx = this.ctx = new AudioContext({ sampleRate: 16_000 });
    const v = useEstado.getState().retrato!.config.voz;
    try {
      const fonte = qual === 'pc' ? await this.doPc(ctx) : await abrirMicrofone(v.microfone, v.microfoneNome, (b) => this.mandar(b), ctx);
      if (!this.usando || this.ctx !== ctx) { fonte.fechar(); return this.dono.cancelou; }
      this.fonte = fonte;
    } catch (e) {
      if (this.ctx === ctx) this.fechar();
      if (qual === 'pc') return 'Não consegui ouvir o som do PC. Tente de novo ou escolha o microfone.';
      return e instanceof DOMException && e.name === 'NotAllowedError' ? 'O microfone está bloqueado. Libere o acesso ou escolha o som do PC.' : 'Não consegui abrir o microfone. Confira se ele está ligado.';
    }
    if (ctx.state === 'suspended') void ctx.resume();
    // O servidor pode recusar. Aí o som não fica aberto à toa.
    this.limite = window.setTimeout(() => { this.limite = 0; if (!this.linha) this.fechar(); }, 8000);
    return '';
  }

  fechar(): void {
    this.usando = false;
    clearTimeout(this.limite);
    this.limite = 0;
    if (this.linha) { this.linha.onclose = null; this.linha.close(); }
    this.linha = null;
    this.fonte?.fechar();
    this.fonte = null;
    // O microfone já pode ter fechado este som ao sair.
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }

  private async doPc(ctx: AudioContext): Promise<{ fechar(): void }> {
    const fluxo = await abrirSomDoPc();
    fluxo.getAudioTracks()[0]!.addEventListener('ended', () => {
      if (!this.usando) return;
      this.dono.acabou();
      this.fechar();
    });
    return gravarFluxo(fluxo, ctx, (b) => this.mandar(b)).catch((e: unknown) => { fluxo.getTracks().forEach((t) => t.stop()); throw e; });
  }

  private mandar(bloco: Float32Array): void {
    const l = this.linha;
    if (!l || l.readyState !== l.OPEN || l.bufferedAmount > 320_000) return;
    const s = useEstado.getState();
    if (this.qual === 'mic' && s.retrato?.config.voz.mutado) return;
    l.send(em16Bits(this.dono.calar(this.qual) ? new Float32Array(bloco.length) : bloco));
  }

  private ligar(): void {
    clearTimeout(this.limite);
    this.limite = 0;
    const l = this.linha = new WebSocket(`${location.origin.replace(/^http/, 'ws')}${this.dono.rota}`);
    l.onopen = () => l.send(JSON.stringify({ tipo: 'entrar', token: this.token }));
    // Quando a conexão cai, o servidor desliga e avisa.
    l.onclose = () => { if (this.linha === l) { this.linha = null; this.fechar(); } };
  }
}

let som: SomAoVivo | null = null;
export const prepararLegenda = (token: string): void => {
  som = new SomAoVivo(token, {
    rota: '/legenda', cancelou: 'A legenda foi cancelada.', ligado: (r) => r.legenda.etapa === 'ligada',
    // A própria voz dele sai no som do PC.
    calar: (qual) => qual === 'pc' && useEstado.getState().falando,
    acabou: () => { recado('Legenda', 'O som do PC parou de chegar, então desliguei a legenda. Peça de novo.', 'erro'); enviar({ tipo: 'legenda', fazer: 'parar' }); },
  });
};

/** Só sai de um clique da pessoa. `para` é a IA que a tela mostrou, quando ela pediu a tradução. */
export async function comecarLegenda(fonte: FonteDaLegenda, traduzir: boolean, para: string): Promise<string> {
  const erro = __DEMO__ ? '' : await som!.abrir(fonte);
  if (!erro) enviar({ tipo: 'legenda', fazer: 'comecar', fonte, traduzir, para });
  return erro;
}
