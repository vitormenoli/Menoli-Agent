import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PALAVRAS_POR_MINUTO, TELEPROMPTER, type OrdemDoTeleprompter } from '../../nucleo/teleprompter';
import { useEstado } from '../estado';
import { abrirTeleprompter, comoEsta, leitor, mandarNoTeleprompter, podeSeguir } from '../teleprompter';

/** Com a voz, a tela anda um pouco à frente do que foi ouvido e espera se a pessoa parar. */
const ADIANTE = 12;
const TECLAS: Record<string, OrdemDoTeleprompter> = { ArrowUp: 'rapido', ArrowDown: 'devagar', ArrowLeft: 'voltar', ArrowRight: 'avancar', Home: 'inicio', '+': 'maior', '=': 'maior', '-': 'menor', Escape: 'fechar' };

const Texto = memo(({ paragrafos }: { paragrafos: string[][] }) => <>{paragrafos.map((p, i) => <p key={i}>{p.map((w, k) => <span key={k}>{w} </span>)}</p>)}</>);

function telaCheia(sim: boolean): void {
  if (window.menoliApp?.telaCheia) window.menoliApp.telaCheia(sim);
  // No navegador, só um clique ou uma tecla pode pedir tela cheia. Falando, o roteiro ocupa a janela.
  else if (sim) void document.documentElement.requestFullscreen?.().catch(() => undefined);
  else if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
}

function Colar() {
  const [texto, setTexto] = useState('');
  return (
    <form className="colar-roteiro" onSubmit={(e) => { e.preventDefault(); if (texto.trim()) abrirTeleprompter('Texto colado', texto); }}>
      <label htmlFor="roteiro">Cole o seu roteiro. Ele não vai para nenhuma IA.</label>
      <textarea id="roteiro" autoFocus value={texto} onChange={(e) => setTexto(e.target.value)} />
      <div><button type="submit" disabled={!texto.trim()}>Usar este texto</button><button type="button" onClick={() => mandarNoTeleprompter('fechar')}>Fechar</button></div>
    </form>
  );
}

export function Teleprompter() {
  const t = useEstado((s) => s.teleprompter);
  const c = useEstado((s) => s.retrato?.config.teleprompter) ?? TELEPROMPTER;
  const segue = useEstado(() => podeSeguir());
  const folha = useRef<HTMLDivElement>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const aberto = t !== null;
  const [quieto, setQuieto] = useState(false);

  useEffect(() => { if (!aberto) return; telaCheia(true); return () => telaCheia(false); }, [aberto]);

  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent) => {
      const naCaixa = e.target instanceof HTMLTextAreaElement;
      if (useEstado.getState().confirmacao || e.ctrlKey || e.altKey || e.metaKey || (naCaixa && e.key !== 'Escape')) return;
      const ordem = e.code === 'Space' ? (useEstado.getState().teleprompter?.rolando ? 'pausar' : 'continuar') : e.key.toLowerCase() === 'e' ? (comoEsta().espelhar ? 'desespelhar' : 'espelhar') : TECLAS[e.key];
      if (!ordem) return;
      e.preventDefault();
      e.stopPropagation();
      if (!(e.repeat && e.code === 'Space')) mandarNoTeleprompter(ordem);
    };
    addEventListener('keydown', tecla, true);
    return () => removeEventListener('keydown', tecla, true);
  }, [aberto]);

  // Os controles somem enquanto rola, para não aparecerem no vidro, e voltam ao mexer o mouse.
  useEffect(() => {
    if (!t?.rolando) { setQuieto(false); return; }
    let r = 0;
    const mexeu = () => { setQuieto(false); clearTimeout(r); r = window.setTimeout(() => setQuieto(true), 2000); };
    mexeu();
    addEventListener('pointermove', mexeu);
    return () => { clearTimeout(r); removeEventListener('pointermove', mexeu); };
  }, [t?.rolando]);

  const pos = useRef(0);
  const alturas = useRef<number[]>([]);
  const mostrar = () => { if (folha.current) folha.current.style.transform = `translateY(${-pos.current}px)`; };
  // Letra, janela ou texto novo mudam as linhas: mede de novo e continua na mesma palavra.
  useLayoutEffect(() => {
    if (!t || !folha.current || !caixa.current) return;
    const medir = () => {
      if (!folha.current) return;
      alturas.current = [...folha.current.querySelectorAll('span')].map((s) => s.offsetTop);
      pos.current = alturas.current[Math.min(leitor.palavra, alturas.current.length - 1)] ?? 0;
      mostrar();
    };
    medir();
    const o = new ResizeObserver(medir);
    o.observe(caixa.current);
    return () => o.disconnect();
  }, [t?.paragrafos, t?.salto, c.tamanho]);

  useEffect(() => {
    if (!t?.rolando) return;
    let quadro = 0;
    let antes = performance.now();
    const passo = (agora: number) => {
      quadro = requestAnimationFrame(passo);
      const dt = Math.min(0.1, (agora - antes) / 1000);
      antes = agora;
      const a = alturas.current;
      if (!a.length || !folha.current) return;
      const porSegundo = (PALAVRAS_POR_MINUTO * c.velocidade) / 60;
      const fim = a.at(-1)!;
      if (c.seguirVoz && segue) {
        const alvo = Math.min(a.length - 1, Math.floor(leitor.ouvida + Math.min(ADIANTE, ((agora - leitor.ouvidaEm) / 1000) * porSegundo)));
        pos.current += (a[Math.max(0, alvo)]! - pos.current) * (1 - Math.exp(-dt * 2.5));
      } else pos.current = Math.min(fim, pos.current + (fim / a.length) * porSegundo * dt);
      while (leitor.palavra < a.length - 1 && a[leitor.palavra + 1]! <= pos.current + 1) leitor.palavra++;
      while (leitor.palavra > 0 && a[leitor.palavra]! > pos.current + 1) leitor.palavra--;
      mostrar();
      if (!(c.seguirVoz && segue) && pos.current >= fim) mandarNoTeleprompter('pausar');
    };
    quadro = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(quadro);
  }, [t?.rolando, c.velocidade, c.seguirVoz, segue]);

  if (!t) return null;
  const botao = (ordem: OrdemDoTeleprompter, nome: string, texto = nome, marcado?: boolean) => <button aria-label={nome} title={nome} {...(marcado === undefined ? {} : { 'aria-pressed': marcado })} onClick={(e) => { e.currentTarget.blur(); mandarNoTeleprompter(ordem); }}>{texto}</button>;
  return (
    <div className={`teleprompter${quieto ? ' quieto' : ''}`} role="dialog" aria-label={`Teleprompter: ${t.titulo}`} ref={caixa}>
      {!t.paragrafos.length ? <Colar /> : <>
        <div className="janela-do-roteiro" style={{ fontSize: `${(3.4 * c.tamanho).toFixed(2)}rem`, ...(c.espelhar ? { transform: 'scaleX(-1)' } : {}) }}>
          <i className="linha-de-leitura" />
          <div className="folha" ref={folha}><Texto paragrafos={t.paragrafos} /></div>
        </div>
        <div className="controles">
          {t.rolando ? botao('pausar', 'Pausar (espaço)', 'Pausar') : botao('continuar', 'Rolar (espaço)', 'Rolar')}
          {botao('inicio', 'Voltar ao começo', 'Começo')}
          <span>{botao('devagar', 'Mais devagar (seta para baixo)', '−')}<small>Velocidade {Math.round(c.velocidade * 100)}%</small>{botao('rapido', 'Mais rápido (seta para cima)', '+')}</span>
          <span>{botao('menor', 'Letra menor', '−')}<small>Letra {Math.round(c.tamanho * 100)}%</small>{botao('maior', 'Letra maior', '+')}</span>
          {botao(c.espelhar ? 'desespelhar' : 'espelhar', 'Espelhar (E)', 'Espelhar', c.espelhar)}
          {botao(c.seguirVoz ? 'nao_seguir' : 'seguir', 'Seguir a minha voz', 'Seguir a minha voz', c.seguirVoz)}
          {botao('fechar', 'Fechar (Esc)', 'Fechar')}
          {c.seguirVoz && !segue && <small className="falta">Para seguir a sua voz, ligue em Configurações, na aba Voz, a escuta do aplicativo e "Chamar pelo nome". Por enquanto, rolo pela velocidade.</small>}
        </div>
      </>}
    </div>
  );
}
