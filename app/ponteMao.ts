import { contextBridge, ipcRenderer } from 'electron';

/** A página da câmera conta onde a mão está, em números, ou manda a foto que a pessoa pediu. O cursor só recebe. Nada mais passa por aqui. */
contextBridge.exposeInMainWorld('menoliMao', {
  aoMudar: (f: (m: unknown) => void) => { ipcRenderer.on('mao', (_e, m: unknown) => f(m)); },
  pronta: () => ipcRenderer.send('mao-pagina', { fazer: 'pronta' }),
  abriu: (proporcao?: number) => ipcRenderer.send('mao-pagina', { fazer: 'abriu', proporcao }),
  falhou: (texto: string) => ipcRenderer.send('mao-pagina', { fazer: 'falhou', texto }),
  desligar: () => ipcRenderer.send('mao-pagina', { fazer: 'desligar' }),
  esconder: () => ipcRenderer.send('mao-pagina', { fazer: 'esconder' }),
  arrastar: (fase: 'comeca' | 'move' | 'fim') => ipcRenderer.send('mao-pagina', { fazer: 'arrastar', fase }),
  foto: (dados: string) => ipcRenderer.send('mao-pagina', { fazer: 'foto', foto: dados }),
  quadro: (q: unknown) => ipcRenderer.send('mao-quadro', q),
});
