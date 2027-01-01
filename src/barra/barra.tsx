import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import '../estilo.css';
import './barra.css';
import { BARRA_VAZIA, MAX_NA_BARRA, type EstadoDaBarra } from '../../nucleo/barra';
import { Icone } from '../tela/Icones';
import { copiarTexto, Texto } from '../tela/Texto';
import { pintorDe } from '../mini/personagem';

const ponte = window.menoliBarra;
const LADO = 40;

/** O corpo que a pessoa escolheu. Só se mexe com a barra aberta. */
function Corpo({ e }: { e: EstadoDaBarra }) {
  const tela = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = tela.current!.getContext('2d')!;
    const escala = devicePixelRatio || 1;
    tela.current!.width = tela.current!.height = Math.round(LADO * escala);
    const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pintor = pintorDe(e.forma, e.pecas);
    let volta: ReturnType<typeof setTimeout> | undefined;
    const quadro = () => {
      clearTimeout(volta);
      c.setTransform(escala, 0, 0, escala, 0, 0);
      const t = calmo ? 1 : performance.now() / 1000;
      pintor.pintar(c, LADO, e.estado, e.cor, t);
      const falta = document.hidden || calmo ? null : pintor.espera(e.estado, t);
      if (falta !== null) volta = setTimeout(quadro, falta * 1000);
    };
    quadro();
    document.addEventListener('visibilitychange', quadro);
    return () => { clearTimeout(volta); document.removeEventListener('visibilitychange', quadro); };
  }, [e.forma, e.pecas, e.estado, e.cor]);
  return <canvas ref={tela} className="corpo" aria-hidden="true" />;
}

function Barra() {
  const [e, setE] = useState<EstadoDaBarra>(BARRA_VAZIA);
  const [texto, setTexto] = useState('');
  const [copiado, setCopiado] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);
  const caixa = useRef<HTMLElement>(null);
  const lida = useRef<HTMLDivElement>(null);
  const andando = e.etapa === 'fazendo' || e.etapa === 'fila';
  useEffect(() => {
    ponte?.aoMudar(setE);
    ponte?.aoAbrir(() => { campo.current?.focus(); campo.current?.select(); });
  }, []);
  useEffect(() => { document.documentElement.dataset.tema = e.tema; }, [e.tema]);
  useLayoutEffect(() => { const c = campo.current!; c.style.height = 'auto'; c.style.height = `${c.scrollHeight}px`; }, [texto]);
  // A janela tem o tamanho do que há para mostrar.
  useLayoutEffect(() => {
    const medir = () => ponte?.mandar({ tipo: 'altura', px: Math.ceil(caixa.current!.getBoundingClientRect().height) + 32 });
    document.documentElement.style.setProperty('--alto', `${Math.round(screen.availHeight * 0.42)}px`);
    const olho = new ResizeObserver(medir);
    olho.observe(caixa.current!);
    return () => olho.disconnect();
  }, []);
  useEffect(() => { setCopiado(false); lida.current?.scrollTo({ top: andando ? 1e6 : 0 }); }, [e.resposta, andando]);
  const mandar = () => {
    if (!texto.trim() || !e.ligado || e.chama === 'cartao') return;
    ponte?.mandar({ tipo: 'pedir', texto });
    setTexto('');
  };
  const resposta = e.resposta !== '';
  return (
    <main ref={caixa} className="barra" onKeyDown={(x) => { if (x.key === 'Escape' && !x.nativeEvent.isComposing) { x.preventDefault(); ponte?.mandar({ tipo: 'fechar' }); } }}>
      <form onSubmit={(x) => { x.preventDefault(); mandar(); }}>
        <Corpo e={e} />
        <textarea ref={campo} rows={1} autoFocus value={texto} maxLength={MAX_NA_BARRA} aria-label={`Mensagem para ${e.nome}`}
          placeholder={e.etapa === 'pronta' ? 'Peça mais alguma coisa' : `O que o ${e.nome} faz agora?`} onChange={(x) => setTexto(x.target.value)}
          onKeyDown={(x) => { if (x.key === 'Enter' && !x.shiftKey && !x.nativeEvent.isComposing) { x.preventDefault(); mandar(); } }} />
        <button className="enviar" aria-label={andando ? 'Pôr na fila' : 'Enviar'} disabled={!texto.trim() || !e.ligado || e.chama === 'cartao'}><Icone n="enviar" /></button>
      </form>
      {!e.ligado && <p className="linha" role="alert">Estou me conectando ao programa.</p>}
      {e.chama === 'cartao' && <p className="linha" role="alert">Preciso da sua resposta antes de continuar. <button onClick={() => ponte?.mandar({ tipo: 'conversa' })}>Ver o pedido</button></p>}
      {e.pergunta && <section className="troca">
        <p className="pedido">{e.pergunta}</p>
        {resposta && <div ref={lida} className={`resposta${e.etapa === 'erro' ? ' com-erro' : ''}`} role="status" tabIndex={0}><Texto texto={e.resposta} /></div>}
        {andando && <p className="passo" role="status">{e.passo || 'Pensando'}<i /></p>}
      </section>}
      {e.pergunta && <footer>
        {andando && e.etapa !== 'fila' && <button onClick={() => ponte?.mandar({ tipo: 'parar' })}>Parar</button>}
        {!andando && resposta && <button onClick={() => { if (copiarTexto(e.resposta)) setCopiado(true); }}>{copiado ? 'Copiado' : 'Copiar'}</button>}
        <button onClick={() => ponte?.mandar({ tipo: 'conversa' })}>Abrir a conversa</button>
        <small>{andando ? 'Esc fecha, e eu continuo' : 'Esc fecha'}</small>
      </footer>}
    </main>
  );
}

createRoot(document.getElementById('raiz')!).render(<Barra />);
