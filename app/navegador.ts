import { BrowserWindow, dialog, ipcMain, Menu, screen, session, WebContentsView, type Session, type WebContents } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LUVA } from '../nucleo/desenhoDaMao';
import type { Clique, PaginaVista, Recusa, Vista } from '../nucleo/maozinha';
import { barrado, lerMexida, NAVEGADOR_FECHADO, paraOnde, PORTA_DO_CELULAR, type EstadoDoNavegador, type NavegadorAoVivo } from '../nucleo/navegador';
import { noSite } from '../nucleo/regras';
import { porDentro, type PontoDeDentro, type VistaDeDentro } from '../nucleo/porDentro';
import { Espelho } from './espelho';
import { JANELINHAS } from './janelinhas';

interface Fontes {
  raiz: string; origem: string; arquivo: string;
  grande(): BrowserWindow | null;
  /** Traz a janela grande para a frente, sem tomar o teclado. */
  porCima(): void;
  anotar(linha: string): void;
  aoServidor(m: unknown): void;
  aoMudar(): void;
}
interface Aba {
  id: number; v: WebContentsView; w: WebContents;
  /** Aberta por outra página, e não pela pessoa nem pela IA. */
  filha: boolean;
  /** Muda a cada página nova: o que a IA viu na anterior não vale mais. */
  pagina: number;
  /** O último endereço que esta aba foi buscar. Um desvio continua com o mesmo número. */
  busca: { id: number; url: string };
  /** O endereço que a pessoa ou a IA pediu, que pode ser de dentro de casa. */
  pedido: string;
  erro: string;
  caixa: NonNullable<PaginaVista['caixa']> | null;
  responder: ((sim: boolean, texto?: string) => void) | null;
  aoParar: Set<() => void>;
}

/** Os logins da pessoa neste navegador ficam aqui, separados de tudo que é do Menoli. */
export const SESSAO_DO_NAVEGADOR = 'persist:navegador';
const ALTURA = 92;
/** A faixa "Sua vez", embaixo da barra. */
const FAIXA = 52;
/** O mundo em que o Menoli lê a página. O site não enxerga. */
const MUNDO = 1007;
const MAX_ABAS = 24;
const PRAZO = 8000;
const CARREGAR = 7000;
/** Quanto depois de um clique da IA o que acontece ainda é por causa dele. */
const POR_CAUSA_DELA = 8000;

class Nao extends Error { constructor(readonly motivo: Recusa) { super(motivo); } }
const pausa = (ms: number): Promise<void> => new Promise((ok) => { setTimeout(ok, ms); });
const ABERTURA = `(globalThis.__menoli ??= (${porDentro.toString()})())`;

interface Tecla { key: string; code: string; n: number; text?: string; modifiers?: number; commands?: string[] }
const SHIFT = 8;
const TECLA: Record<string, Tecla> = {
  enter: { key: 'Enter', code: 'Enter', n: 13, text: '\r' }, 'shift+enter': { key: 'Enter', code: 'Enter', n: 13, text: '\r', modifiers: SHIFT }, esc: { key: 'Escape', code: 'Escape', n: 27 },
  tab: { key: 'Tab', code: 'Tab', n: 9 }, 'shift+tab': { key: 'Tab', code: 'Tab', n: 9, modifiers: SHIFT }, espaco: { key: ' ', code: 'Space', n: 32, text: ' ' },
  backspace: { key: 'Backspace', code: 'Backspace', n: 8 }, delete: { key: 'Delete', code: 'Delete', n: 46 },
  cima: { key: 'ArrowUp', code: 'ArrowUp', n: 38 }, baixo: { key: 'ArrowDown', code: 'ArrowDown', n: 40 }, esquerda: { key: 'ArrowLeft', code: 'ArrowLeft', n: 37 }, direita: { key: 'ArrowRight', code: 'ArrowRight', n: 39 },
  home: { key: 'Home', code: 'Home', n: 36 }, end: { key: 'End', code: 'End', n: 35 }, pageup: { key: 'PageUp', code: 'PageUp', n: 33 }, pagedown: { key: 'PageDown', code: 'PageDown', n: 34 },
  'ctrl+a': { key: 'a', code: 'KeyA', n: 65, modifiers: process.platform === 'darwin' ? 4 : 2, commands: ['selectAll'] },
  ...Object.fromEntries([...'abcdefghijklmnopqrstuvwxyz'].map((c) => [c, { key: c, code: `Key${c.toUpperCase()}`, n: c.toUpperCase().charCodeAt(0), text: c }])),
  ...Object.fromEntries([...'0123456789'].map((c) => [c, { key: c, code: `Digit${c}`, n: c.charCodeAt(0), text: c }])),
};

/**
 * O navegador do próprio Menoli. A IA clica e escreve direto na página, então o mouse e o teclado da pessoa continuam livres,
 * e a janela pode ficar atrás de outras. A pessoa usa o mesmo navegador quando quiser, e é assim que ela entra nas contas dela.
 */
export class Navegador {
  private j: BrowserWindow | null = null;
  private abas: Aba[] = [];
  private ativa = 0;
  private serie = 0;
  private usando: string | null = null;
  /** Os sites que uma regra da pessoa fechou para a IA. A própria pessoa entra onde quiser. */
  private proibidos: string[] = [];
  private cor = '#77dd77';
  /** A janela grande está na frente, com uma pergunta. */
  private cedeu = false;
  /** O que a pessoa precisa fazer aqui agora. */
  private vez = '';
  /** Ela pegou o controle no meio do trabalho, em vez de ele ter pedido. */
  private assumido = false;
  /** A lista que ela abriu pela imagem. A da página apareceria só na janela de verdade. */
  private lista: { a: Aba; x: number; y: number; opcoes: string[] } | null = null;
  private deFora = 0;
  private dito = '';
  private readonly espelho = new Espelho<Aba>({
    daFrente: () => this.da, cdp: (a, metodo, o) => this.cdp(a, metodo, o), anotar: (l) => this.f.anotar(l), quadro: (dados) => this.f.aoServidor({ fazer: 'quadro', dados }),
  });
  private agiu = 0;
  private apertado = false;
  private recados: string[] = [];
  private pronta: Promise<void> = Promise.resolve();
  private readonly s: Session;
  private readonly portas: number[];
  private abriuEm: number[] = [];
  private ultima: Vista['imagem'] = { tipo: 'image/jpeg', dados: '' };
  private cheia = false;
  private guardar: NodeJS.Timeout | null = null;

  constructor(private readonly f: Fontes) {
    this.portas = [Number(new URL(f.origem).port), PORTA_DO_CELULAR];
    this.s = session.fromPartition(SESSAO_DO_NAVEGADOR);
    const pode = (p: string) => p === 'fullscreen' || p === 'clipboard-sanitized-write';
    this.s.setPermissionRequestHandler((_w, p, responder) => responder(pode(p)));
    this.s.setPermissionCheckHandler((_w, p) => pode(p));
    this.s.setDevicePermissionHandler(() => false);
    this.s.setUserAgent(this.s.getUserAgent().replace(/ Electron\/\S+/, ''), 'pt-BR,pt;q=0.9,en;q=0.7');
    this.s.webRequest.onBeforeRequest((d, responder) => {
      const aba = this.abas.find((a) => a.w.id === d.webContentsId);
      const principal = d.resourceType === 'mainFrame';
      // A origem, e não o endereço: uma aba em branco aberta por um site continua sendo dele. Sem origem conhecida, conta como um site da internet.
      let de = 'https://desconhecido.invalid';
      try { const o = (principal ? aba?.w.mainFrame : d.frame?.top)?.origin; if (o && o !== 'null') de = o; else if (!principal && d.referrer) de = d.referrer; } catch { /* a moldura já saiu */ }
      if (principal && aba) {
        if (aba.busca.id === d.id) de = aba.busca.url;
        // O que a pessoa digitou, ou autorizou a IA a abrir, não conta como pedido do site que estava aberto.
        else if (aba.pedido && aba.pedido === d.url) { de = ''; aba.pedido = ''; }
        aba.busca = { id: d.id, url: d.url };
      }
      const nao = barrado(d.url, de, this.portas);
      if (nao && principal && aba) aba.erro = nao === 'porta' ? 'Esse endereço é do próprio Menoli, e nenhuma página abre ele.' : 'Esse site tentou abrir um endereço de dentro da sua rede, e eu não deixei.';
      // Um desvio ou um clique também não leva a IA a um site que a pessoa fechou.
      const fechado = principal && aba && this.usando && nao === null && this.proibidos.some((s) => noSite(s, d.url));
      if (fechado) aba.erro = 'Uma regra sua não me deixa entrar nesse site.';
      responder({ cancel: nao !== null || Boolean(fechado) });
    });
    this.s.on('will-download', (e, item, w) => {
      if (!this.porCausaDela()) return;
      e.preventDefault();
      if (this.abas.some((a) => a.w === w)) this.recado(`O site quis baixar "${item.getFilename().slice(0, 120)}", e o arquivo não foi baixado: quem baixa é a pessoa, clicando ela mesma.`);
    });
    ipcMain.on('navegador-pagina', (e, m: unknown) => { if (this.j && !this.j.isDestroyed() && e.sender === this.j.webContents && e.senderFrame === this.j.webContents.mainFrame) this.daPagina(m); });
  }

  get aberto(): boolean { return this.j !== null; }
  get trabalhando(): boolean { return this.usando !== null; }
  /** As páginas da internet têm as regras daqui, e não as das janelas do aplicativo. */
  ehPagina(w: WebContents): boolean { return w.session === this.s; }

  // ---------------------------------------------------------------- o que o servidor pede

  receber(m: unknown): void {
    const p = Object(m) as { n?: number; fazer?: string };
    if (p.fazer === 'quadro_ok') { this.espelho.recebido(); return; }
    void this.fazer(String(p.fazer), Object(m) as Record<string, unknown>).then(
      (r) => this.f.aoServidor({ n: p.n, ok: true, r }),
      (e: unknown) => {
        if (!(e instanceof Nao)) this.f.anotar(`[navegador] ${String(p.fazer)}: ${e instanceof Error ? e.message.split('\n')[0]!.slice(0, 160) : 'erro'}`);
        this.f.aoServidor({ n: p.n, ok: false, motivo: e instanceof Nao ? e.motivo : 'caiu' });
      },
    );
  }

  private async fazer(qual: string, p: Record<string, unknown>): Promise<unknown> {
    const em = Object(p.p) as { x: number; y: number };
    const janela = String(p.janela ?? '');
    switch (qual) {
      case 'mostrar': await this.abrir(true); return null;
      case 'fechar': this.fechar(); return null;
      case 'limpar': this.fechar(); await this.s.clearStorageData(); await this.s.clearCache(); await this.s.clearAuthCache(); return null;
      case 'comecar': return this.comecar(String(p.nome).slice(0, 40), String(p.cor ?? ''), Array.isArray(p.proibidos) ? p.proibidos.map(String) : []);
      case 'fim': return this.acabar();
      case 'mao': return this.mao(p);
      case 'pergunta': this.revezar(p.sim === true); return null;
      case 'vez': return this.daPessoa(String(p.texto ?? '').slice(0, 300), p.assumido === true, String(p.recado ?? ''));
      case 'espelhar': return this.espelhar(p.ligar === true);
      case 'mexer': return this.mexer(p.o);
      case 'ir': return this.ir(String(p.url), p.outra === true);
      case 'olhar': return this.olhar(p.foto !== false);
      case 'ponto': { const a = this.agora(); return { janela: this.janelaDe(a), ...await this.noPonto(a, em.x, em.y) }; }
      case 'foco': { const a = this.agora(); return { janela: this.janelaDe(a), ...await this.dentro<PontoDeDentro>(a, 'foco()') }; }
      case 'trazer': { const a = this.abas.find((x) => x.id === Number(janela.split('.')[0])); if (!a) throw new Nao('mudou'); this.ativar(a.id); return null; }
      case 'clicar': return this.clicar(this.agora(janela), em, p.jeito as Clique);
      case 'arrastar': return this.arrastar(this.agora(janela), em, Object(p.ate) as { x: number; y: number }, Number(p.ms));
      case 'rolar': return this.rolar(this.agora(janela), em, Number(p.passos), p.deLado === true);
      case 'escrever': return this.escrever(this.agora(janela), String(p.texto));
      case 'tecla': return this.tecla(String(p.tecla), Number(p.ms), janela);
      case 'escolher': { const a = this.agora(janela); this.agir(); return this.dentro(a, `escolher(${em.x},${em.y},${JSON.stringify(String(p.opcao))})`); }
      case 'ler': return this.dentro(this.agora(), `ler(${Math.max(0, Math.trunc(Number(p.de)) || 0)},8000)`);
      case 'responder': { const a = this.agora(); if (!a.responder) throw new Nao('mudou'); this.agir(); a.responder(p.sim === true, typeof p.texto === 'string' ? p.texto : undefined); await pausa(150); return null; }
      case 'soltar': if (this.apertado && this.da) { this.apertado = false; await this.cdp(this.da, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: 1, y: 1, button: 'left', clickCount: 1 }).catch(() => undefined); } return null;
      default: throw new Nao('acao');
    }
  }

  private get da(): Aba | null { return this.abas.find((a) => a.id === this.ativa) ?? null; }
  private idDe(a: Aba): string { return `${a.id}.${a.pagina}`; }
  /** A aba da frente, se ainda é a página que a IA viu. */
  private agora(janela?: string): Aba {
    const a = this.da;
    if (!this.j || !a || a.w.isDestroyed()) throw new Nao('fechou');
    if (janela && janela !== this.idDe(a)) throw new Nao('mudou');
    return a;
  }
  private janelaDe(a: Aba): Vista['janelas'][number] {
    const b = a.v.getBounds();
    let programa = 'navegador';
    try { programa = new URL(a.w.getURL()).hostname || programa; } catch { /* aba vazia */ }
    return { id: this.idDe(a), pid: a.id * 100_000 + a.pagina, programa, titulo: (this.vazia(a) ? 'Nova aba' : a.w.getTitle() || 'Sem título').slice(0, 300), protegida: false, eu: false, area: { x: 0, y: 0, l: b.width, a: b.height } };
  }

  private async comecar(nome: string, cor: string, proibidos: string[]): Promise<null> {
    this.proibidos = proibidos;
    if (/^#[0-9a-f]{6}$/i.test(cor)) this.cor = cor;
    this.usando = nome || 'Menoli';
    try {
      await this.abrir(false);
      // Ninguém mexe sem a pessoa ter onde clicar em Parar.
      await Promise.race([this.pronta, pausa(5000).then(() => { throw new Error('A barra do navegador não abriu.'); })]);
      for (const a of this.abas) await this.segurar(a);
    } catch (e) { this.usando = null; throw e; }
    this.contar();
    this.f.aoMudar();
    return null;
  }

  private async acabar(): Promise<null> {
    if (this.usando === null) return null;
    this.usando = null;
    this.agiu = 0;
    this.cedeu = false;
    this.vez = '';
    this.assumido = false;
    this.arrumar();
    this.contar();
    this.f.aoMudar();
    await pausa(600);
    if (this.trabalhando) return null;
    for (const a of this.abas) {
      // Uma caixa que ficou aberta sem resposta é como a pessoa fechar ela.
      a.responder?.(false);
      await this.dentro(a, 'mao(null)').catch(() => undefined);
      await this.deixar(a);
    }
    return null;
  }
  /** Sem ele trabalhando e sem ninguém vendo, a página volta a ser só da pessoa. */
  private async deixar(a: Aba): Promise<void> {
    if (this.usando !== null || a.w.isDestroyed() || !a.w.debugger.isAttached()) return;
    if (!this.espelho.ligado) a.w.debugger.detach();
    else await a.w.debugger.sendCommand('Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => undefined);
  }

  /** A pessoa quis parar: pelo botão, pelo Esc ou fechando a janela. */
  parar(): void { if (this.usando !== null) this.f.aoServidor({ fazer: 'parar' }); }

  private agir(): void { this.agiu = Date.now(); }
  private porCausaDela(): boolean { return this.usando !== null && Date.now() - this.agiu < POR_CAUSA_DELA; }
  private recado(t: string): void { if (this.usando !== null && this.recados.length < 8 && !this.recados.includes(t)) this.recados.push(t); }

  // ---------------------------------------------------------------- dentro da página

  private async segurar(a: Aba): Promise<void> {
    const d = a.w.debugger;
    if (a.w.isDestroyed() || d.isAttached()) return;
    d.attach('1.3');
    await d.sendCommand('Page.enable');
    await d.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    await d.sendCommand('Page.setInterceptFileChooserDialog', { enabled: this.usando !== null && !this.vez }).catch(() => undefined);
  }

  /** Um comando que não volta é uma página travada, ou parada em uma caixa de aviso. */
  private async comPrazo<T>(a: Aba, f: Promise<T>, ms = PRAZO): Promise<T> {
    let prazo: NodeJS.Timeout | undefined, parou: (() => void) | undefined;
    try {
      return await Promise.race([f, new Promise<never>((_ok, nao) => {
        prazo = setTimeout(() => nao(new Error('A página não respondeu.')), ms);
        parou = () => nao(new Nao('caixa'));
        a.aoParar.add(parou);
        if (a.caixa) parou();
      })]);
    } finally { clearTimeout(prazo); if (parou) a.aoParar.delete(parou); f.catch(() => undefined); }
  }
  private async cdp(a: Aba, metodo: string, p: object = {}): Promise<Record<string, unknown>> {
    await this.segurar(a);
    return this.comPrazo(a, a.w.debugger.sendCommand(metodo, p) as Promise<Record<string, unknown>>);
  }
  private dentro<T = null>(a: Aba, chamada: string): Promise<T> {
    if (a.w.isDestroyed()) return Promise.reject(new Nao('fechou'));
    return this.comPrazo(a, a.w.executeJavaScriptInIsolatedWorld(MUNDO, [{ code: `${ABERTURA}.${chamada}` }]) as Promise<T>);
  }
  /** Um clique pode abrir uma caixa de aviso, e aí o comando só volta depois dela. Isso não é erro. */
  private async tocar(a: Aba, metodo: string, p: object): Promise<void> {
    try { await this.cdp(a, metodo, p); } catch (e) { if (!(e instanceof Nao) || e.motivo !== 'caixa') throw e; }
  }

  private async noPonto(a: Aba, x: number, y: number): Promise<PontoDeDentro> { return this.dentro<PontoDeDentro>(a, `ponto(${x},${y})`); }

  private async olhar(foto: boolean): Promise<Vista> {
    await this.abrir(false);
    if (!this.da) this.nova('');
    for (let vez = 0; ; vez++) {
      const a = this.agora();
      for (let i = 0; i < CARREGAR / 100 && a.w.isLoadingMainFrame() && !a.caixa; i++) await pausa(100);
      const janelas = [a, ...this.abas.filter((x) => x !== a)].map((x) => this.janelaDe(x));
      const daqui = { monitor: 1, monitores: 1, janelas };
      if (a.caixa) return { ...daqui, imagem: this.ultima, area: janelas[0]!.area, alvos: [], pagina: { endereco: a.w.getURL(), texto: '', acima: 0, abaixo: 0, caixa: a.caixa, recados: this.recados.splice(0) } };
      const nada = a.erro || (this.vazia(a) ? 'Nenhuma página aberta ainda: use abrir.' : '');
      if (nada) return { ...daqui, imagem: this.ultima = { tipo: 'image/jpeg', dados: '' }, area: janelas[0]!.area, alvos: [], pagina: { endereco: a.erro ? a.w.getURL() : '', texto: '', acima: 0, abaixo: 0, recados: [...this.recados.splice(0), nada] } };
      try {
        const v = await this.dentro<VistaDeDentro>(a, 'olhar()');
        if (foto) this.ultima = await this.fotografar(a, v.l, v.a);
        const area = { x: 0, y: 0, l: v.l, a: v.a };
        return { ...daqui, janelas: janelas.map((j) => ({ ...j, area })), imagem: this.ultima, area, alvos: v.alvos, pagina: { endereco: v.endereco, texto: v.texto, acima: v.acima, abaixo: v.abaixo, ...(a.w.isLoadingMainFrame() ? { carregando: true as const } : {}), recados: this.recados.splice(0) } };
      } catch (e) {
        // A página trocou no meio do olhar, ou abriu uma caixa.
        if (vez >= 2 || (e instanceof Nao && e.motivo === 'fechou')) throw e;
        await pausa(300);
      }
    }
  }

  private async fotografar(a: Aba, l: number, alto: number): Promise<Vista['imagem']> {
    // Minimizada, a página não desenha nada.
    if (this.j?.isMinimized() || this.j?.isVisible() === false) this.j.showInactive();
    const ponto = screen.getDisplayMatching(this.j!.getBounds()).scaleFactor || 1;
    const r = await this.cdp(a, 'Page.captureScreenshot', { format: 'jpeg', quality: 72, clip: { x: 0, y: 0, width: l, height: alto, scale: Math.min(1, 1280 / l) / ponto } });
    return { tipo: 'image/jpeg', dados: String(r.data) };
  }

  private async clicar(a: Aba, p: { x: number; y: number }, jeito: Clique): Promise<null> {
    const q = await this.noPonto(a, p.x, p.y);
    if (q.alvo?.segredo) throw new Nao('segredo');
    if (q.abre) throw new Nao(q.abre);
    const button = jeito === 'direito' ? 'right' : 'left';
    this.agir();
    await this.tocar(a, 'Input.dispatchMouseEvent', { type: 'mouseMoved', ...p, button: 'none' });
    for (let n = 1; n <= (jeito === 'dois' ? 2 : 1); n++) {
      this.apertado = true;
      await this.tocar(a, 'Input.dispatchMouseEvent', { type: 'mousePressed', ...p, button, buttons: jeito === 'direito' ? 2 : 1, clickCount: n });
      await pausa(40);
      await this.tocar(a, 'Input.dispatchMouseEvent', { type: 'mouseReleased', ...p, button, clickCount: n });
      this.apertado = false;
    }
    return null;
  }

  private async arrastar(a: Aba, de: { x: number; y: number }, ate: { x: number; y: number }, ms: number): Promise<null> {
    this.agir();
    await this.tocar(a, 'Input.dispatchMouseEvent', { type: 'mouseMoved', ...de, button: 'none' });
    this.apertado = true;
    await this.tocar(a, 'Input.dispatchMouseEvent', { type: 'mousePressed', ...de, button: 'left', buttons: 1, clickCount: 1 });
    const passos = Math.max(4, Math.min(60, Math.round(ms / 25)));
    for (let i = 1; i <= passos && this.apertado; i++) {
      await this.tocar(a, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: de.x + ((ate.x - de.x) * i) / passos, y: de.y + ((ate.y - de.y) * i) / passos, button: 'left', buttons: 1 });
      await pausa(ms / passos);
    }
    if (this.apertado) await this.tocar(a, 'Input.dispatchMouseEvent', { type: 'mouseReleased', ...ate, button: 'left', clickCount: 1 });
    this.apertado = false;
    return null;
  }

  private async rolar(a: Aba, p: { x: number; y: number }, passos: number, deLado: boolean): Promise<null> {
    const b = a.v.getBounds();
    const quanto = Math.round(passos * (deLado ? b.width : b.height) * 0.17);
    await this.tocar(a, 'Input.dispatchMouseEvent', { type: 'mouseWheel', ...p, deltaX: deLado ? quanto : 0, deltaY: deLado ? 0 : quanto });
    return null;
  }

  private async escrever(a: Aba, texto: string): Promise<null> {
    const f = await this.dentro<PontoDeDentro>(a, 'foco()');
    if (f.alvo?.segredo) throw new Nao('segredo');
    if (!f.escreve) throw new Nao('sem_campo');
    this.agir();
    await this.tocar(a, 'Input.insertText', { text: texto });
    return null;
  }

  private async tecla(qual: string, ms: number, janela: string): Promise<null> {
    if (qual === 'voltar' || qual === 'avancar' || qual === 'recarregar') {
      const a = this.agora();
      if (qual === 'recarregar') a.w.reload();
      else if (!this.passear(a, qual === 'voltar' ? -1 : 1)) throw new Nao('acao');
      await pausa(250);
      return null;
    }
    const a = this.agora(janela), t = Object.hasOwn(TECLA, qual) ? TECLA[qual]! : null;
    if (!t) throw new Nao('acao');
    const f = await this.dentro<PontoDeDentro>(a, 'foco()');
    if (f.alvo?.segredo && !['tab', 'shift+tab', 'esc'].includes(qual)) throw new Nao('segredo');
    this.agir();
    const { n, text, commands, ...resto } = t;
    const base = { ...resto, windowsVirtualKeyCode: n, nativeVirtualKeyCode: n };
    await this.tocar(a, 'Input.dispatchKeyEvent', { ...base, type: text ? 'keyDown' : 'rawKeyDown', ...(text ? { text } : {}), ...(commands ? { commands } : {}) });
    if (ms > 60) await pausa(ms);
    await this.tocar(a, 'Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
    return null;
  }

  /** Voltar e avançar. Aquele endereço já tinha sido aberto, então não é o site de agora que está pedindo. */
  private passear(a: Aba | null, quanto: -1 | 1): boolean {
    const h = a?.w.navigationHistory;
    if (!a || !h?.canGoToOffset(quanto)) return false;
    a.pedido = h.getEntryAtIndex(h.getActiveIndex() + quanto)?.url ?? '';
    h.goToOffset(quanto);
    return true;
  }

  private async mao(p: Record<string, unknown>): Promise<null> {
    const a = this.da;
    if (!a || this.usando === null || this.assumido) return null;
    await this.dentro(a, `mao(${JSON.stringify({ x: Number(p.x), y: Number(p.y), ms: Number(p.ms) || 0, jeito: String(p.jeito), texto: String(p.texto ?? '').slice(0, 80), cor: this.cor, luva: LUVA })})`).catch(() => undefined);
    return null;
  }

  /** Em um monitor só, a pergunta estaria atrás deste navegador. A janela grande passa para a frente, e depois volta a vez dele. */
  private revezar(espera: boolean): void {
    const g = this.f.grande(), j = this.j;
    if (!j || !g || g.isDestroyed() || espera === this.cedeu) return;
    if (!espera) { this.cedeu = false; j.moveTop(); return; }
    if (g.isMinimized() || !g.isVisible() || screen.getDisplayMatching(g.getBounds()).id !== screen.getDisplayMatching(j.getBounds()).id) return;
    this.cedeu = true;
    this.f.porCima();
  }

  /** Entrar em uma conta, resolver um captcha, escolher um arquivo: por um tempo a janela funciona como um navegador qualquer. */
  private async daPessoa(texto: string, assumido = false, recado = ''): Promise<null> {
    if (texto && this.usando === null) return null;
    this.vez = texto;
    this.assumido = assumido && texto !== '';
    this.lista = null;
    // Daqui para a frente, um arquivo que baixar foi ela que pediu.
    if (texto) this.agiu = 0;
    if (recado) this.recado(recado);
    if (this.assumido) for (const a of this.abas) void this.dentro(a, 'mao(null)').catch(() => undefined);
    for (const a of this.abas) {
      a.responder?.(false);
      if (!a.w.isDestroyed() && a.w.debugger.isAttached()) await a.w.debugger.sendCommand('Page.setInterceptFileChooserDialog', { enabled: !texto }).catch(() => undefined);
    }
    // Quem assumiu pode estar mexendo pela imagem, e a janela por cima atrapalharia.
    if (texto && this.j && !assumido) { if (this.j.isMinimized()) this.j.restore(); this.j.moveTop(); this.j.flashFrame(true); }
    this.arrumar();
    this.contar();
    return null;
  }

  /** Alguém está vendo a página por outra tela, ou parou de ver. */
  private async espelhar(ligar: boolean): Promise<null> {
    if (ligar) {
      // Minimizada, a página não desenha nada.
      if (this.j && (this.j.isMinimized() || !this.j.isVisible())) this.j.showInactive();
      await this.espelho.ligar();
    } else {
      await this.espelho.desligar();
      this.lista = null;
      for (const a of this.abas) { if (a.caixa?.tipo === 'texto' && !this.ehDele) a.responder?.(false); await this.deixar(a); }
    }
    this.contar();
    return null;
  }
  /** A página está nas mãos da IA. */
  private get ehDele(): boolean { return this.usando !== null && !this.vez; }

  /** O que a pessoa fez na imagem. */
  private async mexer(m: unknown): Promise<null> {
    const o = lerMexida(m);
    if (!o || this.ehDele) return null;
    if (!this.da && o.q !== 'ir' && o.q !== 'nova') return null;
    if (o.q === 'ir' || o.q === 'nova') await this.abrir(false);
    const a = this.da;
    switch (o.q) {
      case 'ir': this.daPagina({ fazer: 'ir', valor: o.para }); return null;
      case 'voltar': case 'avancar': case 'recarregar': this.daPagina({ fazer: o.q }); return null;
      case 'nova': if (this.abas.length < MAX_ABAS) this.nova(''); return null;
      case 'aba': this.ativar(o.id); return null;
      case 'fechar_aba': this.fecharAba(o.id); return null;
      case 'caixa': {
        const l = this.lista;
        this.lista = null;
        if (l) { if (o.sim && l.a === a) await this.dentro(l.a, `escolher(${l.x},${l.y},${JSON.stringify(o.texto)})`).catch(() => undefined); } else a?.responder?.(o.sim, o.texto);
        this.contar();
        return null;
      }
      default: {
        if (!a || this.vazia(a) || a.erro) return null;
        await this.espelho.mexer(a, o, async () => {
          // Ele pode ter voltado a trabalhar, ou a lista ter aberto, enquanto este gesto esperava a vez.
          if (this.ehDele || this.lista) return true;
          if (o.q !== 'rato' || o.t !== 'desce') return false;
          this.deFora = Date.now();
          if (o.b !== 'left') return false;
          const em = this.espelho.ponto(a, o), opcoes = await this.dentro<string[] | null>(a, `opcoes(${em.x},${em.y})`).catch(() => null);
          if (!opcoes?.length) return false;
          this.lista = { a, ...em, opcoes };
          this.contar();
          return true;
        });
        return null;
      }
    }
  }

  private async ir(url: string, outra: boolean): Promise<null> {
    if (!/^https?:\/\//i.test(url) || barrado(url, '', this.portas)) throw new Nao('barrado');
    await this.abrir(false);
    const a = outra || !this.da ? this.nova('') : this.da;
    if (this.usando !== null) await this.segurar(a);
    await this.carregar(a, url);
    return null;
  }
  /** Volta quando a página aparece, ou depois de um tempo, com ela ainda carregando. */
  private async carregar(a: Aba, url: string): Promise<void> {
    a.erro = '';
    a.pedido = new URL(url).href;
    this.agir();
    const foi = a.w.loadURL(url).catch(() => undefined);
    await Promise.race([foi, pausa(CARREGAR)]);
    a.pedido = '';
  }

  // ---------------------------------------------------------------- a janela

  private async abrir(naFrente: boolean): Promise<void> {
    if (!this.j) this.criar();
    const j = this.j!;
    if (naFrente) { await this.pronta; if (j.isMinimized()) j.restore(); j.show(); j.focus(); if (!this.da) this.nova(''); } else if (!j.isVisible() || j.isMinimized()) j.showInactive();
  }

  private lugar(): Electron.Rectangle {
    try {
      const b = JSON.parse(readFileSync(this.f.arquivo, 'utf8')) as Electron.Rectangle;
      const m = screen.getDisplayMatching(b).workArea;
      if ([b.x, b.y, b.width, b.height].every(Number.isInteger) && b.width >= 520 && b.height >= 420 && b.x < m.x + m.width - 80 && b.x + b.width > m.x + 80 && b.y >= m.y - 10 && b.y < m.y + m.height - 60) return { x: b.x, y: b.y, width: Math.min(b.width, m.width), height: Math.min(b.height, m.height) };
    } catch { /* primeira vez */ }
    // No outro monitor, a pessoa vê ele trabalhando sem perder o que está fazendo.
    const g = this.f.grande(), aqui = g ? screen.getDisplayMatching(g.getBounds()) : screen.getPrimaryDisplay();
    const m = (screen.getAllDisplays().find((d) => d.id !== aqui.id) ?? aqui).workArea;
    const [width, height] = [Math.min(1240, m.width - 40), Math.min(860, m.height - 40)];
    return { x: Math.round(m.x + (m.width - width) / 2), y: Math.round(m.y + (m.height - height) / 2), width, height };
  }

  private criar(): void {
    const j = new BrowserWindow({
      ...this.lugar(), minWidth: 520, minHeight: 420, show: false, backgroundColor: '#07100b', title: 'Navegador do Menoli', icon: join(this.f.raiz, 'build', 'icon.png'), autoHideMenuBar: true,
      webPreferences: { preload: join(this.f.raiz, 'dist-app', 'ponteNavegador.cjs'), partition: JANELINHAS, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false, backgroundThrottling: false },
    });
    this.j = j;
    this.cheia = false;
    j.webContents.on('will-navigate', (e) => e.preventDefault());
    j.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.pronta = new Promise((ok) => j.webContents.once('did-finish-load', () => { ok(); this.contar(); }));
    j.on('page-title-updated', (e) => e.preventDefault());
    j.on('resize', () => this.arrumar());
    for (const e of ['resize', 'move'] as const) j.on(e as 'resize', () => { if (this.guardar) clearTimeout(this.guardar); this.guardar = setTimeout(() => this.anotarLugar(), 600); });
    j.on('closed', () => {
      if (this.j !== j) return;
      this.parar();
      this.j = null;
      const abas = this.abas;
      this.abas = [];
      for (const a of abas) this.largar(a);
      this.lista = null;
      this.contarAoServidor(NAVEGADOR_FECHADO);
      void this.espelho.acertar();
      this.f.aoMudar();
    });
    j.webContents.on('before-input-event', (e, i) => this.atalho(e, i));
    j.webContents.on('render-process-gone', (_e, d) => { this.f.anotar(`[navegador] A barra caiu: ${d.reason}.`); if (!j.isDestroyed()) j.destroy(); });
    j.loadURL(`${this.f.origem}/navegador.html`).catch(() => undefined);
    this.f.aoMudar();
  }
  private anotarLugar(): void {
    if (!this.j || this.j.isDestroyed() || this.j.isMinimized() || this.j.isMaximized() || this.j.isFullScreen()) return;
    try { writeFileSync(this.f.arquivo, JSON.stringify(this.j.getBounds())); } catch { /* sem lembrar o lugar */ }
  }

  private arrumar(): void {
    const j = this.j;
    if (!j || j.isDestroyed()) return;
    const { width, height } = j.getContentBounds();
    const topo = this.cheia ? 0 : ALTURA + (this.vez ? FAIXA : 0);
    for (const a of this.abas) {
      a.v.setBounds({ x: 0, y: topo, width, height: Math.max(0, height - topo) });
      a.v.setVisible(a.id === this.ativa && !this.vazia(a) && !a.erro);
    }
  }
  /** Sem página, quem aparece é a tela de início da própria barra. */
  private vazia(a: Aba): boolean { const u = a.w.getURL(); return (u === '' || u === 'about:blank') && !a.filha && !a.pedido; }

  private nova(url: string, pronta?: WebContentsView): Aba {
    const v = pronta ?? new WebContentsView({ webPreferences: this.preferencias() });
    const w = v.webContents;
    const a: Aba = { id: ++this.serie, v, w, filha: pronta !== undefined, pagina: 1, busca: { id: -1, url: '' }, pedido: '', erro: '', caixa: null, responder: null, aoParar: new Set() };
    this.abas.push(a);
    this.j!.contentView.addChildView(v);
    v.setBackgroundColor('#ffffff');
    this.vestir(a);
    this.ativar(a.id);
    if (url) void this.carregar(a, url);
    // Sem página nenhuma não existe quem responda, e o primeiro comando esperaria para sempre.
    else if (!pronta) w.loadURL('about:blank').catch(() => undefined);
    return a;
  }
  private preferencias(): Electron.WebPreferences {
    return { partition: SESSAO_DO_NAVEGADOR, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false, backgroundThrottling: false, navigateOnDragDrop: false, autoplayPolicy: 'document-user-activation-required' };
  }

  private vestir(a: Aba): void {
    const { w } = a;
    const mudou = () => this.contar();
    w.on('page-title-updated', mudou);
    w.on('did-start-loading', mudou);
    w.on('did-stop-loading', () => { this.arrumar(); mudou(); });
    w.on('did-navigate', (_e, url) => {
      a.pagina++; a.caixa = null; a.responder = null; a.erro = '';
      if (this.lista?.a === a) this.lista = null;
      if (url !== 'about:blank') a.pedido = '';
      const h = w.navigationHistory;
      // A página em branco do começo não é um lugar para onde voltar.
      if (!a.filha && h.getActiveIndex() > 0 && h.getEntryAtIndex(0)?.url === 'about:blank') h.removeEntryAtIndex(0);
      this.arrumar();
      mudou();
    });
    w.on('did-navigate-in-page', mudou);
    w.on('did-fail-load', (_e, codigo, motivo, url, principal) => {
      if (!principal || codigo === -3) return;
      let casa = url;
      try { casa = new URL(url).host; } catch { /* fica inteiro */ }
      a.erro ||= codigo === -105 || codigo === -137 ? `Não achei o site ${casa}. Confira o endereço.` : codigo === -106 ? 'O computador está sem internet.' : codigo <= -200 && codigo > -300 ? `A conexão com ${casa} não é segura, então eu não abri.` : `A página de ${casa} não abriu (${motivo || codigo}).`;
      this.arrumar();
      mudou();
    });
    const soSite = (e: { preventDefault(): void; url: string }) => { if (!/^(?:https?:|about:blank|blob:)/i.test(e.url)) e.preventDefault(); };
    w.on('will-navigate', soSite);
    w.on('will-redirect', soSite);
    w.on('will-attach-webview', (e) => e.preventDefault());
    w.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') { a.erro = 'Esta página parou de funcionar. Recarregue para tentar de novo.'; this.arrumar(); this.f.anotar(`[navegador] Uma página caiu: ${d.reason}.`); mudou(); } });
    w.on('destroyed', () => this.tirar(a));
    w.on('enter-html-full-screen', () => { this.cheia = true; this.arrumar(); });
    w.on('leave-html-full-screen', () => { this.cheia = false; this.arrumar(); });
    w.on('before-input-event', (e, i) => this.atalho(e, i));
    w.on('context-menu', (_e, p) => this.menu(a, p));
    w.setWindowOpenHandler(({ url }) => {
      const recentes = this.abriuEm = this.abriuEm.filter((t) => Date.now() - t < 4000);
      if (!/^(?:https?:|about:blank|$)/i.test(url) || this.abas.length >= MAX_ABAS || recentes.length >= 3) return { action: 'deny' };
      recentes.push(Date.now());
      return {
        action: 'allow', overrideBrowserWindowOptions: { webPreferences: this.preferencias() },
        createWindow: (o) => { const nova = this.nova('', new WebContentsView(o as Electron.WebContentsViewConstructorOptions)); if (this.usando !== null) void this.segurar(nova).catch(() => undefined); return nova.w; },
      };
    });
    this.caixas(a);
    w.debugger.on('message', (_e, metodo) => { if (metodo === 'Page.fileChooserOpened') this.recado('O site pediu um arquivo do computador. Quem escolhe é a pessoa: use pedir_ajuda.'); });
  }

  /**
   * "Tem certeza?" do próprio navegador para a página inteira. Com a IA trabalhando, quem lê e responde é ela, e nenhuma janela do sistema aparece.
   * Com a pessoa, é uma caixa normal.
   */
  private caixas(a: Aba): void {
    type Pedido = { dialogType: string; messageText: string; defaultPromptText?: string };
    const w = a.w as unknown as NodeJS.EventEmitter;
    w.removeAllListeners('-run-dialog');
    w.on('-run-dialog', (i: Pedido, pronto: (sim: boolean, texto: string) => void) => {
      const tipo = i.dialogType === 'confirm' ? 'pergunta' : i.dialogType === 'prompt' ? 'texto' : 'aviso';
      let respondeu = false;
      const fechar = new AbortController();
      const acabar = (sim: boolean, texto = '') => { if (respondeu) return; respondeu = true; a.caixa = null; a.responder = null; pronto(sim, texto); fechar.abort(); this.contar(); };
      a.caixa = { tipo, texto: i.messageText.slice(0, 1200) };
      a.responder = (sim, texto) => acabar(sim, sim ? texto ?? i.defaultPromptText ?? '' : '');
      if (this.ehDele || this.espelho.ligado) for (const f of [...a.aoParar]) f();
      this.contar();
      // Quem está vendo por outra tela também pode responder, e o que vier primeiro vale.
      if (this.ehDele || (tipo === 'texto' && this.espelho.ligado)) return;
      if (!this.j || this.j.isDestroyed() || tipo === 'texto') { acabar(false); return; }
      let casa = '';
      try { casa = new URL(a.w.getURL()).host; } catch { /* sem endereço */ }
      void dialog.showMessageBox(this.j, { type: 'none', title: casa, message: i.messageText.slice(0, 1200), detail: casa, buttons: tipo === 'pergunta' ? ['OK', 'Cancelar'] : ['OK'], defaultId: 0, cancelId: tipo === 'pergunta' ? 1 : 0, noLink: true, signal: fechar.signal }).then((r) => acabar(r.response === 0), () => acabar(false));
    });
  }

  private menu(a: Aba, p: Electron.ContextMenuParams): void {
    // Pela imagem, o menu do sistema abriria em outro lugar da tela.
    if (this.porCausaDela() || !this.j || Date.now() - this.deFora < 700) return;
    const link = /^https?:/.test(p.linkURL) ? p.linkURL : '';
    const itens: Electron.MenuItemConstructorOptions[] = [
      ...(link ? [{ label: 'Abrir link em outra aba', click: () => { this.nova(link); } }] : []),
      ...(p.isEditable ? [{ label: 'Recortar', role: 'cut' as const, enabled: p.editFlags.canCut }] : []),
      ...(p.selectionText || p.isEditable ? [{ label: 'Copiar', role: 'copy' as const, enabled: p.editFlags.canCopy }] : []),
      ...(p.isEditable ? [{ label: 'Colar', role: 'paste' as const, enabled: p.editFlags.canPaste }] : []),
      ...(link || p.isEditable || p.selectionText ? [] : [{ label: 'Voltar', enabled: a.w.navigationHistory.canGoBack(), click: () => this.passear(a, -1) }, { label: 'Recarregar', click: () => a.w.reload() }]),
    ];
    Menu.buildFromTemplate(itens).popup({ window: this.j });
  }

  private atalho(e: { preventDefault(): void }, i: Electron.Input): void {
    if (i.type !== 'keyDown') return;
    const ctrl = process.platform === 'darwin' ? i.meta : i.control, k = i.key.toLowerCase();
    const fazer = k === 'escape' && this.usando !== null && !this.vez ? () => this.parar()
      : ctrl && k === 't' ? () => { this.nova(''); this.noEndereco(); }
      : ctrl && k === 'w' ? () => this.fecharAba(this.ativa)
      : ctrl && k === 'l' ? () => this.noEndereco()
      : (ctrl && k === 'r') || k === 'f5' ? () => this.da?.w.reload()
      : ctrl && k === 'tab' ? () => { const n = this.abas.findIndex((a) => a.id === this.ativa); const v = this.abas[(n + (i.shift ? -1 : 1) + this.abas.length) % this.abas.length]; if (v) this.ativar(v.id); }
      : i.alt && k === 'arrowleft' ? () => this.passear(this.da, -1)
      : i.alt && k === 'arrowright' ? () => this.passear(this.da, 1) : null;
    if (!fazer) return;
    e.preventDefault();
    fazer();
  }
  private noEndereco(): void { if (this.j && !this.j.isDestroyed()) { this.j.webContents.focus(); this.j.webContents.send('navegador', { foco: true }); } }

  private ativar(id: number): void {
    if (!this.abas.some((a) => a.id === id)) return;
    this.ativa = id;
    this.lista = null;
    void this.espelho.acertar();
    this.arrumar();
    this.contar();
  }
  private fecharAba(id: number): void { const a = this.abas.find((x) => x.id === id); if (a) this.tirar(a); }
  private tirar(a: Aba): void {
    const n = this.abas.indexOf(a);
    if (n < 0) return;
    this.abas.splice(n, 1);
    if (this.j && !this.j.isDestroyed()) this.j.contentView.removeChildView(a.v);
    this.largar(a);
    const perto = this.abas[Math.min(n, this.abas.length - 1)];
    if (!perto) { this.fechar(); return; }
    if (this.ativa === a.id) this.ativar(perto.id); else this.contar();
  }
  private largar(a: Aba): void { a.responder?.(false); for (const f of [...a.aoParar]) f(); if (!a.w.isDestroyed()) a.w.close({ waitForBeforeUnload: false }); }

  fechar(): void { if (this.j && !this.j.isDestroyed()) { this.anotarLugar(); this.j.destroy(); } }

  private contar(): void {
    const j = this.j;
    if (!j || j.isDestroyed()) return;
    const a = this.da;
    const url = a && !a.w.isDestroyed() ? a.w.getURL() : '';
    const estado: EstadoDoNavegador = {
      abas: this.abas.filter((x) => !x.w.isDestroyed()).map((x) => ({ id: x.id, titulo: this.vazia(x) ? 'Nova aba' : x.w.getTitle() || 'Sem título', carregando: x.w.isLoadingMainFrame() })), ativa: this.ativa,
      endereco: url === 'about:blank' ? '' : url, voltar: a?.w.navigationHistory.canGoBack() === true, avancar: a?.w.navigationHistory.canGoForward() === true, usando: this.usando, vez: this.vez, assumido: this.assumido, erro: a?.erro ?? '', cor: this.cor,
    };
    j.webContents.send('navegador', { estado });
    const l = this.lista;
    this.contarAoServidor({ ...estado, aberto: true, caixa: l ? { tipo: 'lista', texto: '', opcoes: l.opcoes } : a?.caixa && !this.ehDele ? a.caixa : null });
  }
  private contarAoServidor(estado: NavegadorAoVivo): void {
    const dito = JSON.stringify(estado);
    if (dito === this.dito) return;
    this.dito = dito;
    this.f.aoServidor({ fazer: 'estado', estado });
  }

  /** O que a pessoa fez na barra. */
  private daPagina(m: unknown): void {
    const p = Object(m) as { fazer?: unknown; valor?: unknown };
    const a = this.da;
    switch (p.fazer) {
      case 'ir': { const url = typeof p.valor === 'string' ? paraOnde(p.valor) : null; if (url) { const em = a ?? this.nova(''); if (barrado(url, '', this.portas)) { em.erro = 'Esse endereço é do próprio Menoli, e nenhuma página abre ele.'; this.contar(); } else { void this.carregar(em, url); em.w.focus(); } } break; }
      case 'voltar': this.passear(a, -1); break;
      case 'avancar': this.passear(a, 1); break;
      case 'recarregar': if (a?.w.isLoadingMainFrame()) a.w.stop(); else a?.w.reload(); break;
      case 'nova': if (this.abas.length < MAX_ABAS) { this.nova(''); this.noEndereco(); } break;
      case 'ativar': this.ativar(Number(p.valor)); break;
      case 'fechar': this.fecharAba(Number(p.valor)); break;
      case 'parar': this.parar(); break;
      case 'feito': if (this.vez) this.f.aoServidor({ fazer: 'feito' }); break;
      case 'assumir': if (this.ehDele) this.f.aoServidor({ fazer: 'assumir' }); break;
    }
  }
}
