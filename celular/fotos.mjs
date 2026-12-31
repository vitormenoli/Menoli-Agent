// Põe as fotos de um teste, pequenas, no registro da execução. Uso: node celular/fotos.mjs <pasta>
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const pasta = process.argv[2];
const sai = mkdtempSync(join(tmpdir(), 'fotos-'));
const jeitos = [
  (de, para) => execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '50', '--resampleWidth', '360', de, '--out', para], { stdio: 'ignore' }),
  (de, para) => execFileSync('convert', [de, '-resize', '360x', '-quality', '50', para], { stdio: 'ignore' }),
  (de, para) => execFileSync('ffmpeg', ['-loglevel', 'error', '-i', de, '-vf', 'scale=360:-2', '-q:v', '8', para], { stdio: 'ignore' }),
  (de, para) => execFileSync('python3', ['-c', 'import sys; from PIL import Image; i = Image.open(sys.argv[1]).convert("RGB"); i.thumbnail((360, 900)); i.save(sys.argv[2], quality=50)', de, para], { stdio: 'ignore' }),
];
for (const nome of existsSync(pasta) ? readdirSync(pasta).filter((n) => n.endsWith('.png')).sort() : []) {
  const para = join(sai, `${nome}.jpg`);
  if (!jeitos.some((f) => { try { f(join(pasta, nome), para); return existsSync(para); } catch { return false; } })) { console.log(`Sem como diminuir ${nome}.`); continue; }
  for (const parte of readFileSync(para).toString('base64').match(/.{1,3000}/g)) console.log(`FOTO ${nome} ${parte}`);
}
