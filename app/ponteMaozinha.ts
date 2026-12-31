import { contextBridge, ipcRenderer } from 'electron';

/** A mãozinha só recebe o que desenhar. A faixa manda uma coisa só: parar. */
contextBridge.exposeInMainWorld('menoliMaozinha', {
  aoMudar: (f: (m: unknown) => void) => { ipcRenderer.on('maozinha', (_e, m: unknown) => f(m)); },
  parar: () => ipcRenderer.send('maozinha-parar'),
});
