import { existsSync, readFileSync } from 'node:fs';
import { spawnSync, fork } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrirNavegador } from './abrir.mjs';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const dados = resolve(process.env.MENOLI_DADOS || join(homedir(), '.menoli'));

/** Se já estiver rodando, só abre a janela de novo. */
async function jaRodando() {
  try {
    const s = JSON.parse(readFileSync(join(dados, 'sessao.json'), 'utf8'));
    const r = await fetch(`http://127.0.0.1:${s.porta}/api/saude`, { headers: { authorization: `Bearer ${s.token}` }, signal: AbortSignal.timeout(1500) });
    return r.ok && (await r.json()).app === 'menoli-assistente' ? s.url : null;
  } catch {
    return null;
  }
}

const url = await jaRodando();
if (url) {
  console.log(`\n  Já está rodando. Abrindo: ${url}\n`);
  abrirNavegador(url);
} else {
  if (!existsSync(join(raiz, 'dist', 'index.html')) || !existsSync(join(raiz, 'dist-servidor', 'index.js'))) {
    console.log('Primeira vez: montando o aplicativo...');
    const r = spawnSync(process.execPath, [join(raiz, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], { cwd: raiz, stdio: 'inherit' });
    const s = r.status === 0 ? spawnSync(process.execPath, [join(raiz, 'scripts', 'build-server.mjs')], { cwd: raiz, stdio: 'inherit' }) : r;
    if (s.status !== 0) process.exit(1);
  }
  const filho = fork(join(raiz, 'dist-servidor', 'index.js'), { cwd: raiz });
  filho.on('message', (m) => { if (m?.tipo === 'pronto') abrirNavegador(m.url); });
  filho.on('exit', (codigo) => process.exit(codigo ?? 0));
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { if (filho.connected) filho.disconnect(); });
}
