import { useEffect, useState } from 'react';
import { comoFoi, falarOnde, FILTROS, PASSOS_POR_VEZ, quemPediu, type AcaoFeita, type FiltroDeAcoes, type PedidoDeAcoes } from '../../nucleo/acoesFeitas';
import { configurar, enviar, useEstado } from '../estado';
import { Icone } from './Icones';
import { Chave, Janela } from './Pecas';

const hora = (iso: string): string => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dia = (iso: string): string => new Date(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });

function Linha({ a, volta }: { a: AcaoFeita; volta: boolean }) {
  const resultado = a.voltou ? 'desfeita' : a.resultado;
  return (
    <li className={resultado}>
      <time dateTime={a.quando}>{hora(a.quando)}</time>
      <div>
        <b>{a.titulo}</b>
        {a.resumo && <p>{a.resumo}</p>}
        <small>{quemPediu(a)}{resultado !== 'ok' && `. ${comoFoi(a)}`}</small>
        {a.onde && <details><summary>{a.onde.length === 1 ? '1 arquivo' : `${a.onde.length} arquivos`}</summary><ul>{a.onde.map((x, i) => <li key={i}>{falarOnde(x)}</li>)}</ul></details>}
      </div>
      {volta && <button aria-label={`Desfazer ${a.titulo}`} title="Desfazer" onClick={() => enviar({ tipo: 'desfazer', id: a.id })}><Icone n="voltar" /></button>}
    </li>
  );
}

/** Tudo que ele fez, mesmo depois de fechar e abrir. */
export function JanelaDoHistorico() {
  const ligado = useEstado((s) => s.retrato?.config.guardarAcoes !== false);
  const atividades = useEstado((s) => s.retrato?.atividades);
  const acoes = useEstado((s) => s.acoes);
  const [busca, setBusca] = useState(() => useEstado.getState().buscaDeAcoes);
  const [filtro, setFiltro] = useState<FiltroDeAcoes>('mudancas');
  const [de, setDe] = useState('');
  const [ate, setAte] = useState('');
  const [certeza, setCerteza] = useState(false);
  const termo = busca.trim();
  const pedido: PedidoDeAcoes = { busca: termo, filtro, ...(de ? { de } : {}), ...(ate ? { ate } : {}) };
  const ultima = atividades?.[0], mudou = `${ultima?.id} ${atividades?.filter((a) => a.resultado === 'desfeita').length}`;
  useEffect(() => {
    const t = setTimeout(() => enviar({ tipo: 'acoes', fazer: 'procurar', pedido: { busca: termo, filtro, ...(de ? { de } : {}), ...(ate ? { ate } : {}) } }), termo ? 250 : 0);
    return () => clearTimeout(t);
  }, [termo, filtro, de, ate, mudou]);
  // Só dá para desfazer o que ainda está na memória: depois de fechar o app, a volta se perde.
  const comVolta = new Set(atividades?.filter((a) => a.podeDesfazer).map((a) => a.id));
  const itens = acoes?.itens ?? [];
  const dias = [...new Set(itens.map((a) => dia(a.quando)))].map((d): [string, AcaoFeita[]] => [d, itens.filter((a) => dia(a.quando) === d)]);
  const livre = !termo && !de && !ate && filtro === 'mudancas';
  return (
    <Janela titulo="O que eu fiz">
      <div className="historico">
        <div className="filtros">
          <input type="search" data-foco aria-label="Procurar no histórico" placeholder="Procurar por ação, arquivo ou pasta" value={busca} maxLength={200} onChange={(e) => setBusca(e.target.value)} />
          <select aria-label="Mostrar" value={filtro} onChange={(e) => setFiltro(e.target.value as FiltroDeAcoes)}>{Object.entries(FILTROS).map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}</select>
          <label>De <input type="date" value={de} max={ate || undefined} onChange={(e) => setDe(e.target.value)} /></label>
          <label>até <input type="date" value={ate} min={de || undefined} onChange={(e) => setAte(e.target.value)} /></label>
        </div>
        <div className="lista" aria-busy={!acoes}>
          {dias.map(([d, l]) => <section key={d}><h3>{d}</h3><ul>{l.map((a) => <Linha key={a.id} a={a} volta={comVolta.has(a.id)} />)}</ul></section>)}
          {acoes && !itens.length && <p className="nada">{!livre ? 'Nada com isso.' : ligado ? 'Ainda não mudei nada. O que eu fizer aparece aqui.' : 'O histórico está desligado.'}</p>}
          {acoes?.mais && <button className="link" onClick={() => enviar({ tipo: 'acoes', fazer: 'procurar', pedido: { ...pedido, antes: itens.at(-1)!.quando } })}>Mostrar mais {PASSOS_POR_VEZ}</button>}
        </div>
        <footer>
          <Chave nome="Guardar o histórico" dica="Fica só neste PC, por um ano. Anoto a ação, a hora, quem pediu e quais arquivos mudaram. Não anoto a conversa, chaves nem o que está dentro dos arquivos." ligada={ligado} aoMudar={(guardarAcoes) => configurar({ guardarAcoes })} />
          <span className="junto">
            <button disabled={!itens.length} onClick={() => enviar({ tipo: 'acoes', fazer: 'exportar', pedido })}>Salvar em planilha</button>
            {certeza
              ? <><button onClick={() => { enviar({ tipo: 'acoes', fazer: 'apagar_tudo' }); setCerteza(false); }}>Apagar tudo de vez</button><button autoFocus onClick={() => setCerteza(false)}>Cancelar</button></>
              : <button onClick={() => setCerteza(true)}>Apagar o histórico</button>}
          </span>
        </footer>
      </div>
    </Janela>
  );
}
