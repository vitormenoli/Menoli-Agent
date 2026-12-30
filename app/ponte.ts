import { contextBridge, ipcRenderer } from 'electron';

/** Tudo que a página enxerga do aplicativo. Nada de Node, arquivos ou comandos por aqui. */
contextBridge.exposeInMainWorld('menoliApp', {
  aoFalarAgora: (f: () => void) => { ipcRenderer.on('falar-agora', () => f()); },
  aoMudarJanela: (f: (visivel: boolean) => void) => { ipcRenderer.on('janela', (_e, v: boolean) => f(v)); },
});
