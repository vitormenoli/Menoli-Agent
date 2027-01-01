import type { Alvo } from './maozinha';

/** O que volta de dentro da página. */
export interface VistaDeDentro { titulo: string; endereco: string; l: number; a: number; acima: number; abaixo: number; alvos: Alvo[]; texto: string }
export interface PontoDeDentro {
  alvo: Alvo | null;
  /** Um campo de arquivo ou uma lista: o clique abriria uma janela do sistema. */
  abre?: 'lista' | 'arquivo';
  /** Dá para escrever aqui. */
  escreve?: true;
}
export interface PorDentro {
  olhar(): VistaDeDentro;
  ponto(x: number, y: number): PontoDeDentro;
  foco(): PontoDeDentro;
  escolher(x: number, y: number, opcao: string): string | null;
  /** As opções da lista que está neste ponto. */
  opcoes(x: number, y: number): string[] | null;
  ler(de: number, quanto: number): { texto: string; total: number };
  /** A mãozinha desenhada por cima da página. Nulo tira. */
  mao(m: { x: number; y: number; ms: number; jeito: string; texto: string; cor: string; luva: string[] } | null): void;
}

/**
 * Roda dentro da página, em um mundo separado do dela: o site não vê nem troca nada daqui.
 * Vai como texto para o navegador, então não pode usar nada de fora da própria função.
 */
export function porDentro(): PorDentro {
  const CLICAVEL = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[contenteditable=""],[contenteditable=true],[contenteditable=plaintext-only],' + ['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'combobox', 'textbox', 'searchbox', 'slider', 'treeitem'].map((r) => `[role=${r}]`).join(',');
  const SENHA = /\b(?:senhas?|passwords?|passwd|pwd|passcode|passphrase|pin|cvv|cvc|cvn|otp|2fa|token)\b|c[oó]digo de (?:seguran|verifica|acesso)|(?:security|verification) code|chave (?:de api|secreta)|api key|secret key|frase secreta|seed phrase/i;
  const CARTAO = /n[uú]mero d[oe] cart[aã]o|cart[aã]o de (?:cr[eé]dito|d[eé]bito)|(?:nome|validade|vencimento|c[oó]digo).{0,20}cart[aã]o|\b(?:card|cc|credit ?card)[ _-]?(?:number|num|exp|csc|holder)|(?:validade|vencimento|expir\w+).{0,12}\bmm\b|^\s*mm ?\/ ?(?:aa|yy)|\biban\b|c[oó]digo de \d|\b\d[ -]?(?:digit|d[ií]gitos?)\b.*(?:code|c[oó]digo)|one.?time|(?:c[oó]digo|code).{0,20}(?:sms|e-?mail|autentica|verif)/i;
  const NUMERO = /^\s*(?:\d[ -]?){13,19}\s*$/;
  const CAPTCHA = /recaptcha|hcaptcha|challenges\.cloudflare|arkoselabs|funcaptcha|turnstile|captcha/i;
  const MAX = 220;

  const enxuto = (t: string | null | undefined, n = 200): string => (t ?? '').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  const igual = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const papel = (e: Element): string => (e.getAttribute('role') ?? '').trim().split(/\s+/)[0]!.toLowerCase();
  const tipoDoCampo = (e: Element): string => (e instanceof HTMLElement && e.localName === 'input' ? ((e as HTMLInputElement).type || 'text').toLowerCase() : '');
  const BOTOES = ['button', 'submit', 'reset', 'image', 'file', 'color'];
  const ehBotao = (e: Element): boolean => BOTOES.includes(tipoDoCampo(e));
  const escreve = (e: Element): boolean => (e.localName === 'textarea' || (e as HTMLElement).isContentEditable === true || (e.localName === 'input' && !ehBotao(e) && !['checkbox', 'radio', 'range'].includes(tipoDoCampo(e))))
    && !(e as HTMLInputElement).disabled && !(e as HTMLInputElement).readOnly;
  const dentroDe = (f: Element): Document | null => { try { return f.localName === 'iframe' || f.localName === 'frame' ? (f as HTMLIFrameElement).contentDocument : null; } catch { return null; } };
  const moldura = (e: Element): boolean => (e.localName === 'iframe' || e.localName === 'frame') && !dentroDe(e);

  const tipoDe = (e: Element): Alvo['tipo'] => {
    const r = papel(e), t = tipoDoCampo(e);
    if (t === 'checkbox' || r === 'checkbox' || r === 'switch' || r === 'menuitemcheckbox') return 'caixa';
    if (t === 'radio' || r === 'radio' || r === 'option' || r === 'menuitemradio') return 'opcao';
    if (e.localName === 'select') return 'lista';
    if (escreve(e) || r === 'textbox' || r === 'searchbox' || e.localName === 'textarea' || (e.localName === 'input' && !ehBotao(e) && t !== 'range')) return 'campo';
    if (r === 'tab') return 'aba';
    if (r === 'menuitem') return 'menu';
    if (r === 'treeitem') return 'item';
    if (r === 'button' || e.localName === 'button' || e.localName === 'summary' || ehBotao(e)) return 'botao';
    if (r === 'link' || e.localName === 'a') return 'link';
    return 'outro';
  };

  /** O que a pessoa lê ali, com as letras de verdade e não com o nome que a página deu. */
  const lido = (e: Element): string => {
    if (['button', 'submit', 'reset'].includes(tipoDoCampo(e))) return enxuto((e as HTMLInputElement).value || (tipoDoCampo(e) === 'submit' ? 'Enviar' : ''));
    if (e.localName === 'input' || e.localName === 'select' || e.localName === 'textarea') return '';
    return enxuto((e as HTMLElement).innerText ?? e.textContent);
  };
  const porId = (e: Element, qual: string): string => {
    const raiz = e.getRootNode() as Document | ShadowRoot;
    return enxuto((e.getAttribute(qual) ?? '').split(/\s+/).filter(Boolean).map((id) => { const x = raiz.getElementById?.(id); return x ? (x as HTMLElement).innerText ?? x.textContent : ''; }).join(' '));
  };
  const rotulo = (e: Element): string => enxuto([...((e as HTMLInputElement).labels ?? [])].map((l) => l.innerText).join(' '));
  const nomeDe = (e: Element): string => {
    if (moldura(e)) {
      const de = e.getAttribute('src') ?? '';
      let casa = '';
      try { casa = new URL(de, location.href).hostname; } catch { /* sem endereço */ }
      return CAPTCHA.test(`${de} ${e.getAttribute('title') ?? ''} ${e.getAttribute('name') ?? ''}`) ? 'captcha' : enxuto(`${e.getAttribute('title') ?? 'parte de outro site'}${casa ? ` (${casa})` : ''}`);
    }
    return porId(e, 'aria-labelledby') || enxuto(e.getAttribute('aria-label')) || rotulo(e) || enxuto(e.getAttribute('placeholder')) || lido(e)
      || enxuto(e.getAttribute('alt')) || enxuto(e.querySelector('img[alt]:not([alt=""])')?.getAttribute('alt')) || enxuto(e.querySelector('svg title')?.textContent)
      || enxuto(e.getAttribute('title')) || (e.localName === 'input' || e.localName === 'textarea' || e.localName === 'select' ? enxuto(e.getAttribute('name')) : '');
  };
  const secreto = (e: Element): boolean => {
    if (!escreve(e) && e.localName !== 'input' && e.localName !== 'select') return false;
    const t = tipoDoCampo(e);
    if (t === 'password') return true;
    if (t && (ehBotao(e) || t === 'checkbox' || t === 'radio')) return false;
    if (/\bcc-|one-time-code|password/i.test(e.getAttribute('autocomplete') ?? '')) return true;
    const ditos = [nomeDe(e), e.getAttribute('placeholder'), e.getAttribute('title'), porId(e, 'aria-describedby')].map((x) => enxuto(x)).filter(Boolean);
    const ids = `${e.getAttribute('name') ?? ''} ${e.id}`.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-.[\]]+/g, ' ');
    return [...ditos, ids].some((x) => SENHA.test(x) || CARTAO.test(x)) || NUMERO.test((e as HTMLInputElement).value ?? '');
  };
  const valorDe = (e: Element): string | undefined => {
    const t = tipoDoCampo(e);
    if (t === 'checkbox' || t === 'radio') return (e as HTMLInputElement).checked ? 'marcada' : 'desmarcada';
    const marcado = e.getAttribute('aria-checked') ?? e.getAttribute('aria-selected');
    if (marcado === 'true') return 'marcada';
    if (e.localName === 'select') return enxuto([...(e as HTMLSelectElement).selectedOptions].map((o) => o.text).join(', '));
    if (t === 'file') return [...((e as HTMLInputElement).files ?? [])].map((f) => f.name).join(', ') || undefined;
    if (e.localName === 'input' && ehBotao(e)) return undefined;
    if (e.localName === 'input' || e.localName === 'textarea') return enxuto((e as HTMLInputElement).value) || undefined;
    return (e as HTMLElement).isContentEditable ? enxuto((e as HTMLElement).innerText) || undefined : undefined;
  };

  interface Achado { e: Element; x: number; y: number; l: number; a: number }
  /** O canto de uma moldura dentro da página toda. */
  const cantoDe = (d: Document): { x: number; y: number } => {
    let x = 0, y = 0;
    for (let w = d.defaultView; w && w !== window; w = w.parent as Window & typeof globalThis) {
      const f = w.frameElement;
      if (!f) break;
      const r = f.getBoundingClientRect();
      x += r.x + f.clientLeft;
      y += r.y + f.clientTop;
    }
    return { x, y };
  };
  const areaDe = (e: Element): Achado => { const r = e.getBoundingClientRect(), c = cantoDe(e.ownerDocument); return { e, x: r.x + c.x, y: r.y + c.y, l: r.width, a: r.height }; };
  const descrever = (v: Achado, area?: { x: number; y: number; l: number; a: number }): Alvo => {
    const { e } = v;
    const nome = nomeDe(e), diz = lido(e), segredo = secreto(e);
    const valor = segredo ? undefined : valorDe(e);
    const opcoes = e.localName === 'select' ? [...(e as HTMLSelectElement).options].filter((o) => !o.disabled).slice(0, 60).map((o) => enxuto(o.text, 80)).filter(Boolean) : null;
    const para = e.localName === 'a' && /^https?:/.test((e as HTMLAnchorElement).href) ? (e as HTMLAnchorElement).href.slice(0, 2000) : '';
    const r = area ?? v;
    return {
      tipo: moldura(e) ? 'outro' : tipoDe(e), nome, area: { x: Math.round(r.x), y: Math.round(r.y), l: Math.max(1, Math.round(r.l)), a: Math.max(1, Math.round(r.a)) },
      ...(valor ? { valor } : {}), ...(segredo ? { segredo: true as const } : {}), ...(diz && igual(diz) !== igual(nome) ? { diz } : {}), ...(opcoes?.length ? { opcoes } : {}), ...(para ? { endereco: para } : {}),
    };
  };

  /** O que está por cima naquele ponto, entrando nas molduras do mesmo site e nos componentes. */
  const noPonto = (x: number, y: number): Element | null => {
    let d: Document | ShadowRoot = document, px = x, py = y, achou: Element | null = null;
    for (let i = 0; i < 20; i++) {
      const e: Element | null = d.elementFromPoint(px, py);
      if (!e || e === achou) return achou;
      achou = e;
      if (e.shadowRoot) { d = e.shadowRoot; continue; }
      const outro = dentroDe(e);
      if (!outro) return achou;
      const r = e.getBoundingClientRect();
      px -= r.x + e.clientLeft;
      py -= r.y + e.clientTop;
      d = outro;
    }
    return achou;
  };
  const pai = (e: Element): Element | null => e.parentElement ?? ((e.getRootNode() as ShadowRoot).host as Element | undefined) ?? null;
  const contem = (fora: Element, dentro: Element | null): boolean => { for (let e = dentro; e; e = pai(e)) if (e === fora) return true; return false; };
  /** O clicável em volta de um elemento. Um texto de rótulo vale pelo campo dele. */
  const clicavel = (de: Element | null): Element | null => {
    let solto: Element | null = null;
    for (let e = de; e; e = pai(e)) {
      if (e.matches(CLICAVEL) || moldura(e)) return e;
      if (e.localName === 'label' && (e as HTMLLabelElement).control) return (e as HTMLLabelElement).control;
      if (!solto && getComputedStyle(e).cursor === 'pointer') { const p = pai(e); if (!p || getComputedStyle(p).cursor !== 'pointer') solto = e; }
    }
    return solto;
  };

  const raizes = (): Array<Document | ShadowRoot> => {
    const todas: Array<Document | ShadowRoot> = [document];
    for (let i = 0; i < todas.length && todas.length < 300; i++) {
      for (const e of todas[i]!.querySelectorAll('*')) { const d = e.shadowRoot ?? dentroDe(e); if (d) todas.push(d); }
    }
    return todas;
  };
  const naTela = (v: Achado): boolean => v.l > 2 && v.a > 2 && v.x < innerWidth - 1 && v.y < innerHeight - 1 && v.x + v.l > 1 && v.y + v.a > 1;

  const alvos = (todas: Array<Document | ShadowRoot>): Alvo[] => {
    const certos: Achado[] = [], soltos: Achado[] = [];
    for (const r of todas) {
      for (const e of r.querySelectorAll('*')) {
        if (e === luva?.fora) continue;
        const certo = e.matches(CLICAVEL) || moldura(e);
        if (!certo && !(e instanceof (e.ownerDocument.defaultView?.HTMLElement ?? HTMLElement))) continue;
        const v = areaDe(e);
        if (!naTela(v)) continue;
        const estilo = getComputedStyle(e);
        if (estilo.visibility === 'hidden' || estilo.pointerEvents === 'none') continue;
        if (certo) certos.push(v);
        else if (estilo.cursor === 'pointer' && (!pai(e) || getComputedStyle(pai(e)!).cursor !== 'pointer')) soltos.push(v);
      }
    }
    const grande = (v: Achado) => v.l * v.a;
    // Um cartão inteiro que só repete o link de dentro dele não entra.
    const bons = [...certos, ...soltos.filter((s) => !clicavel(pai(s.e))?.matches(CLICAVEL) && !certos.some((c) => contem(s.e, c.e) && grande(c) > grande(s) * 0.5))];
    const saida: Array<{ v: Achado; alvo: Alvo }> = [];
    for (const v of bons) {
      const x0 = Math.max(0, v.x), y0 = Math.max(0, v.y), x1 = Math.min(innerWidth, v.x + v.l), y1 = Math.min(innerHeight, v.y + v.a);
      let area: { x: number; y: number; l: number; a: number } | null = null;
      // Coberto por uma janela ou um aviso da própria página, não dá para clicar.
      for (const [fx, fy] of [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5], [0.5, 0.25], [0.5, 0.75]] as const) {
        const x = x0 + (x1 - x0) * fx, y = y0 + (y1 - y0) * fy;
        const em = noPonto(x, y);
        if (!em || !(contem(v.e, em) || clicavel(em) === v.e)) continue;
        area = fx === 0.5 && fy === 0.5 ? { x: x0, y: y0, l: x1 - x0, a: y1 - y0 } : { x: x - 2, y: y - 2, l: 4, a: 4 };
        break;
      }
      if (area) saida.push({ v, alvo: descrever(v, area) });
      if (saida.length >= MAX) break;
    }
    // Na ordem em que se lê: de cima para baixo e da esquerda para a direita.
    return saida.map((s) => s.alvo).sort((a, b) => (Math.abs(a.area.y + a.area.a / 2 - b.area.y - b.area.a / 2) > 10 ? a.area.y + a.area.a / 2 - b.area.y - b.area.a / 2 : a.area.x - b.area.x));
  };

  const textoAVista = (todas: Array<Document | ShadowRoot>): string => {
    let saiu = '', ultimo: Element | null = null;
    for (const r of todas) {
      const d = r.nodeType === 9 ? r as Document : (r as ShadowRoot).ownerDocument;
      const base = r.nodeType === 9 ? (r as Document).body : r;
      if (!base) continue;
      const c = cantoDe(d), andar = d.createTreeWalker(base, NodeFilter.SHOW_TEXT), faixa = d.createRange();
      for (let n = andar.nextNode(); n && saiu.length < 6000; n = andar.nextNode()) {
        const t = enxuto(n.nodeValue, 2000);
        const e = n.parentElement;
        if (!t || !e || /^(?:script|style|noscript|template|option|textarea)$/.test(e.localName)) continue;
        faixa.selectNodeContents(n);
        const q = faixa.getBoundingClientRect();
        if (q.width < 1 || q.height < 1 || q.y + c.y > innerHeight || q.bottom + c.y < 0 || q.x + c.x > innerWidth || q.right + c.x < 0) continue;
        if (getComputedStyle(e).visibility === 'hidden' || getComputedStyle(e).opacity === '0') continue;
        let bloco: Element | null = e;
        while (bloco && /^inline/.test(getComputedStyle(bloco).display)) bloco = pai(bloco);
        saiu += `${!saiu ? '' : bloco === ultimo ? ' ' : '\n'}${t}`;
        ultimo = bloco;
      }
    }
    return saiu;
  };

  // ---------------------------------------------------------------- a mãozinha
  let luva: { fora: HTMLElement; mao: HTMLElement; texto: HTMLElement; onda: HTMLElement } | null = null;
  const novaLuva = (desenho: string[]) => {
    const fora = document.createElement('div');
    fora.style.cssText = 'all:initial;position:fixed;inset:0;width:100%;height:100%;margin:0;padding:0;border:0;background:none;overflow:hidden;pointer-events:none;z-index:2147483647';
    const s = fora.attachShadow({ mode: 'closed' });
    const mao = document.createElement('div'), texto = document.createElement('div'), onda = document.createElement('div');
    mao.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;will-change:transform';
    onda.style.cssText = 'position:absolute;left:-22px;top:-22px;width:44px;height:44px;box-sizing:border-box;border-radius:50%;border:3px solid;opacity:0';
    texto.style.cssText = 'position:absolute;top:44px;max-width:240px;padding:5px 10px;border-radius:8px;background:rgb(7 12 9 / .92);color:#fff;font:500 13px/1.3 system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
    const SVG = 'http://www.w3.org/2000/svg', svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 64 72');
    svg.setAttribute('width', '46');
    svg.setAttribute('height', '52');
    svg.style.cssText = 'position:absolute;left:-7px;top:-3px;overflow:visible;filter:drop-shadow(0 2px 4px rgb(0 0 0 / .4))';
    desenho.forEach((d, i) => {
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('d', d);
      p.setAttribute('fill', i ? 'none' : '#fff');
      p.setAttribute('stroke', '#0b120d');
      p.setAttribute('stroke-width', i ? '2.2' : '2.6');
      p.setAttribute('stroke-linejoin', 'round');
      p.setAttribute('stroke-linecap', 'round');
      svg.append(p);
    });
    mao.append(onda, svg, texto);
    s.append(mao);
    return { fora, mao, texto, onda };
  };
  let onde = { x: innerWidth / 2, y: innerHeight - 90 };

  const ponto = (em: Element | null): PontoDeDentro => {
    const e = clicavel(em);
    if (!e) return { alvo: null };
    const t = tipoDoCampo(e);
    return { alvo: descrever(areaDe(e)), ...(e.localName === 'select' || t === 'color' ? { abre: 'lista' as const } : t === 'file' ? { abre: 'arquivo' as const } : {}), ...(escreve(e) ? { escreve: true as const } : {}) };
  };

  return {
    olhar: () => {
      // Uma página pode apagar a si mesma com document.open(), e aí não sobra nem a raiz.
      const r = (document.scrollingElement ?? document.documentElement) as Element | null;
      if (!r) return { titulo: '', endereco: location.href.slice(0, 2000), l: innerWidth, a: innerHeight, acima: 0, abaixo: 0, alvos: [], texto: '' };
      const todas = raizes();
      const alto = Math.max(1, innerHeight);
      return {
        titulo: enxuto(document.title, 300), endereco: location.href.slice(0, 2000), l: innerWidth, a: innerHeight,
        acima: Math.round((r.scrollTop / alto) * 10) / 10, abaixo: Math.round((Math.max(0, r.scrollHeight - r.scrollTop - alto) / alto) * 10) / 10,
        alvos: alvos(todas), texto: textoAVista(todas),
      };
    },
    ponto: (x, y) => ponto(noPonto(x, y)),
    foco: () => {
      let e: Element | null = document.activeElement;
      for (let i = 0; e && i < 20; i++) { const d: Document | ShadowRoot | null = e.shadowRoot ?? dentroDe(e); const mais: Element | null = d?.activeElement ?? null; if (!mais) break; e = mais; }
      if (!e || e === e.ownerDocument.body || e === e.ownerDocument.documentElement) return { alvo: null };
      const p = ponto(e);
      // Dentro da moldura de outro site não dá para saber em que campo se está: pode ser o do cartão.
      return moldura(e) ? { alvo: { ...p.alvo!, segredo: true } } : p;
    },
    opcoes: (x, y) => {
      const e = clicavel(noPonto(x, y));
      return e?.localName === 'select' && !(e as HTMLSelectElement).disabled ? [...(e as HTMLSelectElement).options].filter((o) => !o.disabled && !o.hidden).slice(0, 400).map((o) => enxuto(o.text, 200)) : null;
    },
    escolher: (x, y, opcao) => {
      const e = clicavel(noPonto(x, y));
      if (!e || e.localName !== 'select' || (e as HTMLSelectElement).disabled) return null;
      const lista = e as HTMLSelectElement, quer = igual(opcao);
      const pode = [...lista.options].filter((o) => !o.disabled);
      const achou = pode.find((o) => igual(o.text) === quer) ?? (pode.filter((o) => igual(o.text).startsWith(quer)).length === 1 ? pode.find((o) => igual(o.text).startsWith(quer)) : undefined) ?? (pode.filter((o) => igual(o.text).includes(quer)).length === 1 ? pode.find((o) => igual(o.text).includes(quer)) : undefined);
      if (!achou || !quer) return null;
      lista.focus();
      if (lista.multiple) achou.selected = true; else lista.value = achou.value;
      // Duas opções podem ter o mesmo valor.
      if (!lista.multiple) lista.selectedIndex = achou.index;
      lista.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      lista.dispatchEvent(new Event('change', { bubbles: true }));
      return enxuto(achou.text);
    },
    ler: (de, quanto) => {
      const tudo = raizes().filter((r): r is Document => r.nodeType === 9).map((d) => d.body?.innerText ?? '').join('\n').replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
      return { texto: tudo.slice(de, de + quanto), total: tudo.length };
    },
    mao: (m) => {
      if (!m) { luva?.fora.remove(); luva = null; return; }
      if (!(document.documentElement as Element | null)) return;
      luva ??= novaLuva(m.luva);
      const { fora, mao, texto, onda } = luva;
      if (!fora.isConnected) document.documentElement.append(fora);
      // Na camada de cima, nem uma janela da própria página cobre ela.
      try { fora.popover = 'manual'; fora.hidePopover(); fora.showPopover(); } catch { /* sem isto, fica no z-index */ }
      const de = onde, calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
      onde = { x: m.x, y: m.y };
      const t = (p: { x: number; y: number }) => `translate(${p.x}px,${p.y}px)`;
      mao.getAnimations().forEach((a) => a.cancel());
      mao.style.transform = t(onde);
      if (m.ms > 0 && !calmo) mao.animate([{ transform: t(de) }, { transform: t(onde) }], { duration: m.ms, easing: 'cubic-bezier(.45,0,.25,1)' });
      const direita = m.x > innerWidth - 300;
      texto.style.left = direita ? 'auto' : '40px';
      texto.style.right = direita ? '14px' : 'auto';
      texto.textContent = m.texto;
      texto.style.display = m.texto ? 'block' : 'none';
      texto.style.background = m.jeito === 'espera' ? '#ffd166' : 'rgb(7 12 9 / .92)';
      texto.style.color = m.jeito === 'espera' ? '#201600' : '#fff';
      onda.style.borderColor = m.cor;
      if (m.jeito === 'toque' || m.jeito === 'dois') onda.animate([{ opacity: 1, transform: 'scale(.2)' }, { opacity: 0, transform: 'scale(1)' }], { duration: 460, iterations: m.jeito === 'dois' ? 2 : 1, easing: 'ease-out' });
    },
  };
}
