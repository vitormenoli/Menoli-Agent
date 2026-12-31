// Abre o aplicativo já empacotado, sem mostrar janela, e confere o servidor, a tela e o motor de voz.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const saida = resolve('instalador');
const mac = readdirSync(saida).find((p) => /^mac/.test(p) && existsSync(join(saida, p, 'Menoli.app')));
const [programa, recursos] = process.platform === 'win32' ? [join(saida, 'win-unpacked', 'Menoli.exe'), join(saida, 'win-unpacked', 'resources')]
  : process.platform === 'darwin' ? [join(saida, mac, 'Menoli.app', 'Contents', 'MacOS', 'Menoli'), join(saida, mac, 'Menoli.app', 'Contents', 'Resources')]
    : [join(saida, 'linux-unpacked', 'menoli'), join(saida, 'linux-unpacked', 'resources')];

const motor = execFileSync(programa, ['-e', `const s=require(${JSON.stringify(join(recursos, 'app.asar', 'node_modules', 'sherpa-onnx-node'))});if(!s.OfflineTts||!s.Vad)process.exit(3);console.log('motor de voz carregado')`], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8' });
console.log(motor.trim());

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
