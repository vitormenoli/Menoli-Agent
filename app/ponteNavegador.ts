import { contextBridge, ipcRenderer } from 'electron';

/** A barra do navegador do Menoli: recebe o que mostrar e manda os cliques da pessoa. As páginas da internet não têm ponte nenhuma. */
contextBridge.exposeInMainWorld('menoliNavegador', {
  aoMudar: (f: (m: unknown) => void) => { ipcRenderer.on('navegador', (_e, m: unknown) => f(m)); },
  fazer: (fazer: string, valor?: string | number) => ipcRenderer.send('navegador-pagina', { fazer, valor }),
});
