import { contextBridge, ipcRenderer } from 'electron';

/** Tudo que a janelinha enxerga do aplicativo: ela recebe o que mostrar e só sabe voltar, mudar de lugar e parar o ditado. */
contextBridge.exposeInMainWorld('menoliMini', {
  aoMudar: (f: (e: unknown) => void) => { ipcRenderer.on('mini', (_e, m: unknown) => f(m)); },
  voltar: () => ipcRenderer.send('mini-voltar'),
  pararDitado: () => ipcRenderer.send('mini-parar-ditado'),
  arrastar: (fase: 'comeca' | 'move' | 'fim') => ipcRenderer.send('mini-arrastar', fase),
});
