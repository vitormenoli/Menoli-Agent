import { app, BrowserWindow, clipboard, ClipboardItem, dialog, globalShortcut, ipcMain, Menu, nativeImage, Notification, powerMonitor, powerSaveBlocker, session, shell, systemPreferences, Tray, utilityProcess, type UtilityProcess } from 'electron';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import { TECLAS, type ConfigTeclas, type EstadoDasTeclas } from '../nucleo/teclas';
import { AvisosDoSistema } from './avisos';
import { LETRA_DO_APP } from '../nucleo/ajustes';
import { Barra } from './barra';
import { InicioLinux } from './inicio';
import { Gravador } from './gravador';
import { imprimir } from './impressora';
import { JANELINHAS } from './janelinhas';
import { FaixaDaLegenda } from './legenda';
import { CameraDaMao } from './mao';
import { Mini } from './mini';
import { MinhaJanela } from './minhaJanela';
import { Navegador } from './navegador';
import { PaginasEscondidas } from './paginaEscondida';
import { JanelaDaNuvem } from './nuvem';
import { Registro } from './registro';
import { comoAtualiza, ehAtualizacao, instalador, type EsteAplicativo } from './atualizar';
import { FotoDaWebcam } from './webcam';
import { Maozinha } from './maozinha';

const raiz = app.getAppPath();
const MAC = process.platform === 'darwin';
const LINUX = process.platform === 'linux';
const teste = process.env.MENOLI_TESTE === '1';
const SAIDA_MS = 6000;

let servidor: UtilityProcess | null = null;
let janela: BrowserWindow | null = null;
let mini: Mini | null = null;
let barra: Barra | null = null;
/** Os atalhos do computador inteiro que a pessoa escolheu, e quais estão valendo. */
let teclas: ConfigTeclas = TECLAS;
let valendo: EstadoDasTeclas = { falar: false, barra: false };
let legenda: FaixaDaLegenda | null = null;
let mao: CameraDaMao | null = null;
let webcam: FotoDaWebcam | null = null;
let maozinha: Maozinha | null = null;
let gravador: Gravador | null = null;
let navegador: Navegador | null = null;
let escondidas: PaginasEscondidas | null = null;
let nuvem: JanelaDaNuvem | null = null;
let bandeja: Tray | null = null;
let origem = '';
let saindo = false;
let avisouBandeja = false;
/** O que a página contou sobre o microfone. */
let escuta = { ouvindo: false, pode: false, mutado: false };
let vendoTela = false;
const este: EsteAplicativo = { plataforma: process.platform, empacotado: app.isPackaged, programa: process.execPath, appImage: process.env.APPIMAGE };
/** O que fazer depois de fechar tudo: instalar a versão nova e abrir de novo. */
let depois: (() => Promise<void>) | null = null;
const avisos = new AvisosDoSistema({ grande: () => janela, respostaAVista: () => barra?.aVista === true || mini?.aVista === true, mostrar: () => mostrar() });
const minha = new MinhaJanela({ janela: () => janela, mostrar: () => mostrar(), guardada: () => mini !== null && mini.modo !== 'grande', miniOutroMonitor: () => mini?.outroMonitor() ?? false });
/** O som do PC só é entregue uma vez por clique em Começar, na reunião ou na legenda. Fora disso, é negado. */
let somDoPcAte = 0;
const registro = new Registro(join(resolve(process.env.MENOLI_DADOS || join(homedir(), '.menoli')), 'registro'));

// Rodando do código, o Electron cria no menu Iniciar um atalho com o nome dele. Com o mesmo id, o Windows chamaria o aplicativo instalado de "Electron".
app.setAppUserModelId(app.isPackaged ? 'com.vitormenoli.assistente' : 'com.vitormenoli.assistente.dev');
if (process.env.MENOLI_DADOS) app.setPath('userData', join(process.env.MENOLI_DADOS, 'janela'));

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', mostrar);
  // No Mac, clicar no ícone do Dock traz a janela de volta.
  app.on('activate', mostrar);
  // Fechar a janela só esconde: quem encerra é o "Sair" da bandeja.
  app.on('window-all-closed', () => undefined);
  app.on('child-process-gone', (_e, d) => { if (!saindo && d.reason !== 'clean-exit') registro.anotar(`[janela] O processo ${d.type} caiu: ${d.reason}.`); });
  app.on('before-quit', (e) => {
    if (saindo) return;
    e.preventDefault();
    void encerrar();
  });
  // O Electron mandaria o primeiro certificado digital do sistema para o site que pedisse, e o e-CPF leva o nome e o CPF da pessoa.
  app.on('select-client-certificate', (e, _c, _url, _lista, responder) => { e.preventDefault(); responder(); });
  // Nenhuma página ganha poder de abrir janelas, trocar de endereço ou embutir outra página.
  app.on('web-contents-created', (_e, c) => {
    // As páginas do navegador do Menoli têm as regras delas, em navegador.ts. Nenhuma tem ponte com o aplicativo.
    if (navegador?.ehPagina(c) || escondidas?.ehPagina(c.session)) return;
    if (nuvem?.ehPagina(c)) return nuvem.guardar(c);
    c.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    c.on('will-navigate', (e, url) => { if (!daCasa(url)) e.preventDefault(); });
    c.on('will-redirect', (e, url) => { if (!daCasa(url)) e.preventDefault(); });
    c.on('will-attach-webview', (e) => e.preventDefault());
  });
  void app.whenReady().then(iniciar).catch((e: unknown) => falhar(e instanceof Error ? e.message : 'Erro desconhecido.'));
}

function daCasa(url: string): boolean {
  try { return origem !== '' && new URL(url).origin === origem; } catch { return false; }
}

/** A página precisa saber para "volta ao normal" ser sobre a janela. */
const contarModo = (): void => { janela?.webContents.send('mini-modo', mini !== null && mini.modo !== 'grande'); };
const daPrincipal = (e: Electron.IpcMainEvent): boolean => janela !== null && e.sender === janela.webContents && e.senderFrame !== null && daCasa(e.senderFrame.url);

const pequena = (c: Electron.WebContents | null): boolean => mini?.ehDela(c) === true || barra?.ehDela(c) === true || legenda?.ehDela(c) === true || mao?.ehDela(c) === true || webcam?.ehDela(c) === true || maozinha?.ehDela(c) === true;
/** As duas janelinhas que podem pedir a câmera. As duas só existem por pedido da pessoa. */
const daCamera = (c: Electron.WebContents | null): boolean => mao?.ehDaCamera(c) === true || webcam?.ehDela(c) === true;
const podeOuvirOPc = (c: Electron.WebContents | null): boolean => Date.now() < somDoPcAte && janela !== null && c === janela.webContents && daCasa(c.getURL());

/** Vale para um pedido só, por 10 segundos. A imagem é a da própria janela e a página a descarta. */
function liberarSomDoPc(): void {
  const s = session.defaultSession;
  somDoPcAte = Date.now() + 10_000;
  const trancar = () => { clearTimeout(prazo); s.setDisplayMediaRequestHandler(null); };
  const prazo = setTimeout(trancar, 10_000);
  s.setDisplayMediaRequestHandler((pedido, responder) => {
    const f = pedido.frame;
    const pode = f !== null && janela !== null && f === janela.webContents.mainFrame && podeOuvirOPc(janela.webContents);
    trancar();
    somDoPcAte = 0;
    responder(pode ? { video: f, audio: 'loopback' } : null);
  });
}

/** Microfone, câmera e som do PC: só para a janela que precisa de cada um. */
function guardar(s: Electron.Session): void {
  s.setPermissionRequestHandler((c, permissao, responder, d) => {
    const tipos = (d as { mediaTypes?: string[] }).mediaTypes ?? [];
    // A janelinha do canto e a faixa da legenda não usam o microfone.
    const pode = permissao === 'media' && !pequena(c) && daCasa(c.getURL()) && tipos.length > 0 && tipos.every((t) => t === 'audio');
    if (permissao === 'display-capture') return responder(podeOuvirOPc(c));
    // A câmera é só da página que lê a mão e da que tira a foto pedida.
    if (permissao === 'media' && daCamera(c)) return responder(daCasa(c.getURL()) && tipos.length > 0 && tipos.every((t) => t === 'video'));
    // O Mac pergunta uma vez, na janela dele, se o app pode usar o microfone.
    if (pode && MAC) void systemPreferences.askForMediaAccess('microphone').then(responder, () => responder(false));
    else responder(pode);
  });
  s.setPermissionCheckHandler((c, permissao, de, d) => (permissao === 'display-capture' ? podeOuvirOPc(c) : permissao === 'media' && daCamera(c) ? daCasa(de) && d.mediaType === 'video' : !pequena(c) && permissao === 'media' && daCasa(de) && d.mediaType !== 'video'));
}

async function iniciar(): Promise<void> {
  const url = await ligarServidor();
  origem = new URL(url).origin;
  for (const s of [session.defaultSession, session.fromPartition(JANELINHAS)]) guardar(s);
  // Sem este menu, o Mac não tem Copiar, Colar nem Sair pelo teclado.
  Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  criarBandeja();
  ipcMain.on('escuta', (e, m: { ouvindo?: unknown; pode?: unknown; mutado?: unknown } | null) => {
    if (!e.senderFrame || !daCasa(e.senderFrame.url)) return;
    escuta = { ouvindo: m?.ouvindo === true, pode: m?.pode === true, mutado: m?.mutado === true };
    mostrarEscuta();
  });
  ipcMain.on('vendo-tela', (e, v: unknown) => { if (e.senderFrame && daCasa(e.senderFrame.url)) { vendoTela = v === true; mostrarEscuta(); } });
  ipcMain.on('iniciar-sozinho', (e, ligar: unknown) => { if (e.senderFrame && daCasa(e.senderFrame.url) && typeof ligar === 'boolean') definirInicio(ligar); });
  // Fora do pacote, o que abriria seria o Electron puro.
  ipcMain.handle('como-inicia', (e) => (e.senderFrame && daCasa(e.senderFrame.url) && app.isPackaged ? abreSozinho() : null));
  // O teleprompter pedido por voz não tem o clique que o navegador exige para abrir em tela cheia.
  ipcMain.on('letra', (e, quanto: unknown) => { if (daPrincipal(e) && typeof quanto === 'number' && quanto >= LETRA_DO_APP.min && quanto <= LETRA_DO_APP.max) janela!.webContents.setZoomFactor(quanto); });
  ipcMain.on('tela-cheia', (e, sim: unknown) => {
    if (e.senderFrame && daCasa(e.senderFrame.url) && typeof sim === 'boolean') minha.roteiro(sim);
  });
  ipcMain.handle('som-do-pc', (e) => { if (process.platform !== 'win32' || !janela || e.sender !== janela.webContents || !e.senderFrame || !daCasa(e.senderFrame.url)) return false; liberarSomDoPc(); return true; });
  ipcMain.on('sair', (e) => { if (e.senderFrame && daCasa(e.senderFrame.url)) app.quit(); });
  ipcMain.on('erro-na-tela', (e, texto: unknown) => { if (e.senderFrame && daCasa(e.senderFrame.url) && typeof texto === 'string') registro.anotar(`[janela] ${texto.slice(0, 300)}`); });
  ipcMain.on('abrir-registro', (e) => { if (e.senderFrame && daCasa(e.senderFrame.url)) abrirRegistro(); });
  mini = new Mini({
    raiz, origem, arquivo: join(app.getPath('userData'), 'mini.json'), grande: () => janela, minha, mostrar: trazer, saindo: () => saindo, aoMudar: () => { montarMenu(); contarModo(); }, anotar: (l) => registro.anotar(l),
  });
  barra = new Barra({ raiz, origem, grande: () => janela, mostrar, porCima, anotar: (l) => registro.anotar(l) });
  ipcMain.on('barra-contar', (e, m: unknown) => { if (daPrincipal(e)) barra?.contar(m); });
  ipcMain.on('barra-da-pagina', (e, m: unknown) => { if (barra?.ehDela(e.sender) && e.senderFrame !== null && daCasa(e.senderFrame.url)) barra.daPagina(m); });
  legenda = new FaixaDaLegenda({ raiz, origem, anotar: (l) => registro.anotar(l), aoMudar: montarMenu });
  mao = new CameraDaMao({ raiz, origem, anotar: (l) => registro.anotar(l), aoServidor: (m) => servidor?.postMessage({ tipo: 'mao', m }), aoMudar: montarMenu, grande: () => janela });
  webcam = new FotoDaWebcam({ raiz, origem, arquivo: join(app.getPath('userData'), 'camera.json'), anotar: (l) => registro.anotar(l), aoServidor: (m) => servidor?.postMessage({ tipo: 'webcam', m }), aoMudar: () => { montarMenu(); mostrarEscuta(); } });
  servidor?.postMessage({ tipo: 'webcam', m: { sempre: 'pronto' } });
  maozinha = new Maozinha({ raiz, origem, anotar: (l) => registro.anotar(l), aoServidor: (m) => servidor?.postMessage({ tipo: 'maozinha', m }), aoMudar: (sim) => { mini?.trabalhar(sim); webcam?.liberarATela('mao', sim); montarMenu(); } });
  gravador = new Gravador({ raiz, origem, anotar: (l) => registro.anotar(l), aoServidor: (m) => servidor?.postMessage({ tipo: 'gravador', m }), aoMudar: mostrarEscuta });
  escondidas = new PaginasEscondidas({ origem, versao: app.getVersion(), responder: (n, r) => servidor?.postMessage({ tipo: 'pagina', m: { n, r } }) });
  navegador = new Navegador({ raiz, origem, arquivo: join(app.getPath('userData'), 'navegador.json'), grande: () => janela, porCima, anotar: (l) => registro.anotar(l), aoServidor: (m) => servidor?.postMessage({ tipo: 'navegador', m }), aoMudar: montarMenu });
  nuvem = new JanelaDaNuvem({ raiz, origem, anotar: (l) => registro.anotar(l), aoMudar: montarMenu });
  ipcMain.on('nuvem-contar', (e, v: unknown) => { if (daPrincipal(e)) nuvem?.contar(v); });
  ipcMain.on('nuvem-abrir', (e) => { if (daPrincipal(e)) nuvem?.abrir(); });
  ipcMain.handle('nuvem-testar', (e, v: unknown, casa: unknown) => (janela && e.sender === janela.webContents && e.senderFrame && daCasa(e.senderFrame.url) ? nuvem!.testar(v, casa === true) : 'endereco'));
  ipcMain.on('mini-parar-gravacao', (e) => { if (mini?.ehDela(e.sender)) gravador?.pedirParaParar(); });
  ipcMain.on('maozinha-parar', (e) => { if (maozinha?.ehDela(e.sender)) maozinha.parar(); });
  ipcMain.on('mao-pagina', (e, m: unknown) => { if (mao?.ehDaCamera(e.sender)) mao.daPagina(m); else if (webcam?.ehDela(e.sender)) webcam.daPagina(e.sender, m); });
  ipcMain.on('mao-quadro', (e, m: unknown) => { if (mao?.ehDaCamera(e.sender)) mao.quadro(m); });
  ipcMain.on('legenda-contar', (e, m: unknown) => { if (daPrincipal(e)) legenda?.contar(m); });
  ipcMain.on('mini-pedir', (e, p: unknown) => { if (daPrincipal(e)) mini?.pedir(p); });
  ipcMain.on('mini-contar', (e, m: unknown) => { if (!daPrincipal(e) || !mini) return; mini.contar(m); maozinha?.vestir(mini.corpo); webcam?.liberarATela('jogo', mini.jogo); });
  criarJanela(url);
  notarSeSaiu();
}

/** Enquanto ele trabalha, o PC não entra em suspensão sozinho. A tela pode apagar, e fechar a tampa continua valendo. */
let sono = -1;
function segurarOSono(sim: boolean): void {
  if (sim === sono >= 0) return;
  if (sim) sono = powerSaveBlocker.start('prevent-app-suspension');
  else { powerSaveBlocker.stop(sono); sono = -1; }
}

function ligarServidor(): Promise<string> {
  return new Promise((ok, falha) => {
    let pronto = false;
    const p = utilityProcess.fork(join(raiz, 'dist-servidor', 'index.js'), [], { serviceName: 'Menoli', stdio: ['ignore', teste ? 'inherit' : 'ignore', 'pipe'], cwd: app.getPath('home'), env: { ...process.env, MENOLI_ATUALIZA: comoAtualiza(este) ?? '' } });
    servidor = p;
    p.stderr?.setEncoding('utf8');
    p.stderr?.on('data', (t: string) => { registro.receber(t); if (teste) process.stderr.write(t); });
    p.on('message', (m: { tipo?: string; url?: string; texto?: string; n?: number; sim?: boolean; m?: unknown }) => {
      if (m.tipo === 'pronto' && m.url) { pronto = true; ok(m.url); }
      else if (m.tipo === 'erro') falha(new Error(m.texto));
      else if (m.tipo === 'mao') mao?.receber(m.m);
      else if (m.tipo === 'webcam') webcam?.receber(m.m);
      else if (m.tipo === 'maozinha') maozinha?.receber(m.m);
      else if (m.tipo === 'gravador') gravador?.receber(m.m);
      else if (m.tipo === 'navegador') navegador?.receber(m.m);
      else if (m.tipo === 'pagina') escondidas?.receber(m.m);
      else if (m.tipo === 'minha-janela') void minha.mexer(m.m).catch(() => 'falhou').then((r) => p.postMessage({ tipo: 'mexi-na-janela', n: m.n, m: r }));
      else if (m.tipo === 'teclas') valerTeclas(m.m as ConfigTeclas);
      else if (m.tipo === 'teclas-livres') p.postMessage({ tipo: 'teclas-livres', n: m.n, sim: livres(String(m.m)) });
      else if (m.tipo === 'barra') barra?.abrir();
      else if (m.tipo === 'acordado') segurarOSono(m.sim === true);
      else if (m.tipo === 'notificar') avisos.receber(m.m);
      else if (m.tipo === 'instalar') {
        const arquivo = String(m.m), pasta = join(resolve(process.env.MENOLI_DADOS || join(homedir(), '.menoli')), 'atualizacao');
        if (!comoAtualiza(este) || !ehAtualizacao(arquivo, pasta, process.platform)) return;
        depois = instalador(arquivo, este, { abrir: (c) => shell.openPath(c), reabrir: (programa) => app.relaunch({ execPath: programa, args: [] }) });
        void encerrar();
      }
      else if (m.tipo === 'pdf') void imprimir(String(m.m)).then((pdf) => p.postMessage({ tipo: 'pdf-pronto', n: m.n, m: pdf }));
      else if (m.tipo === 'copiar-imagem') {
        const contar = (sim: boolean) => p.postMessage({ tipo: 'imagem-copiada', n: m.n, sim });
        void readFile(String(m.m)).then((b) => clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(b)], { type: 'image/png' }) })])).then(() => contar(true), () => contar(false));
      }
      else if (m.tipo === 'ler-imagem') {
        void clipboard.read().then(async (itens) => {
          const item = itens.find((x) => x.types.includes('image/png'));
          return item ? new Uint8Array(await (await item.getType('image/png')).arrayBuffer()) : null;
        }).catch(() => null).then((png) => p.postMessage({ tipo: 'imagem-lida', n: m.n, m: png }));
      }
      else if (m.tipo === 'foto') {
        mini?.esconderDaFoto(m.sim === true);
        barra?.esconderDaFoto(m.sim === true);
        maozinha?.esconderDaFoto(m.sim === true);
        webcam?.esconderDaFoto(m.sim === true);
        // O Windows leva um instante para tirar a janelinha da imagem.
        if (m.sim) setTimeout(() => p.postMessage({ tipo: 'foto-pronta', n: m.n }), 50);
      }
    });
    p.on('exit', (codigo) => {
      servidor = null;
      segurarOSono(false);
      mao?.fechar();
      webcam?.fechar();
      maozinha?.fechar();
      navegador?.fechar();
      escondidas?.fechar();
      void gravador?.fechar();
      if (codigo !== 0 && !saindo) registro.anotar(`[queda] O servidor saiu com o código ${codigo}.`);
      if (!pronto) falha(new Error('O assistente não conseguiu iniciar.'));
      else if (!saindo) falhar(`O assistente parou de repente (código ${codigo}). Abra de novo.`);
    });
  });
}

function criarJanela(url: string): void {
  const j = new BrowserWindow({
    width: 1280, height: 800, minWidth: 380, minHeight: 560, show: false, backgroundColor: '#050807', title: 'Menoli',
    icon: join(raiz, 'build', 'icon.png'),
    webPreferences: {
      preload: join(raiz, 'dist-app', 'ponte.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false,
      // Escondida, a página continua ouvindo o nome e avisando os lembretes.
      backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', spellcheck: false,
    },
  });
  janela = j;
  j.once('ready-to-show', () => { if (!teste && !abriuEscondido()) j.show(); });
  j.on('close', (e) => {
    if (saindo) return;
    e.preventDefault();
    minha.foraDaCheia(() => j.hide());
    if (avisouBandeja) return;
    avisouBandeja = true;
    new Notification({ title: 'Continuo por aqui', body: MAC ? 'Estou na barra de menus, no alto da tela. Para me fechar de vez, clique no ícone e em Sair.' : LINUX ? 'Estou na bandeja, se o seu sistema tiver uma. Para voltar, abra o Menoli de novo. Para me fechar de vez, use Sair na bandeja ou em Configurações.' : 'Estou na bandeja, perto do relógio. Para me fechar de vez, clique com o botão direito no ícone e em Sair.' }).show();
  });
  j.webContents.on('before-input-event', (e, i) => { if (i.key === 'F11' && i.type === 'keyDown' && !i.isAutoRepeat) { e.preventDefault(); minha.alternar(); } });
  const avisar = () => j.webContents.send('janela', j.isVisible() && !j.isMinimized());
  for (const e of ['show', 'hide', 'minimize', 'restore'] as const) j.on(e as 'show', avisar);
  j.on('focus', () => { j.flashFrame(false); avisos.limpar(); });
  j.webContents.on('did-finish-load', () => { avisar(); contarModo(); });
  // Página nova ou caída: a legenda que estava na tela era da antiga.
  j.webContents.on('did-navigate', () => legenda?.contar(null));
  // Se a página cair, o microfone fechou junto.
  j.webContents.on('render-process-gone', (_e, d) => { registro.anotar(`[janela] A página caiu: ${d.reason}.`); escuta = { ...escuta, ouvindo: false }; mostrarEscuta(); legenda?.contar(null); if (!saindo) j.webContents.reload(); });
  j.webContents.on('unresponsive', () => registro.anotar('[janela] A página parou de responder.'));
  j.webContents.on('responsive', () => registro.anotar('[janela] A página voltou a responder.'));
  // Uma página que não abre deixaria a janela vazia: tenta de novo, cada vez com mais calma.
  let tentativas = 0;
  j.webContents.on('did-finish-load', () => { tentativas = 0; });
  j.webContents.on('did-fail-load', (_e, codigo, _texto, _url, principal) => {
    if (!principal || saindo || codigo === -3) return;
    registro.anotar(`[janela] A página não abriu (código ${codigo}).`);
    if (tentativas < 6) setTimeout(() => { if (!saindo) j.loadURL(url).catch(() => undefined); }, 500 * 2 ** tentativas++);
  });
  j.loadURL(url).catch(() => undefined);
}

function mostrar(): void {
  trazer();
  mini?.abriramGrande();
}

const LONGE_S = 10 * 60;
/** Depois de 10 minutos sem mouse nem teclado, ou com a tela bloqueada, o desenho parado gasta menos. Na volta ele nota em dois segundos. */
function notarSeSaiu(): void {
  let longe = false;
  const olhar = (): void => {
    const agora = powerMonitor.getSystemIdleState(LONGE_S) !== 'active';
    if (agora !== longe) { longe = agora; if (!longe) servidor?.postMessage({ tipo: 'voltou' }); if (janela && !janela.isDestroyed()) janela.webContents.send('longe', longe); }
    setTimeout(olhar, longe ? 2000 : 30_000).unref?.();
  };
  setTimeout(olhar, 15_000);
}

function trazer(): void {
  if (!janela) return;
  if (janela.isMinimized()) janela.restore();
  janela.show();
  janela.focus();
}

/** À frente dos outros programas, mas sem tomar o teclado. Pequena ou sumida, quem decide é a janelinha. */
function porCima(): void {
  if (!janela || (mini && mini.modo !== 'grande')) return;
  if (janela.isMinimized()) janela.restore();
  janela.setAlwaysOnTop(true);
  janela.showInactive();
  janela.setAlwaysOnTop(false);
}

function registrar(t: string, f: () => void): boolean { try { return t !== '' && globalShortcut.register(t, f); } catch { return false; } }

/** Só os dois daqui: o Esc da mãozinha também é um atalho, e continua valendo. */
function valerTeclas(novas: ConfigTeclas): void {
  for (const k of ['falar', 'barra'] as const) if (valendo[k]) globalShortcut.unregister(teclas[k]);
  teclas = novas;
  valendo = { falar: registrar(teclas.falar, falarAgora), barra: registrar(teclas.barra, () => barra?.alternar()) };
  for (const k of ['falar', 'barra'] as const) if (teclas[k] && !valendo[k]) registro.anotar(`[atalho] ${teclas[k]} já é usado por outro programa.`);
  servidor?.postMessage({ tipo: 'teclas-valendo', m: valendo });
  montarMenu();
}

function livres(t: string): boolean {
  if ((['falar', 'barra'] as const).some((k) => valendo[k] && teclas[k] === t)) return true;
  if (globalShortcut.isRegistered(t) || !registrar(t, () => undefined)) return false;
  globalShortcut.unregister(t);
  return true;
}

/** Mutado, o atalho não abre o microfone: a janela aparece e diz por quê. */
function falarAgora(): void { if (escuta.mutado) mostrar(); janela?.webContents.send('falar-agora'); }

function criarBandeja(): void {
  // Alguns ambientes do Linux não têm bandeja: o assistente funciona sem ela.
  try { bandeja = new Tray(icone('bandeja.png')); } catch { registro.anotar('[bandeja] Este sistema não tem bandeja.'); return; }
  // No Mac, o clique já abre o menu.
  if (!MAC) bandeja.on('click', mostrar);
  mostrarEscuta();
}

function icone(nome: string): Electron.NativeImage {
  const i = nativeImage.createFromPath(join(raiz, 'build', nome));
  return MAC ? i.resize({ width: 18, height: 18 }) : i;
}

/** O ícone muda enquanto o microfone está aberto, mesmo com a janela escondida. */
function mostrarEscuta(): void {
  bandeja?.setImage(icone(escuta.ouvindo ? 'bandeja-ouvindo.png' : 'bandeja.png'));
  bandeja?.setToolTip(`${escuta.ouvindo ? 'Menoli: ouvindo o microfone' : escuta.mutado ? 'Menoli: microfone mutado' : 'Menoli: microfone desligado'}${vendoTela ? ', vendo a tela' : ''}${webcam?.ligada ? ', com a câmera ligada' : ''}${gravador?.ligado ? ', gravando a tela' : ''}`);
  montarMenu();
}

function abrirRegistro(): void {
  registro.anotar('[registro] Pasta aberta.');
  void shell.openPath(registro.pasta);
}

const args = ['--escondido'];
/** Um AppImage roda de uma pasta temporária: o endereço que vale é o do arquivo. */
const inicioLinux = new InicioLinux(process.env.APPIMAGE || process.execPath);
const abreSozinho = (): boolean => (LINUX ? inicioLinux.ligado : app.getLoginItemSettings(MAC ? {} : { args }).openAtLogin);
const abriuEscondido = (): boolean => process.argv.includes('--escondido') || (MAC && app.getLoginItemSettings().wasOpenedAtLogin);

function definirInicio(ligar: boolean): void {
  if (!app.isPackaged) return;
  if (LINUX) inicioLinux.definir(ligar); else app.setLoginItemSettings({ openAtLogin: ligar, ...(MAC ? {} : { args }) });
  montarMenu();
  janela?.webContents.send('inicio-mudou');
}

function montarMenu(): void {
  bandeja?.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir', click: mostrar },
    { label: 'Modo mini, no canto da tela', type: 'checkbox', checked: mini?.modo === 'mini', click: () => mini?.pedir(mini.modo === 'mini' ? 'grande' : 'mini') },
    ...(mini && mini.modo !== 'grande' ? [{ label: mini.modo === 'sumida' ? 'Aparecer na tela' : 'Sumir da tela', click: () => mini?.pedir(mini.modo === 'sumida' ? 'aparecer' : 'sumir') }] : []),
    { label: 'Falar agora', ...(valendo.falar ? { accelerator: teclas.falar } : {}), click: falarAgora },
    { label: 'Barra rápida', ...(valendo.barra ? { accelerator: teclas.barra } : {}), click: () => barra?.abrir() },
    { label: escuta.ouvindo ? 'Mutar o microfone' : escuta.mutado ? 'Ligar o microfone' : 'Voltar a ouvir', click: () => { if (!escuta.ouvindo && !escuta.pode) mostrar(); janela?.webContents.send('alternar-escuta'); } },
    // Com a janela fechada na bandeja, a legenda continua por cima dos outros programas.
    ...(legenda?.ligada ? [{ label: legenda.daLive ? 'Tirar a pergunta da tela' : 'Desligar a legenda', click: () => { janela?.webContents.send('parar-legenda'); } }] : []),
    ...(mao?.ligada ? [{ label: 'Desligar a câmera', click: () => mao?.sair('Câmera desligada.') }] : []),
    ...(maozinha?.ligada ? [{ label: 'Parar de usar a tela', click: () => maozinha?.parar() }] : []),
    ...(navegador?.trabalhando ? [{ label: 'Parar de usar o navegador', click: () => navegador?.parar() }] : []),
    ...(webcam?.ligada ? [{ label: 'Desligar a câmera', click: () => webcam?.desligar() }] : []),
    ...(gravador?.ligado ? [{ label: 'Parar de gravar a tela', click: () => gravador?.pedirParaParar() }] : []),
    ...(vendoTela ? [{ label: 'Parar de ver a tela', click: () => { janela?.webContents.send('parar-de-ver'); } }] : []),
    ...(nuvem?.endereco ? [{ label: 'Abrir o Menoli da nuvem', click: () => nuvem?.abrir() }] : []),
    { type: 'separator' },
    {
      label: MAC ? 'Abrir quando o Mac ligar' : LINUX ? 'Abrir quando o computador ligar' : 'Abrir com o Windows', type: 'checkbox', enabled: app.isPackaged, checked: app.isPackaged && abreSozinho(),
      click: (item) => definirInicio(item.checked),
    },
    { label: 'Abrir pasta do registro de erros', click: abrirRegistro },
    { type: 'separator' },
    { label: 'Sair', click: () => app.quit() },
  ]));
}

/** Dá tempo de o servidor gravar os dados antes de fechar. */
async function encerrar(): Promise<void> {
  saindo = true;
  globalShortcut.unregisterAll();
  await gravador?.fechar();
  const p = servidor;
  if (p) await new Promise<void>((ok) => {
    const prazo = setTimeout(() => { p.kill(); ok(); }, 4000);
    p.once('exit', () => { clearTimeout(prazo); ok(); });
    p.postMessage({ tipo: 'sair' });
  });
  nuvem?.fechar();
  legenda?.fechar();
  barra?.destruir();
  mao?.fechar();
  webcam?.fechar();
  maozinha?.fechar();
  navegador?.fechar();
  bandeja?.destroy();
  await depois?.().catch((e: unknown) => registro.anotar(`[aplicativo] A atualização não entrou: ${e instanceof Error ? e.message : 'erro desconhecido'}`));
  garantirASaida();
  app.exit(0);
}

/** No Linux, às vezes o Electron trava depois do `exit`, e quem espera este fechar para abrir o novo fica esperando para sempre. Tudo já foi gravado. */
function garantirASaida(): void {
  if (LINUX) new Worker(`setTimeout(() => process.kill(process.pid, 'SIGKILL'), ${SAIDA_MS})`, { eval: true }).unref();
}

function falhar(texto: string): void {
  if (saindo) return;
  registro.anotar(`[aplicativo] ${texto}`);
  if (!teste) dialog.showErrorBox('Menoli', texto);
  else console.error(texto);
  void encerrar();
}
