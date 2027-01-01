import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { MAX_RESPOSTA, type RespostaDada } from '../../nucleo/perguntas';
import type { PedidoConfirmacao } from '../../nucleo/protocolo';
import { enviar } from '../estado';
import { Veu } from './Pecas';

/** Ele parou no meio do trabalho para perguntar. Um clique responde; por voz e escrevendo também vale. */
export function Escolha({ p, quantos }: { p: PedidoConfirmacao; quantos: number }) {
  const { opcoes, varias } = p.escolha!;
  const [marcadas, marcar] = useState<number[]>([]);
  const [texto, escrever] = useState('');
  const caixa = useRef<HTMLElement>(null);
  const desde = useRef(0);
  // O foco fica no cartão, e não em uma opção: quem estava digitando não escolhe sem querer.
  useEffect(() => { desde.current = Date.now(); caixa.current?.focus(); }, []);
  const responder = (r: RespostaDada | null) => { if (Date.now() - desde.current > 700) enviar({ tipo: 'confirmar', id: p.id, aceita: r !== null, ...r }); };
  const escrito = texto.trim();
  const clicar = (i: number) => {
    if (!varias) return responder({ marcadas: [i], ...(escrito ? { resposta: escrito } : {}) });
    marcar((m) => (m.includes(i) ? m.filter((x) => x !== i) : [...m, i]));
  };
  const andar = (e: KeyboardEvent<HTMLElement>) => {
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || !caixa.current) return;
    e.preventDefault();
    const todas = [...caixa.current.querySelectorAll<HTMLElement>('[data-opcao], input')];
    const agora = todas.indexOf(document.activeElement as HTMLElement);
    todas[e.key === 'ArrowDown' ? Math.min(agora + 1, todas.length - 1) : Math.max(agora - 1, 0)]?.focus();
  };
  return (
    <Veu aoSair={() => responder(null)}>
      <section ref={caixa} tabIndex={-1} className="confirmar perguntando" role="dialog" aria-modal="true" aria-labelledby="esc-t" onKeyDown={andar}>
        <h2 id="esc-t">{p.titulo}?</h2>
        {p.conversa && <p className="onde">Na conversa em segundo plano "{p.conversa}"</p>}
        {p.onde && <p className="onde">No seu PC, {p.onde}</p>}
        <div className="opcoes">
          {opcoes.map((o, i) => (
            <button key={o.nome} type="button" data-opcao onClick={() => clicar(i)} {...(varias ? { 'aria-pressed': marcadas.includes(i) } : {})}>
              <i aria-hidden="true">{varias && marcadas.includes(i) ? '✓' : i + 1}</i><span><b>{o.nome}</b>{o.detalhe && <small>{o.detalhe}</small>}</span>
            </button>
          ))}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); if (escrito || marcadas.length) responder({ ...(marcadas.length ? { marcadas } : {}), ...(escrito ? { resposta: escrito } : {}) }); }}>
          <input value={texto} maxLength={MAX_RESPOSTA} onChange={(e) => escrever(e.target.value)} placeholder={varias ? 'Marque quantas quiser, ou escreva' : 'Ou responda com as suas palavras'} aria-label="Responder com as suas palavras" />
          {(varias || escrito) && <button className="principal" disabled={!escrito && !marcadas.length}>Responder</button>}
        </form>
        <footer>
          {quantos > 0 && <small className="mais">{quantos === 1 ? 'Mais 1 pedido depois deste' : `Mais ${quantos} pedidos depois deste`}</small>}
          <button type="button" onClick={() => responder(null)}>Decide você</button>
        </footer>
        {!p.conversa && <i className="prazo" style={{ animationDuration: `${p.prazo ?? 600}s` }} />}
      </section>
    </Veu>
  );
}
