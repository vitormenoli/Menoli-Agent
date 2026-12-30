import { createRoot } from 'react-dom/client';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import './estilo.css';
import { contarAparelhos } from './aparelhos';
import { ligar, pegarToken } from './ligacao';
import { useEstado } from './estado';
import { App } from './tela/App';
import { Socorro } from './tela/Socorro';
import { ComVoz } from './tela/Configuracoes';
import { ControleDeVoz } from './voz/controle';

contarAparelhos();
const token = __DEMO__ ? 'demo' : pegarToken();
const voz = new ControleDeVoz(token);
window.menoliApp?.aoFalarAgora(() => voz.falarAgora());
window.menoliApp?.aoAlternarEscuta(() => voz.alternarEscuta());
if (window.menoliApp) {
  let antes = '';
  useEstado.subscribe((s) => {
    const agora = { ouvindo: s.atento, pode: (s.retrato?.config.voz.ouvir ?? 'desligado') !== 'desligado', mutado: s.retrato?.config.voz.mutado === true };
    if (JSON.stringify(agora) === antes) return;
    antes = JSON.stringify(agora);
    window.menoliApp!.contarEscuta(agora);
  });
}
if (__DEMO__) void import('./demo/demo').then((d) => d.ligarDemo());
else ligar(token);
createRoot(document.getElementById('raiz')!).render(<Socorro><ComVoz value={voz}><App voz={voz} /></ComVoz></Socorro>);
