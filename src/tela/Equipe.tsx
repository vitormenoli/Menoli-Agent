import { useState } from 'react';
import { GRUPOS_DO_AGENTE, MAX_AGENTES, MAX_INSTRUCOES, MAX_JUNTOS, type Agente, type GrupoDoAgente, type TrabalhoDeAgente } from '../../nucleo/agentes';
import { enviar, useEstado } from '../estado';
import { Campo, Chave } from './Pecas';

const NOVO: Agente = { id: '', nome: '', faz: '', instrucoes: '', cerebro: '', modelo: '', pasta: '', grupos: ['arquivos', 'internet'], criadoEm: '' };
const GRUPOS = Object.keys(GRUPOS_DO_AGENTE) as GrupoDoAgente[];

/** Uma linha sobre o que o agente está fazendo, para a aba e para o painel. */
export function situacao(t: TrabalhoDeAgente): string {
  if (t.estado === 'rodando') return `${t.andamento || 'Pensando'}${t.passos ? `, passo ${t.passos}` : ''}`;
  return { esperando: 'Esperando a sua permissão', pronto: 'Terminou', erro: 'Parou com erro', parado: 'Parado' }[t.estado];
}

function Ficha({ agente, aoFechar }: { agente: Agente; aoFechar: () => void }) {
  const [a, setA] = useState(agente);
  const provedores = useEstado((s) => s.retrato!.provedores);
  const mudar = (v: Partial<Agente>) => setA((x) => ({ ...x, ...v }));
  const pronto = a.nome.trim().length > 1 && a.faz.trim() !== '';
  const salvar = () => {
    const { id, criadoEm: _c, ...dados } = a;
    enviar({ tipo: 'agente', fazer: 'salvar', ...(id ? { id } : {}), agente: dados });
    aoFechar();
  };
  return (
    <div className="ficha-agente">
      <Campo nome="Nome" dica="Curto e fácil de falar, como Revisor."><input value={a.nome} maxLength={40} onChange={(e) => mudar({ nome: e.target.value })} /></Campo>
      <Campo nome="O que ele faz"><input value={a.faz} maxLength={200} placeholder="Revisa código e aponta os erros" onChange={(e) => mudar({ faz: e.target.value })} /></Campo>
      <Campo nome="Instruções" dica="Como ele deve trabalhar e entregar. Pode deixar vazio."><textarea rows={5} value={a.instrucoes} maxLength={MAX_INSTRUCOES} onChange={(e) => mudar({ instrucoes: e.target.value })} /></Campo>
      <Campo nome="Pasta de trabalho" dica="O caminho completo. Vazio, ele usa a que você disser no pedido."><input value={a.pasta} maxLength={500} spellCheck={false} onChange={(e) => mudar({ pasta: e.target.value })} /></Campo>
      <Campo nome="IA">
        <select value={a.cerebro} onChange={(e) => mudar({ cerebro: e.target.value, modelo: '' })}>
          <option value="">A mesma que eu uso</option>
          {provedores.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
        </select>
      </Campo>
      <Campo nome="Modelo" dica="O nome exato. Vazio, usa o que está escolhido na aba Cérebro."><input value={a.modelo} maxLength={120} spellCheck={false} onChange={(e) => mudar({ modelo: e.target.value })} /></Campo>
      <h3>O que ele pode usar</h3>
      {GRUPOS.map((g) => <Chave key={g} nome={GRUPOS_DO_AGENTE[g]} ligada={a.grupos.includes(g)} aoMudar={(v) => mudar({ grupos: v ? [...a.grupos, g] : a.grupos.filter((x) => x !== g) })} />)}
      <p className="botoes"><button type="button" onClick={aoFechar}>Cancelar</button><button type="button" className="principal" disabled={!pronto} onClick={salvar}>Salvar agente</button></p>
    </div>
  );
}

function UmAgente({ a, t, aoEditar }: { a: Agente; t: TrabalhoDeAgente | undefined; aoEditar: () => void }) {
  const [pedido, setPedido] = useState('');
  const [apagando, setApagando] = useState(false);
  const agindo = t?.estado === 'rodando' || t?.estado === 'esperando';
  return (
    <section className="habilidade um-agente">
      <h3>{a.nome}</h3>
      <p>{a.faz}</p>
      {t && <p className="dica" role="status">{situacao(t)}: {t.pedido.slice(0, 160)}</p>}
      {t?.resultado ? <details><summary>Ver o relatório</summary><pre>{t.resultado}</pre></details> : t?.onde && <p className="dica">{t.onde}</p>}
      {agindo
        ? <p className="botoes"><button type="button" onClick={() => enviar({ tipo: 'agente', fazer: 'parar', id: a.id })}>Parar</button></p>
        : (
          <form className="junto" onSubmit={(e) => { e.preventDefault(); if (pedido.trim()) { enviar({ tipo: 'agente', fazer: 'mandar', id: a.id, pedido: pedido.trim() }); setPedido(''); } }}>
            <input value={pedido} maxLength={8000} placeholder="O que ele deve fazer agora" aria-label={`Pedido para ${a.nome}`} onChange={(e) => setPedido(e.target.value)} />
            <button disabled={!pedido.trim()}>Mandar</button>
          </form>
        )}
      <p className="botoes">
        <button type="button" onClick={aoEditar}>Editar</button>
        {apagando
          ? <><button type="button" onClick={() => setApagando(false)}>Não apagar</button><button type="button" onClick={() => enviar({ tipo: 'agente', fazer: 'apagar', id: a.id })}>Apagar {a.nome}</button></>
          : <button type="button" onClick={() => setApagando(true)}>Apagar</button>}
      </p>
    </section>
  );
}

export function Equipe() {
  const { agentes, trabalhos } = useEstado((s) => s.retrato!.equipe);
  const [editando, setEditando] = useState<Agente | null>(null);
  if (editando) return <div className="grade"><Ficha key={editando.id} agente={editando} aoFechar={() => setEditando(null)} /></div>;
  return (
    <div className="grade habilidades">
      <p className="dica">Um agente trabalha em segundo plano, com instruções e ferramentas só dele, e me entrega um relatório no fim. Até {MAX_JUNTOS} trabalham ao mesmo tempo. Eles seguem as suas permissões: o que eu perguntaria, eles também perguntam. Cada pedido gasta da IA escolhida.</p>
      <p className="dica">Dá para pedir falando: "cria um agente que revisa código", "manda o Revisor olhar a pasta do site", "o que os agentes estão fazendo", "para o Revisor".</p>
      <p className="botoes"><button type="button" className="principal" disabled={agentes.length >= MAX_AGENTES} onClick={() => setEditando(NOVO)}>Criar agente</button></p>
      {!agentes.length && <p className="nada">Você ainda não tem nenhum agente.</p>}
      {agentes.map((a) => <UmAgente key={a.id} a={a} t={trabalhos.find((t) => t.agente === a.id)} aoEditar={() => setEditando(a)} />)}
    </div>
  );
}
