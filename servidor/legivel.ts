/**
 * Vai em cada miniapp. A IA às vezes escreve letra escura em fundo escuro, e a pessoa não lê nada: aqui essa letra ganha uma cor que se lê.
 * Só mexe no que não dá mesmo para ler, e nunca no que está em cima de imagem, degradê ou desenho, porque ali não dá para saber a cor de trás.
 */
export const LETRA_LEGIVEL = `(() => {
  const MINIMO = 2.2, MAXIMO = 600, ESPERA = 450;
  const ler = (t) => { const m = /^rgba?\\(([\\d.]+)[, ]+([\\d.]+)[, ]+([\\d.]+)(?:[, /]+([\\d.]+))?\\)$/.exec(t); return m && [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]]; };
  const luz = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const razao = (a, b) => { const x = luz(a), y = luz(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const juntar = (cima, baixo) => [0, 1, 2].map((i) => cima[i] * cima[3] + baixo[i] * (1 - cima[3])).concat(1);
  /** O que se vê atrás: do próprio elemento para baixo, na ordem em que o navegador pinta. Nulo: não dá para saber. */
  const fundoDe = (el, r) => {
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    let pilha = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight ? document.elementsFromPoint(x, y) : [];
    const i = pilha.indexOf(el);
    if (i < 0) { pilha = []; for (let e = el; e; e = e.parentElement) pilha.push(e); } else pilha = pilha.slice(i);
    const camadas = [];
    for (const e of pilha) {
      if (/^(?:img|canvas|video|iframe|svg|path|circle|rect)$/i.test(e.tagName)) return null;
      const s = getComputedStyle(e), c = ler(s.backgroundColor);
      if (s.backgroundImage !== 'none' || !c) return null;
      if (c[3] > 0) camadas.push(c);
      if (c[3] === 1) break;
    }
    return camadas.reduceRight((baixo, c) => juntar(c, baixo), [255, 255, 255, 1]);
  };
  const temLetra = (e) => /^(?:INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
  const olhar = () => {
    if (!document.body) return;
    let vistos = 0;
    for (const e of document.body.querySelectorAll('*')) {
      if (!(e instanceof HTMLElement) || /^(?:SCRIPT|STYLE|TEMPLATE|OPTION)$/.test(e.tagName) || !temLetra(e) || e.matches(':disabled, [aria-disabled="true"]')) continue;
      if (++vistos > MAXIMO) return;
      const r = e.getBoundingClientRect(), s = getComputedStyle(e), cor = ler(s.color);
      if (!r.width || !r.height || s.visibility !== 'visible' || !cor || cor[3] < 0.3) continue;
      const fundo = fundoDe(e, r);
      if (!fundo || razao(juntar(cor, fundo), fundo) >= MINIMO) continue;
      const prova = document.createElement('i');
      prova.style.cssText = 'display:none;color:var(--app-texto,#111)';
      document.body.append(prova);
      const doTema = ler(getComputedStyle(prova).color);
      prova.remove();
      const boa = doTema && razao(doTema, fundo) >= 4.5 ? 'var(--app-texto)' : luz(fundo) > 0.18 ? '#111' : '#fff';
      e.style.setProperty('color', boa, 'important');
      if (s.webkitTextFillColor !== s.color) e.style.setProperty('-webkit-text-fill-color', 'currentColor', 'important');
    }
  };
  // Depois de um clique, a cor do botão ainda está mudando. E um relógio muda o texto o tempo todo: no máximo uma olhada por vez.
  let marcada = 0;
  const marcar = () => { if (!marcada) marcada = setTimeout(() => { olhar(); marcada = 0; }, ESPERA); };
  addEventListener('load', () => { marcar(); new MutationObserver((l) => { if (l.some((m) => m.type === 'attributes' ? m.attributeName === 'class' : m.addedNodes.length && [...m.addedNodes].some((n) => n.nodeType === 1))) marcar(); }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] }); });
  addEventListener('click', marcar, true);
  addEventListener('message', (e) => { if (e.source === parent && e.data && e.data.tipo === 'cores') marcar(); });
})();
`;
