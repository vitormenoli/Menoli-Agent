import { contextBridge, ipcRenderer } from 'electron';

/** A página da câmera conta onde a mão está, em números. O cursor só recebe. Nada mais passa por aqui. */
contextBridge.exposeInMainWorld('menoliMao', {
  aoMudar: (f: (m: unknown) => void) => { ipcRenderer.on('mao', (_e, m: unknown) => f(m)); },
  pronta: () => ipcRenderer.send('mao-pagina', { fazer: 'pronta' }),
  abriu: () => ipcRenderer.send('mao-pagina', { fazer: 'abriu' }),
  falhou: (texto: string) => ipcRenderer.send('mao-pagina', { fazer: 'falhou', texto }),
  desligar: () => ipcRenderer.send('mao-pagina', { fazer: 'desligar' }),
  quadro: (q: unknown) => ipcRenderer.send('mao-quadro', q),
});
