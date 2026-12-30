import type { DoServidor } from '../../nucleo/protocolo';
import { decidirInterrupcao } from '../../nucleo/interrupcao';
import { ehEco, pedeSilencio, separarAtivacao } from '../../nucleo/texto';
import type { ConfigVoz } from '../../nucleo/tipos';
import { dizer, enviar, useEstado } from '../estado';
import { aoReceber } from '../ligacao';
import { abrirMicrofone, audio, DetectorDeFala, paraWav, type MicrofoneAberto } from './audio';
import { Falante } from './fala';

const JANELA_MS = 8000;

export const reconhecedor = (): ConstrutorReconhecimento | undefined => window.SpeechRecognition ?? window.webkitSpeechRecognition;

/** Junta ouvir, falar e interromper. Só uma aba por vez usa a voz. */
export class ControleDeVoz {
  readonly falante: Falante;
  private donoDaVoz = false;
  private ligado = false;
  private escutaLigada = '';
  private desligar: (() => void) | null = null;
  /** Até quando aceita pedido sem falar o nome (depois do botão ou de uma resposta). */
  private abertoAte = 0;
  private relogio = 0;
  private comTrechos = new Set<string>();
  private relogioOuviu = 0;
  private relogioSom = 0;
  private semVoz = 0;
  private detector: DetectorDeFala | null = null;
  /** Volume médio das falas atendidas: fala bem mais baixa costuma ser de outra pessoa ou da TV. */
  private volumeNormal = 0;
  private relogioPausa = 0;

  constructor(private readonly token: string) {
    this.falante = new Falante({
      cfg: () => this.cfg(), token,
      aoMudar: (falando) => { useEstado.setState({ falando }); this.ajustarDetector(falando); if (!falando && this.ligado) this.abrirJanela(); },
      aoErro: (t) => useEstado.setState({ avisoVoz: t }),
    });
    aoReceber((m) => this.mensagem(m));
    let ultima = '';
    useEstado.subscribe((s) => {
      const v = s.retrato?.config.voz;
      const chave = v ? `${v.ouvir}|${v.sempreOuvindo}|${v.microfone}` : '';
      if (chave === ultima) return;
      const primeira = ultima === '';
      ultima = chave;
      if (!v) return;
      if (v.ouvir === 'desligado' || (!primeira && this.ligado)) this.parar();
      if (v.sempreOuvindo && v.ouvir !== 'desligado') void this.comecar(false);
    });
    if ('locks' in navigator) void navigator.locks.request('menoli-voz', () => { this.donoDaVoz = true; return new Promise(() => undefined); });
    else this.donoDaVoz = true;
  }

  private cfg(): ConfigVoz | null { return useEstado.getState().retrato?.config.voz ?? null; }
  private get nome(): string { return useEstado.getState().retrato?.config.nome ?? 'Menoli'; }

  /** Botão do microfone. */
  alternar(): void {
    if (this.falante.falando) { this.interromper(); this.abrirJanela(); return; }
    if (this.ligado && Date.now() < this.abertoAte) this.fecharJanela();
    else if (this.ligado) this.abrirJanela();
    else void this.comecar(true);
  }

  interromper(): void {
    this.falante.calar();
    enviar({ tipo: 'cancelar' });
  }

  parar(): void {
    this.ligado = false;
    this.escutaLigada = '';
    this.desligar?.();
    this.desligar = null;
    clearTimeout(this.relogio);
    clearTimeout(this.relogioSom);
    useEstado.setState({ escutando: false, atento: false, parcial: '', ouviu: '' });
  }

  private async comecar(peloBotao: boolean): Promise<void> {
    const c = this.cfg();
    if (!c || c.ouvir === 'desligado') { useEstado.setState({ janela: 'config', aba: 'voz' }); return; }
    if (!this.donoDaVoz) { useEstado.setState({ avisoVoz: 'A voz já está em uso em outra aba.' }); return; }
    if (this.ligado) return;
    this.ligado = true;
    this.escutaLigada = c.ouvir;
    useEstado.setState({ avisoVoz: '' });
    try {
      this.desligar = await (c.ouvir === 'local' ? this.ouvirLocal() : this.ouvirNavegador(c.ouvir === 'aparelho'));
      if (!this.ligado) { (this.desligar as () => void)(); this.desligar = null; return; }
      useEstado.setState({ atento: true });
      if (peloBotao) this.abrirJanela();
    } catch (e) {
      this.parar();
      useEstado.setState({ avisoVoz: e instanceof DOMException && e.name === 'NotAllowedError' ? 'O navegador bloqueou o microfone. Libere no cadeado da barra de endereço.' : e instanceof Error ? e.message : 'Não consegui usar o microfone.' });
    }
  }

  /** Abre o microfone escolhido e avisa na tela quando ele não serve, em vez de ficar calado. */
  private async microfone(aoBloco?: (b: Float32Array, taxa: number) => void): Promise<() => void> {
    const m = await abrirMicrofone(this.cfg()?.microfone ?? '', aoBloco);
    this.semVoz = 0;
    useEstado.setState({ microfone: m.nome, ...(m.trocado ? { avisoVoz: `O microfone escolhido não está ligado. Estou usando: ${m.nome}.` } : {}) });
    const soltar = this.destravarSom();
    clearTimeout(this.relogioSom);
    this.relogioSom = window.setTimeout(() => { if (!m.temSom && audio().state === 'running') this.avisarMicrofone(m, 'está mudo'); }, 4000);
    return () => { soltar(); m.fechar(); };
  }

  private avisarMicrofone(m: Pick<MicrofoneAberto, 'nome'>, problema: string): void {
    useEstado.setState({ avisoVoz: `O microfone "${m.nome || 'padrão'}" ${problema}. Troque em Configurações, na aba Voz.` });
  }

  /** Sem um clique na página, o navegador pode segurar o som sem dar erro nenhum. */
  private destravarSom(): () => void {
    const ctx = audio();
    if (ctx.state === 'running') return () => undefined;
    const aviso = 'Clique em qualquer lugar para eu começar a ouvir.';
    const tentar = () => void ctx.resume();
    const mudou = () => { if (ctx.state === 'running') soltar(); };
    const espera = window.setTimeout(() => { if (ctx.state !== 'running') useEstado.setState({ avisoVoz: aviso }); }, 700);
    const soltar = () => {
      clearTimeout(espera);
      removeEventListener('pointerdown', tentar);
      removeEventListener('keydown', tentar);
      ctx.removeEventListener('statechange', mudou);
      if (useEstado.getState().avisoVoz === aviso) useEstado.setState({ avisoVoz: '' });
    };
    addEventListener('pointerdown', tentar);
    addEventListener('keydown', tentar);
    ctx.addEventListener('statechange', mudou);
    return soltar;
  }

  private abrirJanela(): void {
    this.abertoAte = Date.now() + JANELA_MS;
    useEstado.setState({ escutando: true });
    clearTimeout(this.relogio);
    this.relogio = window.setTimeout(() => this.fecharJanela(), JANELA_MS);
  }

  private fecharJanela(): void {
    clearTimeout(this.relogio);
    this.abertoAte = 0;
    useEstado.setState({ escutando: false, parcial: '' });
    if (!this.cfg()?.sempreOuvindo) this.parar();
  }

  private ajustarDetector(falando: boolean): void {
    if (!this.detector) return;
    this.detector.silencioMs = falando ? 550 : 800;
    this.detector.exigencia = 1;
  }

  private mostrarOuvido(texto: string): void {
    useEstado.setState({ ouviu: texto });
    clearTimeout(this.relogioOuviu);
    this.relogioOuviu = window.setTimeout(() => useEstado.setState({ ouviu: '' }), 6000);
  }

  /** Começou um som enquanto ele fala: pausa já e decide depois de entender o que era. */
  private segurarFala(): void {
    if (!this.falante.podePausar || this.cfg()?.interromper === 'nome') return;
    this.falante.pausar();
    clearTimeout(this.relogioPausa);
    this.relogioPausa = window.setTimeout(() => this.falante.retomar(), 28_000);
  }

  private continuarFala(): void {
    clearTimeout(this.relogioPausa);
    // Cada alarme falso deixa o ouvido mais exigente até o fim desta resposta.
    if (this.falante.falando && this.detector) this.detector.exigencia = Math.min(4, this.detector.exigencia * 1.4);
    this.falante.retomar();
  }

  /** Só na voz do servidor local, em que dá para pausar e o navegador tira o eco do microfone. */
  private ouvidoNaFala(limpo: string, final: boolean, volume: number): void {
    const d = decidirInterrupcao({ ouvido: limpo, dito: this.falante.dito, nome: this.nome, modo: this.cfg()?.interromper ?? 'fala', baixo: this.volumeNormal > 0 && volume > 0 && volume < this.volumeNormal * 0.35, agora: new Date() });
    if (d === 'ignorar') { if (final) { this.mostrarOuvido(limpo); this.continuarFala(); } return; }
    if (!final) { this.segurarFala(); clearTimeout(this.relogioPausa); this.relogioPausa = window.setTimeout(() => this.falante.retomar(), 3000); return; }
    clearTimeout(this.relogioPausa);
    this.interromper();
    useEstado.setState({ ouviu: '' });
    if (d === 'parar') this.fecharJanela();
    else if (d === 'esperar') this.abrirJanela();
    else { clearTimeout(this.relogio); this.abertoAte = 0; useEstado.setState({ escutando: false, parcial: '' }); dizer(separarAtivacao(limpo, this.nome).resto); }
  }

  private ouvido(texto: string, final: boolean, volume = 0): void {
    const limpo = texto.trim();
    if (!limpo) return;
    const { chamou, resto } = separarAtivacao(limpo, this.nome);
    if (this.falante.podePausar) return this.ouvidoNaFala(limpo, final, volume);
    if (this.falante.falando) {
      // O microfone também pega a voz dele: só o nome ou um "para" claro interrompem.
      if (ehEco(limpo, this.falante.dito)) return;
      if (!chamou && !pedeSilencio(limpo)) return;
      this.interromper();
      if (!final) { this.abrirJanela(); return; }
    }
    const aberta = Date.now() < this.abertoAte;
    if (!chamou && !aberta) {
      if (final) this.mostrarOuvido(limpo);
      return;
    }
    useEstado.setState({ ouviu: '' });
    if (volume > 0) this.volumeNormal = this.volumeNormal ? this.volumeNormal * 0.7 + volume * 0.3 : volume;
    if (!final) {
      useEstado.setState({ parcial: resto || limpo });
      this.abrirJanela();
      return;
    }
    if (pedeSilencio(resto)) { this.interromper(); this.fecharJanela(); return; }
    if (!resto) { this.abrirJanela(); return; }
    clearTimeout(this.relogio);
    this.abertoAte = 0;
    useEstado.setState({ escutando: false, parcial: '' });
    dizer(resto);
  }

  private async ouvirNavegador(noAparelho: boolean): Promise<() => void> {
    const R = reconhecedor();
    if (!R) throw new Error('Este navegador não reconhece voz. Use o Chrome ou o Edge, ou um servidor local.');
    const pararMicrofone = await this.microfone();
    const r = new R();
    r.lang = 'pt-BR';
    r.continuous = true;
    r.interimResults = true;
    if (noAparelho) {
      if ((await R.available?.({ langs: ['pt-BR'], processLocally: true })) !== 'available') { pararMicrofone(); throw new Error('O português ainda não está instalado para uso no aparelho. Instale em Configurações, na aba Voz.'); }
      r.processLocally = true;
    }
    let vivo = true;
    let espera = 200;
    r.onresult = (e) => {
      espera = 200;
      for (let i = e.resultIndex; i < e.results.length; i++) { const x = e.results[i]!; this.ouvido(x[0].transcript, x.isFinal); }
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { this.parar(); useEstado.setState({ avisoVoz: 'O navegador não liberou o reconhecimento de voz.' }); }
      else if (e.error === 'network') { espera = Math.min(espera * 3, 15_000); useEstado.setState({ avisoVoz: 'O serviço de voz do navegador está sem conexão.' }); }
    };
    // O navegador encerra sozinho depois de um tempo em silêncio.
    r.onend = () => { if (vivo) setTimeout(() => { if (vivo) try { r.start(); } catch { /* já voltou */ } }, espera); };
    r.start();
    return () => { vivo = false; r.abort(); pararMicrofone(); };
  }

  private async ouvirLocal(): Promise<() => void> {
    let detector: DetectorDeFala | null = null;
    let fila = Promise.resolve();
    return this.microfone((bloco, taxa) => {
      this.detector = detector ??= new DetectorDeFala(taxa, (blocos, volume) => {
        fila = fila.then(async () => {
          const r = await fetch('/api/transcrever', { method: 'POST', headers: { authorization: `Bearer ${this.token}`, 'content-type': 'audio/wav' }, body: paraWav(blocos, taxa) });
          const j = (await r.json()) as { texto?: string; erro?: string };
          if (!r.ok) throw new Error(j.erro);
          if (!this.ligado || this.escutaLigada !== 'local') return;
          if (!j.texto?.trim()) {
            if (this.falante.falando) return this.continuarFala();
            // Um barulho solto é normal; vários seguidos são sinal de microfone errado ou longe.
            if (++this.semVoz === 3) this.avisarMicrofone({ nome: useEstado.getState().microfone }, 'está pegando som, mas não reconheci nenhuma voz');
            return;
          }
          this.semVoz = 0;
          useEstado.setState({ avisoVoz: '' });
          this.ouvido(j.texto, true, volume);
        }).catch((e: unknown) => { this.falante.retomar(); useEstado.setState({ avisoVoz: e instanceof Error && e.message ? e.message : 'O servidor de voz falhou.' }); });
      }, () => this.segurarFala(), () => this.continuarFala());
      detector.receber(bloco);
    });
  }

  private mensagem(m: DoServidor): void {
    if (!this.donoDaVoz) return;
    if (m.tipo === 'trecho') {
      if (!this.comTrechos.has(m.id)) { this.falante.calar(); this.comTrechos.add(m.id); }
      this.falante.adicionar(m.texto);
    } else if (m.tipo === 'resposta') {
      if (this.comTrechos.delete(m.id) && !m.erro) this.falante.terminar();
      else { this.falante.calar(); this.falante.falar(m.texto); }
    } else if (m.tipo === 'aviso' && m.falar) this.falante.falar(m.texto);
    else if (m.tipo === 'confirmacao') this.falante.falar(`Posso ${m.pedido.titulo.toLowerCase()}? Confirme na tela.`);
  }
}
