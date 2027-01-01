import { dizerVem, falarPc, lembrarQuando, type Falta, type QueFecha } from '../../nucleo/fechamento';
import { falarQuando } from '../../nucleo/datas';
import { falarMinutos } from '../../nucleo/foco';
import { acao, dizer, useEstado } from '../estado';
import { NoTempo } from './MeusPaineis';
import { lerAdiantado } from './SuaLista';

const dois = (n: number): string => String(n).padStart(2, '0');
/** Sem fuso: a ferramenta entende como a hora daqui. */
const local = (d: Date): string => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}T${dois(d.getHours())}:${dois(d.getMinutes())}:00`;
const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];

/** O que fazer com uma tarefa que ficou. O estado vem da lista de verdade, e não da hora em que o dia foi fechado. */
function Resolver({ f, que }: { f: Falta; que: QueFecha }) {
  const t = useEstado((s) => s.retrato?.tarefas.find((x) => x.id === f.id));
  const lembrete = useEstado((s) => s.retrato?.lembretes.find((l) => !l.avisado && !l.cada && l.texto === t?.texto)?.quando);
  const adiantar = useEstado((s) => s.retrato?.adiantar);
  if (!f.id) return null;
  if (!t) return <small role="status">Saiu da lista</small>;
  if (t.feita) return <small role="status" className="feita">Feita</small>;
  const agora = new Date(), quando = lembrarQuando(que, agora), indo = adiantar && (adiantar.fazendo === t.id || adiantar.fila.includes(t.id));
  return (
    <span className="o-que-fazer">
      <button onClick={() => acao('concluir_tarefa', { texto: t.texto })} aria-label={`Já fiz: ${t.texto}`}>Já fiz</button>
      {lembrete ? <small role="status">Lembro {falarQuando(new Date(lembrete), agora)}</small> : <button onClick={() => acao('criar_lembrete', { texto: t.texto, quando: local(quando) })} aria-label={`Me lembra de ${t.texto}, ${falarQuando(quando, agora)}`}>Me lembra {falarQuando(quando, agora)}</button>}
      {adiantar && (t.adianto?.estado === 'pronto' ? <button onClick={() => lerAdiantado(t.id)}>Ler o que adiantei</button>
        : indo ? <small role="status">Estou adiantando</small>
        : <button onClick={() => acao('adiantar_tarefa', { fazer: 'uma', tarefa: t.texto })} aria-label={`Deixa comigo: ${t.texto}`} title="Eu adianto o que der enquanto você não está">Deixa comigo</button>)}
    </span>
  );
}

const Mais = ({ n }: { n: number }) => (n ? <li className="mais">e mais {n}</li> : null);

/** O fim do dia ou da semana: o que foi feito, o que ficou e o que vem. */
export function Fechado({ id }: { id: string }) {
  const f = useEstado((s) => s.fechamentos[id]);
  const comIa = useEstado((s) => s.retrato?.config.cerebro !== 'comandos');
  if (!f) return null;
  const agora = new Date(), inicio = new Date(f.inicio), seu = f.feito.filter((x) => x.quem === 'voce'), dele = f.feito.filter((x) => x.quem === 'menoli');
  const pontos = f.porDia?.map((valor, i) => { const d = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + i); return { nome: DIAS[i]!, cheio: d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' }), valor, dito: valor === 1 ? '1 feita' : `${valor} feitas` }; });
  const vazio = !f.feito.length && !f.falta.length && !f.vem.length;
  return (
    <section className="fechamento" aria-label={`Fechamento: ${f.nome}`}>
      <h4>{f.nome}</h4>
      {pontos && f.feito.length > 1 && <NoTempo pontos={pontos} tipo="colunas" titulo="Coisas feitas por dia" />}
      <div className="partes">
        {seu.length > 0 && <div><h5>Você fez</h5><ul className="feitos">{seu.map((x, i) => <li key={i}>{x.texto}</li>)}<Mais n={dele.length ? 0 : f.mais[0]} /></ul></div>}
        {dele.length > 0 && <div><h5>Eu fiz</h5><ul className="feitos">{dele.map((x, i) => <li key={i}>{x.texto}</li>)}<Mais n={f.mais[0]} /></ul></div>}
        {f.vem.length > 0 && <div><h5>O que vem</h5><ul>{f.vem.map((v, i) => <li key={i}>{dizerVem(v, agora)}</li>)}<Mais n={f.mais[2]} /></ul></div>}
        {f.falta.length > 0 && <div className="ficou"><h5>Ficou para depois</h5><ul>{f.falta.map((x, i) => <li key={x.id ?? i}><span>{x.texto}{x.nota && <small>{x.nota}</small>}</span><Resolver f={x} que={f.que} /></li>)}<Mais n={f.mais[1]} /></ul></div>}
      </div>
      {vazio && <p className="dica">Eu conto as tarefas que você marca como feitas, os compromissos da agenda, os arquivos que eu crio e o trabalho dos agentes.</p>}
      {(f.foco || f.pc) && <p className="dica">{[f.foco ? `${falarMinutos(f.foco)} em foco.` : '', f.pc ? falarPc(f.pc) : ''].filter(Boolean).join(' ')}</p>}
      {comIa && f.falta.length > 1 && <button className="planejar" onClick={() => dizer(f.que === 'dia' ? 'Me ajuda a planejar amanhã com o que ficou para depois. Diga por onde eu começo e por quê.' : 'Me ajuda a planejar a próxima semana com o que ficou para depois. Diga por onde eu começo e por quê.')}>{f.que === 'dia' ? 'Planejar amanhã com isto' : 'Planejar a semana com isto'}</button>}
    </section>
  );
}
