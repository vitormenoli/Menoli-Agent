import { contextBridge, ipcRenderer } from 'electron';

/** Tudo que a página enxerga do aplicativo. Nada de Node, arquivos ou comandos por aqui. */
contextBridge.exposeInMainWorld('menoliApp', {
  aoFalarAgora: (f: () => void) => { ipcRenderer.on('falar-agora', () => f()); },
  aoMudarJanela: (f: (visivel: boolean) => void) => { ipcRenderer.on('janela', (_e, v: boolean) => f(v)); },
  aoFicarLonge: (f: (longe: boolean) => void) => { ipcRenderer.on('longe', (_e, v: boolean) => f(v)); },
  aoAlternarEscuta: (f: () => void) => { ipcRenderer.on('alternar-escuta', () => f()); },
  contarEscuta: (e: { ouvindo: boolean; pode: boolean; mutado: boolean }) => ipcRenderer.send('escuta', e),
  contarTela: (vendo: boolean) => ipcRenderer.send('vendo-tela', vendo),
  aoPararDeVer: (f: () => void) => { ipcRenderer.on('parar-de-ver', () => f()); },
  iniciarSozinho: (ligar: boolean) => ipcRenderer.send('iniciar-sozinho', ligar),
  comoInicia: () => ipcRenderer.invoke('como-inicia'),
  aoMudarInicio: (f: () => void) => { ipcRenderer.on('inicio-mudou', () => f()); },
  telaCheia: (sim: boolean) => ipcRenderer.send('tela-cheia', sim),
  letra: (quanto: number) => ipcRenderer.send('letra', quanto),
  mini: (pedido: string) => ipcRenderer.send('mini-pedir', pedido),
  contarLegenda: (e: unknown) => ipcRenderer.send('legenda-contar', e),
  aoPararLegenda: (f: () => void) => { ipcRenderer.on('parar-legenda', () => f()); },
  aoGirarNucleo: (f: (g: { dx: number; dy: number; f: number } | null) => void) => { ipcRenderer.on('mao-nucleo', (_e, g: { dx: number; dy: number; f: number } | null) => f(g)); },
  contarMini: (e: unknown) => ipcRenderer.send('mini-contar', e),
  aoMudarMini: (f: (pequeno: boolean) => void) => { ipcRenderer.on('mini-modo', (_e, sim: boolean) => f(sim)); },
  aoPararDitado: (f: () => void) => { ipcRenderer.on('parar-ditado', () => f()); },
  aoMandarNaReuniao: (f: (fazer: 'pausar' | 'continuar' | 'terminar') => void) => { ipcRenderer.on('mandar-na-reuniao', (_e, fazer: 'pausar' | 'continuar' | 'terminar') => f(fazer)); },
  /** A barra rápida: daqui sai o que ela mostra, e por aqui chega o que a pessoa escreveu nela. */
  barra: {
    contar: (e: unknown) => ipcRenderer.send('barra-contar', e),
    aoPedir: (f: (m: unknown) => void) => { ipcRenderer.on('barra-pedido', (_e, m: unknown) => f(m)); },
  },
  /** O Menoli do servidor da pessoa. Ele abre em outra janela, sem esta ponte. */
  nuvem: {
    contar: (endereco: string) => ipcRenderer.send('nuvem-contar', endereco),
    testar: (endereco: string, casa: boolean) => ipcRenderer.invoke('nuvem-testar', endereco, casa),
    abrir: () => ipcRenderer.send('nuvem-abrir'),
  },
  // O Electron só entrega o som do sistema no Windows.
  ...(process.platform === 'win32' ? { somDoPc: () => ipcRenderer.invoke('som-do-pc') } : {}),
  sair: () => ipcRenderer.send('sair'),
  contarErro: (texto: string) => ipcRenderer.send('erro-na-tela', texto),
  abrirRegistro: () => ipcRenderer.send('abrir-registro'),
});
