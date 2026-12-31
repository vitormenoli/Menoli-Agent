// Abre o aplicativo já empacotado, sem mostrar janela, e confere o servidor, a tela e o motor de voz.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { crc32 } from 'node:zlib';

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

const dados = mkdtempSync(join(tmpdir(), 'menoli-pacote-'));
const app = spawn(programa, ['--mute-audio'], { env: { ...process.env, MENOLI_TESTE: '1', MENOLI_DADOS: dados, MENOLI_PORTA: '4790' }, stdio: ['ignore', 'ignore', 'inherit'] });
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
    try { await testarExtensao(base, s.token, dados); console.log('extensão .mcpb instalada e aberta'); } catch (e) { erro = e.message; }
    break;
  } catch { /* ainda abrindo */ }
}
// Mais um tempo, para uma queda logo depois de abrir também aparecer.
if (!erro) { await new Promise((ok) => setTimeout(ok, 3000)); if (app.exitCode !== null) erro = `O aplicativo fechou sozinho, código ${app.exitCode}.`; }
const fim = new Promise((ok) => app.once('exit', ok));
if (app.exitCode === null) { app.kill(); await Promise.race([fim, new Promise((ok) => setTimeout(ok, 6000))]); }
try { rmSync(dados, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* o sistema limpa depois */ }
if (erro) { console.error(erro); process.exit(1); }
process.exit(0);
