import { contextBridge, ipcRenderer } from 'electron';

/** A faixa da legenda só recebe o texto. Ela não manda nada para o aplicativo. */
contextBridge.exposeInMainWorld('menoliLegenda', {
  aoMudar: (f: (e: unknown) => void) => { ipcRenderer.on('legenda', (_e, m: unknown) => f(m)); },
});
