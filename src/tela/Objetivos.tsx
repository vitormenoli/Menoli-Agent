import { useState } from 'react';
import { comAPessoa, falarPrazo, faltam, feitos, MAX_PASSOS_DO_OBJETIVO, quandoAvanca, type Objetivo, type PassoDoObjetivo } from '../../nucleo/objetivos';
import { enviar, useEstado } from '../estado';
import { Texto } from './Texto';

const agir = (o: Objetivo, fazer: string, mais: { passo?: string; texto?: string } = {}): void => enviar({ tipo: 'acao', nome: 'mudar_objetivo', args: { objetivo: o.id, fazer, ...mais } });
const dia = (iso: string): string => new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });

function Passo({ o, p }: { o: Objetivo; p: PassoDoObjetivo }) {
  const feito = p.situacao === 'feito', sua = !feito && (p.situacao === 'esperando' || p.de === 'pessoa');
  return (
    <li className={feito ? 'feito' : sua ? 'sua' : ''}>
      <label>
        <input type="checkbox" checked={feito} disabled={o.estado === 'concluido'} onChange={() => agir(o, feito ? 'passo_aberto' : 'passo_feito', { passo: p.id })} />
        <span>{p.texto}{sua && <b>{p.de === 'pessoa' ? 'É com você' : 'Preciso de você'}</b>}</span>
      </label>
      {p.nota && p.nota !== p.texto && <p>{p.nota}</p>}
    </li>
  );
}

function Um({ o, trabalhando, avanca }: { o: Objetivo; trabalhando: boolean; avanca: boolean }) {
  const [aberto, setAberto] = useState(o.estado === 'andando');
  const [texto, setTexto] = useState('');
  const [apagando, setApagando] = useState(false);
  const [passo, setPasso] = useState<string | null>(null);
  const agora = new Date(), n = feitos(o), total = o.passos.length, falta = faltam(o, agora), vivo = o.estado !== 'concluido';
  const dela = vivo ? comAPessoa(o).length : 0;
  const linha = [
    o.estado === 'concluido' ? `Concluído${o.fim ? ` em ${dia(o.fim)}` : ''}` : o.estado === 'pausado' ? 'Pausado' : '',
    total ? `${n} de ${total} ${total === 1 ? 'passo' : 'passos'}` : 'Ainda sem passos', vivo ? falarPrazo(o, agora) : '',
  ].filter(Boolean).join(', ');
  return (
    <li className={`objetivo ${o.estado}`}>
      <h3><button aria-expanded={aberto} onClick={() => setAberto(!aberto)}>{o.titulo}</button></h3>
      <p className={vivo && falta !== null && falta <= 2 ? 'como-vai perto' : 'como-vai'}>{linha}</p>
      {total > 0 && vivo && <div className="barra-do-objetivo" role="progressbar" aria-label={`Passos de ${o.titulo}`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={n}><i style={{ width: `${(n / total) * 100}%` }} /></div>}
      {trabalhando ? <p className="agora" role="status">Estou trabalhando nisso agora.</p> : dela > 0 && !aberto && <p className="agora sua">{dela === 1 ? 'Um passo espera por você.' : `${dela} passos esperam por você.`}</p>}
      {aberto && (
        <>
          {total > 0 && <ul className="passos-do-objetivo">{o.passos.map((p) => <Passo key={p.id} o={o} p={p} />)}</ul>}
          {passo !== null
            ? (
              <form className="junto" onSubmit={(e) => { e.preventDefault(); if (passo.trim()) agir(o, 'novo_passo', { texto: passo.trim() }); setPasso(null); }}>
                <input autoFocus value={passo} maxLength={300} aria-label="Passo novo" placeholder="Comece com “você:” se o passo for seu" onChange={(e) => setPasso(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setPasso(null); } }} />
                <button disabled={!passo.trim()}>Pôr</button>
              </form>
            )
            : vivo && total < MAX_PASSOS_DO_OBJETIVO && <button className="link" onClick={() => setPasso('')}>Pôr um passo</button>}
          {o.diario.length > 0 && (
            <details className="diario-do-objetivo">
              <summary>O que já aconteceu</summary>
              <ol>{[...o.diario].reverse().map((d, i) => <li key={`${d.quando}-${i}`}><small>{dia(d.quando)}, {d.por === 'pessoa' ? 'você' : 'eu'}</small><Texto texto={d.texto} /></li>)}</ol>
            </details>
          )}
          {o.estado === 'andando' && (
            <form className="junto" onSubmit={(e) => { e.preventDefault(); if (texto.trim()) agir(o, 'contar', { texto: texto.trim() }); setTexto(''); }}>
              <input value={texto} maxLength={800} aria-label={`Novidade sobre ${o.titulo}`} placeholder="Conte uma novidade" onChange={(e) => setTexto(e.target.value)} />
              <button disabled={!texto.trim() || trabalhando}>Contar</button>
            </form>
          )}
          {vivo && avanca && <p className="dica">{o.estado === 'pausado' ? 'Parado até você retomar.' : o.quando ? `Eu avanço sozinho ${quandoAvanca(o)}.` : 'Só avanço quando você pedir.'}</p>}
          {apagando
            ? <p className="botoes"><button onClick={() => setApagando(false)}>Não apagar</button><button className="para" onClick={() => agir(o, 'apagar')}>Apagar de vez</button></p>
            : (
              <p className="botoes">
                {o.estado === 'andando' && avanca && (trabalhando ? <button className="para" onClick={() => agir(o, 'parar')}>Parar</button> : <button onClick={() => agir(o, 'avancar')}>Avançar agora</button>)}
                {vivo && <button onClick={() => agir(o, 'concluir')}>Concluir</button>}
                {o.estado === 'andando' ? <button onClick={() => agir(o, 'pausar')}>Pausar</button> : <button onClick={() => agir(o, 'retomar')}>Retomar</button>}
                <button onClick={() => setApagando(true)}>Apagar</button>
              </p>
            )}
        </>
      )}
    </li>
  );
}

function Novo({ aoFechar }: { aoFechar: () => void }) {
  const [titulo, setTitulo] = useState('');
  const [ate, setAte] = useState('');
  const hoje = new Date();
  const minimo = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
  const pronto = titulo.trim().length > 2;
  return (
    <form className="novo-objetivo" onSubmit={(e) => { e.preventDefault(); if (!pronto) return; enviar({ tipo: 'acao', nome: 'criar_objetivo', args: { titulo: titulo.trim(), ...(ate ? { ate } : {}) } }); aoFechar(); }}>
      <label>O que você quer alcançar?<input autoFocus value={titulo} maxLength={120} placeholder="Vender o carro" onChange={(e) => setTitulo(e.target.value)} /></label>
      <label>Até quando? Pode deixar vazio.<input type="date" value={ate} min={minimo} onChange={(e) => setAte(e.target.value)} /></label>
      <p className="botoes"><button type="button" onClick={aoFechar}>Cancelar</button><button className="principal" disabled={!pronto}>Criar objetivo</button></p>
    </form>
  );
}

const ORDEM: Record<Objetivo['estado'], number> = { andando: 0, pausado: 1, concluido: 2 };

/** O que leva dias: cada objetivo com os passos, quem faz cada um e o que já aconteceu. */
export function Objetivos() {
  const { lista, andando, avanca } = useEstado((s) => s.retrato!.objetivos);
  const [criando, setCriando] = useState(false);
  const todos = [...lista].sort((a, b) => ORDEM[a.estado] - ORDEM[b.estado] || (a.ate || '9').localeCompare(b.ate || '9'));
  return (
    <div className="quadro objetivos">
      {criando ? <Novo aoFechar={() => setCriando(false)} /> : <p className="botoes"><button onClick={() => setCriando(true)}>Novo objetivo</button></p>}
      {todos.length > 0
        ? <ul>{todos.map((o) => <Um key={o.id} o={o} trabalhando={andando.includes(o.id)} avanca={avanca} />)}</ul>
        : !criando && <div className="nada-no-quadro"><p>Nenhum objetivo ainda.</p><p>{avanca ? 'Aqui fica o que leva dias. Eu divido em passos, faço a minha parte sozinho e te chamo quando precisar de você. Diga, por exemplo: “quero vender meu carro até o fim do mês”.' : 'Aqui fica o que leva dias, com os passos de cada coisa. Diga, por exemplo: “quero vender meu carro até o fim do mês”.'}</p></div>}
    </div>
  );
}
