// Abre o aplicativo já empacotado, sem mostrar janela, e confere o servidor, a tela e o motor de voz.
import { createServer } from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { crc32 } from 'node:zlib';
import WebSocket from 'ws';

const saida = resolve('instalador');
const mac = readdirSync(saida).find((p) => /^mac/.test(p) && existsSync(join(saida, p, 'Menoli.app')));
const [programa, recursos] = process.platform === 'win32' ? [join(saida, 'win-unpacked', 'Menoli.exe'), join(saida, 'win-unpacked', 'resources')]
  : process.platform === 'darwin' ? [join(saida, mac, 'Menoli.app', 'Contents', 'MacOS', 'Menoli'), join(saida, mac, 'Menoli.app', 'Contents', 'Resources')]
    : [join(saida, 'linux-unpacked', 'menoli'), join(saida, 'linux-unpacked', 'resources')];

const motor = execFileSync(programa, ['-e', `const s=require(${JSON.stringify(join(recursos, 'app.asar', 'node_modules', 'sherpa-onnx-node'))});if(!s.OfflineTts||!s.Vad)process.exit(3);console.log('motor de voz carregado')`], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8' });
console.log(motor.trim());

/** Um zip sem compressão, que é o que uma extensão .mcpb é. */
function zip(arquivos) {
  const partes = [], indice = [];
  let onde = 0;
  for (const [nome, dados] of arquivos) {
    const n = Buffer.from(nome), d = Buffer.from(dados), ficha = Buffer.alloc(26);
    ficha.writeUInt16LE(20, 0); ficha.writeUInt32LE(crc32(d), 10); ficha.writeUInt32LE(d.length, 14); ficha.writeUInt32LE(d.length, 18); ficha.writeUInt16LE(n.length, 22);
    const resto = Buffer.alloc(14); resto.writeUInt32LE(onde, 10);
    indice.push(Buffer.from('504b01021400', 'hex'), ficha, resto, n);
    partes.push(Buffer.from('504b0304', 'hex'), ficha, n, d);
    onde += 30 + n.length + d.length;
  }
  const i = Buffer.concat(indice), fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(arquivos.length, 8); fim.writeUInt16LE(arquivos.length, 10); fim.writeUInt32LE(i.length, 12); fim.writeUInt32LE(onde, 16);
  return Buffer.concat([...partes, i, fim]);
}
/** Instala uma extensão de mentira do jeito que a tela faz. Ela roda no Node que vem dentro do aplicativo. */
async function testarExtensao(base, token, dados) {
  const manifesto = { name: 'de-mentira', version: '1.0.0', server: { type: 'node', entry_point: 'server/conectorDeMentira.mjs', mcp_config: { command: 'node', args: ['${__dirname}/server/conectorDeMentira.mjs', 'nova'] } } };
  const pedir = async (caminho, body) => { const r = await fetch(base + caminho, { method: 'POST', body, headers: { authorization: `Bearer ${token}`, origin: base } }); const j = await r.json(); if (!r.ok) throw new Error(`Extensão: ${j.erro}`); return j; };
  const { id } = await pedir('/api/extensao', zip([['manifest.json', JSON.stringify(manifesto)], ['server/conectorDeMentira.mjs', readFileSync('tests/conectorDeMentira.mjs')]]));
  await pedir('/api/extensao/instalar', JSON.stringify({ id, valores: {} }));
  for (let i = 0; i < 80; i++) {
    await new Promise((ok) => setTimeout(ok, 250));
    try { if (readFileSync(join(dados, 'conectores', 'acoes.json'), 'utf8').includes('"somar"')) return; } catch { /* ainda conectando */ }
  }
  throw new Error('A extensão instalou, mas não respondeu em 20 segundos.');
}

/** Um print copiado chega no terminal. Só nas máquinas de teste: em outro computador, trocaria o que a pessoa copiou. */
async function testarColar({ porta, token }) {
  if (!process.env.CI || process.platform === 'linux') return;
  const foto = resolve('build', 'icon.png');
  if (process.platform === 'win32') execFileSync('powershell.exe', ['-NoProfile', '-STA', '-Command', 'Add-Type -AssemblyName System.Windows.Forms,System.Drawing; [Windows.Forms.Clipboard]::SetImage([Drawing.Image]::FromFile($env:FOTO))'], { env: { ...process.env, FOTO: foto }, timeout: 30_000 });
  else execFileSync('osascript', ['-e', `set the clipboard to (read (POSIX file ${JSON.stringify(foto)}) as «class PNGf»)`], { timeout: 30_000 });
  const ws = new WebSocket(`ws://127.0.0.1:${porta}/terminal`, { origin: `http://127.0.0.1:${porta}` });
  const veio = (tipo) => new Promise((ok, falha) => {
    const prazo = setTimeout(() => falha(new Error(`O terminal não recebeu "${tipo}".`)), 20_000);
    ws.on('message', (m) => { const r = JSON.parse(String(m)); if (r.tipo === tipo) { clearTimeout(prazo); ok(r); } });
  });
  await new Promise((ok, falha) => { ws.on('open', ok); ws.on('error', falha); });
  ws.send(JSON.stringify({ tipo: 'entrar', token, pasta: resolve('.') }));
  await veio('pronto');
  ws.send(JSON.stringify({ tipo: 'ver_imagem', n: 1 }));
  const { porque } = await veio('imagem');
  ws.close();
  if (porque) throw new Error(`A imagem copiada não chegou no terminal: ${porque}`);
  console.log('a imagem copiada chegou no terminal');
}

/** A janela de verdade, pela porta de testes do Chromium. */
async function naJanela(porta) {
  let alvo;
  for (let i = 0; i < 60 && !alvo; i++) {
    alvo = (await (await fetch(`http://127.0.0.1:${porta}/json`)).json()).find((x) => x.type === 'page' && /^http:\/\/127/.test(x.url) && !/[?&]/.test(x.url.split('#')[0]));
    if (!alvo) await new Promise((ok) => setTimeout(ok, 250));
  }
  if (!alvo) throw new Error('A janela principal não abriu.');
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((ok, falha) => { ws.on('open', ok); ws.on('error', falha); });
  let n = 0;
  const mandar = (method, params = {}) => new Promise((ok, falha) => {
    // Sem placa de vídeo e com a máquina cheia, o primeiro desenho 3D prende a página por mais de 10 segundos.
    const id = ++n, prazo = setTimeout(() => falha(new Error(`${method} não respondeu`)), 40_000);
    ws.on('message', function ler(m) { const r = JSON.parse(String(m)); if (r.id !== id) return; clearTimeout(prazo); ws.off('message', ler); if (r.error) falha(new Error(r.error.message)); else ok(r.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  // Enquanto a página ainda carrega, não há onde rodar o código: conta como "ainda não".
  const valor = async (expression) => (await mandar('Runtime.evaluate', { expression, returnByValue: true }).catch((e) => { if (/context/i.test(e.message)) return null; throw e; }))?.result.value;
  const esperar = async (expression, oque, voltas = 60) => { for (let i = 0; i < voltas; i++) { const v = await valor(expression); if (v) return v; await new Promise((ok) => setTimeout(ok, 250)); } throw new Error(`Na tela, não aconteceu: ${oque}. Ela mostra: ${await valor('document.body.innerText.slice(0, 300)')}`); };
  const clicar = async (seletor, oque) => {
    const [x, y] = await esperar(`(() => { const r = document.querySelector(${JSON.stringify(seletor)})?.getBoundingClientRect(); return r?.width ? [r.x + r.width / 2, r.y + r.height / 2] : null })()`, oque);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await mandar('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
  };
  return { mandar, valor, esperar, clicar, fechar: () => ws.close() };
}

/** Clica e escreve. Um clique que passa direto pelo campo não aparece em nenhum outro teste. */
async function testarCliques({ mandar, esperar, clicar }) {
  // Uma máquina cheia leva bem mais que o normal para abrir a janela. O tempo fica escrito, para uma demora nova aparecer.
  const abriu = Date.now();
  await esperar(`Boolean(document.querySelector('.comando textarea'))`, 'o campo aparecer', 160);
  console.log(`campo na tela depois de ${Date.now() - abriu} ms`);
  await clicar('.comando textarea', 'o campo ter tamanho');
  await esperar(`document.activeElement === document.querySelector('.comando textarea')`, 'o clique levar o cursor para o campo');
  await mandar('Input.insertText', { text: '/plane' });
  await clicar('#lista-de-atalhos li', 'a barra abrir o menu');
  await esperar(`document.querySelector('.comando textarea').value === '/planejar '`, 'o clique no menu escolher o comando');
}

/** Uma loja e uma IA de mentira: o pedido vai inteiro, da frase até o formulário que chega na loja. */
function lojaEIa() {
  const chegou = [], recebido = [];
  const numero = (texto, qual) => Number(texto.split('\n').find((l) => qual.test(l))?.match(/^(\d+) /)?.[1] ?? 0);
  const passos = [
    () => ['abrir', { o_que: `localhost:${servidor.address().port}` }],
    (t) => ['escrever', { alvo: numero(t, /^\d+ campo/), texto: 'teclado é bom' }],
    (t) => ['escolher', { alvo: numero(t, /^\d+ lista/), opcao: 'Azul' }],
    (t) => ['clicar', { alvo: numero(t, /^\d+ botão/), o_que: 'buscar' }],
    (t) => ['pronto', { conseguiu: true, resumo: `Na loja está escrito: ${/Achei \d+ teclados/.exec(t)?.[0] ?? 'nada'}.` }],
  ];
  const servidor = createServer(async (q, r) => {
    let corpo = '';
    for await (const c of q) corpo += c;
    const u = new URL(q.url, 'http://loja');
    if (q.method === 'GET') {
      r.setHeader('content-type', 'text/html; charset=utf-8');
      if (u.pathname === '/achou') { chegou.push(Object.fromEntries(u.searchParams)); return r.end('<title>Achou</title><p>Achei 3 teclados'); }
      return r.end('<title>Loja</title><form action="/achou"><input name="q" placeholder="O que procura?"><select name="cor" aria-label="Cor"><option>Preto<option>Azul</select><button>Buscar</button></form>');
    }
    if (u.pathname !== '/api/chat') { r.statusCode = 404; return r.end('{}'); }
    const p = JSON.parse(corpo), doNavegador = p.tools?.some((t) => t.function.name === 'responder_caixa');
    const [name, args] = doNavegador && passos.length ? passos.shift()(String(p.messages.at(-1).content)) : [];
    if (doNavegador) recebido.push(String(p.messages.at(-1).content));
    r.setHeader('content-type', 'application/x-ndjson');
    r.end(`${JSON.stringify({ message: { role: 'assistant', content: name ? '' : 'Certo, entendi.', ...(name ? { tool_calls: [{ function: { name, arguments: args } }] } : {}) }, done: true })}\n`);
  });
  return new Promise((ok) => { servidor.listen(0, '127.0.0.1', () => ok({ porta: servidor.address().port, chegou, recebido, fechar: () => { servidor.closeAllConnections(); servidor.close(); } })); });
}

async function testarNavegador({ mandar, esperar, clicar }, loja) {
  await clicar('.comando textarea', 'o campo ter tamanho');
  await esperar(`(() => { const c = document.querySelector('.comando textarea'); c.select(); return document.activeElement === c; })()`, 'o campo ficar pronto para outro texto');
  await mandar('Input.insertText', { text: `no seu navegador, entra em localhost:${loja.porta} e busca um teclado azul` });
  for (const type of ['rawKeyDown', 'char', 'keyUp']) await mandar('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'char' ? { text: '\r' } : {}) });
  try { await esperar(`/Na loja está escrito: Achei 3 teclados/.test(document.body.innerText)`, 'o navegador do Menoli terminar o pedido', 240); } catch (e) { throw new Error(`${e.message}\nA loja recebeu ${JSON.stringify(loja.chegou)}. A IA recebeu:\n${loja.recebido.join('\n---\n').slice(0, 3000)}`); }
  if (JSON.stringify(loja.chegou) !== '[{"q":"teclado é bom","cor":"Azul"}]') throw new Error(`O formulário chegou errado: ${JSON.stringify(loja.chegou)}`);
}

const PORTA_DA_TELA = 4791;
const loja = await lojaEIa();
const dados = mkdtempSync(join(tmpdir(), 'menoli-pacote-'));
writeFileSync(join(dados, 'dados.json'), JSON.stringify({ config: { primeiraVez: false, cerebro: 'ollama', usarNavegador: true, provedores: { ollama: { url: `http://127.0.0.1:${loja.porta}/v1`, modelo: 'de-mentira' } }, voz: { falar: 'desligado', ouvir: 'desligado' } } }));
const app = spawn(programa, ['--mute-audio', `--remote-debugging-port=${PORTA_DA_TELA}`], { env: { ...process.env, MENOLI_TESTE: '1', MENOLI_DADOS: dados, MENOLI_PORTA: '4790' }, stdio: ['ignore', 'ignore', 'inherit'] });
let erro = 'O aplicativo não respondeu em 40 segundos.';
for (let i = 0; i < 160 && app.exitCode === null; i++) {
  await new Promise((ok) => setTimeout(ok, 250));
  try {
    const s = JSON.parse(readFileSync(join(dados, 'sessao.json'), 'utf8'));
    const base = `http://127.0.0.1:${s.porta}`;
    const saude = await fetch(`${base}/api/saude`, { headers: { authorization: `Bearer ${s.token}` } });
    const pagina = await fetch(base);
    if (!saude.ok || !/id="raiz"/.test(await pagina.text())) { erro = 'O servidor respondeu errado.'; break; }
    console.log('servidor e tela no ar', await saude.json());
    // O comando `menoli` é o próprio programa, lendo um arquivo de dentro do pacote.
    execFileSync(programa, [join(recursos, 'app.asar', 'dist-app', 'cli.cjs'), 'agentes'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', MENOLI_DADOS: dados }, encoding: 'utf8', timeout: 10_000 });
    console.log('comando menoli respondeu');
    erro = '';
    try {
      const janela = await naJanela(PORTA_DA_TELA);
      await testarCliques(janela); console.log('a tela responde ao mouse e ao teclado');
      const comecou = Date.now();
      await testarNavegador(janela, loja); console.log(`o navegador do Menoli fez um pedido inteiro em ${Date.now() - comecou} ms`);
      janela.fechar();
      await testarColar(s);
      await testarExtensao(base, s.token, dados); console.log('extensão .mcpb instalada e aberta');
    } catch (e) { erro = e.message; }
    break;
  } catch { /* ainda abrindo */ }
}
// Mais um tempo, para uma queda logo depois de abrir também aparecer.
if (!erro) { await new Promise((ok) => setTimeout(ok, 3000)); if (app.exitCode !== null) erro = `O aplicativo fechou sozinho, código ${app.exitCode}.`; }
const fim = new Promise((ok) => app.once('exit', ok));
if (app.exitCode === null) { app.kill(); await Promise.race([fim, new Promise((ok) => setTimeout(ok, 6000))]); }
loja.fechar();
try { rmSync(dados, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* o sistema limpa depois */ }
if (erro) { console.error(erro); process.exit(1); }
process.exit(0);
