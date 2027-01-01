// Instala o pacote de verdade, serve ele mesmo como "versão 99.0.0" em um GitHub de mentira e atualiza com os cliques que a pessoa daria.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, createReadStream, existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import WebSocket from 'ws';

const WIN = process.platform === 'win32';
// No Windows, este teste instala por cima do Menoli da pessoa, abre com os dados dela e fecha à força todos os que estiverem abertos.
if (WIN && !process.env.CI) throw new Error('No Windows, este teste só roda na máquina do GitHub: aqui ele mexeria no seu Menoli.');
const pacote = readdirSync('instalador').find((n) => (WIN ? /^Menoli-Instalador-.*\.exe$/ : /^Menoli-.*\.AppImage$/).test(n));
if (!pacote) throw new Error('Não achei o instalador. Rode antes: npm run instalador');
const novo = resolve('instalador', pacote), nome = WIN ? 'Menoli-Windows.exe' : 'Menoli-Linux.AppImage';
const lugar = mkdtempSync(join(tmpdir(), 'menoli-atualiza-')), dados = join(lugar, 'dados');
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const ate = async (faz, oque, segundos = 60) => { for (let i = 0; i < segundos * 4; i++) { const v = await faz(); if (v) return v; await espera(250); } throw new Error(`Demorou demais: ${oque}.`); };
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

let programa;
if (WIN) {
  execFileSync(novo, ['/S'], { timeout: 180_000 });
  const raiz = join(process.env.LOCALAPPDATA, 'Programs');
  programa = await ate(() => readdirSync(raiz).map((p) => join(raiz, p, 'Menoli.exe')).find((c) => existsSync(c) && existsSync(join(c, '..', 'Uninstall Menoli.exe'))), 'o Menoli aparecer instalado');
} else { programa = join(lugar, 'Menoli.AppImage'); copyFileSync(novo, programa); chmodSync(programa, 0o755); }
const antes = statSync(programa);
console.log('instalado em', programa);

const conta = createHash('sha256');
for await (const p of createReadStream(novo)) conta.update(p);
const tamanho = statSync(novo).size, lancamento = { tag_name: 'v99.0.0', body: '- **Uma novidade.** Teste.', assets: [{ name: nome, size: tamanho, digest: `sha256:${conta.digest('hex')}` }] };
const github = createServer((q, r) => {
  if (q.url === '/ultima') return r.end(JSON.stringify(lancamento));
  if (q.url?.endsWith(`/releases/download/v99.0.0/${nome}`)) { r.setHeader('content-length', tamanho); return createReadStream(novo).pipe(r); }
  r.statusCode = 404; r.end();
});
await new Promise((ok) => github.listen(0, '127.0.0.1', ok));

execFileSync(process.execPath, ['-e', 'require("fs").mkdirSync(process.argv[1],{recursive:true})', dados]);
writeFileSync(join(dados, 'dados.json'), JSON.stringify({ config: { primeiraVez: false, cerebro: 'comandos', voz: { falar: 'desligado' } } }));
const sessao = () => { try { return JSON.parse(readFileSync(join(dados, 'sessao.json'), 'utf8')); } catch { return null; } };
const PORTA = 4795;
const app = spawn(programa, ['--mute-audio', `--remote-debugging-port=${PORTA}`], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, MENOLI_TESTE: '1', MENOLI_DADOS: dados, MENOLI_PORTA: '4794', MENOLI_GITHUB: `http://127.0.0.1:${github.address().port}` } });
const primeira = await ate(sessao, 'o aplicativo abrir', 90);

const alvo = await ate(async () => (await (await fetch(`http://127.0.0.1:${PORTA}/json`).catch(() => null))?.json())?.find((x) => x.type === 'page' && /^http:\/\/127/.test(x.url) && !/[?&]/.test(x.url.split('#')[0])), 'a janela');
const ws = new WebSocket(alvo.webSocketDebuggerUrl);
await new Promise((ok, falha) => { ws.on('open', ok); ws.on('error', falha); });
let n = 0;
const mandar = (method, params = {}) => new Promise((ok) => { const id = ++n; ws.on('message', function ler(m) { const r = JSON.parse(String(m)); if (r.id === id) { ws.off('message', ler); ok(r.result); } }); ws.send(JSON.stringify({ id, method, params })); });
const valor = async (expression) => (await mandar('Runtime.evaluate', { expression, returnByValue: true }))?.result?.value;
await ate(() => valor(`Boolean(document.querySelector('.comando textarea'))`), 'o campo aparecer');
await valor(`document.querySelector('.comando textarea').focus()`);
await mandar('Input.insertText', { text: 'tem versão nova?' });
for (const type of ['keyDown', 'keyUp']) await mandar('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined });
const clicar = async (texto) => { await ate(() => valor(`[...document.querySelectorAll('.versao-nova button')].some((b) => b.textContent.trim() === ${JSON.stringify(texto)})`), `o botão ${texto}`); console.log('faixa:', await valor(`document.querySelector('.versao-nova').innerText.replace(/\\n+/g, ' | ')`)); await valor(`[...document.querySelectorAll('.versao-nova button')].find((b) => b.textContent.trim() === ${JSON.stringify(texto)}).click()`); };
await clicar('Atualizar');
await clicar('Reabrir');
await ate(() => !vivo(primeira.pid) && app.exitCode !== null, 'o aplicativo fechar', 40).catch((e) => {
  // Já aconteceu uma vez no Linux, e sem esta lista não deu para saber quem ficou aberto.
  console.log('janela viva:', vivo(primeira.pid), '| programa saiu com:', app.exitCode, app.signalCode, '| sessão nova:', sessao()?.token !== primeira.token);
  if (!WIN) console.log(execFileSync('ps', ['-eo', 'pid,ppid,stat,etime,args'], { encoding: 'utf8' }).split('\n').filter((l) => /menoli/i.test(l)).map((l) => l.slice(0, 200)).join('\n'));
  throw e;
});
console.log('fechou com o código', app.exitCode);
ws.terminate();

let segunda;
if (WIN) {
  // Quem reabre é o instalador, sem as variáveis do teste: o Menoli abre com os dados normais desta conta.
  const pids = () => execFileSync('tasklist', ['/FI', 'IMAGENAME eq Menoli.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8' }).split('\n').map((l) => Number(l.split('","')[1])).filter(Boolean);
  const normal = join(process.env.USERPROFILE, '.menoli', 'sessao.json');
  segunda = await ate(() => { for (const c of [join(dados, 'sessao.json'), normal]) try { const s = JSON.parse(readFileSync(c, 'utf8')); if (s.token !== primeira.token && vivo(s.pid)) return s; } catch { /* ainda instalando */ } return null; }, 'o instalador trocar e reabrir', 150);
  console.log('processos:', pids().length);
} else segunda = await ate(() => { const s = sessao(); return s && s.token !== primeira.token && vivo(s.pid) ? s : null; }, 'o aplicativo reabrir', 90);
const saude = await (await fetch(`http://127.0.0.1:${segunda.porta}/api/saude`, { headers: { authorization: `Bearer ${segunda.token}` } })).json();
const depois = statSync(programa);
if (depois.ino === antes.ino && depois.mtimeMs === antes.mtimeMs && depois.ctimeMs === antes.ctimeMs) throw new Error('O arquivo do programa não mudou.');
console.log('reabriu na versão trocada:', saude);
// Um processo que fecha sozinho no meio faz o taskkill reclamar, e a essa altura o teste já passou.
try { if (WIN) execFileSync('taskkill', ['/F', '/T', '/IM', 'Menoli.exe'], { stdio: 'ignore' }); else process.kill(segunda.pid); } catch { /* já fechou */ }
process.exit(0);
