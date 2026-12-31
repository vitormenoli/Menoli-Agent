import { normalizar } from './texto';

const CHAVE = /^\.env|\.env$|^\.(?:npmrc|netrc|pgpass|pypirc|git-credentials)$|^id_(?:rsa|dsa|ed25519|ecdsa)|\.(?:pem|key|ppk|p12|pfx|jks|keystore|kdbx?|ovpn)$/i;
/** Vídeo, som, legenda e código falam de senha sem guardar uma: "Como criar uma senha forte.mp4", "reset-password.tsx". */
const SO_FALA = new Set('.mp4 .mkv .mov .webm .avi .mp3 .wav .m4a .ogg .flac .srt .vtt .js .jsx .ts .tsx .mjs .cjs .css .scss .html .vue .svelte .py .java .kt .c .cpp .h .cs .go .rs .rb .php .sql .dart .swift .map'.split(' '));
const FORTE = /(?<!de|re)senha|passw(?:or)?d|credencia|credential/;
/** "Token" também é palavra comum, então só vale inteira e em arquivo de texto ou configuração. */
const FRACA = /(?:^|[^a-z])(?:tokens?|secrets?|api[ _-]?keys?|private[ _-]?keys?|access[ _-]?keys?|chaves?[ _-](?:da[ _-])?api)(?![a-z])/;
const TEXTO = new Set(['', ...'.txt .json .yml .yaml .toml .ini .cfg .conf .properties .bak .old .csv .xml .log'.split(' ')]);

/** Diz se o nome é de arquivo que costuma guardar senha ou chave. */
export function guardaSegredo(caminho: string): boolean {
  const nome = caminho.split(/[\\/]/).filter(Boolean).at(-1) ?? '';
  if (CHAVE.test(nome)) return true;
  const ext = /(?<=.)\.[^.]*$/.exec(nome)?.[0].toLowerCase() ?? '';
  if (SO_FALA.has(ext)) return false;
  const limpo = nome.normalize('NFD').replace(/\p{M}/gu, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return FORTE.test(limpo) || (TEXTO.has(ext) && FRACA.test(limpo));
}

/** Senhas, bancos e navegação privada. Vale para o título da janela e para o nome do programa. */
const NUNCA = /1password|bitwarden|keepass|lastpass|dashlane|nordpass|proton ?pass|enpass|roboform|gerenciador de senhas|password manager|\bbanco\b(?! de dados)|\bbank(?:ing)?\b|nubank|\bitau\b|bradesco|santander|sicredi|sicoob|picpay|mercado pago|paypal|metamask|inprivate|incognito|anonima|navegacao privativa|private browsing/;

export interface Janela { titulo: string; programa: string }
/** Editor com um arquivo de chave ou senha aberto: ".env - site - Visual Studio Code", "senhas.txt - Bloco de Notas". */
const temSegredo = (titulo: string): boolean => titulo.split(/\s[-–—|•]\s/).some((x) => {
  const nome = x.trim().replace(/^[^\p{L}\p{N}.\\/]+/u, '').split(/[\\/]/).at(-1)!;
  return /^\.|^id_|\.\w{1,10}$/.test(nome) && guardaSegredo(nome);
});
export function proibida(j: Janela, extras: string[]): boolean {
  const t = normalizar(`${j.titulo} ${j.programa}`);
  return NUNCA.test(t) || temSegredo(j.titulo) || extras.some((x) => { const n = normalizar(x).trim(); return n.length > 1 && t.includes(n); });
}
