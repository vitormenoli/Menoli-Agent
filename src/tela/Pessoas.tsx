import { useEffect, useRef, useState, type FormEvent } from 'react';
import { abertos, contarAniversario, contarCombinado, proximoAniversario, ultimaConversa, type Pessoa } from '../../nucleo/pessoas';
import { normalizar } from '../../nucleo/texto';
import { enviar, useEstado } from '../estado';
import { Icone } from './Icones';

const mudar = useEstado.setState;
const noCampo = (p?: Pessoa): string => { const a = p?.aniversario; return a ? [String(a.dia).padStart(2, '0'), String(a.mes).padStart(2, '0'), ...(a.ano ? [a.ano] : [])].join('/') : ''; };
const dia = (q: string): string => new Date(q).toLocaleDateString('pt-BR');

function Campos({ p, aoFechar }: { p?: Pessoa; aoFechar(): void }) {
  const salvar = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget), t = (k: string) => String(f.get(k) ?? '');
    enviar({ tipo: 'pessoa', fazer: 'salvar', ...(p ? { id: p.id } : {}), nome: t('nome'), quem: t('quem'), apelidos: t('apelidos'), contato: t('contato'), aniversario: t('aniversario'), nota: t('nota') });
    aoFechar();
  };
  return (
    <form className="campos-da-pessoa" onSubmit={salvar}>
      <label className="campo"><span>Nome</span><input name="nome" defaultValue={p?.nome} maxLength={60} required autoFocus /></label>
      <label className="campo"><span>Quem é</span><input name="quem" defaultValue={p?.quem} maxLength={80} placeholder="irmã, cliente da padaria" /></label>
      <label className="campo"><span>Apelidos</span><input name="apelidos" defaultValue={p?.apelidos?.join(', ')} maxLength={200} placeholder="Aninha, Nana" /></label>
      <label className="campo"><span>Contato</span><input name="contato" defaultValue={p?.contato} maxLength={120} placeholder="Telefone, e-mail ou @" /></label>
      <label className="campo"><span>Aniversário</span><input name="aniversario" defaultValue={noCampo(p)} placeholder="12/03 ou 12/03/1990" pattern="\d{1,2}/\d{1,2}(/\d{4})?" title="Escreva como 12/03 ou 12/03/1990" /></label>
      <label className="campo"><span>Anotar algo</span><input name="nota" maxLength={400} placeholder="Prefere falar de manhã" /></label>
      <div className="junto"><button className="principal">Salvar</button><button type="button" onClick={aoFechar}>Cancelar</button></div>
    </form>
  );
}

function Ficha({ p }: { p: Pessoa }) {
  const [editando, setEditando] = useState(false), [apagando, setApagando] = useState(false);
  const tirar = (item: string, oque: string) => <button aria-label={`Tirar: ${oque}`} onClick={() => enviar({ tipo: 'pessoa', fazer: 'tirar', id: p.id, item })}><Icone n="lixo" /></button>;
  if (editando) return <Campos p={p} aoFechar={() => setEditando(false)} />;
  return (
    <div className="ficha">
      {p.deFora && <p className="alerta">Esta ficha veio de um arquivo de fora, e a IA ainda não lê. Confira em Editar e salve.</p>}
      {p.contato && <p>Contato: {p.contato}</p>}
      {p.aniversario && <p>Aniversário: {contarAniversario(p.aniversario, new Date())}</p>}
      {p.combinados.length > 0 && <><h4>Combinados</h4><ul>{[...p.combinados].sort((a, b) => Number(!!a.feitoEm) - Number(!!b.feitoEm)).map((c) => (
        <li key={c.id} className={c.feitoEm ? 'cumprido' : ''}>
          <label><input type="checkbox" checked={!!c.feitoEm} onChange={(e) => enviar({ tipo: 'pessoa', fazer: 'feito', id: p.id, item: c.id, sim: e.target.checked })} /><span>{c.de === 'eu' ? 'Você' : p.nome}: {c.feitoEm ? c.texto : contarCombinado(c, new Date())}</span></label>
          {tirar(c.id, c.texto)}
        </li>))}</ul></>}
      {p.notas.length > 0 && <><h4>Conversas e anotações</h4><ul>{[...p.notas].reverse().map((n) => <li key={n.id}><span>{n.texto}<small>{n.conversa ? 'Conversa em ' : ''}{dia(n.quando)}</small></span>{tirar(n.id, n.texto)}</li>)}</ul></>}
      <div className="junto">{apagando
        ? <><button autoFocus onClick={() => setApagando(false)}>Manter</button><button onClick={() => enviar({ tipo: 'pessoa', fazer: 'apagar', id: p.id })}>Apagar a ficha</button></>
        : <><button onClick={() => setEditando(true)}>Editar</button><button onClick={() => setApagando(true)}>Apagar</button></>}</div>
    </div>
  );
}

/** Quem a pessoa conhece: aniversário, o que ficou combinado e a última conversa. */
export function Pessoas() {
  const pessoas = useEstado((s) => s.retrato!.pessoas), veio = useEstado((s) => s.pessoaParaVer);
  const [busca, setBusca] = useState(''), [aberta, setAberta] = useState(''), [nova, setNova] = useState(false);
  const aqui = useRef<HTMLElement>(null);
  useEffect(() => { if (veio === null) return; setBusca(''); setAberta(veio); aqui.current?.scrollIntoView({ block: 'start' }); mudar({ pessoaParaVer: null }); }, [veio]);
  const agora = new Date(), b = normalizar(busca);
  const lista = pessoas.filter((p) => normalizar(`${p.nome} ${p.quem ?? ''}`).includes(b)).sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR'));
  const linha = (p: Pessoa): string => {
    const falta = p.aniversario ? Math.round((+proximoAniversario(p.aniversario, agora) - +new Date(agora.getFullYear(), agora.getMonth(), agora.getDate())) / 86_400_000) : 99, n = abertos(p).length, u = ultimaConversa(p);
    return [p.quem, falta === 0 ? 'Aniversário hoje' : falta <= 14 ? `Aniversário em ${falta} ${falta === 1 ? 'dia' : 'dias'}` : '', n ? `${n} ${n === 1 ? 'combinado' : 'combinados'} em aberto` : '', u ? `Última conversa em ${dia(u.quando)}` : ''].filter(Boolean).join('. ');
  };
  return (
    <section className="fatos pessoas" id="suas-pessoas" ref={aqui}>
      <h3>Pessoas</h3>
      <p className="dica">Diga "combinei com o João de mandar o orçamento até sexta" ou "o aniversário da Ana é 12 de março". Eu lembro no seu resumo do dia. A ficha só vai para a IA quando você fala daquela pessoa, ou no resumo, com o que é do dia.</p>
      {pessoas.length > 6 && <input type="search" className="busca" aria-label="Procurar uma pessoa" placeholder="Procurar" value={busca} onChange={(e) => setBusca(e.target.value)} />}
      {nova ? <Campos aoFechar={() => setNova(false)} /> : <button onClick={() => setNova(true)}>Adicionar pessoa</button>}
      {lista.length > 0 && <ul>{lista.map((p) => (
        <li key={p.id} className="pessoa">
          <button className="nome" aria-expanded={aberta === p.id} onClick={() => setAberta(aberta === p.id ? '' : p.id)}><span>{p.nome}<small>{linha(p)}</small></span></button>
          {aberta === p.id && <Ficha p={p} />}
        </li>))}</ul>}
      {busca && !lista.length && <p className="nada">Ninguém com esse nome.</p>}
    </section>
  );
}
