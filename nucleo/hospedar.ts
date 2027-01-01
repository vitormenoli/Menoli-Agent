import { daCasaDaPessoa, ehEstePc, PORTA_DO_CELULAR } from './navegador';

/** O mesmo comando de docs/NUVEM.md: um teste confere. */
export const INSTALAR_NA_NUVEM = 'curl -fsSL https://raw.githubusercontent.com/vitormenoli/Menoli-Agent/main/nuvem/instalar.sh | sudo bash';
export const GUIA_DA_NUVEM = 'https://github.com/vitormenoli/Menoli-Agent/blob/main/docs/NUVEM.md';
export const SITES = { oracle: 'https://www.oracle.com/br/cloud/free/', contabo: 'https://contabo.com/en/vps/', coolify: 'https://coolify.io/' } as const;

/** O que o teste do endereço encontrou. */
export type TesteDaNuvem = 'ok' | 'casa' | 'endereco' | 'certificado' | 'nao_e' | 'fora';

/** `casa`: o endereço é da rede da pessoa, e ela precisa confirmar antes. */
export type EnderecoDaNuvem = { url: string; casa: boolean } | { erro: string };

/** Só https e só a origem: caminho, código e o que mais vier colado junto fica de fora. */
export function lerEnderecoDaNuvem(texto: string): EnderecoDaNuvem {
  const t = texto.trim();
  if (!t) return { erro: 'Cole o endereço que o instalador mostrou.' };
  if (/^http:\/\//i.test(t)) return { erro: 'O endereço precisa começar com https://. Sem isso, a sua senha viajaria aberta.' };
  let u: URL;
  try { u = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(t) ? t : `https://${t}`); } catch { return { erro: 'Isso não parece um endereço. Ele é assim: https://ia.meusite.com.br' }; }
  if (u.username || u.password) return { erro: 'Tire o usuário e a senha do endereço. A senha você digita na página do servidor.' };
  if (u.protocol !== 'https:' || /\s/.test(t) || t.length > 300) return { erro: 'Isso não parece um endereço. Ele é assim: https://ia.meusite.com.br' };
  if (ehEstePc(u.hostname) || Number(u.port) === PORTA_DO_CELULAR) return { erro: 'Esse endereço é deste PC. Aqui vai o do servidor.' };
  return { url: u.origin, casa: daCasaDaPessoa(u.hostname) };
}

/** O que fica guardado. Nulo quando não serve. */
export const enderecoGuardado = (v: unknown): string | null => {
  if (v === '') return '';
  const r = typeof v === 'string' ? lerEnderecoDaNuvem(v) : null;
  return r && 'url' in r ? r.url : null;
};
