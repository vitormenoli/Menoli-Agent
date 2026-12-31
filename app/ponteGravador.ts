import { contextBridge, ipcRenderer } from 'electron';

/** A página que grava só entrega os pedaços do vídeo e conta quando começou, acabou ou falhou. Ela não sabe em que arquivo está. */
contextBridge.exposeInMainWorld('menoliGravador', {
  pedaco: (b: ArrayBuffer) => ipcRenderer.send('gravador', { fazer: 'pedaco', b }),
  abriu: () => ipcRenderer.send('gravador', { fazer: 'abriu' }),
  fim: (mini: string, motivo: string) => ipcRenderer.send('gravador', { fazer: 'fim', mini, motivo }),
  falhou: (texto: string) => ipcRenderer.send('gravador', { fazer: 'falhou', texto }),
  aoParar: (f: () => void) => { ipcRenderer.on('gravador-parar', () => f()); },
});
