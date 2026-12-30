import type { DoServidor } from '../../nucleo/protocolo';
import { ehEco, pedeSilencio, separarAtivacao } from '../../nucleo/texto';
import type { ConfigVoz } from '../../nucleo/tipos';
import { dizer, enviar, useEstado } from '../estado';
import { aoReceber } from '../ligacao';
import { abrirMicrofone, DetectorDeFala, paraWav } from './audio';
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

  constructor(private readonly token: string) {
    this.falante = new Falante({
      cfg: () => this.cfg(), token,
      aoMudar: (falando) => { useEstado.setState({ falando }); if (!falando && this.ligado) this.abrirJanela(); },
      aoErro: (t) => useEstado.setState({ avisoVoz: t }),
    });
    aoReceber((m) => this.mensagem(m));
    let ultima = '';
    useEstado.subscribe((s) => {
      const v = s.retrato?.config.voz;
      const chave = v ? `${v.ouvir}|${v.sempreOuvindo}` : '';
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
    useEstado.setState({ escutando: false, parcial: '' });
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
      if (peloBotao) this.abrirJanela();
    } catch (e) {
      this.parar();
      useEstado.setState({ avisoVoz: e instanceof DOMException && e.name === 'NotAllowedError' ? 'O navegador bloqueou o microfone. Libere no cadeado da barra de endereço.' : e instanceof Error ? e.message : 'Não consegui usar o microfone.' });
    }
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

  private ouvido(texto: string, final: boolean): void {
    const limpo = texto.trim();
    if (!limpo) return;
    const { chamou, resto } = separarAtivacao(limpo, this.nome);
    if (this.falante.falando) {
      // O microfone também pega a voz dele: só o nome ou um "para" claro interrompem.
      if (ehEco(limpo, this.falante.dito)) return;
      if (!chamou && !pedeSilencio(limpo)) return;
      this.interromper();
      if (!final) { this.abrirJanela(); return; }
    }
    const aberta = Date.now() < this.abertoAte;
    if (!chamou && !aberta) return;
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
    const pararMicrofone = await abrirMicrofone();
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
    return abrirMicrofone((bloco, taxa) => {
      detector ??= new DetectorDeFala(taxa, (blocos) => {
        fila = fila.then(async () => {
          const r = await fetch('/api/transcrever', { method: 'POST', headers: { authorization: `Bearer ${this.token}`, 'content-type': 'audio/wav' }, body: paraWav(blocos, taxa) });
          const j = (await r.json()) as { texto?: string; erro?: string };
          if (!r.ok) throw new Error(j.erro);
          useEstado.setState({ avisoVoz: '' });
          if (this.ligado && this.escutaLigada === 'local') this.ouvido(j.texto ?? '', true);
        }).catch((e: unknown) => useEstado.setState({ avisoVoz: e instanceof Error && e.message ? e.message : 'O servidor de voz falhou.' }));
      });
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
