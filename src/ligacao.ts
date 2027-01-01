import type { DoCliente, DoServidor } from '../nucleo/protocolo';
import { definirEnvio, receber, useEstado } from './estado';

type Ouvinte = (m: DoServidor) => void;
const ouvintes = new Set<Ouvinte>([receber]);
/** A voz também acompanha as mensagens, sem passar pelo React. */
export const aoReceber = (fn: Ouvinte): (() => void) => { ouvintes.add(fn); return () => void ouvintes.delete(fn); };
export const entregar = (m: DoServidor): void => ouvintes.forEach((fn) => fn(m));

/** Na nuvem, quem já passou pela porta com senha recebe a ficha dentro da própria página. */
const daNuvem = (): string => document.querySelector<HTMLMetaElement>('meta[name=menoli-ficha]')?.content ?? '';

/** O token chega depois do # e sai da barra de endereço na hora. */
export function pegarToken(): string {
  const ficha = daNuvem();
  if (ficha) return ficha;
  const novo = /^#t=([\w-]+)$/.exec(location.hash)?.[1];
  if (novo) {
    sessionStorage.setItem('menoli-token', novo);
    history.replaceState(null, '', location.pathname);
  }
  return novo ?? sessionStorage.getItem('menoli-token') ?? '';
}

/** Um aparelho esquecido volta para a tela de entrada, em vez de tentar para sempre. */
async function aindaDentro(): Promise<void> {
  const r = await fetch('/porta/aparelhos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => null);
  if (r?.status === 401) location.reload();
}

export function ligar(token: string): void {
  if (!token) return useEstado.setState({ ligado: 'sem-token' });
  let espera = 500;
  const conectar = () => {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    definirEnvio((m: DoCliente) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); });
    // Ligação aberta e muda não serve: fecha e tenta outra.
    const mudez = setTimeout(() => ws.close(), 12_000);
    ws.onopen = () => { espera = 500; ws.send(JSON.stringify({ tipo: 'entrar', token, mp4: 'VideoEncoder' in window } satisfies DoCliente)); };
    ws.onmessage = (e) => { clearTimeout(mudez); entregar(JSON.parse(String(e.data)) as DoServidor); };
    ws.onclose = (e) => {
      clearTimeout(mudez);
      // O servidor reiniciou, e a ficha desta página é da vez passada.
      if (e.code === 4401 && daNuvem()) return void setTimeout(() => location.reload(), 1000);
      if (e.code === 4401) return useEstado.setState({ ligado: 'sem-token' });
      useEstado.setState({ ligado: 'caiu', servidor: 'dormindo', confirmacao: null, esperando: [] });
      setTimeout(() => (daNuvem() ? void aindaDentro().then(conectar) : conectar()), espera);
      espera = Math.min(espera * 2, 8000);
    };
  };
  conectar();
}
