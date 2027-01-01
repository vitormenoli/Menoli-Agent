import { useEffect, useReducer, useRef, useState, type RefObject } from 'react';
import { achar, semEnfeite } from '../../nucleo/achar';
import { useEstado } from '../estado';
import { Icone } from './Icones';

const MAX = 1000;
const BLOCO = 'p, li, pre, td, th, blockquote, h1, h2, h3, h4, h5, h6, small, figcaption, summary, article';

/** Os pedaços da tela com o termo, também quando ele passa por dentro de um negrito. */
function procurar(caixa: HTMLElement, pedido: string): Range[] {
  const termo = semEnfeite(pedido).texto;
  if (!termo.trim()) return [];
  let junto = '', bloco: Element | null = null, aVista = true;
  const de: Array<readonly [Text, number]> = [];
  const nos = document.createTreeWalker(caixa, NodeFilter.SHOW_TEXT, (n) => (n.parentElement?.closest('button') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
  for (let n = nos.nextNode() as Text | null; n; n = nos.nextNode() as Text | null) {
    const b = n.parentElement!.closest(BLOCO);
    if (b !== bloco) { bloco = b; aVista = b?.checkVisibility() !== false; junto += '\n'; de.push([n, 0]); }
    // O que está fechado não dá para mostrar.
    if (!aVista) continue;
    const s = semEnfeite(n.data);
    junto += s.texto;
    for (const i of s.onde) de.push([n, i]);
  }
  return achar(junto, termo, MAX).map((i) => {
    const r = document.createRange(), [a, ai] = de[i]!, [z, zi] = de[i + termo.length - 1]!;
    r.setStart(a, ai); r.setEnd(z, zi + 1);
    return r;
  });
}

const pinta = typeof Highlight === 'function' && 'highlights' in CSS;
function pintar(todos: readonly Range[], agora: Range | undefined): void {
  if (!pinta) return;
  if (!todos.length) { CSS.highlights.delete('achado'); CSS.highlights.delete('achado-agora'); return; }
  CSS.highlights.set('achado', new Highlight(...todos));
  const um = new Highlight(...(agora ? [agora] : []));
  um.priority = 1;
  CSS.highlights.set('achado-agora', um);
}

/** Procura na conversa aberta, com Ctrl+F. `mudou` troca quando o texto da conversa muda. */
export function Achar({ caixa, mudou }: { caixa: RefObject<HTMLElement | null>; mudou: string }) {
  const pedido = useEstado((s) => s.achar);
  const campo = useRef<HTMLInputElement>(null);
  const [termo, setTermo] = useState('');
  const [achados, setAchados] = useState<Range[]>([]);
  const [qual, setQual] = useState(0);
  /** Sobe quando a tela deve ir até o achado: a conversa andando não puxa quem está lendo. */
  const [ida, irAteEle] = useReducer((n: number) => n + 1, 0);
  const antes = useRef('');
  useEffect(() => {
    const marcado = getSelection()?.toString().trim() ?? '';
    if (marcado && marcado.length < 80 && !marcado.includes('\n') && caixa.current?.contains(getSelection()!.anchorNode)) setTermo(marcado);
    requestAnimationFrame(() => campo.current?.select());
    campo.current?.focus();
  }, [pedido]);
  useEffect(() => {
    const outro = antes.current !== termo;
    const fazer = () => {
      const c = caixa.current;
      if (!c) return;
      antes.current = termo;
      const r = procurar(c, termo);
      setAchados(r);
      // Com outro termo, começa pelo que já está na tela. Com a conversa andando, fica onde estava.
      if (outro) { const alto = c.getBoundingClientRect().top, i = r.findIndex((x) => x.getBoundingClientRect().top >= alto); setQual(i < 0 ? Math.max(0, r.length - 1) : i); irAteEle(); }
    };
    if (outro) return fazer();
    // A resposta cresce a cada palavra.
    const t = setTimeout(fazer, 200);
    return () => clearTimeout(t);
  }, [termo, mudou]);
  const onde = Math.min(qual, achados.length - 1);
  useEffect(() => { pintar(achados, achados[onde]); }, [achados, onde]);
  useEffect(() => () => pintar([], undefined), []);
  useEffect(() => {
    const c = caixa.current, r = achados[onde];
    if (!c || !r) return;
    // Um código comprido rola por dentro antes da conversa.
    for (let e = r.startContainer.parentElement; e; e = e === c ? null : e.parentElement) {
      if (e !== c && e.scrollHeight <= e.clientHeight + 1) continue;
      const a = r.getBoundingClientRect(), b = e.getBoundingClientRect(), folga = Math.min(30, b.height / 5);
      if (a.top < b.top + folga || a.bottom > b.bottom - folga) e.scrollTop += a.top - b.top - b.height / 3;
    }
  }, [ida]);
  const andar = (passo: number) => { if (achados.length) { setQual((onde + passo + achados.length) % achados.length); irAteEle(); } };
  const fechar = () => useEstado.setState({ achar: 0 });
  return (
    <div className="achar" role="search">
      <input ref={campo} type="text" data-foco aria-label="Procurar nesta conversa" placeholder="Procurar nesta conversa" value={termo} maxLength={200} spellCheck={false} onChange={(e) => setTermo(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); andar(e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(); } }} />
      <span role="status">{termo.trim() && (achados.length ? `${onde + 1} de ${achados.length === MAX ? 'mais de ' : ''}${achados.length}` : 'Nada')}</span>
      <button aria-label="Anterior" title="Anterior (Shift+Enter)" disabled={!achados.length} onClick={() => andar(-1)}><Icone n="subir" /></button>
      <button className="desce" aria-label="Próximo" title="Próximo (Enter)" disabled={!achados.length} onClick={() => andar(1)}><Icone n="subir" /></button>
      <button aria-label="Fechar a busca" title="Fechar (Esc)" onClick={fechar}><Icone n="fechar" /></button>
    </div>
  );
}
