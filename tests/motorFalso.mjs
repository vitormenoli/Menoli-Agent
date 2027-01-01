// O programa que cria imagens e vídeos, de mentira: mesma linha de comando, mesma barra de progresso e um PNG de verdade no fim. O AVI foi gravado pelo programa de verdade: 9 quadros de 64 por 32, com um segundo de som.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync, gunzipSync } from 'node:zlib';

const args = process.argv.slice(2), de = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const PASSO_MS = Number(process.env.MOTOR_PASSO_MS ?? 5);
function png(l, a, cor) {
  const linhas = Buffer.alloc((l * 3 + 1) * a);
  for (let y = 0; y < a; y++) for (let x = 0; x < l; x++) { const c = cor(x / l, y / a), i = y * (l * 3 + 1) + 1 + x * 3; for (let k = 0; k < 3; k++) linhas[i + k] = c[k]; }
  const bloco = (nome, dados) => { const b = Buffer.concat([Buffer.from(nome), dados]), r = Buffer.alloc(8 + b.length); r.writeUInt32BE(dados.length); b.copy(r, 4); r.writeUInt32BE(crc32(b), 4 + b.length); return r; };
  const cab = Buffer.alloc(13); cab.writeUInt32BE(l); cab.writeUInt32BE(a, 4); cab[8] = 8; cab[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloco('IHDR', cab), bloco('IDAT', deflateSync(linhas)), bloco('IEND', Buffer.alloc(0))]);
}
// Música e efeito: o outro programa, que recebe tudo em um arquivo e entrega um WAV.
if (args.includes('--config-file')) {
  const p = JSON.parse(readFileSync(de('--config-file'), 'utf8')), opcao = (n) => p['request-option'].find((x) => x.startsWith(`${n}=`))?.slice(n.length + 1);
  if (process.env.MOTOR_ANOTA) writeFileSync(process.env.MOTOR_ANOTA, JSON.stringify({ args, pasta: process.cwd(), pedido: p }));
  process.stdout.write('runtime.load.phase=open\n');
  if (process.env.MOTOR_FALHA) { process.stderr.write(`[E] ${process.env.MOTOR_FALHA}\n`); process.exit(1); }
  await espera(PASSO_MS * 2);
  process.stdout.write('ace_step.planner.total_ms=12\nstable_audio.rf_dit.step_ms=3\n');
  await espera(PASSO_MS * Number(process.env.MOTOR_PASSOS ?? 8));
  const taxa = 8000, n = taxa * Number(opcao('duration_sec')), wav = Buffer.alloc(44 + n * 2), nota = [262, 330, 392, 523];
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(taxa, 24); wav.writeUInt32LE(taxa * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  if (!process.env.MOTOR_MUDO) for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * nota[Math.floor(i / taxa * 2) % 4] * i) / taxa) * (1 - (i / taxa * 2) % 1)), 44 + i * 2);
  writeFileSync(p.out, wav);
  process.exit(0);
}
if (process.env.MOTOR_ANOTA) writeFileSync(process.env.MOTOR_ANOTA, JSON.stringify({ args, pasta: process.cwd(), texto: args.includes('--prompt-file') ? readFileSync(de('--prompt-file'), 'utf8') : '' }));
const l = Math.round(Number(de('-W') || 1024) / 4), a = Math.round(Number(de('-H') || 1024) / 4);
const semente = Number(de('-s') || 7), quantas = Number(de('-b') || 1), passos = args.includes('--steps') ? Number(de('--steps')) : 4;
const arte = (n, nitidez) => png(l, a, (x, y) => { const d = Math.hypot(x - 0.5, y - 0.52) * 2, s = semente % 360 + n * 70, r = Math.sin(x * 9 + s) * Math.cos(y * 7 + s), v = Math.random() * (1 - nitidez) * 255; return [d < 0.55 ? 240 : 40 + 60 * y, d < 0.55 ? 170 - 90 * d : 60 + 40 * r, d < 0.55 ? 90 : 120 + 80 * (1 - y)].map((c) => Math.max(0, Math.min(255, c * nitidez + v))); });
process.stdout.write('loading diffusion model\n\r  |====>     | 120/398 - 1.20GB/s\x1b[K');
if (process.env.MOTOR_FALHA) { process.stderr.write(`[E] ${process.env.MOTOR_FALHA}\n`); process.exit(1); }
for (let n = 0; n < quantas; n++) for (let i = 1; i <= passos; i++) {
  await espera(PASSO_MS);
  if (args.includes('--preview-path')) writeFileSync(de('--preview-path'), arte(n, i / passos));
  process.stdout.write(`\r  |====>     | ${i}/${passos} - 3.22s/it - ETA 00:35\x1b[K`);
}
if (de('-M') === 'vid_gen') { writeFileSync(de('-o'), process.env.MOTOR_AVI ? readFileSync(process.env.MOTOR_AVI) : gunzipSync(readFileSync(join(import.meta.dirname, 'motorFalso.avi.gz')))); process.exit(0); }
for (let n = 0; n < quantas; n++) writeFileSync(de('-o').replace('%d', String(n)), arte(n, 1));
process.exit(0);
