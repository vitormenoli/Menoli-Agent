import { useEffect, useRef, useState } from 'react';
import { daBolinha, haQuanto, nivelDoLimite, nomeDaJanela, PALAVRA_DO_NIVEL, porCento, quandoFalado, venceu, type Limite } from '../../nucleo/limites';
import type { ResumoProvedor } from '../../nucleo/protocolo';
import { enviar, useEstado } from '../estado';

const nomeCurto = (nome: string) => nome.replace(/ \((?:CLI|API)\)$/, '');
/** Dá para usar agora e não roda neste PC. */
const temLimite = (p: ResumoProvedor) => p.grupo !== 'local' && (p.grupo === 'agente' ? p.instalado : p.chave === 'obrigatoria' ? p.temChave : Boolean(p.modelo));

function Anel({ raio, l, agora }: { raio: number; l: Limite | null; agora: number }) {
  if (!l) return null;
  const volta = 2 * Math.PI * raio;
  const cheio = venceu(l, agora) ? 0 : l.usado * volta;
  return <g className={`anel ${venceu(l, agora) ? 'normal' : nivelDoLimite(l.usado)}`}><circle cx="24" cy="24" r={raio} />{cheio > 0 && <circle className="cheio" cx="24" cy="24" r={raio} strokeDasharray={`${cheio} ${volta}`} transform="rotate(-90 24 24)" />}</g>;
}

function Linha({ l, agora }: { l: Limite; agora: number }) {
  const velho = venceu(l, agora);
  const nivel = velho ? 'normal' : nivelDoLimite(l.usado);
  return (
    <li className={nivel}>
      <span>{nomeDaJanela(l)}</span>
      <b>{velho ? 'Já renovou' : `${porCento(l.usado)} usado${PALAVRA_DO_NIVEL[nivel] && `, ${PALAVRA_DO_NIVEL[nivel]}`}`}</b>
      <i role="presentation"><em style={{ width: velho ? 0 : porCento(l.usado) }} /></i>
      <small>{velho ? 'O número novo chega na próxima leitura.' : l.renovaEm ? `Renova ${quandoFalado(l.renovaEm, agora)}` : 'Não diz quando renova'}</small>
      <small>Visto {haQuanto(l.vistoEm, agora)}</small>
    </li>
  );
}

/** Dois anéis no canto: a sessão por fora e a semana por dentro. O mouse em cima, ou um clique, abre a lista. */
export function BolinhaDosLimites() {
  const limites = useEstado((s) => s.retrato!.limites);
  const config = useEstado((s) => s.retrato!.config);
  const provedores = useEstado((s) => s.retrato!.provedores);
  const demo = useEstado((s) => s.retrato!.demonstracao);
  const [aberta, setAberta] = useState<'nao' | 'mouse' | 'clique'>('nao');
  const [agora, setAgora] = useState(() => Date.now());
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 20_000); return () => clearInterval(t); }, []);
  useEffect(() => { setAgora(Date.now()); }, [limites]);
  const vendo = aberta !== 'nao';
  useEffect(() => { if (vendo) enviar({ tipo: 'olhar_limites' }); }, [vendo]);
  useEffect(() => {
    if (aberta !== 'clique') return;
    const fora = (e: PointerEvent) => { if (!caixa.current?.contains(e.target as Node)) setAberta('nao'); };
    addEventListener('pointerdown', fora);
    return () => removeEventListener('pointerdown', fora);
  }, [aberta]);
  const b = config.limites.mostrar ? daBolinha(limites, config.cerebro) : null;
  if (!b) return null;
  const nome = nomeCurto(provedores.find((p) => p.id === b.provedor)?.nome ?? b.provedor);
  const principal = b.sessao ?? b.semana!;
  const conta = (l: Limite) => `${nomeDaJanela(l).toLowerCase()} ${venceu(l, agora) ? 'já renovou' : `${porCento(l.usado)} usado`}`;
  const lista = provedores.filter((p) => temLimite(p) || limites.some((l) => l.provedor === p.id)).sort((x, y) => Number(y.id === b.provedor) - Number(x.id === b.provedor));
  return (
    <div ref={caixa} className={`limites ${config.limites.canto}`} onMouseEnter={() => setAberta((a) => (a === 'nao' ? 'mouse' : a))} onMouseLeave={() => setAberta((a) => (a === 'mouse' ? 'nao' : a))} onKeyDown={(e) => { if (e.key === 'Escape' && vendo) { e.stopPropagation(); setAberta('nao'); } }}>
      <button className="bolinha" aria-expanded={vendo} aria-label={`Limites do ${nome}: ${[b.sessao, b.semana].flatMap((l) => (l ? [conta(l)] : [])).join(', ')}`} onClick={() => setAberta((a) => (a === 'clique' ? 'nao' : 'clique'))}>
        <svg viewBox="0 0 48 48" aria-hidden="true"><Anel raio={21.5} l={principal} agora={agora} />{b.sessao && <Anel raio={16.5} l={b.semana} agora={agora} />}</svg>
        <span>{venceu(principal, agora) ? '0%' : porCento(principal.usado)}</span>
      </button>
      {vendo && (
        <section className="lista-de-limites" aria-label="Limites de uso">
          <h2>Limites de uso</h2>
          {demo && <p>Números de exemplo, só para mostrar como fica.</p>}
          {lista.map((p) => {
            const meus = limites.filter((l) => l.provedor === p.id);
            return <article key={p.id}><h3>{nomeCurto(p.nome)}{p.id === config.cerebro && <span>em uso</span>}</h3>{meus.length ? <ul>{meus.map((l) => <Linha key={`${l.janela}${l.medida ?? ''}`} l={l} agora={agora} />)}</ul> : <p>{p.tipo === 'opencode' || p.tipo === 'compativel' || p.tipo === 'anthropic' ? 'Não informou nenhum limite até agora.' : 'Ainda não informou.'}</p>}</article>;
          })}
        </section>
      )}
    </div>
  );
}
