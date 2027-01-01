import { pedeColadoNoTeleprompter } from '../../nucleo/teleprompter';
import { abrirTeleprompter, ouvirNoTeleprompter } from '../teleprompter';
import { interpretarDitado } from '../../nucleo/ditado';
import { gravando, lerMarca } from '../../nucleo/gravacao';
import type { DoServidor } from '../../nucleo/protocolo';
import type { DaEscuta } from '../../nucleo/protocolo';
import { decidirInterrupcao, ehSoBarulho } from '../../nucleo/interrupcao';
import { pedeSegundoPlano } from '../../nucleo/palco';
import { ehEco, normalizar, ordemDeFala, pedeSilencio, separarAtivacao } from '../../nucleo/texto';
import type { ConfigVoz } from '../../nucleo/tipos';
import { esperarMais, juntarFala } from '../../nucleo/turno';
import { podeAoVivo } from '../../nucleo/aoVivo';
import { configurar, dizer, enviar, perguntaAberta, recado, useEstado, type Enviado } from '../estado';
import { lerEscolha, perguntaFalada } from '../../nucleo/perguntas';
import { semParar } from '../aoVivo';
import { pararFila, trabalhando } from '../fila';
import { anotarNaChamada, encerrarChamada, mudoDaChamada, ordemDaChamada } from '../chamada';
import { aoReceber } from '../ligacao';
import { ordemFalada } from '../../nucleo/reuniao';
import { abrirMicrofone, audio, DetectorDeFala, paraWav, type MicrofoneAberto } from './audio';
import { ConversaNaTela, type FimAoVivo } from './aoVivo';
import { escolherVoz, Falante } from './fala';
import { Leitura } from './leitura';
import { VELOCIDADE } from '../../nucleo/ajustes';
import { ordemDeLeitura, pedeColado, type OrdemDeLeitura } from '../../nucleo/leitura';

const JANELA_MS = 8000;
/** Enquanto a pessoa fala, a janela não fecha. O limite é só para um microfone preso em barulho. */
const FALANDO_MS = 60_000;

/** Depois de uma falha, a conversa ao vivo descansa um pouco em vez de falhar a cada pedido. */
const DESCANSO_MS = 5 * 60_000;
/** Quem interrompe continua falando; um estalo acaba antes disto. */
const SOM_QUE_CONTINUA_MS = 450;
/** O eco é do que ele disse por último, e não da resposta inteira. */
const ULTIMAS_LETRAS = 300;
/** Entre ele calar e o aviso de que um som começou. Uma pessoa demora mais que isto para responder. */
const FIM_DO_ECO_MS = 300;
/** Parte do volume normal da pessoa. Abaixo disto, é a caixa de som ou alguém longe. */
const BAIXO = 0.15;
/** Com a própria voz voltando pelo microfone, o som sozinho deixa de valer: só as palavras param a fala. */
const MUITOS_ALARMES = 2;
/** Quem ouve a si mesmo na caixa de som vai ouvir também na próxima resposta. Só depois de tantas limpas o som sozinho volta a valer. */
const RESPOSTAS_LIMPAS = 3;
/** Uma resposta mais curta que isto não prova que o eco acabou. */
const FALA_QUE_PROVA_MS = 4000;
const ONDE_FICA_O_ECO = 'menoli-eco';
const ecoGuardado = (): number => { try { return Math.min(RESPOSTAS_LIMPAS, Number(localStorage.getItem(ONDE_FICA_O_ECO)) || 0); } catch { return 0; } };

const MUTADO = 'O microfone está mutado. Clique no botão dele para eu voltar a ouvir.';
export const reconhecedor = (): ConstrutorReconhecimento | undefined => window.SpeechRecognition ?? window.webkitSpeechRecognition;

/** Junta ouvir, falar e interromper. Só uma aba por vez usa a voz. */
export class ControleDeVoz {
  readonly falante: Falante;
  private donoDaVoz = false;
  /** O pedido de uma conversa que voltou para a tela no meio da resposta. */
  private pelaMetade = '';
  private ligado = false;
  private escutaLigada = '';
  private desligar: (() => void) | null = null;
  /** Até quando aceita pedido sem falar o nome (depois do botão ou de uma resposta). */
  private abertoAte = 0;
  /** Quando a janela fecharia se ninguém falasse. Barulho não pode segurar ela aberta para sempre. */
  private prazo = 0;
  /** A janela abriu sozinha, depois de uma resposta, e não porque a pessoa chamou. */
  private abertaSozinha = false;
  /** A última resposta terminou perguntando algo, então "uhum" é uma resposta. */
  private eraPergunta = false;
  private relogio = 0;
  private comTrechos = new Set<string>();
  /** O pedido vai sendo montado aqui, porque uma pausa para pensar não é o fim da frase. */
  private montando = '';
  private montandoSolto = false;
  /** A pessoa chamou pelo nome ou abriu pelo botão. Só assim a conversa ao vivo pode começar. */
  private montandoChamado = false;
  private aoVivo: ConversaNaTela | null = null;
  private semAoVivoAte = 0;
  private avisouFalha = false;
  /** Avisos que chegaram durante a conversa ao vivo e são falados depois dela. */
  private avisos: string[] = [];
  private relogioFim = 0;
  private relogioOuviu = 0;
  private relogioSom = 0;
  private semVoz = 0;
  private detector: DetectorDeFala | null = null;
  private aluno: ((texto: string) => void) | null = null;
  /** Volume médio das falas atendidas: fala bem mais baixa costuma ser de outra pessoa ou da TV. */
  private volumeNormal = 0;
  private relogioPausa = 0;
  /** Sons que não eram ninguém falando com ele, nesta resposta. */
  private alarmes = 0;
  /** Quantas respostas limpas faltam para esquecer que a voz dele volta pelo microfone. */
  private eco = ecoGuardado();
  private ecoAgora = false;
  private falaDesde = 0;
  private leitura: Leitura | null = null;
  private lendo = false;
  /** Chegou do servidor e espera a resposta dele, para uma não calar a outra. */
  private leituraNova: { titulo: string; texto: string } | null = null;
  /** A pessoa clicou para ler com uma voz de fora do PC. Vale só para esta leitura e esta voz. */
  private foraAceita = '';
  /** Uma prévia está tocando no lugar da resposta: a voz nova ainda carrega. */
  private noLugar = false;
  /** O fim do que ele acabou de falar, e quando calou. */
  private acabou = { dito: '', em: 0 };
  /** O som que está sendo ouvido começou com ele ainda falando. */
  private veioDaFala = false;
  private previas: Array<{ id: number; nome: string }> | null = null;
  /** Muda a cada começo e parada, para uma tentativa velha não derrubar a nova. */
  private vez = 0;
  /** Quem transcreve ainda está carregando. O microfone já está aberto e o que for dito espera por ele. */
  private carregando = false;
  /** O servidor ainda vai guardar o fim do mudo, e aí ele já abre para a pessoa falar. */
  private falarAoDesmutar = false;

  constructor(private readonly token: string) {
    this.falante = new Falante({
      // Gravando, em reunião ou no intérprete, ele responde só na tela. Ditando também, senão o microfone ouviria e escreveria a voz dele.
      cfg: () => { const c = this.cfg(); return c && (this.gravando || this.ditando || this.reunindo || this.interpretando) ? { ...c, falar: 'desligado' } : c; }, token,
      aoMudar: (falando) => {
        useEstado.setState({ falando });
        this.ajustarDetector(falando);
        if (falando) return;
        // O texto falado é apagado logo depois deste aviso.
        this.acabou = { dito: this.falante.dito.trim().slice(-ULTIMAS_LETRAS), em: Date.now() };
        this.eraPergunta = /\?["”')\s]*$/.test(this.falante.dito);
        if (this.ligado) this.abrirJanela(true);
      },
      aoErro: (t) => useEstado.setState({ avisoVoz: t }),
      aoTrocar: () => recado('Voz', 'Outro programa está usando a placa de vídeo. Falo com a voz leve até ela liberar.'),
    });
    aoReceber((m) => this.mensagem(m));
    let ultima = '';
    let eraMudo = false;
    let gravava = false;
    let ditava = false;
    let reunia = false;
    let interpretava = false;
    useEstado.subscribe((s) => {
      const v = this.cfg() ?? undefined;
      if (this.aoVivo && ((v && !podeAoVivo(v)) || s.teleprompter)) this.encerrarAoVivo();
      if (this.gravando !== gravava) {
        gravava = this.gravando;
        if (gravava) { this.encerrarAoVivo(); this.pausarLeitura(); this.falante.calar(); this.fecharJanela(); }
      }
      if (this.reunindo !== reunia) {
        reunia = this.reunindo;
        if (reunia) {
          this.encerrarAoVivo(); this.pausarLeitura(); this.falante.calar(); this.fecharJanela();
          // Os outros jeitos de ouvir podem mandar o som para fora. Na reunião, só vale a escuta deste PC.
          if (this.escutaLigada && this.escutaLigada !== 'embutido') this.parar();
        } else if (v?.sempreOuvindo && !v.mutado && v.ouvir !== 'desligado' && !this.ligado) void this.comecar(false);
      }
      if (this.interpretando !== interpretava) {
        interpretava = this.interpretando;
        // A conversa das duas pessoas não é com ele: o intérprete ouve sozinho, e a escuta volta no fim.
        if (interpretava) { this.encerrarAoVivo(); this.pausarLeitura(); this.falante.calar(); this.fecharJanela(); this.parar(); }
        else if (v?.sempreOuvindo && !v.mutado && v.ouvir !== 'desligado') void this.comecar(false);
      }
      if (this.ditando !== ditava) {
        ditava = this.ditando;
        if (ditava) {
          this.encerrarAoVivo(); this.pausarLeitura(); this.falante.calar(); this.fecharJanela();
          if (!this.ligado) void this.comecar(false);
        } else if (!v?.sempreOuvindo) this.parar();
      }
      if (this.leitura && v?.falar === 'desligado') this.pararLeitura();
      else if (this.lendo && this.precisaDeClique()) this.pausarLeitura();
      else if (s.leitura && this.leitura && s.leitura.fora !== this.precisaDeClique()) this.mostrarLeitura();
      const mutado = v?.mutado === true;
      if (mutado !== eraMudo) {
        eraMudo = mutado;
        const falar = this.falarAoDesmutar;
        this.falarAoDesmutar = false;
        if (mutado) this.parar();
        else if (ultima && v!.ouvir !== 'desligado' && (falar || v!.sempreOuvindo)) void this.comecar(falar);
      }
      const chave = v ? `${v.ouvir}|${v.sempreOuvindo}|${v.microfone}|${v.pastaModelos}|${v.ouvir === 'embutido' && s.retrato!.vozes.instaladas}` : '';
      if (chave === ultima) return;
      const primeira = ultima === '';
      ultima = chave;
      if (!v) return;
      if (v.ouvir === 'desligado' || (!primeira && this.ligado)) this.parar();
      if (v.sempreOuvindo && !mutado && v.ouvir !== 'desligado') void this.comecar(false);
    });
    if ('locks' in navigator) void navigator.locks.request('menoli-voz', () => { this.donoDaVoz = true; return new Promise(() => undefined); });
    else this.donoDaVoz = true;
  }

  /** Com uma chamada aberta, a escuta dela vale por cima. Nada disto é gravado: sem a chamada, volta a ser a configuração. */
  private cfg(): ConfigVoz | null { const { retrato, chamada } = useEstado.getState(), v = retrato?.config.voz; return v ? (chamada ? { ...v, sempreOuvindo: true, semNome: true, aoVivo: false, mutado: v.mutado || chamada.mudo } : v) : null; }
  private get gravando(): boolean { return gravando({ gravacao: useEstado.getState().retrato?.gravacao ?? undefined }); }
  private get ditando(): boolean { return useEstado.getState().retrato?.ditado?.ligado === true; }
  private get reunindo(): boolean { return ['anotando', 'pausada', 'fechando'].includes(useEstado.getState().retrato?.reuniao?.etapa ?? ''); }
  private get interpretando(): boolean { return useEstado.getState().retrato?.interprete?.etapa === 'ligado'; }
  private get nome(): string { return useEstado.getState().retrato?.config.nome ?? 'Menoli'; }

  /** Fecha o microfone na hora, sem esperar o servidor guardar a escolha. */
  mutar(sim: boolean): void {
    if (mudoDaChamada(sim)) return;
    if (sim) { this.falarAoDesmutar = false; this.parar(); }
    if (useEstado.getState().avisoVoz === MUTADO) useEstado.setState({ avisoVoz: '' });
    if (this.cfg()?.mutado !== sim) configurar({ voz: { mutado: sim } });
  }

  /** Clique no microfone mutado. Se ele só ouve pelo botão, a pessoa clicou para falar: já abre. */
  desmutar(): void {
    this.falarAoDesmutar = this.cfg()?.sempreOuvindo === false;
    this.mutar(false);
  }

  /** Botão do microfone. */
  alternar(): void {
    if (this.aoVivo) return this.encerrarAoVivo();
    // Ele pode estar respondendo a um pedido escrito, com o microfone fechado.
    if (this.falante.falando) return this.falarAgora();
    // Outro clique com o microfone ainda abrindo é para desistir.
    const abrindo = this.ligado && !this.desligar && !this.cfg()?.sempreOuvindo;
    if (this.ligado && (abrindo || Date.now() < this.abertoAte)) this.fecharJanela();
    else if (this.ligado) this.abrirJanela();
    else void this.comecar(true);
  }

  /** Atalho do teclado: ouve o próximo pedido sem precisar do nome, e nunca desliga o microfone. */
  falarAgora(): void {
    if (this.aoVivo) return;
    if (this.falante.falando) this.cortarFala();
    if (this.ligado) this.abrirJanela();
    else void this.comecar(true);
  }

  /** Pela bandeja: muta o microfone ou volta a ouvir. */
  alternarEscuta(): void {
    if (this.cfg()?.mutado) { this.mutar(false); return; }
    if (this.ligado) { this.mutar(true); return; }
    if (this.cfg()?.ouvir === 'desligado') void this.comecar(true);
    else if (this.cfg()?.sempreOuvindo) void this.comecar(false);
    else configurar({ voz: { sempreOuvindo: true } });
  }

  interromper(): void {
    pararFila('interrompido');
    this.encerrarAoVivo();
    this.falante.calar();
    enviar({ tipo: 'cancelar' });
  }

  /** A pessoa falou por cima dele. Com uma pergunta aberta ela está respondendo, e o pedido não pode parar. */
  private cortarFala(): void { if (perguntaAberta()) this.falante.calar(); else this.interromper(); }

  /** O pedido de agora continua, mas a voz para: a pessoa já vai falar de outra coisa. */
  paraOFundo(): void { this.falante.calar(); enviar({ tipo: 'fundo', fazer: 'levar' }); }

  /** Tudo que a pessoa pede passa por aqui. Ordem de leitura e texto colado se resolvem na tela, sem IA. */
  pedir(texto: string, solto = false, anexos: string[] = [], vistos: Enviado[] = []): boolean {
    const ordem = this.leitura && !anexos.length && !vistos.length ? ordemDeLeitura(texto) : null;
    if (ordem) { this.mandarNaLeitura(ordem); return true; }
    if (!anexos.length && !vistos.length && ordemDaChamada(texto, this.falante.dito || this.acabou.dito, solto)) return true;
    if (!anexos.length && !vistos.length && trabalhando(useEstado.getState()) && semParar(texto)) return true;
    const { colado } = useEstado.getState();
    if (colado && !solto && !vistos.length && pedeColadoNoTeleprompter(texto, anexos.length > 0 || colado.aqui)) { abrirTeleprompter('Texto colado', colado.texto); return true; }
    if (colado && !solto && !vistos.length && pedeColado(texto, anexos.length > 0 || colado.aqui)) { this.lerTexto('Texto colado', colado.texto); return true; }
    // Na chamada tudo é com ele, mesmo sem o nome.
    dizer(texto, !anotarNaChamada(texto) && solto, anexos, vistos);
    return false;
  }

  /** Vazio quando a voz roda neste PC. Senão, para onde o texto vai. */
  private get vozDeFora(): string {
    const c = this.cfg();
    if (c?.falar === 'google') return 'google';
    if (c?.falar === 'local') { try { return /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(new URL(c.urlLocal).hostname) ? '' : c.urlLocal; } catch { return ''; } }
    if (c?.falar === 'navegador') { const v = 'speechSynthesis' in window ? escolherVoz(c.vozNavegador) : undefined; return v && v.localService === false ? v.voiceURI : ''; }
    return '';
  }

  private precisaDeClique(): boolean { return this.vozDeFora !== '' && this.vozDeFora !== this.foraAceita; }

  lerTexto(titulo: string, texto: string): void {
    if (!this.donoDaVoz) { useEstado.setState({ avisoVoz: 'A voz já está em uso em outra aba.' }); return; }
    if (this.cfg()?.falar === 'desligado') { useEstado.setState({ avisoVoz: 'A minha voz está desligada. Ligue no botão de som para eu poder ler.' }); return; }
    if (this.ditando) { useEstado.setState({ avisoVoz: 'Estou mudo enquanto você dita. Pare o ditado e peça de novo.' }); return; }
    if (this.gravando) { useEstado.setState({ avisoVoz: 'Estou mudo no modo gravação. Peça para ler quando terminar de gravar.' }); return; }
    if (this.reunindo) { useEstado.setState({ avisoVoz: 'Estou mudo enquanto anoto a reunião. Peça para ler quando ela terminar.' }); return; }
    if (this.interpretando) { useEstado.setState({ avisoVoz: 'O intérprete está ligado. Peça para ler quando ele terminar.' }); return; }
    this.encerrarAoVivo();
    this.pararLeitura();
    this.foraAceita = '';
    useEstado.setState({ avisoVoz: '' });
    this.leitura = new Leitura(titulo, texto, {
      juntar: () => this.cfg()?.falar === 'google', aoMudar: () => this.mostrarLeitura(),
      aoAcabar: () => { this.leitura = null; this.lendo = false; this.mostrarLeitura(); },
      aoCalar: () => { this.lendo = false; this.mostrarLeitura(); },
    });
    if (!this.leitura.partes.length) { this.leitura = null; useEstado.setState({ avisoVoz: 'Não achei nada para ler nesse texto.' }); return; }
    this.continuarLeitura();
  }

  private mostrarLeitura(): void {
    const l = this.leitura;
    useEstado.setState({ leitura: l && { titulo: l.titulo, feito: l.onde, total: l.partes.length, lendo: this.lendo, fora: this.precisaDeClique() } });
  }

  /** `clicou`: só um clique aceita mandar o texto para uma voz de fora. */
  continuarLeitura(clicou = false): void {
    if (!this.leitura || this.lendo || this.gravando || this.ditando || this.reunindo || this.interpretando) return;
    if (clicou) this.foraAceita = this.vozDeFora;
    if (!this.precisaDeClique()) { this.lendo = true; this.falante.ler(this.leitura); }
    this.mostrarLeitura();
  }

  pausarLeitura(): void {
    // Calar avisa a tela na hora, e esse aviso não pode mandar pausar de novo.
    if (this.lendo) { this.lendo = false; this.falante.calar(); }
    this.mostrarLeitura();
  }

  pararLeitura(): void {
    const falava = this.lendo;
    this.leitura = null;
    if (falava) this.falante.calar();
    this.mostrarLeitura();
  }

  private mandarNaLeitura(ordem: OrdemDeLeitura): void {
    if (ordem === 'parar') { if (!this.lendo) this.falante.calar(); return this.pararLeitura(); }
    if (ordem === 'pausar') return this.pausarLeitura();
    this.pausarLeitura();
    if (ordem === 'voltar') this.leitura?.recuar(2);
    const v = this.cfg()?.velocidade ?? VELOCIDADE.normal;
    const nova = ordem === 'devagar' ? Math.max(VELOCIDADE.min, v - VELOCIDADE.passo) : ordem === 'rapido' ? Math.min(VELOCIDADE.max, v + VELOCIDADE.passo) : v;
    if (nova === v) return this.continuarLeitura();
    configurar({ voz: { velocidade: nova } });
    // A próxima frase já tem que sair na velocidade nova, então espera o ajuste voltar do servidor.
    const alvo = this.leitura;
    const seguir = () => { clearTimeout(limite); sair(); if (alvo && this.leitura === alvo) this.continuarLeitura(); };
    const limite = window.setTimeout(() => seguir(), 1500);
    const sair = useEstado.subscribe(() => { if (this.cfg()?.velocidade !== v) seguir(); });
  }

  parar(): void {
    this.aoVivo?.encerrar();
    this.aoVivo = null;
    this.falarAvisos();
    this.vez++;
    this.ligado = false;
    this.carregando = false;
    this.escutaLigada = '';
    this.desligar?.();
    this.desligar = null;
    clearTimeout(this.relogio);
    clearTimeout(this.relogioSom);
    this.largar();
    useEstado.setState({ microfoneMudo: '', escutando: false, atento: false, parcial: '', ouviu: '' });
  }

  private async comecar(peloBotao: boolean): Promise<void> {
    const c = this.cfg();
    if (!c || c.ouvir === 'desligado') { useEstado.setState({ janela: 'config', aba: 'voz' }); return; }
    if (c.mutado) { useEstado.setState({ avisoVoz: MUTADO }); return; }
    if (!this.donoDaVoz) { useEstado.setState({ avisoVoz: 'A voz já está em uso em outra aba.' }); return; }
    if (this.reunindo && c.ouvir !== 'embutido') { useEstado.setState({ avisoVoz: 'Durante a reunião, use os botões da faixa. As ordens por voz só funcionam com a escuta deste PC.' }); return; }
    if (this.ligado || this.interpretando) return;
    this.ligado = true;
    const vez = ++this.vez;
    this.escutaLigada = c.ouvir;
    useEstado.setState({ avisoVoz: '' });
    try {
      const desligar = await (c.ouvir === 'embutido' ? this.ouvirEmbutido() : c.ouvir === 'local' ? this.ouvirLocal() : this.ouvirNavegador(c.ouvir === 'aparelho'));
      if (vez !== this.vez) { desligar(); return; }
      this.desligar = desligar;
      useEstado.setState({ atento: true });
      if (peloBotao) this.abrirJanela();
    } catch (e) { this.falhou(vez, e); }
  }

  private falhou(vez: number, e: unknown): void {
    if (vez !== this.vez) return;
    encerrarChamada('outro');
    this.parar();
    useEstado.setState({ avisoVoz: e instanceof DOMException && e.name === 'NotAllowedError' ? 'O navegador bloqueou o microfone. Libere no cadeado da barra de endereço.' : e instanceof Error ? e.message : 'Não consegui usar o microfone.' });
  }

  /** Abre o microfone escolhido e avisa na tela quando ele não serve, em vez de ficar calado. */
  private async microfone(aoBloco?: (b: Float32Array, taxa: number) => void, proprio?: AudioContext): Promise<() => void> {
    const c = this.cfg();
    const m = await abrirMicrofone(c?.microfone ?? '', c?.microfoneNome, aoBloco, proprio);
    if (c?.microfone && !m.trocado && m.nome && m.nome !== c.microfoneNome) configurar({ voz: { microfoneNome: m.nome } });
    this.semVoz = 0;
    useEstado.setState({ microfone: m.nome, ...(m.trocado ? { avisoVoz: `O microfone escolhido não está ligado. Estou usando: ${m.nome}.` } : {}) });
    const soltar = this.destravarSom(proprio);
    clearTimeout(this.relogioSom);
    let olhadas = 0;
    const olhar = () => {
      if ((proprio ?? audio()).state === 'running') {
        olhadas++;
        const mudo = Date.now() - m.sinalEm > 15_000 || (!m.temSom && olhadas > 8);
        const agora = mudo ? m.nome || 'padrão' : '';
        if (useEstado.getState().microfoneMudo !== agora) useEstado.setState({ microfoneMudo: agora });
        // Depois do mudo, só um som de verdade tira o aviso.
        if (mudo) m.temSom = false;
      }
      this.relogioSom = window.setTimeout(olhar, 1000);
    };
    this.relogioSom = window.setTimeout(olhar, 1000);
    return () => { soltar(); m.fechar(); };
  }

  private avisarMicrofone(m: Pick<MicrofoneAberto, 'nome'>, problema: string): void {
    useEstado.setState({ avisoVoz: `O microfone "${m.nome || 'padrão'}" ${problema}. Troque em Configurações, na aba Voz.` });
  }

  /** Sem um clique na página, o navegador pode segurar o som sem dar erro nenhum. */
  private destravarSom(ctx: AudioContext = audio()): () => void {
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

  private abrirJanela(sozinha = false): void {
    this.abertaSozinha = sozinha;
    if (!sozinha) enviar({ tipo: 'preparar_voz' });
    this.prazo = Date.now() + JANELA_MS;
    useEstado.setState({ escutando: true });
    // Enquanto quem transcreve carrega, ninguém sabe se a pessoa está falando.
    this.fecharEm(this.carregando ? FALANDO_MS : JANELA_MS);
  }

  private fecharEm(ms: number): void {
    this.abertoAte = Date.now() + ms;
    clearTimeout(this.relogio);
    this.relogio = window.setTimeout(() => this.fecharJanela(), ms);
  }

  private largar(): void { clearTimeout(this.relogioFim); this.montando = ''; }

  /** Começou uma voz: segura a janela e o envio até ela terminar. */
  private vozComecou(): void {
    clearTimeout(this.relogioFim);
    if (this.montando) this.relogioFim = window.setTimeout(() => this.mandar(), FALANDO_MS);
    if (Date.now() < this.abertoAte) this.fecharEm(FALANDO_MS);
  }

  /** A voz parou sem trazer nada de novo: era barulho, ou veio vazia. */
  private vozParou(): void {
    if (this.montando) this.marcarFim();
    else if (Date.now() < this.abertoAte) this.fecharEm(Math.max(1500, this.prazo - Date.now()));
  }

  /** Guarda mais um pedaço do pedido. `continua`: a pessoa nem parou de falar. */
  private montar(texto: string, novo: boolean, solto: boolean, continua: boolean, chamado: boolean): void {
    this.montandoChamado = novo ? chamado : this.montandoChamado || chamado;
    this.montando = novo ? texto : juntarFala(this.montando, texto);
    this.montandoSolto = novo ? solto : this.montandoSolto && solto;
    clearTimeout(this.relogio);
    this.abertoAte = 0;
    useEstado.setState({ escutando: true, parcial: this.montando, ouviu: '' });
    if (continua) this.vozComecou(); else this.marcarFim();
  }

  private marcarFim(): void {
    clearTimeout(this.relogioFim);
    this.relogioFim = window.setTimeout(() => this.mandar(), esperarMais(this.montando, this.cfg()?.paciencia ?? 'normal', new Date()));
  }

  private mandar(): void {
    const [texto, solto, chamado] = [this.montando, this.montandoSolto, this.montandoChamado];
    // Sem o nome, um comentário qualquer não pode derrubar o pedido que ele já está fazendo.
    if (solto && useEstado.getState().servidor !== 'dormindo') { this.relogioFim = window.setTimeout(() => this.mandar(), 400); return; }
    this.largar();
    useEstado.setState({ escutando: false, parcial: '' });
    if (this.leitura && ordemDeLeitura(texto)) this.pedir(texto);
    else if (chamado && !solto && !interpretarDitado(texto) && this.querAoVivo()) this.abrirAoVivo(texto); else this.pedir(texto, solto);
  }

  private querAoVivo(): boolean {
    const c = this.cfg();
    return c !== null && !this.gravando && !this.ditando && !this.reunindo && !useEstado.getState().teleprompter && podeAoVivo(c) && this.ligado && Date.now() >= this.semAoVivoAte && useEstado.getState().retrato?.semCensura.estado === 'desligado';
  }

  private abrirAoVivo(texto: string): void {
    this.falante.calar();
    this.aoVivo?.encerrar();
    this.aoVivo = new ConversaNaTela(this.token, texto, {
      volume: () => { const c = this.cfg(); return !c || c.falar === 'desligado' ? null : c.volume; },
      aoFim: (f) => this.acabouAoVivo(texto, f),
    });
    useEstado.setState({ escutando: true, parcial: texto });
  }

  /** Acabou sozinha: por silêncio, limite ou falha. Na falha, o pedido segue pela voz deste PC. */
  private acabouAoVivo(texto: string, f: FimAoVivo): void {
    this.aoVivo = null;
    if (f.motivo === 'falhou') {
      this.semAoVivoAte = Date.now() + DESCANSO_MS;
      if (!this.avisouFalha) recado('Conversa ao vivo', `${f.texto ?? 'Não deu certo.'} Continuo com a voz deste PC.`, 'erro');
      this.avisouFalha = true;
    } else if (f.motivo === 'normal') {
      this.avisouFalha = false;
      if (f.texto) recado('Conversa ao vivo', f.texto);
    }
    if (f.motivo !== 'normal' && !f.respondeu) dizer(texto); else this.depoisDoAoVivo();
  }

  /** Volta para a escuta deste PC, ou fecha o microfone se ele só abre pelo botão. */
  private depoisDoAoVivo(): void {
    if (!this.cfg()?.sempreOuvindo) this.parar();
    this.falarAvisos();
  }

  private falarAvisos(): void {
    const avisos = this.avisos;
    this.avisos = [];
    if (avisos.length) this.falante.falar(avisos.join(' '));
  }

  encerrarAoVivo(): void {
    if (!this.aoVivo) return;
    this.aoVivo.encerrar();
    this.aoVivo = null;
    this.depoisDoAoVivo();
  }

  private fecharJanela(): void {
    clearTimeout(this.relogio);
    this.largar();
    this.abertoAte = 0;
    useEstado.setState({ escutando: false, parcial: '' });
    if (!this.cfg()?.sempreOuvindo && !this.ditando) this.parar();
  }

  /** Durante "Ensinar meu nome", o que for ouvido vai só para aquela tela. Devolve como parar. */
  async ensinar(aoOuvir: (texto: string) => void): Promise<() => void> {
    if (this.cfg()?.mutado) throw new Error(MUTADO);
    this.encerrarAoVivo();
    const jaOuvia = this.ligado;
    this.falante.calar();
    this.aluno = aoOuvir;
    if (!jaOuvia) await this.comecar(false);
    return () => { this.aluno = null; if (!jaOuvia) this.parar(); };
  }

  private ajustarDetector(falando: boolean): void {
    if (falando) { this.ecoAgora = false; this.falaDesde = Date.now(); }
    else if (this.eco && !this.ecoAgora && this.falaDesde && Date.now() - this.falaDesde >= FALA_QUE_PROVA_MS) this.lembrarEco(this.eco - 1);
    this.alarmes = this.eco ? MUITOS_ALARMES : 0;
    if (!this.detector) return;
    this.detector.silencioMs = falando ? 550 : 800;
    this.detector.exigencia = 1;
  }

  private lembrarEco(faltam: number): void {
    if (faltam === this.eco) return;
    this.eco = faltam;
    try { localStorage.setItem(ONDE_FICA_O_ECO, String(faltam)); } catch { /* sem onde guardar, vale até fechar */ }
  }
  /** Uma ou duas palavras iguais podem ser da pessoa. */
  private ouviuASiMesmo(limpo: string, dito: string): void {
    if (limpo.split(/\s+/).length < 3 || !ehEco(limpo, dito)) return;
    this.ecoAgora = true;
    this.lembrarEco(RESPOSTAS_LIMPAS);
  }

  private mostrarOuvido(texto: string): void {
    useEstado.setState({ ouviu: texto });
    clearTimeout(this.relogioOuviu);
    this.relogioOuviu = window.setTimeout(() => useEstado.setState({ ouviu: '' }), 6000);
  }

  /**
   * Começou um som enquanto ele fala: baixa a voz já, e para se o som continuar.
   * Um estalo, um teclado ou a própria voz dele na caixa não viram um corte no meio da frase.
   */
  private segurarFala(): void {
    if (!this.falante.podePausar || this.cfg()?.interromper === 'nome') return;
    clearTimeout(this.relogioPausa);
    if (this.alarmes >= MUITOS_ALARMES) return;
    this.falante.abaixar();
    // Depois de um alarme falso nesta resposta, só o que for entendido como fala para a voz.
    if (!this.alarmes) this.relogioPausa = window.setTimeout(() => this.pararUmPouco(28_000), SOM_QUE_CONTINUA_MS);
    else this.relogioPausa = window.setTimeout(() => this.falante.retomar(), 28_000);
  }

  private pararUmPouco(ms: number): void {
    this.falante.pausar();
    clearTimeout(this.relogioPausa);
    this.relogioPausa = window.setTimeout(() => this.falante.retomar(), ms);
  }

  private continuarFala(): void {
    clearTimeout(this.relogioPausa);
    if (this.falante.falando) this.alarmes++;
    // Cada alarme falso deixa o ouvido mais exigente até o fim desta resposta.
    if (this.falante.falando && this.detector) this.detector.exigencia = Math.min(4, this.detector.exigencia * 1.4);
    this.falante.retomar();
  }

  /** Só na voz do servidor local, em que dá para pausar e o navegador tira o eco do microfone. */
  private ouvidoNaFala(limpo: string, final: boolean, volume: number, continua: boolean): void {
    if (this.lendo && this.ordemOuvida(limpo, final)) return;
    const d = decidirInterrupcao({ ouvido: limpo, dito: this.falante.dito, nome: this.nome, grafias: this.cfg()?.grafias ?? [], modo: this.cfg()?.interromper ?? 'fala', baixo: this.volumeNormal > 0 && volume > 0 && volume < this.volumeNormal * BAIXO, agora: new Date() });
    if (d === 'ignorar') { if (final) { this.ouviuASiMesmo(limpo, this.falante.dito); this.mostrarOuvido(limpo); this.continuarFala(); } return; }
    if (!final) return this.pararUmPouco(3000);
    clearTimeout(this.relogioPausa);
    const { resto: pedido } = separarAtivacao(limpo, this.nome, this.cfg()?.grafias);
    // "Deixa isso em segundo plano" cala a voz sem parar o pedido.
    if (trabalhando(useEstado.getState()) && semParar(pedido)) { this.falante.calar(); this.mostrarOuvido(limpo); return; }
    if (pedeSegundoPlano(pedido)) { this.falante.calar(); useEstado.setState({ ouviu: '' }); return this.montar(pedido, true, false, continua, true); }
    if (d === 'parar') this.interromper(); else this.cortarFala();
    useEstado.setState({ ouviu: '' });
    if (d === 'parar') { this.pararLeitura(); this.fecharJanela(); }
    else if (d === 'esperar') this.abrirJanela();
    else { const { resto, chamou } = separarAtivacao(limpo, this.nome, this.cfg()?.grafias); this.montar(resto, true, false, continua, chamou); }
  }

  /** "Pausa" ou "mais devagar" no meio da leitura. A mesma palavra dentro do texto lido não conta. */
  private ordemOuvida(limpo: string, final: boolean): boolean {
    const { chamou, resto } = separarAtivacao(limpo, this.nome, this.cfg()?.grafias);
    const ordem = final ? ordemDeLeitura(resto) : null;
    if (!ordem || (!chamou && ordem !== 'parar' && (this.cfg()?.interromper === 'nome' || ehEco(limpo, this.falante.dito)))) return false;
    clearTimeout(this.relogioPausa);
    if (ordem === 'continuar') this.falante.retomar(); else this.mandarNaLeitura(ordem);
    useEstado.setState({ ouviu: '' });
    if (ordem === 'pausar') this.abrirJanela(true);
    return true;
  }

  private ouvido(texto: string, final: boolean, volume = 0, continua = false): void {
    const limpo = texto.trim();
    if (!limpo) return;
    if (this.aluno) { if (final) this.aluno(limpo); return; }
    // A conversa da reunião não é com ele. Só passa a ordem dada pelo nome.
    if (this.reunindo && (!final || !ordemFalada(limpo, this.nome, this.cfg()?.grafias ?? []))) return;
    const { chamou, resto } = separarAtivacao(limpo, this.nome, this.cfg()?.grafias);
    const { teleprompter, retrato } = useEstado.getState();
    // Jogando, a pessoa fala com os amigos: só o nome chama.
    const noVideo = this.gravando || teleprompter !== null || retrato?.jogo?.ligado === true;
    if (noVideo && final && !this.falante.falando && !this.montando && ouvirNoTeleprompter(resto || limpo, chamou)) { useEstado.setState({ ouviu: '' }); return; }
    // Encerrar a chamada vale com ele falando e sem o nome. Cala a voz, e o trabalho que ele já fazia continua.
    if (final && useEstado.getState().chamada && !(this.falante.falando ? ehEco(limpo, this.falante.dito) : this.ehMinhaVoz(limpo, chamou, volume)) && ordemDaChamada(limpo, this.falante.dito || this.acabou.dito)) { clearTimeout(this.relogioPausa); this.falante.calar(); return; }
    if (this.falante.podePausar) return this.ouvidoNaFala(limpo, final, volume, continua);
    if (this.falante.falando) {
      if (this.lendo && this.ordemOuvida(limpo, final)) return;
      // O microfone também pega a voz dele: só o nome ou um "para" claro interrompem.
      if (ehEco(limpo, this.falante.dito)) return;
      if (!chamou && !pedeSilencio(limpo)) return;
      if (final && trabalhando(useEstado.getState()) && semParar(resto)) { this.falante.calar(); this.mostrarOuvido(limpo); return; }
      if (final && pedeSegundoPlano(resto)) this.falante.calar(); else if (pedeSilencio(limpo)) this.interromper(); else this.cortarFala();
      if (!final) { this.abrirJanela(); return; }
    }
    if (!this.falante.falando && this.ehMinhaVoz(limpo, chamou, volume)) { if (final) { this.ouviuASiMesmo(limpo, this.acabou.dito); this.mostrarOuvido(limpo); if (!continua) this.vozParou(); } return; }
    // Gravando ou lendo o roteiro, a janela que abre sozinha depois de uma resposta não vale: a pessoa está falando com o vídeo.
    const aberta = this.montando !== '' || (Date.now() < this.abertoAte && !(noVideo && this.abertaSozinha));
    // Sem o nome, só "marca aí" é com ele.
    const marca = this.gravando && lerMarca(limpo) !== null;
    const solto = !chamou && !aberta && !marca;
    // Com uma pergunta na tela, "a segunda" é com ele, mesmo depois de a janela de escuta fechar.
    const pergunta = solto && final && !noVideo ? perguntaAberta() : null;
    if (pergunta && lerEscolha(limpo, pergunta)?.escolhidas.length) { this.mostrarOuvido(limpo); this.pedir(limpo); return; }
    if (solto && (noVideo || !this.cfg()?.semNome)) {
      if (final) this.mostrarOuvido(limpo);
      return;
    }
    if (!chamou && (solto || this.abertaSozinha && !this.montando) && ehSoBarulho(limpo, !solto && this.eraPergunta)) {
      if (final) { this.mostrarOuvido(limpo); if (!continua) this.vozParou(); }
      return;
    }
    useEstado.setState({ ouviu: '' });
    if (volume > 0) this.volumeNormal = this.volumeNormal ? this.volumeNormal * 0.7 + volume * 0.3 : volume;
    if (!final) {
      useEstado.setState({ parcial: juntarFala(chamou ? '' : this.montando, resto || limpo) });
      if (!this.montando) this.abrirJanela(this.abertaSozinha && !chamou);
      this.vozComecou();
      return;
    }
    const ordem = ordemDeFala(resto);
    if (ordem === 'parar') { this.pararLeitura(); this.interromper(); this.fecharJanela(); return; }
    if (!resto || ordem === 'esperar') { this.largar(); this.abrirJanela(); if (continua) this.vozComecou(); return; }
    this.montar(resto, chamou || !this.montando, solto, continua, chamou || (!this.montando && aberta && !this.abertaSozinha));
  }

  private async ouvirNavegador(noAparelho: boolean): Promise<() => void> {
    const R = reconhecedor();
    if (!R) throw new Error(useEstado.getState().retrato?.aparelho ? 'Este celular não tem um serviço que transforma voz em texto. No Android, ele vem com o aplicativo Google.' : 'Este navegador não reconhece voz. Use o Chrome ou o Edge, ou um servidor local.');
    const pararMicrofone = R.doAparelho ? () => undefined : await this.microfone();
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
    let noMeio = false;
    r.onresult = (e) => {
      espera = 200;
      for (let i = e.resultIndex; i < e.results.length; i++) { const x = e.results[i]!; if (!noMeio) this.marcarComeco(); noMeio = !x.isFinal; this.ouvido(x[0].transcript, x.isFinal); }
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { this.parar(); useEstado.setState({ avisoVoz: R.doAparelho ? 'O microfone está bloqueado para mim. Libere em Configurações, na aba Este celular.' : 'O navegador não liberou o reconhecimento de voz.' }); }
      else if (e.error === 'network') { espera = Math.min(espera * 3, 15_000); useEstado.setState({ avisoVoz: `O serviço de voz do ${R.doAparelho ? 'celular' : 'navegador'} está sem conexão.` }); }
    };
    // O navegador encerra sozinho depois de um tempo em silêncio.
    r.onend = () => { if (vivo) setTimeout(() => { if (vivo) try { r.start(); } catch { /* já voltou */ } }, espera); };
    r.start();
    return () => { vivo = false; r.abort(); pararMicrofone(); };
  }

  /** O som vai em blocos para o motor do próprio app, que separa voz de barulho e transcreve. */
  private async ouvirEmbutido(): Promise<() => void> {
    if (!useEstado.getState().retrato?.vozes.instaladas) { useEstado.setState({ janela: 'config', aba: 'voz' }); throw new Error('Baixe as vozes uma vez para eu poder te ouvir.'); }
    const s = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/voz`);
    s.binaryType = 'arraybuffer';
    const vez = this.vez;
    let vivo = true;
    /** O que foi dito antes de a ligação abrir. */
    let antes: ArrayBuffer[] | null = [];
    this.carregando = true;
    const largar = () => { vivo = false; s.close(); };
    const falhar = (texto: string) => { if (!vivo) return; largar(); this.falhou(vez, new Error(texto)); };
    s.onopen = () => {
      s.send(JSON.stringify({ tipo: 'entrar', token: this.token }));
      for (const som of antes ?? []) s.send(som);
      antes = null;
    };
    s.onmessage = (e) => {
      const m = JSON.parse(e.data as string) as DaEscuta | { tipo: 'erro'; texto: string };
      if (m.tipo === 'erro') falhar(m.texto);
      else if (vivo && m.tipo === 'pronto') this.escutaPronta();
      else if (vivo) this.daEscuta(m);
    };
    s.onclose = () => {
      if (!vivo) return;
      const noMeio = this.carregando;
      const minha = vez === this.vez && this.escutaLigada === 'embutido';
      if (noMeio) falhar('A escuta não conseguiu começar.');
      vivo = false;
      // O servidor pode ter reiniciado, então tenta de novo em vez de ficar surdo em silêncio.
      if (minha) { if (!noMeio) this.parar(); window.setTimeout(() => { if (this.cfg()?.sempreOuvindo) void this.comecar(false); }, 3000); }
    };
    const ctx = new AudioContext({ sampleRate: 16_000 });
    // O microfone não espera quem transcreve carregar: o começo da fala chega antes e fica guardado.
    const fechar = await this.microfone((bloco) => {
      if (!this.aoVivo && !antes && (s.readyState !== s.OPEN || s.bufferedAmount > 640_000)) return;
      const pcm = new Int16Array(bloco.length);
      for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-1, Math.min(1, bloco[i]!)) * 0x7fff;
      if (this.aoVivo) this.aoVivo.som(pcm.buffer); else if (antes) antes.push(pcm.buffer); else s.send(pcm.buffer);
    }, ctx).catch((e: unknown) => { largar(); void ctx.close(); throw e; });
    return () => { largar(); fechar(); };
  }

  private escutaPronta(): void {
    this.carregando = false;
    // O prazo para começar a falar só vale daqui para a frente.
    if (!this.montando && Date.now() < this.abertoAte) { this.prazo = Date.now() + JANELA_MS; this.fecharEm(JANELA_MS); }
  }

  /** O eco da última frase chega depois que ele calou. O que conta é quando o som começou. */
  private marcarComeco(): void { this.veioDaFala = this.falante.falando || Date.now() - this.acabou.em < FIM_DO_ECO_MS; }

  /** Ele ouviu a própria voz e ia responder a ela. Quem interrompe chama pelo nome, diz "para" ou fala outra coisa. */
  private ehMinhaVoz(limpo: string, chamou: boolean, volume: number): boolean {
    const { dito } = this.acabou;
    if (!this.veioDaFala || !dito || pedeSilencio(limpo) || (chamou && !normalizar(dito).includes(normalizar(this.nome)))) return false;
    return ehEco(limpo, dito) || (!chamou && this.volumeNormal > 0 && volume > 0 && volume < this.volumeNormal * BAIXO);
  }

  private daEscuta(m: DaEscuta): void {
    if (this.aoVivo) return;
    if (m.tipo === 'comecou') { this.marcarComeco(); this.segurarFala(); this.vozComecou(); }
    else if (m.tipo === 'descartada') { this.continuarFala(); this.vozParou(); }
    else if (m.tipo === 'fala' && m.outra) {
      this.mostrarOuvido('Outra voz: não respondi');
      if (this.falante.falando) this.continuarFala();
      this.vozParou();
    } else if (m.tipo === 'fala') {
      if (m.texto) { this.semVoz = 0; return this.ouvido(m.texto, true, m.volume, m.continua === true); }
      if (this.falante.falando) this.continuarFala();
      this.vozParou();
    }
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
            this.vozParou();
            if (this.falante.falando) return this.continuarFala();
            // Um barulho solto é normal; vários seguidos são sinal de microfone errado ou longe.
            if (++this.semVoz === 3) this.avisarMicrofone({ nome: useEstado.getState().microfone }, 'está pegando som, mas não reconheci nenhuma voz');
            return;
          }
          this.semVoz = 0;
          useEstado.setState({ avisoVoz: '' });
          this.ouvido(j.texto, true, volume);
        }).catch((e: unknown) => { this.falante.retomar(); useEstado.setState({ avisoVoz: e instanceof Error && e.message ? e.message : 'O servidor de voz falhou.' }); });
      }, () => { this.marcarComeco(); this.segurarFala(); this.vozComecou(); }, () => { this.continuarFala(); this.vozParou(); });
      detector.receber(bloco);
    });
  }

  private comecarNova(): void {
    const n = this.leituraNova;
    this.leituraNova = null;
    if (n) this.lerTexto(n.titulo, n.texto);
  }

  private mensagem(m: DoServidor): void {
    if (m.tipo === 'teleprompter') return abrirTeleprompter(m.titulo, m.texto);
    if (!this.donoDaVoz) return;
    if (m.tipo === 'leitura') {
      this.leituraNova = { titulo: m.titulo, texto: m.texto };
      // Na conversa ao vivo não vem uma resposta depois: a leitura toma o lugar dela.
      if (this.aoVivo) this.comecarNova();
      return;
    }
    if (this.leituraNova && (m.tipo === 'trecho' || m.tipo === 'resposta')) {
      // Quem fala agora é o arquivo. A resposta fica só escrita.
      if (m.tipo === 'resposta') { this.comTrechos.delete(m.id); this.comecarNova(); }
      return;
    }
    if (m.tipo === 'conversa_limpa' && m.fundo) { this.falante.calar(); this.comTrechos.clear(); return; }
    // Aberta no meio da resposta: começar a ler na metade não dá para entender. Ele fala tudo no fim.
    if (m.tipo === 'conversa_aberta') { this.pelaMetade = m.andando && !m.andando.pronta && m.andando.texto ? m.andando.id : ''; return; }
    if (m.tipo === 'trecho') {
      if (m.id === this.pelaMetade) return;
      if (!this.comTrechos.has(m.id)) { if (!this.noLugar) this.falante.calar(); this.comTrechos.add(m.id); }
      this.falante.adicionar(m.texto);
    } else if (m.tipo === 'resposta') {
      if (this.comTrechos.delete(m.id) && !m.erro) this.falante.terminar();
      else if (!this.noLugar) { this.falante.calar(); this.falante.falar(m.fala ?? m.texto); }
      this.noLugar = false;
      // Só depois da resposta, porque ela cala o que estiver tocando.
      if (this.previas) { this.falante.previas(this.previas); this.previas = null; }
    } else if (m.tipo === 'previas' && m.agora && !this.gravando && !this.ditando && !this.reunindo) { this.falante.calar(); this.falante.previas(m.vozes); this.noLugar = true; }
    else if (m.tipo === 'previas' && (this.gravando || this.ditando || this.reunindo)) return;
    else if (m.tipo === 'previas') this.previas = m.vozes;
    // Falar por cima da conversa ao vivo confundiria os dois lados. O cartão aparece na tela do mesmo jeito.
    else if (m.tipo === 'aviso' && m.falar) { if (this.aoVivo) this.avisos.push(m.texto); else this.falante.falar(m.texto); }
    else if (m.tipo === 'confirmacao' && m.pedido.escolha && !m.pedido.conversa) {
      if (this.aoVivo) return;
      this.falante.falar(perguntaFalada(m.pedido.titulo, m.pedido.escolha.opcoes));
      // Com a voz desligada, ninguém avisa que ele terminou de falar.
      if (!this.falante.falando && this.ligado) this.abrirJanela(true);
    }
    else if (m.tipo === 'confirmacao' && !this.aoVivo) this.falante.falar(m.pedido.agente ? `O agente ${m.pedido.agente} precisa da sua permissão. Confirme na tela.` : m.pedido.conversa ? `Na conversa ${m.pedido.conversa}, posso ${m.pedido.titulo.toLowerCase()}? Confirme na tela.` : `Posso ${m.pedido.titulo.toLowerCase()}? Confirme na tela.`);
  }
}
