import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, Notification, session, shell, Tray, utilityProcess, type UtilityProcess } from 'electron';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { Registro } from './registro';

const ATALHO = 'Control+Alt+M';
const raiz = app.getAppPath();
const teste = process.env.MENOLI_TESTE === '1';

let servidor: UtilityProcess | null = null;
let janela: BrowserWindow | null = null;
let bandeja: Tray | null = null;
let origem = '';
let saindo = false;
let avisouBandeja = false;
/** O que a página contou sobre o microfone. */
let escuta = { ouvindo: false, pode: false };
const registro = new Registro(join(resolve(process.env.MENOLI_DADOS || join(homedir(), '.menoli')), 'registro'));

app.setAppUserModelId('com.vitormenoli.assistente');
if (process.env.MENOLI_DADOS) app.setPath('userData', join(process.env.MENOLI_DADOS, 'janela'));

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', mostrar);
  // Fechar a janela só esconde: quem encerra é o "Sair" da bandeja.
  app.on('window-all-closed', () => undefined);
  app.on('before-quit', (e) => {
    if (saindo) return;
    e.preventDefault();
    void encerrar();
  });
  // Nenhuma página ganha poder de abrir janelas, trocar de endereço ou embutir outra página.
  app.on('web-contents-created', (_e, c) => {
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

async function iniciar(): Promise<void> {
  const url = await ligarServidor();
  origem = new URL(url).origin;
  const s = session.defaultSession;
  s.setPermissionRequestHandler((c, permissao, responder, d) => {
    const tipos = (d as { mediaTypes?: string[] }).mediaTypes ?? [];
    responder(permissao === 'media' && daCasa(c.getURL()) && tipos.length > 0 && tipos.every((t) => t === 'audio'));
  });
  s.setPermissionCheckHandler((_c, permissao, de, d) => permissao === 'media' && daCasa(de) && d.mediaType !== 'video');
  Menu.setApplicationMenu(null);
  criarBandeja();
  ipcMain.on('escuta', (e, m: { ouvindo?: unknown; pode?: unknown } | null) => {
    if (!e.senderFrame || !daCasa(e.senderFrame.url)) return;
    escuta = { ouvindo: m?.ouvindo === true, pode: m?.pode === true };
    mostrarEscuta();
  });
  ipcMain.on('abrir-registro', (e) => { if (e.senderFrame && daCasa(e.senderFrame.url)) abrirRegistro(); });
  criarJanela(url);
  if (!globalShortcut.register(ATALHO, falarAgora)) console.warn(`O atalho ${ATALHO} já é usado por outro programa.`);
}

function ligarServidor(): Promise<string> {
  return new Promise((ok, falha) => {
    let pronto = false;
    const p = utilityProcess.fork(join(raiz, 'dist-servidor', 'index.js'), [], { serviceName: 'Menoli', stdio: ['ignore', teste ? 'inherit' : 'ignore', 'pipe'], cwd: app.getPath('home') });
    servidor = p;
    p.stderr?.setEncoding('utf8');
    p.stderr?.on('data', (t: string) => { registro.receber(t); if (teste) process.stderr.write(t); });
    p.on('message', (m: { tipo?: string; url?: string; texto?: string }) => {
      if (m.tipo === 'pronto' && m.url) { pronto = true; ok(m.url); }
      else if (m.tipo === 'erro') falha(new Error(m.texto));
    });
    p.on('exit', (codigo) => {
      servidor = null;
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
  j.once('ready-to-show', () => { if (!teste && !process.argv.includes('--escondido')) j.show(); });
  j.on('close', (e) => {
    if (saindo) return;
    e.preventDefault();
    j.hide();
    if (avisouBandeja) return;
    avisouBandeja = true;
    new Notification({ title: 'Continuo por aqui', body: 'Estou na bandeja, perto do relógio. Para me fechar de vez, clique com o botão direito no ícone e em Sair.' }).show();
  });
  const avisar = () => j.webContents.send('janela', j.isVisible() && !j.isMinimized());
  for (const e of ['show', 'hide', 'minimize', 'restore'] as const) j.on(e as 'show', avisar);
  j.webContents.on('did-finish-load', avisar);
  // Se a página cair, o microfone fechou junto.
  j.webContents.on('render-process-gone', (_e, d) => { registro.anotar(`[janela] A página caiu: ${d.reason}.`); escuta = { ouvindo: false, pode: escuta.pode }; mostrarEscuta(); if (!saindo) j.webContents.reload(); });
  void j.loadURL(url);
}

function mostrar(): void {
  if (!janela) return;
  if (janela.isMinimized()) janela.restore();
  janela.show();
  janela.focus();
}

function falarAgora(): void { janela?.webContents.send('falar-agora'); }

function criarBandeja(): void {
  bandeja = new Tray(nativeImage.createFromPath(join(raiz, 'build', 'bandeja.png')));
  bandeja.on('click', mostrar);
  mostrarEscuta();
}

/** O ícone muda enquanto o microfone está aberto, mesmo com a janela escondida. */
function mostrarEscuta(): void {
  bandeja?.setImage(nativeImage.createFromPath(join(raiz, 'build', escuta.ouvindo ? 'bandeja-ouvindo.png' : 'bandeja.png')));
  bandeja?.setToolTip(escuta.ouvindo ? 'Menoli: ouvindo o microfone' : 'Menoli: microfone desligado');
  montarMenu();
}

function abrirRegistro(): void {
  registro.anotar('[registro] Pasta aberta.');
  void shell.openPath(registro.pasta);
}

function montarMenu(): void {
  const args = ['--escondido'];
  bandeja?.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir', click: mostrar },
    { label: 'Falar agora', accelerator: ATALHO, click: falarAgora },
    { label: escuta.ouvindo ? 'Parar de ouvir' : 'Voltar a ouvir', click: () => { if (!escuta.ouvindo && !escuta.pode) mostrar(); janela?.webContents.send('alternar-escuta'); } },
    { type: 'separator' },
    {
      label: 'Abrir com o Windows', type: 'checkbox', enabled: app.isPackaged, checked: app.isPackaged && app.getLoginItemSettings({ args }).openAtLogin,
      click: (item) => { app.setLoginItemSettings({ openAtLogin: item.checked, args }); montarMenu(); },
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
  const p = servidor;
  if (p) await new Promise<void>((ok) => {
    const prazo = setTimeout(() => { p.kill(); ok(); }, 4000);
    p.once('exit', () => { clearTimeout(prazo); ok(); });
    p.postMessage({ tipo: 'sair' });
  });
  bandeja?.destroy();
  app.exit(0);
}

function falhar(texto: string): void {
  if (saindo) return;
  registro.anotar(`[aplicativo] ${texto}`);
  if (!teste) dialog.showErrorBox('Menoli', texto);
  else console.error(texto);
  void encerrar();
}
