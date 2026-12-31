import { createRoot } from 'react-dom/client';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import '../estilo.css';
import './celular.css';
import type { DoCliente } from '../../nucleo/protocolo';
import { definirEnvio, useEstado } from '../estado';
import { entregar } from '../ligacao';
import { NO_CELULAR } from '../midia';
import { App } from '../tela/App';
import { ComVoz } from '../tela/Configuracoes';
import { Socorro } from '../tela/Socorro';
import { ControleDeVoz } from '../voz/controle';
import { AplicativoDoCelular, type Sobre } from './aplicativo';
import { DepositoNoAparelho } from './guarda';
import { abrirPonte } from './ponte';
import { ligarVozDoAparelho } from './voz';

// O navegador interno de um Android parado há um tempo ainda não tem esta.
AbortSignal.any ??= (sinais: Iterable<AbortSignal>) => {
  const c = new AbortController();
  for (const s of sinais) {
    if (s.aborted) { c.abort(s.reason); break; }
    s.addEventListener('abort', () => c.abort(s.reason), { once: true, signal: c.signal });
  }
  return c.signal;
};

/** O botão de voltar do celular faz o que o Esc faz no computador: nega um cartão, fecha uma janela. */
function fecharOQueEstaAberto(): boolean {
  const veu = document.querySelector('.veu.forte');
  const janela = document.querySelector('dialog[open]');
  if (veu) veu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  else if (janela) janela.dispatchEvent(new Event('cancel', { cancelable: true }));
  return Boolean(veu ?? janela);
}

async function abrir(): Promise<void> {
  const ponte = await abrirPonte();
  const [{ teste, ...sobre }, deposito] = await Promise.all([ponte.pedir<Sobre & { teste?: true }>('sobre'), DepositoNoAparelho.abrir(ponte)]);
  // O microfone só abre enquanto ele espera: assim ele nunca ouve a própria resposta.
  const deveOuvir = {
    agora: () => { const s = useEstado.getState(); const v = s.retrato?.config.voz; return !document.hidden && Boolean(s.escutando || v?.sempreOuvindo && !v.mutado) && !s.falando && s.servidor === 'dormindo'; },
    aoMudar: (fn: () => void) => { document.addEventListener('visibilitychange', fn); const largar = useEstado.subscribe(fn); return () => { document.removeEventListener('visibilitychange', fn); largar(); }; },
  };
  await ligarVozDoAparelho(ponte, deveOuvir, sobre.ouvido);
  sessionStorage.setItem('menoli-token', NO_CELULAR);
  const voz = new ControleDeVoz(NO_CELULAR);
  const app = new AplicativoDoCelular({ ponte, sobre, deposito, entregar, vozes: () => speechSynthesis.getVoices().filter((v) => /^pt/i.test(v.lang)).map((v) => ({ id: v.voiceURI, nome: v.name })) });
  definirEnvio((m) => app.receber(m));
  await app.abrir();
  // Só no aplicativo montado para testes: é por aqui que o teste automático pede as coisas.
  if (teste) Object.assign(window, { menoliTeste: { ponte, enviar: (m: DoCliente) => app.receber(m), estado: () => useEstado.getState() } });
  ponte.em('voltar', () => { if (!fecharOQueEstaAberto()) void ponte.pedir('sair').catch(() => undefined); });
  createRoot(document.getElementById('raiz')!).render(<Socorro><ComVoz value={voz}><App voz={voz} /></ComVoz></Socorro>);
  void ponte.pedir('pronto').catch(() => undefined);
}

abrir().catch((e: unknown) => {
  console.error('[abrir]', e);
  const p = document.createElement('p');
  p.className = 'nao-abriu';
  p.textContent = e instanceof Error && e.message.endsWith('.') ? e.message : 'Não consegui abrir. Feche o Menoli e abra de novo.';
  document.getElementById('raiz')!.replaceChildren(p);
});
