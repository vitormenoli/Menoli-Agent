import { createRoot } from 'react-dom/client';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import './estilo.css';
import { contarAparelhos } from './aparelhos';
import { ligar, pegarToken } from './ligacao';
import { acao, configurar, enviar, useEstado } from './estado';
import { atenderPedidos } from './midia';
import { provarPaginas } from './provar';
import { giro } from './cena/giro';
import { contarParaLegenda } from './resumoLegenda';
import { ligarBarra } from './resumoBarra';
import { contarParaMini } from './resumoMini';
import { contarNuvem } from './nuvem';
import { encerrarChamada } from './chamada';
import { App } from './tela/App';
import { Socorro } from './tela/Socorro';
import { ComVoz } from './tela/Configuracoes';
import { ControleDeVoz } from './voz/controle';
import { prepararInterprete } from './voz/interprete';
import { prepararLegenda } from './voz/legenda';
import { continuarReuniao, prepararReuniao } from './voz/reuniao';

contarAparelhos();
const token = __DEMO__ ? 'demo' : pegarToken();
const voz = new ControleDeVoz(token);
window.menoliApp?.aoFalarAgora(() => voz.falarAgora());
window.menoliApp?.aoAlternarEscuta(() => voz.alternarEscuta());
if (window.menoliApp) {
  let antes = '';
  let via = false;
  if (window.menoliApp.nuvem) contarNuvem(window.menoliApp.nuvem.contar);
  if (window.menoliApp.contarMini) contarParaMini(window.menoliApp.contarMini);
  if (window.menoliApp.barra) ligarBarra(voz, window.menoliApp.barra);
  if (window.menoliApp.contarLegenda) contarParaLegenda(window.menoliApp.contarLegenda);
  window.menoliApp.aoGirarNucleo?.((g) => { giro.segura = g !== null; if (g) { giro.dx += g.dx; giro.dy += g.dy; } giro.f = g?.f ?? 1; });
  window.menoliApp.aoPararLegenda?.(() => { if (useEstado.getState().retrato?.legenda.etapa === 'ligada') enviar({ tipo: 'legenda', fazer: 'parar' }); else configurar({ live: { naTela: false } }); });
  window.menoliApp.aoPararDitado?.(() => acao('ajustar', { opcao: 'ditado', valor: 'desligar' }));
  // Os mesmos dois botões da janelinha servem para a reunião e para a chamada, que nunca acontecem juntas.
  window.menoliApp.aoMandarNaReuniao?.((fazer) => {
    if (useEstado.getState().chamada) { if (fazer === 'terminar') { voz.falante.calar(); encerrarChamada('pessoa'); } else voz.mutar(fazer === 'pausar'); return; }
    if (fazer === 'continuar') return void continuarReuniao();
    enviar({ tipo: 'reuniao', fazer });
    // O texto para conferir só existe na janela grande.
    if (fazer === 'terminar') window.menoliApp!.mini?.('ver');
  });
  window.menoliApp.aoPararDeVer(() => enviar({ tipo: 'parar_de_ver' }));
  useEstado.subscribe((s) => {
    const c = s.retrato?.config;
    const ve = (s.retrato?.tela.ate ?? 0) > 0 || Boolean(c?.verTela && c.telaSempre);
    if (ve !== via) window.menoliApp!.contarTela(via = ve);
    const agora = { ouvindo: s.atento, pode: (s.retrato?.config.voz.ouvir ?? 'desligado') !== 'desligado', mutado: s.retrato?.config.voz.mutado === true || s.chamada?.mudo === true };
    if (JSON.stringify(agora) === antes) return;
    antes = JSON.stringify(agora);
    window.menoliApp!.contarEscuta(agora);
  });
}
if (__DEMO__) void import('./demo/demo').then((d) => d.ligarDemo());
else { atenderPedidos(token); provarPaginas(); prepararReuniao(token); prepararLegenda(token); prepararInterprete(token); ligar(token); }
createRoot(document.getElementById('raiz')!).render(<Socorro><ComVoz value={voz}><App voz={voz} /></ComVoz></Socorro>);
