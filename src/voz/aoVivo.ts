import { TAXA_SAI, type DoAoVivo } from '../../nucleo/aoVivo';
import { falaAoVivo, useEstado } from '../estado';
import { Som, tocarSom } from './fala';

export interface FimAoVivo { motivo: 'local' | 'falhou' | 'normal'; texto?: string; /** Ele já tinha respondido ou feito alguma coisa. */ respondeu: boolean }

/** O lado da tela na conversa ao vivo: manda o microfone para o servidor deste PC e toca o que volta. */
export class ConversaNaTela {
  private readonly s: WebSocket;
  private vivo = true;
  private aberta = false;
  private respondeu = false;
  private tocando: { som: Som; parar(): void } | null = null;
  /** Fala que está crescendo na conversa. */
  private fala: { id: string; de: 'voce' | 'assistente' } | null = null;

  constructor(token: string, texto: string, private readonly b: { volume(): number | null; aoFim(f: FimAoVivo): void }) {
    const s = this.s = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/ao-vivo`);
    s.binaryType = 'arraybuffer';
    s.onopen = () => { this.aberta = true; s.send(JSON.stringify({ tipo: 'entrar', token, texto })); };
    s.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
      if (!this.vivo) return;
      if (typeof e.data === 'string') this.receber(JSON.parse(e.data) as DoAoVivo); else this.tocar(e.data);
    };
    s.onclose = () => this.acabar({ motivo: 'falhou', texto: 'A conversa ao vivo caiu.' });
  }

  som(pcm: ArrayBuffer): void { if (this.aberta && this.s.readyState === this.s.OPEN && this.s.bufferedAmount < 640_000) this.s.send(pcm); }

  /** A pessoa mandou parar, então não avisa ninguém. */
  encerrar(): void {
    if (!this.vivo) return;
    this.vivo = false;
    this.s.close();
    this.calar();
    useEstado.setState({ aoVivo: null, escutando: false, parcial: '' });
  }

  private acabar(f: Omit<FimAoVivo, 'respondeu'>): void {
    if (!this.vivo) return;
    this.encerrar();
    this.b.aoFim({ ...f, respondeu: this.respondeu });
  }

  private receber(m: DoAoVivo): void {
    if (m.tipo === 'fim') this.acabar({ motivo: m.falhou ? 'falhou' : 'normal', ...(m.texto ? { texto: m.texto } : {}) });
    else if (m.tipo === 'pronto') useEstado.setState({ aoVivo: { desde: Date.now(), hoje: m.hoje, limite: m.limite }, parcial: '' });
    else if (m.tipo === 'local') this.acabar({ motivo: 'local' });
    else if (m.tipo === 'ouviu') this.escrever('voce', m.texto);
    else if (m.tipo === 'falou') { this.respondeu = true; this.escrever('assistente', m.texto); }
    else if (m.tipo === 'agindo') this.respondeu = true;
    else if (m.tipo === 'interrompeu') this.calar();
    else { this.tocando?.som.acabar(); this.fala = null; }
  }

  private escrever(de: 'voce' | 'assistente', texto: string): void {
    if (this.fala?.de !== de) this.fala = { id: crypto.randomUUID(), de };
    falaAoVivo(this.fala.id, de, texto);
  }

  private tocar(cru: ArrayBuffer): void {
    this.respondeu = true;
    const volume = this.b.volume();
    if (volume === null) return this.calar();
    // A fala seguinte chegou antes de esta terminar de tocar: continua no mesmo som.
    if (this.tocando) this.tocando.som.completo = false;
    else {
      const som = new Som(TAXA_SAI);
      const meu = { som, parar: () => undefined as void };
      this.tocando = meu;
      useEstado.setState({ falando: true });
      meu.parar = tocarSom(som, () => { if (this.tocando === meu) { this.tocando = null; useEstado.setState({ falando: false }); } }, volume).parar;
    }
    this.tocando.som.juntar(new Int16Array(cru));
  }

  private calar(): void { this.tocando?.parar(); }
}
