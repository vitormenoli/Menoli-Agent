import { useState } from 'react';
import { quemEOQue } from '../../nucleo/andamento';
import { falarQuando } from '../../nucleo/datas';
import { contaDaDiferenca } from '../../nucleo/diferenca';
import { quandoRoda } from '../../nucleo/rotinas';
import type { PaginaNaTela } from '../../nucleo/ferramentas/paginasVigiadas';
import type { Rotina } from '../../nucleo/tipos';
import { acao, enviar, useEstado } from '../estado';
import { situacao } from './Equipe';
import { Icone } from './Icones';
import { DeixaComigo } from './SuaLista';

const GB = 1024 ** 3;
const curto = (iso: string) => falarQuando(new Date(iso), new Date());

const quando = (r: Rotina): string => { const q = quandoRoda(r); return q ? `${q}${r.ligada ? '' : ', pausada'}` : `diga "${r.nome}"`; };

function PainelRotinas({ lista }: { lista: Rotina[] }) {
  const [todas, setTodas] = useState(false);
  if (!lista.length) return null;
  return (
    <section className="painel">
      <h2>Rotinas</h2>
      <ul className="proximos rotinas">
        {lista.slice(0, todas ? undefined : 3).map((r) => (
          <li key={r.id}>
            <button className="rodar" aria-label={`Rodar ${r.nome}`} title={r.passos.join('\n')} onClick={() => acao('rodar_rotina', { nome: r.nome })}><Icone n="rodar" /></button>
            <div><b>{r.nome}</b><span>{quando(r)}</span></div>
            <button aria-label={`Apagar a rotina ${r.nome}`} onClick={() => acao('apagar_rotina', { nome: r.nome })}><Icone n="fechar" /></button>
          </li>
        ))}
      </ul>
      {lista.length > 3 && <button className="mais" aria-expanded={todas} onClick={() => setTodas(!todas)}>{todas ? 'Mostrar menos' : `Ver as ${lista.length}`}</button>}
    </section>
  );
}

function PainelVigiadas({ lista }: { lista: PaginaNaTela[] }) {
  if (!lista.length) return null;
  return (
    <section className="painel">
      <h2>De olho</h2>
      <ul className="proximos">
        {lista.map((p) => (
          <li key={p.id}>
            <Icone n="olho" />
            <div><a href={p.url} target="_blank" rel="noreferrer noopener"><b>{p.nome}</b></a><span>{p.texto}</span></div>
            <button aria-label={`Parar de vigiar ${p.nome}`} onClick={() => acao('parar_de_vigiar', { alvo: p.id })}><Icone n="fechar" /></button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PainelDia() {
  const r = useEstado((s) => s.retrato)!;
  const [nova, setNova] = useState('');
  const agora = Date.now();
  const proximos = [
    ...r.compromissos.filter((c) => +new Date(c.inicio) > agora - 30 * 60_000).map((c) => ({ id: c.id, texto: c.titulo, quando: c.inicio, tipo: 'agenda' as const })),
    ...r.lembretes.filter((l) => !l.avisado).map((l) => ({ id: l.id, texto: l.texto, quando: l.quando, tipo: 'relogio' as const })),
  ].sort((a, b) => a.quando.localeCompare(b.quando)).slice(0, 5);
  const tarefas = [...r.tarefas].sort((a, b) => Number(a.feita) - Number(b.feita)).slice(0, 12);
  return (
    <>
      <section className="painel">
        <h2>A seguir</h2>
        {!proximos.length && <p className="nada">Nada marcado. Diga "marca dentista amanhã às 9".</p>}
        <ul className="proximos">
          {proximos.map((p) => (
            <li key={p.id}><Icone n={p.tipo} /><div><b>{p.texto}</b><span>{curto(p.quando)}</span></div>
              <button aria-label={`Remover ${p.texto}`} onClick={() => (p.tipo === 'agenda' ? acao('cancelar_compromisso', { titulo: p.texto }) : acao('cancelar_lembrete', { texto: p.texto }))}><Icone n="fechar" /></button></li>
          ))}
        </ul>
      </section>
      <PainelRotinas lista={r.rotinas} />
      <PainelVigiadas lista={r.vigiadas ?? []} />
      <section className="painel cresce">
        <h2>Tarefas <em>{r.tarefas.filter((t) => !t.feita).length}</em></h2>
        <ul className="tarefas">
          {tarefas.map((t) => (
            <li key={t.id} className={t.feita ? 'feita' : ''}>
              <button className="marcar" aria-label={t.feita ? `${t.texto}, feita` : `Concluir ${t.texto}`} disabled={t.feita} onClick={() => acao('concluir_tarefa', { texto: t.texto })}>{t.feita && <Icone n="ok" />}</button>
              <span>{t.texto}</span><DeixaComigo t={t} />
              <button aria-label={`Apagar ${t.texto}`} onClick={() => acao('apagar_tarefa', { texto: t.texto })}><Icone n="fechar" /></button>
            </li>
          ))}
        </ul>
        <form className="nova" onSubmit={(e) => { e.preventDefault(); if (nova.trim()) { acao('criar_tarefa', { texto: nova.trim() }); setNova(''); } }}>
          <input value={nova} onChange={(e) => setNova(e.target.value)} placeholder="Nova tarefa" aria-label="Nova tarefa" maxLength={300} /><button aria-label="Adicionar tarefa" disabled={!nova.trim()}><Icone n="mais" /></button>
        </form>
      </section>
    </>
  );
}

export function Medidor({ nome, valor, texto, serie, alerta = valor > 90 }: { nome: string; valor: number; texto: string; serie: number[]; alerta?: boolean }) {
  const pontos = serie.map((v, i) => `${(i / 39) * 100},${24 - Math.min(100, v) * 0.22}`).join(' ');
  return (
    <div className={`medidor${alerta ? ' alto' : ''}`}>
      <div><span>{nome}</span><b>{Math.round(valor)}<small>%</small></b></div>
      <svg viewBox="0 0 100 25" preserveAspectRatio="none" aria-hidden="true"><polyline points={pontos} /></svg>
      <small>{texto}</small>
    </div>
  );
}

export function PainelPc() {
  const pc = useEstado((s) => s.pc);
  const h = useEstado((s) => s.historicoPc);
  const nuvem = useEstado((s) => s.retrato?.nuvem === true);
  if (!pc) return null;
  const g = pc.gpu;
  const gb = (n: number) => (n / GB).toLocaleString('pt-BR', { maximumFractionDigits: n < 10 * GB ? 1 : 0 });
  return (
    <section className="painel">
      <h2>{nuvem ? 'O servidor' : 'Este PC'}</h2>
      <Medidor nome="Processador" valor={pc.cpu} serie={h.map((x) => x.cpu)} texto={`ligado há ${Math.floor(pc.ligadoHa / 3600)} h`} />
      <Medidor nome="Memória" valor={(pc.ramUsada / pc.ramTotal) * 100} serie={h.map((x) => (x.ramUsada / x.ramTotal) * 100)} texto={`${gb(pc.ramUsada)} de ${gb(pc.ramTotal)} GB`} />
      {g && <Medidor nome="Vídeo" valor={g.uso} serie={h.map((x) => x.gpu?.uso ?? 0)} texto={`${gb(g.memoriaUsada)} de ${gb(g.memoriaTotal)} GB, ${Math.round(g.temperatura)} °C`} />}
      <ul className="discos">{pc.discos.map((d) => <li key={d.nome} className={d.livre / d.total < 0.1 ? 'cheio' : ''}><span>{d.nome === '/' ? 'Disco' : d.nome}</span><i style={{ '--v': 1 - d.livre / d.total } as React.CSSProperties} /><small>{gb(d.livre)} GB livres</small></li>)}</ul>
    </section>
  );
}

export function PainelRegistro() {
  const r = useEstado((s) => s.retrato)!;
  const [aberto, setAberto] = useState('');
  return (
    <>
      {r.equipe.trabalhos.length > 0 && (
        <section className="painel">
          <h2>{r.equipe.trabalhos.some((t) => r.equipe.agentes.some((a) => a.id === t.agente)) ? 'Seus agentes' : 'Em segundo plano'}</h2>
          <ul className="servicos">
            {r.equipe.trabalhos.slice(0, 5).map((t) => (
              <li key={t.id} className={t.estado === 'esperando' ? 'rodando' : t.estado}>
                <button className="linha" aria-expanded={aberto === t.id} onClick={() => setAberto(aberto === t.id ? '' : t.id)}><b>{quemEOQue(t).quem}: {quemEOQue(t).titulo}</b><span>{situacao(t)}</span></button>
                {(t.estado === 'rodando' || t.estado === 'esperando') && <button aria-label={`Parar ${t.nome}`} title="Parar" onClick={() => enviar({ tipo: 'agente', fazer: 'parar', id: t.agente })}><Icone n="parar" /></button>}
                {aberto === t.id && <pre>{t.resultado ?? quemEOQue(t).titulo}</pre>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {r.servicos.length > 0 && (
        <section className="painel">
          <h2>Serviços</h2>
          <ul className="servicos">
            {r.servicos.slice(0, 4).map((s) => (
              <li key={s.id} className={s.estado}>
                <button className="linha" aria-expanded={aberto === s.id} onClick={() => setAberto(aberto === s.id ? '' : s.id)}><b>{s.pedido}</b><span>{s.agente === 'opencode' ? 'OpenCode' : 'Claude Code'}, {s.estado === 'rodando' ? s.andamento.toLowerCase() : s.estado}</span></button>
                {s.estado === 'rodando' && <button aria-label="Cancelar serviço" onClick={() => enviar({ tipo: 'cancelar_servico', id: s.id })}><Icone n="parar" /></button>}
                {aberto === s.id && <pre>{s.resultado ?? s.pasta}{s.negadas ? `\n\n${s.negadas} ações negadas pelas permissões.` : ''}</pre>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {(r.comandos.length > 0 || r.administrador.aberto) && (
        <section className="painel">
          <h2>Terminal</h2>
          <ul className="servicos">
            {r.administrador.aberto && <li className="administrador"><div className="linha"><b>Administrador aberto</b><span>Comandos podem mudar o Windows inteiro</span></div><button onClick={() => enviar({ tipo: 'fechar_administrador' })}>Encerrar</button></li>}
            {r.comandos.map((c) => <li key={c.numero} className="rodando"><div className="linha" title={c.comando}><b>{c.comando}</b><span>Comando {c.numero}{c.administrador && ', como administrador'}, em {c.pasta}</span></div><button aria-label={`Parar o comando ${c.numero}`} title="Parar" onClick={() => enviar({ tipo: 'parar_comando', numero: c.numero })}><Icone n="parar" /></button>{c.depois && <div className="depois"><span title={c.depois}>Quando acabar: {c.depois}</span><button onClick={() => enviar({ tipo: 'parar_comando', numero: c.numero, soDepois: true })}>Não continuar</button></div>}</li>)}
          </ul>
        </section>
      )}
      <section className="painel cresce">
        <h2>O que eu fiz{r.historico && <button className="ver-tudo" title="Com busca, mesmo de dias atrás" onClick={() => useEstado.setState({ janela: 'historico', buscaDeAcoes: '', acoes: null })}>Ver tudo</button>}</h2>
        {!r.atividades.length && <p className="nada">Cada ação minha fica anotada aqui, e muitas dá para desfazer.</p>}
        <ul className="registro">
          {r.atividades.slice(0, 20).map((a) => (
            <li key={a.id} className={a.resultado}>
              <time>{new Date(a.quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</time>
              <div><b>{a.titulo}{a.resultado === 'negada' ? ', não autorizado' : a.resultado === 'erro' ? ', com erro' : a.resultado === 'desfeita' ? ', desfeito' : ''}{a.celular && ', pelo celular'}{a.agente && `, pelo ${a.agente}`}</b><span>{a.resumo}</span></div>
              {a.podeDesfazer && a.dif && <button className="ver-dif" aria-label={`Ver o que mudou, ${contaDaDiferenca(a.dif)}`} title="Ver o que mudou" onClick={() => useEstado.setState({ vendoMudancas: a.id })}>{contaDaDiferenca(a.dif)}</button>}
              {a.podeDesfazer && <button aria-label={`Desfazer ${a.titulo}`} title="Desfazer" onClick={() => enviar({ tipo: 'desfazer', id: a.id })}><Icone n="voltar" /></button>}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
