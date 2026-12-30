import { createRoot } from 'react-dom/client';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import './estilo.css';
import { ligar, pegarToken } from './ligacao';
import { App } from './tela/App';
import { ControleDeVoz } from './voz/controle';

const token = __DEMO__ ? 'demo' : pegarToken();
const voz = new ControleDeVoz(token);
if (__DEMO__) void import('./demo/demo').then((d) => d.ligarDemo());
else ligar(token);
createRoot(document.getElementById('raiz')!).render(<App voz={voz} />);
