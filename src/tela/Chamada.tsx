import { useEffect, useState } from 'react';
import { avisoDeSilencio, tempoDaChamada } from '../../nucleo/chamada';
import { encerrarChamada, mudoDaChamada, ocupadoNaChamada } from '../chamada';
import { useEstado } from '../estado';
import type { ControleDeVoz } from '../voz/controle';
import { Icone } from './Icones';
import { ParaFazer } from './ParaFazer';

/** O microfone está aberto sem precisar do nome, e isso fica escrito na tela até acabar. */
export function FaixaChamada({ voz }: { voz: ControleDeVoz }) {
  const c = useEstado((s) => s.chamada);
  const mudoGeral = useEstado((s) => s.retrato?.config.voz.mutado === true);
  const pelaInternet = useEstado((s) => s.retrato?.config.voz.ouvir === 'navegador');
  const [agora, setAgora] = useState(Date.now);
  const aberta = c !== null;
  useEffect(() => {
    if (!aberta) return;
    setAgora(Date.now());
    const r = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(r);
  }, [aberta]);
  if (!c) return null;
  const mudo = c.mudo || mudoGeral, faltam = avisoDeSilencio(c, ocupadoNaChamada(), agora);
  return (
    <div className={`gravando em-chamada${mudo ? ' parada' : ''}`} role="region" aria-label="Chamada por voz">
      <i /><span><b>Chamada</b><time>{tempoDaChamada(agora - c.desde)}</time><span role="status">{faltam ? `Ninguém falou. Encerro em ${faltam} s` : mudo ? 'Microfone no mudo' : pelaInternet ? 'Pode falar. Sua voz passa pelo serviço do navegador' : 'Pode falar, sem dizer o nome'}</span></span>
      <button onClick={() => (mudo ? voz.mutar(false) : mudoDaChamada(true))}>{mudo ? 'Ligar o microfone' : 'Mudo'}</button>
      <button onClick={() => { voz.falante.calar(); encerrarChamada('pessoa'); }}>Encerrar</button>
    </div>
  );
}

export function ResumoDaChamada() {
  const r = useEstado((s) => s.resumoDaChamada);
  if (!r) return null;
  const { resposta } = r, resumo = resposta && 'resumo' in resposta ? resposta.resumo : null;
  const porque = r.porque === 'silencio' ? ' Encerrei porque ninguém falou por 3 minutos.' : r.porque === 'tempo' ? ' Encerrei porque chegou ao limite de 2 horas.' : '';
  return (
    <section className="resumo-chamada" aria-label="Resumo da chamada" aria-busy={!resposta}>
      <header><h2>Resumo da chamada</h2><button aria-label="Fechar o resumo" onClick={() => useEstado.setState({ resumoDaChamada: null })}><Icone n="fechar" /></button></header>
      <div className="rolar">
        <p className="dica">Durou {tempoDaChamada(r.durou)}.{porque}</p>
        {!resposta && <p role="status">Resumindo...</p>}
        {resposta && 'sem' in resposta && <p role="status">{resposta.texto}</p>}
        {resumo && <>
          <p>{resumo.frase}</p>
          {resumo.decisoes.length > 0 && <><h3>Decidido</h3><ul>{resumo.decisoes.map((d, i) => <li key={i}>{d}</li>)}</ul></>}
          {resumo.tarefas.length > 0 && <><h3>Ficou para fazer</h3><ul className="a-fazer">{resumo.tarefas.map((t, i) => <ParaFazer key={i} t={t} fim={r.fim} />)}</ul></>}
          {resumo.duvidas.length > 0 && <><h3>Sem resposta</h3><ul>{resumo.duvidas.map((d, i) => <li key={i}>{d}</li>)}</ul></>}
          <p className="dica">Feito pela IA. Confira antes de usar. Este resumo some quando você fechar.</p>
        </>}
      </div>
    </section>
  );
}
