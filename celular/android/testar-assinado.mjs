// O pacote que vai para as pessoas é outro: sem as portas de teste e com a assinatura do dono. Aqui ele instala, abre,
// aceita uma atualização com a mesma chave e recusa uma com outra.
// Uso: node celular/android/testar-assinado.mjs <pasta das fotos>. Precisa de um Android ligado no adb.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { assinar, criarChave } from '../../scripts/assinar-apk.mjs';
import { ate, contagem, dormir, igual, verdade } from '../apoio.mjs';

const APP = 'com.vitormenoli.menoli';
const fotos = resolve(process.argv[2] ?? 'fotos-android');
mkdirSync(fotos, { recursive: true });
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 64e6, timeout: 180_000, stdio: ['ignore', 'pipe', 'pipe'] });
const sh = (c) => adb('shell', c).trim();
const foto = (nome) => writeFileSync(join(fotos, `${nome}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 }));
/** O que está escrito na tela, pelo caminho que os leitores de tela usam. */
const naTela = () => { sh('uiautomator dump /sdcard/tela.xml'); return sh('cat /sdcard/tela.xml'); };
const abrir = async () => {
  sh(`am start -W -n ${APP}/.MainActivity`);
  return ate('a página aparecer', async () => { const t = naTela(); if (!t.includes(`package="${APP}"`) || !/Menoli/.test(t)) throw new Error(t.slice(0, 600)); return t; }, 90_000);
};

const pasta = mkdtempSync(join(tmpdir(), 'assinado-'));
const cru = readFileSync(resolve('celular/android/app/build/outputs/apk/release/app-release-unsigned.apk'));
const chave = criarChave(), outra = criarChave();
const pacote = (nome, pem) => { const onde = join(pasta, nome); writeFileSync(onde, assinar(cru, pem)); return onde; };
const certo = pacote('certo.apk', chave), falso = pacote('falso.apk', outra);

const { teste, sair } = contagem(async (n) => foto(`falha-assinado-${n}`));

await teste('a assinatura confere com o programa do Android', async () => {
  const pronto = join(process.env.ANDROID_HOME, 'build-tools'), versao = readdirSync(pronto).filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1);
  const disse = execFileSync(join(pronto, versao, 'apksigner'), ['verify', '--verbose', '--print-certs', certo], { encoding: 'utf8' });
  console.log(disse.split('\n').slice(0, 9).map((l) => `      ${l}`).join('\n'));
  verdade(/v2 scheme[^\n]*: true/.test(disse) && /CN=Menoli/.test(disse), disse);
});
await teste('instala do zero e abre', async () => {
  try { adb('uninstall', APP); } catch { /* não estava lá */ }
  adb('logcat', '-b', 'crash', '-c');
  adb('install', certo);
  await abrir();
  foto('assinado');
});
await teste('não deixa ninguém entrar pelas portas de teste', async () => {
  let entrou = ''; try { entrou = sh(`run-as ${APP} id`); } catch (e) { entrou = `${e.stdout}${e.stderr}`; }
  verdade(/not debuggable/.test(entrou), entrou);
  // O WebView abre essa porta sozinho em um Android de desenvolvedor, como o do emulador, mesmo com o aplicativo pedindo para não abrir.
  if (sh('getprop ro.debuggable') === '1') return console.log('      A porta do WebView só dá para conferir em um celular comum: neste Android ela abre para todos.');
  igual(sh('cat /proc/net/unix').split('\n').filter((l) => l.includes(`webview_devtools_remote_${sh(`pidof ${APP}`)}`)), []);
});
await teste('recusa uma versão assinada por outra pessoa', async () => {
  let disse = 'instalou'; try { adb('install', '-r', falso); } catch (e) { disse = `${e.stdout}${e.stderr}`; }
  verdade(/UPDATE_INCOMPATIBLE/.test(disse), disse);
});
await teste('atualiza por cima com a mesma chave e abre de novo', async () => {
  adb('install', '-r', certo);
  await dormir(1000);
  await abrir();
});
await teste('nenhuma queda do aplicativo', async () => { const q = adb('logcat', '-d', '-b', 'crash'); verdade(!q.includes(APP), q.slice(0, 1500)); });
sair();
