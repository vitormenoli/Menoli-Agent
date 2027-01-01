import { recado } from './estado';
import { pegarToken } from './ligacao';

interface Volta { id?: string; nome?: string; caminho?: string; erro?: string }
const SEM_LINHA: Volta = { erro: 'Não consegui falar com o servidor.' };

/** Pede um link novo a cada clique: o servidor confere de novo se pode, e o link vence logo. */
export async function baixar(caminho: string): Promise<void> {
  const r = await fetch('/api/baixar', { method: 'POST', headers: { authorization: `Bearer ${pegarToken()}`, 'content-type': 'application/json' }, body: JSON.stringify({ caminho }) })
    .then((x) => x.json() as Promise<Volta>).catch(() => SEM_LINHA);
  if (!r.id) return recado('Não baixou', r.erro ?? 'Tente de novo.', 'erro');
  Object.assign(document.createElement('a'), { href: `/baixar/${r.id}`, download: r.nome ?? '' }).click();
}

/** Guarda o arquivo no servidor, inteiro, e devolve onde ele ficou. O `fetch` não conta quanto já subiu, então aqui é o jeito antigo. */
export const guardarNoServidor = (f: File, sinal: AbortSignal, aoAndar: (parte: number) => void): Promise<string> => new Promise((ok, nao) => {
  const x = new XMLHttpRequest();
  const falhou = (t?: string): void => nao(new Error(t ?? SEM_LINHA.erro));
  x.open('POST', '/api/receber');
  x.setRequestHeader('authorization', `Bearer ${pegarToken()}`);
  x.setRequestHeader('content-type', 'application/octet-stream');
  x.setRequestHeader('x-nome', encodeURIComponent(f.name.slice(0, 200)));
  x.upload.onprogress = (e) => { if (e.lengthComputable) aoAndar(e.loaded / e.total); };
  x.onload = () => {
    let v: Volta = {};
    try { v = JSON.parse(x.responseText) as Volta; } catch { /* quem respondeu foi outro no caminho */ }
    if (x.status === 200 && v.caminho) ok(v.caminho); else falhou(v.erro ?? (x.status === 413 ? 'O servidor não aceita um arquivo desse tamanho.' : undefined));
  };
  x.onerror = () => falhou();
  sinal.addEventListener('abort', () => { x.abort(); falhou('Cancelado.'); }, { once: true });
  x.send(f);
});
