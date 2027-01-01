import { useEffect, useMemo, useState } from 'react';
import { falarQuando } from '../../nucleo/datas';
import { oQueVem, TETOS, type Proximo } from '../../nucleo/sozinho';
import { acao, useEstado } from '../estado';

const mexer = (fazer: string, mais: { ate?: string; limite?: number } = {}): void => acao('trabalho_sozinho', { fazer, ...mais });
const PAUSAS = [{ nome: '1 hora', ate: 'por 1 hora' }, { nome: 'Até amanhã', ate: 'até amanhã' }, { nome: 'Até eu mandar', ate: '' }];
const TIPO: Record<Proximo['de'], string> = { rotina: 'Rotina', ronda: '', objetivo: 'Objetivo', painel: 'Painel', pagina: 'Página vigiada', lista: '' };

function abrir(p: Proximo): void {
  if (p.de === 'objetivo') useEstado.setState({ acompanhar: 'objetivos' });
  else if (p.de === 'ronda') useEstado.setState({ acompanhar: 'ronda' });
  else if (p.de === 'painel') useEstado.setState({ acompanhar: 'paineis', painelAberto: p.alvo ?? '' });
  else document.getElementById('sua-lista')?.scrollIntoView({ block: 'start' });
}

function Um({ p, agora }: { p: Proximo; agora: Date }) {
  return (
    <li>
      <span>
        {p.de === 'pagina' ? <a href={p.alvo} target="_blank" rel="noreferrer">{p.titulo}</a> : p.de === 'rotina' ? <b>{p.titulo}</b> : <button onClick={() => abrir(p)}>{p.titulo}</button>}
        <small>{[TIPO[p.de], p.dito].filter(Boolean).join(', ')}</small>
      </span>
      {p.quando && <em>{falarQuando(new Date(p.quando), agora)}</em>}
    </li>
  );
}

/** Tudo que ele começa sem ninguém pedir, com um lugar só para parar e para guardar o limite da IA. */
export function Sozinho({ aberto }: { aberto: boolean }) {
  const r = useEstado((s) => s.retrato)!, s = r.sozinho;
  const [vendo, setVendo] = useState(aberto);
  useEffect(() => { if (aberto) setVendo(true); }, [aberto]);
  const agora = new Date(), minuto = Math.floor(+agora / 60_000);
  const l = useMemo(() => (s ? oQueVem(r, new Date()) : []), [r, s, minuto]);
  if (!s || (!l.length && !s.espera && !vendo)) return null;
  const parado = s.espera?.por === 'folga', primeiro = l.find((x) => x.quando);
  return (
    <section className={`por-conta${parado ? ' parado' : ''}`} aria-label="O que eu faço sozinho">
      <h3>O que eu faço sozinho{l.length > 0 && <span>{l.length}</span>}</h3>
      <p role="status">{s.espera?.texto ?? (primeiro ? `A próxima: ${primeiro.titulo}, ${falarQuando(new Date(primeiro.quando), agora)}.` : l.length ? 'Nada com hora marcada.' : 'Nada. Eu só faço o que você pede.')}</p>
      <p className="botoes">
        {parado && <button className="principal" onClick={() => mexer('voltar')}>Voltar agora</button>}
        <button aria-expanded={vendo} onClick={() => { setVendo(!vendo); if (aberto) useEstado.setState({ acompanhar: 'tarefas' }); }}>{vendo ? 'Esconder' : parado ? 'Ver o que está parado' : 'Ver e pausar'}</button>
      </p>
      {vendo && (
        <div className="tudo-sozinho">
          {l.length > 0 && <ul>{l.slice(0, 60).map((p) => <Um key={`${p.de}-${p.id}`} p={p} agora={agora} />)}</ul>}
          {!parado && l.length > 0 && <div className="pausas" role="group" aria-label="Pausar tudo"><span>Pausar tudo</span>{PAUSAS.map((p) => <button key={p.nome} onClick={() => mexer('pausar', p.ate ? { ate: p.ate } : {})}>{p.nome}</button>)}</div>}
          <label className="guardar-limite">
            <span>Guardar o limite da IA para você<small>Passando disto, eu não começo ronda, objetivo, busca de painel nem tarefa da lista. Vale para a IA que diz quanto você já usou.</small></span>
            <select value={s.teto} onChange={(e) => mexer('limite', { limite: Math.round(Number(e.target.value) * 100) })}>{TETOS.map((t) => <option key={t} value={t}>{t === 1 ? 'Não guardar' : `Em ${Math.round(t * 100)}%`}</option>)}</select>
          </label>
          <p className="dica">Na pausa, o que já começou termina, e os seus lembretes e compromissos continuam avisando.</p>
        </div>
      )}
    </section>
  );
}
