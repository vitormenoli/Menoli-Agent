import './mao.css';

/**
 * A mesma página serve ao cursor, que só desenha uma bolinha, à foto da webcam, à câmera que fica ligada e à câmera que lê a mão. Só a última carrega o modelo.
 * Nenhuma delas tem o token do assistente.
 */
const m = window.menoliMao;
if (m && location.hash === '#cursor') {
  const c = document.getElementById('cursor')!;
  c.hidden = false;
  m.aoMudar((x) => { if (x.tipo === 'cursor') c.className = x.jeito; });
} else if (m && location.hash === '#foto') void import('./foto').then(({ tirarFoto }) => tirarFoto(m), () => m.falhou('Não consegui abrir a câmera.'));
else if (m && location.hash === '#ligada') void import('./foto').then(({ ficarLigada }) => ficarLigada(m), () => m.falhou('Não consegui abrir a câmera.'));
else if (m) void import('./camera').then(({ ligar }) => ligar(m), () => m.falhou('Não consegui abrir o leitor da mão.'));
