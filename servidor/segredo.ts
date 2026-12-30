import { opendir } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';

const CHAVE = /^\.env|\.env$|^\.(?:npmrc|netrc|pgpass|pypirc|git-credentials)$|^id_(?:rsa|dsa|ed25519|ecdsa)|\.(?:pem|key|ppk|p12|pfx|jks|keystore|kdbx?|ovpn)$/i;
/** Vídeo, som, legenda e código falam de senha sem guardar uma: "Como criar uma senha forte.mp4", "reset-password.tsx". */
const SO_FALA = new Set('.mp4 .mkv .mov .webm .avi .mp3 .wav .m4a .ogg .flac .srt .vtt .js .jsx .ts .tsx .mjs .cjs .css .scss .html .vue .svelte .py .java .kt .c .cpp .h .cs .go .rs .rb .php .sql .dart .swift .map'.split(' '));
const FORTE = /(?<!de|re)senha|passw(?:or)?d|credencia|credential/;
/** "Token" também é palavra comum, então só vale inteira e em arquivo de texto ou configuração. */
const FRACA = /(?:^|[^a-z])(?:tokens?|secrets?|api[ _-]?keys?|private[ _-]?keys?|access[ _-]?keys?|chaves?[ _-](?:da[ _-])?api)(?![a-z])/;
const TEXTO = new Set(['', ...'.txt .json .yml .yaml .toml .ini .cfg .conf .properties .bak .old .csv .xml .log'.split(' ')]);

/** Diz se o nome é de arquivo que costuma guardar senha ou chave. */
export function guardaSegredo(caminho: string): boolean {
  const nome = basename(caminho);
  if (CHAVE.test(nome)) return true;
  const ext = extname(nome).toLowerCase();
  if (SO_FALA.has(ext)) return false;
  const limpo = nome.normalize('NFD').replace(/\p{M}/gu, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return FORTE.test(limpo) || (TEXTO.has(ext) && FRACA.test(limpo));
}

/** O nome do primeiro arquivo com cara de segredo dentro da pasta. `null` se não tem, `undefined` se é grande demais para conferir. */
export async function segredoDentro(pasta: string, limite = 5000, prazoMs = 2000): Promise<string | null | undefined> {
  const fila = [pasta];
  const fim = Date.now() + prazoMs;
  let vistos = 0;
  for (let p = fila.pop(); p !== undefined; p = fila.pop()) {
    try {
      for await (const e of await opendir(p)) {
        if (++vistos > limite || Date.now() > fim) return undefined;
        if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git') fila.push(join(p, e.name)); } else if (guardaSegredo(e.name)) return e.name;
      }
    } catch { return undefined; }
  }
  return null;
}
