const D: Record<string, string> = {
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5 11a7 7 0 0 0 14 0M12 18v3',
  rodar: 'M8 5v14l11-7z', raio: 'M13 3 5 13.5h6L10 21l9-11.5h-6.5z',
  chamada: 'M5 4h3.5l1.8 4.5-2.2 1.6a12 12 0 0 0 5.8 5.8l1.6-2.2L20 15.5V19a1.6 1.6 0 0 1-1.7 1.6A15.6 15.6 0 0 1 3.4 5.7 1.6 1.6 0 0 1 5 4',
  semMic: 'M9 9v2a3 3 0 0 0 4.6 2.5M15 11.5V6a3 3 0 0 0-5.7-1.3M5 11a7 7 0 0 0 11 5.7M18.6 13.3A7 7 0 0 0 19 11M12 18v3M4 4l16 16',
  parar: 'M7 7h10v10H7z', enviar: 'M5 12h13M12 5l7 7-7 7', ajustes: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  ditar: 'M3 6h18v12H3zM7 10h.01M12 10h.01M17 10h.01M8 14h8',
  olho: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  camera: 'M4 7h10.5v10H4zM14.5 10.8 20 7.5v9l-5.5-3.3',
  mini: 'M4 5h16v14H4zM13 12h5v5h-5z',
  atras: 'M9 4h11v11H9zM15 15v5H4V9h5',
  clipe: 'm20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7L9.3 17a1.7 1.7 0 0 1-2.4-2.4L14 7.5',
  pagina: 'M4 5h16v14H4zM4 9h16M7 7h.01', celular: 'M8 3h8v18H8zM11 18h2', pasta: 'M4 6h6l2 2h8v11H4z', fora: 'M10 5H5v14h14v-5M14 5h5v5M19 5l-8 8',
  fechar: 'M6 6l12 12M18 6 6 18', ok: 'm5 12 5 5L20 7', mais: 'M12 5v14M5 12h14', lixo: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', voltar: 'M9 8H4V3M4 8a9 9 0 1 1-1 7',
  fixar: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7', lapis: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  esquerda: 'M19 12H5M11 6l-6 6 6 6', subir: 'M12 19V6M6 12l6-6 6 6', baixar: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  nota: 'M9 18V5l11-2v13M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM20 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM9 9l11-2',
  arte: 'M4 5h16v14H4zM4 16l4.5-4.5 4 4 2.5-2.5 5 5M15.5 9h.01',
  quadro: 'M4 5h16v14H4zM8 9.5h.01M11.5 9.5H16M8 14.5h.01M11.5 14.5H16',
  relogio: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', agenda: 'M5 6h14v14H5zM5 10h14M9 3v4M15 3v4', conversa: 'M4 5h16v11H10l-5 4v-4H4z', nova: 'M12 5v14M5 12h14', fantasma: 'M5 20v-9a7 7 0 0 1 14 0v9l-2.4-2-2.3 2-2.3-2-2.3 2-2.3-2ZM9.5 11h.01M14.5 11h.01', som: 'M4 9v6h4l5 4V5L8 9H4ZM17 9a4 4 0 0 1 0 6',
  mudo: 'M4 9v6h4l5 4V5L8 9H4ZM17 10l4 4M21 10l-4 4', painel: 'M4 5h16v14H4zM9 5v14',
};
export function Icone({ n }: { n: keyof typeof D }) {
  return <svg className="icone" viewBox="0 0 24 24" aria-hidden="true"><path d={D[n]} /></svg>;
}
