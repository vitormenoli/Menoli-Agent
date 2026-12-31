import './mao.css';

/**
 * A mesma página serve ao cursor, que só desenha uma bolinha, e à câmera, que lê a mão. Só a segunda carrega o modelo.
 * Nenhuma das duas tem o token do assistente.
 */
const m = window.menoliMao;
if (m && location.hash === '#cursor') {
  const c = document.getElementById('cursor')!;
  c.hidden = false;
  m.aoMudar((x) => { if (x.tipo === 'cursor') c.className = x.jeito; });
} else if (m) void import('./camera').then(({ ligar }) => ligar(m), () => m.falhou('Não consegui abrir o leitor da mão.'));
