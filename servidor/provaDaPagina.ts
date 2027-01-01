import { randomBytes } from 'node:crypto';
import type { DoServidor } from '../nucleo/protocolo';
import type { Previas } from './previa';

const PRAZO_MS = 9000, MAX = 3;

/**
 * Entra na página junto do espião, só no teste. Ela roda presa e escondida, como na prévia: abre, clica no botão que começa e olha se
 * alguma coisa anda. Só conta o que com certeza está errado, e fica quieta na dúvida: sem relógio na tela, com campo para preencher antes,
 * ou com a janela minimizada, em que o navegador para o tempo da página.
 */
export const PROVA = `(() => {
  const erros = [], dormir = (ms) => new Promise((ok) => setTimeout(ok, ms)), junto = (t) => String(t || '').replace(/\\s+/g, ' ').trim();
  addEventListener('error', (e) => { if (e.message) erros.push(junto(e.message).slice(0, 200) + (e.lineno ? ' (linha ' + e.lineno + ')' : '')); });
  addEventListener('unhandledrejection', (e) => erros.push(junto((e.reason && e.reason.message) || e.reason).slice(0, 200)));
  // Ninguém pediu para ouvir este teste.
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  for (const n of ['AudioContext', 'webkitAudioContext']) { const A = window[n]; if (A) window[n] = class extends A { constructor(...a) { super(...a); super.suspend(); } resume() { return Promise.resolve(); } }; }
  if (window.speechSynthesis) speechSynthesis.speak = () => undefined;
  const ver = (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none'; };
  const rotulo = (e) => junto(e.innerText || e.value || e.getAttribute('aria-label') || e.title);
  const COMECA = /^[^\\p{L}\\p{N}]*(?:iniciar|inicia|come[cç]ar|come[cç]a|start|play|dar play)(?![\\p{L}])/iu, SO_SETA = /^[▶►⏵]\\uFE0F?$/u;
  const numeros = () => junto(document.body.innerText).replace(/\\D+/g, ' '), relogio = () => (/(?:^|\\D)(\\d{1,3}\\s*:\\s*\\d{2}(?:\\s*:\\s*\\d{2})?)(?!\\d)/.exec(junto(document.body.innerText)) || [])[1];
  const provar = async () => {
    const r = [];
    await dormir(500);
    const aoAbrir = erros.splice(0);
    // O resto seria só consequência.
    if (aoAbrir.length) return ['Ao abrir, o JavaScript deu erro: ' + aoAbrir[0]];
    const botao = [...document.querySelectorAll('button, [role="button"], input[type="button"], input[type="submit"]')].filter((e) => !e.disabled && ver(e)).find((e) => COMECA.test(rotulo(e)) || SO_SETA.test(rotulo(e)));
    if (!botao || document.hidden) return r;
    const nome = rotulo(botao).slice(0, 40), antes = relogio(), contas = numeros(), campos = [...document.querySelectorAll('input:not([type="button"]):not([type="submit"]):not([type="hidden"]), select, textarea')].some(ver);
    let mexeu = document.querySelector('canvas, video') !== null;
    const olho = new MutationObserver(() => { mexeu = true; });
    olho.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    botao.click();
    await dormir(2600);
    olho.disconnect();
    if (erros.length) r.push('Ao clicar em "' + nome + '", o JavaScript deu erro: ' + erros[0]);
    else if (document.hidden) return r;
    else if (antes && numeros() === contas && !(campos && /^[0:\\s]+$/.test(antes))) r.push('Cliquei em "' + nome + '" e o relógio ficou parado em ' + junto(antes) + '. Ele precisa mudar na tela a cada segundo.');
    else if (!mexeu && !campos) r.push('Cliquei em "' + nome + '" e nada mudou na tela.');
    return r;
  };
  const contar = (l) => parent.postMessage({ de: 'previa', tipo: 'prova', texto: JSON.stringify(l) }, '*');
  addEventListener('load', () => void provar().then(contar, () => contar([])));
})();`;

/** Pede a uma janela aberta que teste a página escondida. Sem janela, ou se ela demorar, não há o que contar. */
export class ProvaDePaginas {
  private readonly esperando = new Map<string, (defeitos: string[]) => void>();

  constructor(private readonly o: { previas: Previas; emitir(m: DoServidor): void; temTela(): boolean; prazoMs?: number }) {}

  async provar(html: string, sinal: AbortSignal): Promise<string[]> {
    if (!this.o.temTela() || sinal.aborted) return [];
    const id = randomBytes(24).toString('base64url'), acabar = this.o.previas.emprestar(id, html);
    try {
      return await new Promise<string[]>((ok) => {
        const fim = (d: string[]): void => { clearTimeout(relogio); sinal.removeEventListener('abort', parar); ok(d); }, parar = (): void => fim([]), relogio = setTimeout(parar, this.o.prazoMs ?? PRAZO_MS);
        sinal.addEventListener('abort', parar, { once: true });
        this.esperando.set(id, fim);
        this.o.emitir({ tipo: 'provar_pagina', id });
      });
    } finally { this.esperando.delete(id); acabar(); this.o.emitir({ tipo: 'provar_pagina', id, acabou: true }); }
  }
  /** O que a janela viu. Vem de uma página que a IA escreveu: só texto curto. */
  receber(id: unknown, defeitos: unknown): void {
    if (typeof id !== 'string' || !Array.isArray(defeitos)) return;
    this.esperando.get(id)?.(defeitos.filter((x): x is string => typeof x === 'string').slice(0, MAX).map((x) => x.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, 300)).filter(Boolean));
  }
}
