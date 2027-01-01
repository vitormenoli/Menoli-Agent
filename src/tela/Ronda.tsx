import { useEffect, useState } from 'react';
import { MAX_HORAS, MAX_OLHAR, novos, quandoRonda, type Achado, type Volta } from '../../nucleo/ronda';
import { dizer, enviar, useEstado } from '../estado';
import { Chave } from './Pecas';

const agir = (fazer: string, texto?: string): void => enviar({ tipo: 'acao', nome: 'ronda', args: { fazer, ...(texto ? { texto } : {}) } });
const hora = (iso: string): string => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
function quando(iso: string): string {
  const d = new Date(iso), hoje = new Date(), ontem = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - 1);
  const dia = d.toDateString() === hoje.toDateString() ? 'hoje' : d.toDateString() === ontem.toDateString() ? 'ontem' : d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
  return `${dia}, ${hora(iso)}`;
}
const IDEIAS = ['E-mails esperando a minha resposta', 'Reuniões marcadas em cima da hora', 'O preço do dólar, se mudar muito'];

function Horarios({ horas, dias, aoFechar }: { horas: readonly string[]; dias: readonly number[]; aoFechar: () => void }) {
  const [lista, setLista] = useState([...horas]);
  const [nova, setNova] = useState('');
  const [semana, setSemana] = useState(dias.join('') === '12345');
  const por = (h: string): void => { if (h) setLista([...new Set([...lista, h])].sort().slice(0, MAX_HORAS)); setNova(''); };
  // Um horário escrito e não colocado na lista também vale: quem clicou em Salvar queria ele.
  const todas = nova ? [...new Set([...lista, nova])].sort().slice(0, MAX_HORAS) : lista;
  return (
    <form className="horarios-da-ronda" onSubmit={(e) => { e.preventDefault(); if (!todas.length) return; agir('quando', `às ${todas.join(', ')} ${semana ? 'de segunda a sexta' : 'todo dia'}`); aoFechar(); }}>
      <ul>{lista.map((h) => <li key={h}>{h}<button type="button" aria-label={`Tirar ${h}`} title={`Tirar ${h}`} onClick={() => setLista(lista.filter((x) => x !== h))}>×</button></li>)}</ul>
      {lista.length < MAX_HORAS && <p className="junto"><input type="time" value={nova} aria-label="Outro horário" onChange={(e) => setNova(e.target.value)} /><button type="button" disabled={!nova} onClick={() => por(nova)}>Pôr</button></p>}
      <label><input type="checkbox" checked={semana} onChange={(e) => setSemana(e.target.checked)} /> Só de segunda a sexta</label>
      <p className="botoes"><button type="button" onClick={aoFechar}>Cancelar</button><button className="principal" disabled={!todas.length}>Salvar</button></p>
    </form>
  );
}

function Um({ a, n, v, novo }: { a: Achado; n: number; v: Volta; novo: boolean }) {
  return (
    <li className={`achado${novo ? ' novo' : ''}`}>
      <h4>{a.assunto}{a.importa === 'agora' && <b>Não dá para esperar</b>}</h4>
      <p>{a.texto}</p>
      {/* O texto pode ter vindo de um e-mail: vai só o número, e ele relê a própria anotação. */}
      <p className="botoes"><button onClick={() => { dizer(`Me ajuda com o item ${n} da ronda de ${quando(v.quando)}`); if (matchMedia('(max-width: 1080px)').matches) useEstado.setState({ acompanhar: '' }); }}>{a.proposta ?? 'Me ajuda com isso'}</button></p>
    </li>
  );
}

/** A olhada que ele dá sozinho: quando, o que olha e o que achou. */
export function Ronda() {
  const r = useEstado((s) => s.retrato!.ronda)!;
  const [mudando, setMudando] = useState(false);
  const [assunto, setAssunto] = useState('');
  const porVer = novos(r).map((a) => a.id).join(' ');
  // Ver a tela já conta como visto, mas a marca de novo fica até ela fechar.
  const [vistos, setVistos] = useState('');
  useEffect(() => { if (porVer) { setVistos((v) => `${v} ${porVer}`); agir('vi'); } }, [porVer]);
  const ideias = r.olhar.length ? [] : IDEIAS;
  return (
    <div className="quadro ronda">
      <Chave nome="Fazer a ronda sozinho" dica="Algumas vezes por dia eu olho o que mudou e só aviso quando importa. Eu não mexo em nada, e cada ronda gasta um pouco do uso da sua IA." ligada={r.ligada} aoMudar={(v) => agir(v ? 'ligar' : 'desligar')} />
      {r.ligada && (mudando ? <Horarios horas={r.horas} dias={r.dias} aoFechar={() => setMudando(false)} /> : <p className="quando-ronda"><span>{quandoRonda(r).replace(/^./, (c) => c.toUpperCase())}</span><button className="link" onClick={() => setMudando(true)}>Mudar</button></p>)}
      <section aria-label="O que eu olho">
        <h3>O que eu olho</h3>
        <ul className="assuntos-da-ronda">
          <li className="sempre">Agenda, tarefas, lembretes e objetivos</li>
          {r.olhar.map((o) => <li key={o}><span>{o}</span><button aria-label={`Não olhar mais: ${o}`} title="Não olhar mais" onClick={() => agir('nao_olhar', o)}>×</button></li>)}
        </ul>
        {r.olhar.length < MAX_OLHAR && (
          <form className="junto" onSubmit={(e) => { e.preventDefault(); if (assunto.trim()) agir('olhar', assunto.trim()); setAssunto(''); }}>
            <input value={assunto} maxLength={200} aria-label="Olhar também" placeholder="Olhar também…" onChange={(e) => setAssunto(e.target.value)} />
            <button disabled={!assunto.trim()}>Pôr</button>
          </form>
        )}
        {ideias.length > 0 && <p className="ideias-da-ronda">{ideias.map((i) => <button key={i} onClick={() => agir('olhar', i)}>{i}</button>)}</p>}
      </section>
      <p className="botoes">{r.andando ? <><span role="status" className="agora">Estou olhando agora.</span><button className="para" onClick={() => agir('parar')}>Parar</button></> : <button onClick={() => agir('agora')}>Fazer uma agora</button>}</p>
      {r.voltas.length > 0 && (
        <section aria-label="O que eu achei">
          <h3>O que eu achei</h3>
          <ol className="voltas-da-ronda">
            {r.voltas.map((v) => (
              <li key={v.id}>
                <h4 className="quando-foi">{quando(v.quando).replace(/^./, (c) => c.toUpperCase())}{v.erro ? <span className="ruim">não funcionou</span> : !v.achados.length && <span>nada que precisasse de você</span>}</h4>
                {v.achados.length > 0 && <ul>{v.achados.map((a, i) => <Um key={a.id} a={a} n={i + 1} v={v} novo={vistos.includes(a.id)} />)}</ul>}
                {v.olhou && (v.erro ? <p className="ruim">{v.olhou}</p> : <details><summary>O que eu olhei</summary><p>{v.olhou}</p></details>)}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
