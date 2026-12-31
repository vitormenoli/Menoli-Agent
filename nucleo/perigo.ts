/**
 * O freio que sobra no terminal com o "Acesso total": comando que apaga ou formata um disco, a pasta da pessoa ou o sistema.
 * É uma rede para o erro mais caro, não uma garantia: um programa ou script chamado pelo comando pode apagar sem que isto veja.
 */

const DISCO = /\b(?:format-volume|clear-disk|initialize-disk|remove-partition|reset-physicaldisk|diskpart|mkfs(?:\.\w+)?|wipefs|systemreset|bootrec)\b|(?:^|\s)format(?:\.com)?\s+(?:\/\S+\s+)*[a-z]:|\bdd\b.*\bof=\/dev\/|>\s*\/dev\/(?:sd|nvme|disk)|\bcipher\b.*\/w|\bvssadmin\b.*\bdelete\b|\bshadowcopy\b.*\bdelete\b|\bbcdedit\b.*\/delete|\bdiskutil\b.*\berase/;
const APAGA = /(?:^|[\s;&|({/])(?:rm|del|erase|rd|rmdir|remove-item|ri|rimraf|shred|unlink|srm)(?:\.exe)?(?=\s|$)|\brmtree\b|\brm(?:sync|dirsync)?\s*\(|\.delete\s*\(|\s-delete\b|\brobocopy\b.*\/(?:mir|purge)|\brsync\b.*--delete/;
const ESCONDIDO = /\s-e(?:nc|c|ncodedcommand)?\s+[a-z0-9+/=]{16,}|frombase64string|\bbase64\b.*(?:-d|--decode)\b.*\|/;
const VAI = /^(?:cd|chdir|pushd|set-location|sl|push-location)$/;
/** Nomes que querem dizer uma pasta inteira, já sem aspas, em minúsculas e com a barra normal. */
const APELIDOS = new Set(['~', '$home', '${home}', '$env:userprofile', '${env:userprofile}', '%userprofile%', '%homepath%', '%homedrive%%homepath%', '$env:homepath', '$env:systemroot', '%systemroot%', '$env:windir', '%windir%', '$env:systemdrive', '%systemdrive%', '$env:onedrive', '%onedrive%', '$pshome']);
const DO_SISTEMA = /^(?:[a-z]:)?\/(?:windows(?:\/system32)?|users|program files(?: \(x86\))?|programdata|home|etc|usr|bin|sbin|lib|var|boot|root|system|library|applications|opt)$/;
const DA_PESSOA = /^(?:documents|documentos|desktop|area de trabalho|downloads|pictures|imagens|videos|movies|music|musicas|onedrive|appdata)$/;

const semAcento = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const barra = (t: string): string => semAcento(t).replace(/\\/g, '/').replace(/\/{2,}/g, '/');

function inteira(cru: string, casa: string): boolean {
  let t = barra(cru).replace(/^-{1,2}[\w-]+[:=]/, '');
  const curinga = /^(.*?)(?:\/?\*(?:\.\*)?)+$/.exec(t);
  if (curinga) t = curinga[1]!;
  if (t === '' || t === '/') return cru.startsWith('/') || cru.startsWith('\\');
  t = t.replace(/(?:\/\.?)+$/, '');
  if (/^[a-z]:$/.test(t) || APELIDOS.has(t) || DO_SISTEMA.test(t)) return true;
  const c = barra(casa).replace(/\/$/, '');
  for (const a of [c, ...APELIDOS]) {
    if (t === a) return true;
    if (t.startsWith(`${a}/`) && DA_PESSOA.test(t.slice(a.length + 1))) return true;
  }
  return false;
}

/** Por que perguntar, ou nulo quando não há sinal de estrago desse tamanho. `pasta` é onde ele roda. */
export function comandoGrave(comando: string, pasta: string, casa: string, fundo = 0): string | null {
  // O acento do cmd e a crase do PowerShell só servem para juntar linhas e escapar letras.
  const c = comando.replace(/[\^`]\r?\n/g, ' ').replace(/[\^`]/g, '');
  const n = semAcento(c);
  if (DISCO.test(n)) return 'Este comando pode apagar ou formatar um disco inteiro.';
  if (ESCONDIDO.test(n)) return 'Este comando vem escondido em código, então não dá para ver o que ele faz.';
  const pecas = c.match(/"[^"]*"|'[^']*'|[^\s"',;|&(){}[\]]+|[;|&]/g) ?? [];
  const apaga = APAGA.test(n);
  let aqui = pasta;
  let antes = '';
  for (const p of pecas) {
    const t = p.replace(/^["']|["']$/g, '');
    if (fundo < 3 && t !== p && /\s/.test(t)) { const dentro = comandoGrave(t, aqui, casa, fundo + 1); if (dentro) return dentro; }
    if (/^\/d$/i.test(t) && VAI.test(antes)) continue;
    if (VAI.test(antes)) aqui = t;
    else if (apaga && (inteira(t, casa) || (/^(?:\.|\.?[\\/]?\*(?:\.\*)?|\$pwd|%cd%)$/i.test(t) && inteira(aqui, casa)))) return 'Este comando pode apagar uma pasta principal inteira, sem passar pela Lixeira.';
    antes = semAcento(t);
  }
  return null;
}
