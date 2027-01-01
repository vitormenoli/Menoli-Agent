import { useEffect, useState } from 'react';
import { avisoDeSilencio, tempoDaChamada } from '../../nucleo/chamada';
import { destinoDaTarefa, type TarefaDaReuniao } from '../../nucleo/reuniao';
import { encerrarChamada, mudoDaChamada, ocupadoNaChamada } from '../chamada';
import { acao, useEstado } from '../estado';
import type { ControleDeVoz } from '../voz/controle';
import { Icone } from './Icones';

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

const detalhes = (t: TarefaDaReuniao) => [t.quem, t.prazo].filter(Boolean).join(', ');
const noDia = (iso: string) => new Date(iso).toLocaleString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Nada é criado sem o clique. Quando o item já está na lista da pessoa, os botões dele somem. */
function Item({ t, fim }: { t: TarefaDaReuniao; fim: number }) {
  const d = destinoDaTarefa(t, new Date(fim), new Date());
  const tarefa = t.quem && !/^voc[eê]$/i.test(t.quem) ? `${t.texto} (${t.quem})` : t.texto;
  const textos = [d.args.texto, tarefa];
  const virou = useEstado((s) => (s.retrato?.lembretes.some((x) => textos.includes(x.texto)) ? 'Já é um lembrete' : s.retrato?.tarefas.some((x) => textos.includes(x.texto)) ? 'Já está nas suas tarefas' : ''));
  return (
    <li>
      <span>{t.texto}{detalhes(t) && <small>{detalhes(t)}</small>}</span>
      {virou ? <small role="status">{virou}</small> : <div>
        {d.acao === 'criar_lembrete' && <button onClick={() => acao(d.acao, d.args)}>Criar lembrete, {noDia(d.args.quando)}</button>}
        <button onClick={() => acao('criar_tarefa', { texto: d.acao === 'criar_tarefa' ? d.args.texto : tarefa })}>Criar tarefa</button>
      </div>}
    </li>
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
          {resumo.tarefas.length > 0 && <><h3>Ficou para fazer</h3><ul className="a-fazer">{resumo.tarefas.map((t, i) => <Item key={i} t={t} fim={r.fim} />)}</ul></>}
          {resumo.duvidas.length > 0 && <><h3>Sem resposta</h3><ul>{resumo.duvidas.map((d, i) => <li key={i}>{d}</li>)}</ul></>}
          <p className="dica">Feito pela IA. Confira antes de usar. Este resumo some quando você fechar.</p>
        </>}
      </div>
    </section>
  );
}
