import { contextBridge, ipcRenderer } from 'electron';

/** Tudo que a barra rápida enxerga do aplicativo: o que mostrar, quando abriu, e um lugar para mandar o que a pessoa escreveu. */
contextBridge.exposeInMainWorld('menoliBarra', {
  aoMudar: (f: (e: unknown) => void) => { ipcRenderer.on('barra', (_e, m: unknown) => f(m)); },
  aoAbrir: (f: () => void) => { ipcRenderer.on('barra-abriu', () => f()); },
  mandar: (m: unknown) => ipcRenderer.send('barra-da-pagina', m),
});
