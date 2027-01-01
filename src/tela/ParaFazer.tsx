import { destinoDaTarefa, type TarefaDaReuniao } from '../../nucleo/reuniao';
import { acao, useEstado } from '../estado';

const detalhes = (t: TarefaDaReuniao) => [t.quem, t.prazo].filter(Boolean).join(', ');
const noDia = (iso: string) => new Date(iso).toLocaleString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Uma tarefa que saiu de uma conversa gravada, com a data contada a partir de quando ela acabou. Nada é criado sem o clique. Quando o item já está na lista da pessoa, os botões dele somem. */
export function ParaFazer({ t, fim }: { t: TarefaDaReuniao; fim: number }) {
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
