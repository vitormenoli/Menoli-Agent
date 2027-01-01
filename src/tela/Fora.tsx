import { useEffect, useMemo } from 'react';
import { contarNovidades, desdeQuando, GRUPOS_DE_NOVIDADE, novidades, type Novidade } from '../../nucleo/fora';
import type { Retrato } from '../../nucleo/protocolo';
import { enviar, useEstado } from '../estado';
import { Icone } from './Icones';

const UM_MINUTO = 60_000;
/** Conta para ele que tem alguém na frente da janela, no máximo uma vez por minuto. Não diz o que a pessoa fez. */
export function useEstouAqui(): void {
  useEffect(() => {
    let ultima = 0;
    const aqui = (): void => { const agora = Date.now(); if (agora - ultima < UM_MINUTO || document.hidden) return; ultima = agora; enviar({ tipo: 'presente' }); };
    const sinais = ['pointerdown', 'pointermove', 'keydown', 'focus'] as const;
    for (const s of sinais) window.addEventListener(s, aqui, { capture: true, passive: true });
    return () => { for (const s of sinais) window.removeEventListener(s, aqui, { capture: true }); };
  }, []);
}

const listar = (r: Retrato): Novidade[] => (r.fora ? novidades(r, new Date(r.fora.desde), new Date(r.fora.ate)) : []);
const jaVi = (): void => enviar({ tipo: 'presente', vi: true });

/** Uma linha quando a pessoa volta e algo aconteceu. */
export function FaixaDeFora() {
  const r = useEstado((s) => s.retrato)!, vendo = useEstado((s) => s.acompanhar === 'tarefas');
  const l = useMemo(() => listar(r), [r]);
  if (!l.length || vendo) return null;
  return (
    <div className="sem-censura versao-nova de-volta" role="status">
      <span><b>Enquanto você estava fora</b>{contarNovidades(l)}</span>
      <div><button className="principal" onClick={() => useEstado.setState({ acompanhar: 'tarefas', previa: null, atelie: '', janela: 'nenhuma' })}>Ver</button><button className="so-icone" aria-label="Já vi" title="Já vi" onClick={jaVi}><Icone n="fechar" /></button></div>
    </div>
  );
}

function abrir(n: Novidade): void {
  if (n.de === 'conversa') enviar({ tipo: 'conversa', fazer: 'abrir', id: n.alvo! });
  else if (n.de === 'objetivos' || n.de === 'ronda') useEstado.setState({ acompanhar: n.de });
  else if (n.de === 'acoes') useEstado.setState({ janela: 'historico', buscaDeAcoes: '', acoes: null });
  else if (n.de === 'lista') { useEstado.setState({ adiantoAberto: n.id.replace(/^lista-/, '') }); document.getElementById('sua-lista')?.scrollIntoView({ block: 'start' }); }
}
const LUGAR: Partial<Record<Novidade['de'], string>> = { conversa: 'Abrir a conversa', objetivos: 'Abrir o objetivo', ronda: 'Abrir a ronda', acoes: 'Ver as ações', lista: 'Ler' };

/** O que mudou sem ela por perto, no alto da aba Tarefas. */
export function Fora() {
  const r = useEstado((s) => s.retrato)!;
  const l = useMemo(() => listar(r), [r]);
  if (!r.fora || !l.length) return null;
  return (
    <section className="de-fora" aria-label="Enquanto você estava fora">
      <header><h3>Enquanto você estava fora<span>{`desde ${desdeQuando(new Date(r.fora.desde), new Date()).replace(/^às /, 'as ')}`}</span></h3><button onClick={jaVi}>Já vi</button></header>
      {GRUPOS_DE_NOVIDADE.map(({ grupo, nome }) => {
        const daqui = l.filter((x) => x.grupo === grupo);
        return daqui.length > 0 && (
          <div key={grupo} className={`grupo-de-fora ${grupo}`}>
            <h4>{nome}</h4>
            <ul>
              {daqui.map((n) => (
                <li key={`${n.de}-${n.id}`}>
                  <b>{n.titulo}</b>{n.texto && <p>{n.texto}</p>}
                  {n.de === 'pagina' ? <a href={n.alvo} target="_blank" rel="noreferrer">Abrir a página</a> : LUGAR[n.de] && <button className="link" onClick={() => abrir(n)}>{LUGAR[n.de]}</button>}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
