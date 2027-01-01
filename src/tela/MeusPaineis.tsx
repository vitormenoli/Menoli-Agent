import { useEffect, useRef, useState } from 'react';
import { valorDito } from '../../nucleo/cadernos';
import { MODELOS, type BlocoVisto, type PainelVisto, type Ponto, type Visto } from '../../nucleo/paineis';
import { MAX_EXTRATO } from '../../nucleo/extrato';
import { dizer, enviar, recado, useEstado } from '../estado';
import { Texto } from './Texto';

const agir = (nome: 'painel' | 'caderno' | 'anotar_valor' | 'concluir_tarefa', args: Record<string, string | number>): void => enviar({ tipo: 'acao', nome, args });
const abrir = (painelAberto: string): void => useEstado.setState({ painelAberto });
const NOVO = 'novo';
/** Quem está em tela pequena precisa voltar para a conversa para ver a resposta. */
const pedir = (texto: string): void => { dizer(texto); if (matchMedia('(max-width: 1080px)').matches) useEstado.setState({ acompanhar: '' }); };

function quandoVeio(iso: string): string {
  const d = new Date(iso), hoje = new Date().toDateString() === d.toDateString();
  return hoje ? `às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : `em ${d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })}`;
}

/** Colunas para somas, linha para medidas. Uma série, uma cor: o título já diz o que é. */
export function NoTempo({ pontos, tipo, titulo, baixo }: { pontos: readonly Ponto[]; tipo: 'colunas' | 'linha'; titulo: string; baixo?: boolean }) {
  const [em, setEm] = useState<number | null>(null);
  const valores = pontos.map((p) => p.valor), maior = Math.max(...valores), menor = Math.min(...valores), n = pontos.length;
  // Coluna sai do zero, senão o tamanho mente. Linha mostra a variação, com uma folga.
  const folga = (maior - menor) * 0.12 || Math.abs(maior) * 0.05 || 1, piso = tipo === 'colunas' ? Math.min(0, menor) : menor - folga * 2.5, teto = tipo === 'colunas' ? Math.max(maior, 0) || 1 : maior + folga;
  const alto = (v: number): number => ((v - piso) / (teto - piso)) * 100, meio = (i: number): number => (tipo === 'colunas' || n === 1 ? (i + 0.5) / n : i / (n - 1)) * 100;
  const iMaior = valores.indexOf(maior), iMenor = valores.indexOf(menor), ver = em === null ? null : pontos[em];
  const andar = (x: number, caixa: DOMRect): void => { const onde = (x - caixa.left) / caixa.width; setEm(Math.min(n - 1, Math.max(0, tipo === 'colunas' ? Math.floor(onde * n) : Math.round(onde * (n - 1))))); };
  const fim = valores[n - 1]!, caindo = n > 1 && valores[n - 2]! > fim && alto(fim) > 18;
  const nomes = n <= 7 && tipo === 'colunas' ? pontos.map((_, i) => i) : [0, n - 1];
  return (
    <figure className={`no-tempo${baixo ? ' baixo' : ''}`}>
      <div className="area-do-grafico" role="img" tabIndex={0} aria-label={`${titulo}, de ${pontos[0]!.cheio} a ${pontos[n - 1]!.cheio}. Maior: ${pontos[iMaior]!.dito}, ${pontos[iMaior]!.cheio}.${tipo === 'linha' ? ` Menor: ${pontos[iMenor]!.dito}. Último: ${pontos[n - 1]!.dito}.` : ''}`}
        onPointerMove={(e) => andar(e.clientX, e.currentTarget.getBoundingClientRect())} onPointerDown={(e) => andar(e.clientX, e.currentTarget.getBoundingClientRect())} onPointerLeave={() => setEm(null)} onBlur={() => setEm(null)}
        onKeyDown={(e) => { const p = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (p) { e.preventDefault(); setEm(Math.min(n - 1, Math.max(0, (em ?? (p > 0 ? -1 : n)) + p))); } }}>
        {!baixo && <i className="linha-do-topo" style={{ bottom: `${alto(maior)}%` }}><small>{pontos[iMaior]!.dito}</small></i>}
        {tipo === 'colunas'
          ? pontos.map((p, i) => <i key={i} className={`coluna${em === i ? ' sob' : ''}`} style={{ left: `${(i / n) * 100}%`, width: `${100 / n}%`, height: `${Math.max(0, alto(Math.max(0, p.valor)) - alto(0))}%`, bottom: `${alto(0)}%` }}><b /></i>)
          : (
            <>
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points={pontos.map((p, i) => `${meio(i)},${100 - alto(p.valor)}`).join(' ')} /></svg>
              {em !== null && <i className="prumo" style={{ left: `${meio(em)}%` }} />}
              <i className="bolinha" style={{ left: `${meio(em ?? n - 1)}%`, bottom: `${alto(valores[em ?? n - 1]!)}%` }} />
              {!baixo && em === null && iMaior !== n - 1 && <small className="valor-do-fim" style={{ bottom: `calc(${alto(fim)}% ${caindo ? '- 24px' : '+ 8px'})` }}>{pontos[n - 1]!.dito}</small>}
            </>
          )}
        {ver && <span className={`etiqueta${meio(em!) < 30 ? ' direita' : meio(em!) > 70 ? ' esquerda' : ''}`} style={{ left: `${meio(em!)}%` }}><b>{ver.dito}</b>{ver.cheio}</span>}
      </div>
      {!baixo && <figcaption aria-hidden="true">{nomes.map((i) => <small key={i} style={n <= 7 && tipo === 'colunas' ? { flex: 1, textAlign: 'center' } : {}}>{pontos[i]!.nome}</small>)}</figcaption>}
    </figure>
  );
}

function Barras({ pontos }: { pontos: readonly Ponto[] }) {
  const maior = Math.max(...pontos.map((p) => p.valor), 0) || 1;
  return <ul className="barras-do-painel">{pontos.map((p, i) => <li key={i} title={`${p.cheio}: ${p.dito}`}><span>{p.nome}</span><b>{p.dito}</b><i><em style={{ width: `${Math.max(0.6, (Math.max(0, p.valor) / maior) * 100)}%` }} /></i></li>)}</ul>;
}

/** Lê o arquivo aqui e manda direto para os cadernos: ele não passa pela conversa nem pela IA. */
export function trazerExtrato(f: File | undefined): void {
  if (!f) return;
  if (f.size > MAX_EXTRATO) return recado('Extrato do banco', 'Esse arquivo é grande demais para um extrato. Baixe um período menor.', 'erro');
  const l = new FileReader();
  l.onload = () => enviar({ tipo: 'extrato', nome: f.name, conteudo: String(l.result).replace(/^[^,]*,/, '') });
  l.onerror = () => recado('Extrato do banco', 'Não consegui abrir esse arquivo.', 'erro');
  l.readAsDataURL(f);
}
function TrazerExtrato({ children }: { children: string }) {
  const arquivo = useRef<HTMLInputElement>(null);
  return <><input ref={arquivo} type="file" accept=".ofx,.qfx,.csv,.txt,.xlsx" hidden onChange={(e) => { trazerExtrato(e.target.files?.[0]); e.target.value = ''; }} /><button type="button" onClick={() => arquivo.current?.click()}>{children}</button></>;
}

const OUTRA = '+';
/** A categoria de um lugar. Trocar uma vez vale para todas as anotações dele e para as próximas. */
function Categoria({ caderno, lugar, grupo, categorias }: { caderno: string; lugar: string; grupo: string; categorias: readonly string[] }) {
  const [nova, setNova] = useState<string | null>(null);
  const por = (g: string): void => { if (g.trim().length > 1) agir('caderno', { caderno, fazer: 'categoria', texto: `${lugar.replace(/=/g, ' ')} = ${g.trim()}` }); setNova(null); };
  if (nova !== null) return <form className="categoria-nova" onSubmit={(e) => { e.preventDefault(); por(nova); }}><input autoFocus value={nova} maxLength={30} aria-label={`Categoria nova para ${lugar}`} placeholder="Nome da categoria" onChange={(e) => setNova(e.target.value)} onBlur={() => por(nova)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setNova(null); } }} /></form>;
  return (
    <select className={grupo ? '' : 'falta'} value={grupo} aria-label={`Categoria de ${lugar}`} onChange={(e) => (e.target.value === OUTRA ? setNova('') : por(e.target.value))}>
      {!grupo && <option value="" disabled>Escolher</option>}
      {categorias.map((c) => <option key={c} value={c}>{c}</option>)}
      <option value={OUTRA}>Outra…</option>
    </select>
  );
}

function Mostra({ v, titulo, caderno, categorias }: { v: Visto; titulo: string; caderno?: string | undefined; categorias?: readonly string[] | undefined }) {
  switch (v.forma) {
    case 'numero': return (
      <>
        <p className="numero-do-painel">{v.valor}</p>
        {v.parte !== undefined && <div className={`quanto-foi${v.teto && v.parte >= 1 ? ' passou' : v.teto && v.parte >= 0.8 ? ' perto' : ''}`} role="progressbar" aria-label={titulo} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(v.parte * 100))}><i style={{ width: `${Math.min(100, v.parte * 100)}%` }} /></div>}
        {v.legenda && <p className="legenda-do-painel">{v.legenda}</p>}
        {v.pontos && <NoTempo pontos={v.pontos} tipo="linha" titulo={titulo} baixo />}
      </>
    );
    case 'lista': return (
      <ul className="lista-do-painel">
        {v.itens.map((i) => (
          <li key={i.id}>
            {i.fazer && <input type="checkbox" checked={false} aria-label={`Concluir: ${i.texto}`} onChange={() => agir('concluir_tarefa', { texto: i.texto })} />}
            <span>{i.texto}{i.lugar && categorias && caderno ? <small>{i.detalhe?.split(',')[0]}, <Categoria caderno={caderno} lugar={i.lugar.nome} grupo={i.lugar.grupo} categorias={categorias} /></small> : i.detalhe && <small>{i.detalhe}</small>}</span>
            {i.valor && <b>{i.valor}</b>}
            {i.tirar && <button aria-label={`Tirar: ${i.texto}, ${i.valor ?? ''}`} title="Tirar" onClick={() => agir('caderno', { caderno: i.tirar!, fazer: 'tirar', texto: i.id })}>×</button>}
          </li>
        ))}
        {v.mais && <li className="mais-do-painel">e mais {v.mais}</li>}
      </ul>
    );
    case 'lugares': return (
      <>
        <p className="legenda-do-painel">Escolha uma vez e eu lembro nas próximas.</p>
        <ul className="lista-do-painel">
          {v.itens.map((i) => <li key={i.nome}><span>{i.nome}<small>{i.detalhe}</small></span><b>{i.valor}</b>{caderno && categorias && <Categoria caderno={caderno} lugar={i.nome} grupo="" categorias={categorias} />}</li>)}
          {v.mais && <li className="mais-do-painel">e mais {v.mais}</li>}
        </ul>
      </>
    );
    case 'barras': return <Barras pontos={v.pontos} />;
    case 'colunas': case 'linha': return <NoTempo pontos={v.pontos} tipo={v.forma} titulo={titulo} />;
    case 'texto': return <div className="texto-do-painel"><Texto texto={v.texto} /></div>;
    default: return v.texto ? <p className="vazio-do-painel">{v.texto}</p> : null;
  }
}

function Bloco({ b, painel, arrumando, primeiro, ultimo, caderno }: { b: BlocoVisto; painel: string; arrumando: boolean; primeiro: boolean; ultimo: boolean; caderno?: PainelVisto['caderno'] }) {
  const mexer = (fazer: string) => () => agir('painel', { painel, fazer, texto: b.id });
  const pe = b.em ? `Buscado ${quandoVeio(b.em)}.${b.quando ? ` ${b.quando[0]!.toUpperCase()}${b.quando.slice(1)}.` : ''}` : '';
  return (
    <section className={`bloco-do-painel ${b.visto.forma}${b.buscando ? ' buscando' : ''}`} aria-label={b.titulo} aria-busy={b.buscando === true}>
      <header>
        {b.caderno ? <h4><button title="Abrir o caderno" onClick={() => abrir(`caderno:${b.caderno}`)}>{b.titulo}</button></h4> : <h4>{b.titulo}</h4>}
        {arrumando && <span className="mexe-no-bloco"><button disabled={primeiro} aria-label={`Subir ${b.titulo}`} title="Subir" onClick={mexer('subir')}>↑</button><button disabled={ultimo} aria-label={`Descer ${b.titulo}`} title="Descer" onClick={mexer('descer')}>↓</button><button aria-label={`Tirar ${b.titulo}`} title="Tirar" onClick={mexer('tirar')}>×</button></span>}
      </header>
      <Mostra v={b.visto} titulo={b.titulo} caderno={caderno?.id} categorias={caderno?.categorias} />
      {b.erro && !b.buscando && <p className="erro-do-painel">{b.erro}</p>}
      {(pe || b.busca) && <footer>{b.buscando ? <span role="status">Buscando…</span> : <><span>{pe}</span>{b.busca && <button className="link" onClick={mexer('atualizar')}>{b.em ? 'Buscar de novo' : 'Buscar agora'}</button>}</>}</footer>}
    </section>
  );
}

const PRONTOS = ['agenda', 'tarefas', 'lembretes', 'objetivos', 'preços vigiados', 'dólar', 'tempo'];
/** O que dá para pôr com um clique: o que já existe nos cadernos da pessoa e o que todo mundo tem. */
function usePedidos(): string[] {
  const cadernos = useEstado((s) => s.retrato!.paineis.cadernos);
  return [...cadernos.slice(0, 4).flatMap((c) => { const n = c.nome.toLowerCase(); return c.conta === 'medida' ? [n, `${n} ao longo do tempo`] : [`${n} do mês`, `${n} por categoria`, `${n} por dia`]; }), ...PRONTOS];
}

function Novo() {
  const [nome, setNome] = useState(''), [linhas, setLinhas] = useState('');
  const pedidos = usePedidos(), lista = useEstado((s) => s.retrato!.paineis.lista);
  const ja = linhas.toLowerCase().split('\n').map((l) => l.trim()), modelos = MODELOS.filter((m) => !lista.some((p) => p.nome === m.nome));
  return (
    <div className="novo-painel">
      {!lista.length && <p className="abre-painel">Um painel junta em uma tela o que você quer ver sempre. Os números saem do que você me conta: “gastei 50 no mercado”, “meu peso é 72,5”.</p>}
      <div className="traz-extrato"><p>Tem o extrato do banco ou a fatura do cartão em OFX, CSV ou Excel? Eu separo por categoria. O arquivo não vai para a IA.</p><TrazerExtrato>Trazer extrato</TrazerExtrato></div>
      {modelos.length > 0 && <ul className="modelos-de-painel">{modelos.map((m) => <li key={m.nome}><button onClick={() => agir('painel', { painel: m.nome, fazer: 'criar' })}><b>{m.nome}</b><small>{m.diz}</small></button></li>)}</ul>}
      <form onSubmit={(e) => { e.preventDefault(); if (linhas.trim()) agir('painel', { painel: nome.trim() || 'Meu painel', fazer: 'criar', texto: linhas.trim() }); }}>
        <h3>Montar o seu</h3>
        <label>Nome<input value={nome} maxLength={40} placeholder="Meu painel" onChange={(e) => setNome(e.target.value)} /></label>
        <label>O que mostrar, um por linha<textarea rows={4} value={linhas} maxLength={2000} placeholder={'gastos por categoria\ndólar\nas 3 notícias mais importantes de IA, todo dia às 8h'} onChange={(e) => setLinhas(e.target.value)} /></label>
        <p className="ideias-do-painel">{pedidos.filter((p) => !ja.includes(p)).map((p) => <button type="button" key={p} onClick={() => setLinhas(`${linhas.trim() ? `${linhas.trim()}\n` : ''}${p}`)}>{p}</button>)}</p>
        <p className="dica">O que não estiver nos seus dados, a IA busca na internet no horário que você disser. Cada busca gasta um pouco do uso dela.</p>
        <p className="botoes"><button className="principal" disabled={!linhas.trim()}>Criar painel</button>{!lista.length && <button type="button" onClick={() => pedir('Monta um painel para mim. Pergunta o que eu quero acompanhar.')}>Montar conversando</button>}</p>
      </form>
    </div>
  );
}

/** Anota sem falar. Com `fixo`, sempre no mesmo caderno. */
function Anotar({ fixo, primeiro = '' }: { fixo?: { id: string; nome: string; unidade: string }; primeiro?: string }) {
  const cadernos = useEstado((s) => s.retrato!.paineis.cadernos);
  const [qual, setQual] = useState(primeiro), [valor, setValor] = useState(''), [oQue, setOQue] = useState('');
  const caderno = fixo ?? cadernos.find((c) => c.id === qual) ?? cadernos[0];
  if (!caderno) return null;
  const v = valorDito(valor.replace(/^r\$\s*/i, ''));
  return (
    <form className="anotar-no-caderno" onSubmit={(e) => { e.preventDefault(); if (!v) return; agir('anotar_valor', { caderno: caderno.nome, valor: v, ...(oQue.trim() ? { o_que: oQue.trim() } : {}) }); setValor(''); setOQue(''); }}>
      {!fixo && cadernos.length > 1 && <select value={caderno.id} aria-label="Em qual caderno" onChange={(e) => setQual(e.target.value)}>{cadernos.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select>}
      <input className="quanto" inputMode="decimal" value={valor} maxLength={20} aria-label={`Valor para ${caderno.nome}`} placeholder={caderno.unidade === 'R$' ? 'R$ 0,00' : caderno.unidade ? `0 ${caderno.unidade}` : 'Valor'} onChange={(e) => setValor(e.target.value)} />
      <input value={oQue} maxLength={80} aria-label="Com o quê" placeholder={caderno.nome === 'Gastos' ? 'Com o quê' : 'Observação'} onChange={(e) => setOQue(e.target.value)} />
      <button disabled={!v}>Anotar</button>
    </form>
  );
}

/** Um texto que se muda no lugar. */
function Mudar({ rotulo, valor, aoSalvar, children }: { rotulo: string; valor: string; aoSalvar: (v: string) => void; children: string }) {
  const [texto, setTexto] = useState<string | null>(null);
  if (texto === null) return <button onClick={() => setTexto(valor)}>{children}</button>;
  return (
    <form className="junto" onSubmit={(e) => { e.preventDefault(); if (texto.trim() && texto.trim() !== valor) aoSalvar(texto.trim()); setTexto(null); }}>
      <input autoFocus value={texto} maxLength={40} aria-label={rotulo} placeholder={rotulo} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setTexto(null); } }} />
      <button>Salvar</button>
    </form>
  );
}

function Apagar({ oQue, aoApagar }: { oQue: string; aoApagar: () => void }) {
  const [certo, setCerto] = useState(false);
  return certo ? <><button onClick={() => setCerto(false)}>Não apagar</button><button className="para" onClick={aoApagar}>{oQue}</button></> : <button onClick={() => setCerto(true)}>Apagar</button>;
}

const PERIODOS: ReadonlyArray<[string, string]> = [['', 'Este mês'], ['mês passado', 'Mês passado'], ['ano', 'Este ano'], ['tudo', 'Tudo']];
function Aberto({ p, quando, aoQuando }: { p: PainelVisto; quando: string; aoQuando: (q: string) => void }) {
  const [arrumando, setArrumando] = useState(false), [bloco, setBloco] = useState('');
  const pedidos = usePedidos(), temNo = p.blocos.find((b) => b.caderno)?.caderno, c = p.caderno;
  const naTela = new Set(p.blocos.map((b) => b.titulo.toLowerCase()));
  const por = (texto: string): void => { if (texto.trim()) agir('painel', { painel: p.id, fazer: 'por', texto: texto.trim() }); setBloco(''); };
  return (
    <>
      {c && <p className="periodos-do-caderno" role="group" aria-label="Período">{[...PERIODOS, ...(PERIODOS.some(([q]) => q === quando) ? [] : [[quando, quando.charAt(0).toUpperCase() + quando.slice(1).replace('marco', 'março')] as const])].map(([q, nome]) => <button key={q} aria-pressed={quando === q} onClick={() => aoQuando(q)}>{nome}</button>)}</p>}
      {c ? <Anotar fixo={c} /> : temNo && <Anotar primeiro={temNo} />}
      {p.blocos.length ? <div className="blocos-do-painel">{p.blocos.map((b, i) => <Bloco key={b.id} b={b} painel={p.id} arrumando={arrumando} primeiro={i === 0} ultimo={i === p.blocos.length - 1} {...(c ? { caderno: c } : {})} />)}</div> : <p className="vazio-do-painel">Este painel está vazio. Ponha o primeiro bloco aqui embaixo.</p>}
      {(arrumando || (!c && !p.blocos.length)) && (
        <form className="por-no-painel" onSubmit={(e) => { e.preventDefault(); por(bloco); }}>
          <p className="junto"><input value={bloco} maxLength={300} aria-label="Bloco novo" placeholder="O que mais mostrar" onChange={(e) => setBloco(e.target.value)} /><button disabled={!bloco.trim()}>Pôr</button></p>
          <p className="ideias-do-painel">{pedidos.filter((x) => !naTela.has(x)).map((x) => <button type="button" key={x} onClick={() => por(x)}>{x}</button>)}</p>
        </form>
      )}
      <div className="botoes">
        {c ? (
          <>
            <Mudar rotulo={c.nome === 'Gastos' ? 'Limite por mês' : 'Meta'} valor={c.meta ? String(c.meta).replace('.', ',') : ''} aoSalvar={(v) => agir('caderno', { caderno: c.id, fazer: 'meta', texto: v })}>{c.meta ? (c.nome === 'Gastos' ? 'Mudar o limite' : 'Mudar a meta') : c.nome === 'Gastos' ? 'Pôr um limite' : 'Pôr uma meta'}</Mudar>
            {c.meta && <button onClick={() => agir('caderno', { caderno: c.id, fazer: 'meta', texto: 'nenhuma' })}>{c.nome === 'Gastos' ? 'Tirar o limite' : 'Tirar a meta'}</button>}
            {c.categorias && <TrazerExtrato>Trazer extrato do banco</TrazerExtrato>}
            <button onClick={() => agir('caderno', { caderno: c.id, fazer: 'planilha' })}>Baixar planilha</button>
            <Mudar rotulo="Nome do caderno" valor={c.nome} aoSalvar={(v) => agir('caderno', { caderno: c.id, fazer: 'renomear', texto: v })}>Renomear</Mudar>
            <Apagar oQue={c.total === 1 ? 'Apagar a anotação e o caderno' : `Apagar as ${c.total} anotações`} aoApagar={() => { agir('caderno', { caderno: c.id, fazer: 'apagar' }); abrir(''); }} />
          </>
        ) : (
          <>
            <button aria-pressed={arrumando} onClick={() => setArrumando(!arrumando)}>{arrumando ? 'Pronto' : 'Arrumar'}</button>
            {p.blocos.some((b) => b.busca) && <button onClick={() => agir('painel', { painel: p.id, fazer: 'atualizar' })}>Buscar tudo de novo</button>}
            {arrumando && <><Mudar rotulo="Nome do painel" valor={p.nome} aoSalvar={(v) => agir('painel', { painel: p.id, fazer: 'renomear', texto: v })}>Renomear</Mudar><Apagar oQue="Apagar o painel" aoApagar={() => { agir('painel', { painel: p.id, fazer: 'apagar' }); abrir(''); }} /></>}
          </>
        )}
      </div>
    </>
  );
}

/** Os painéis que a pessoa montou e os cadernos de onde saem os números. */
export function MeusPaineis() {
  const retrato = useEstado((s) => s.retrato!), pedido = useEstado((s) => s.painelAberto), visto = useEstado((s) => s.painelVisto);
  const { lista, cadernos } = retrato.paineis;
  const existe = pedido === NOVO || lista.some((p) => p.id === pedido) || cadernos.some((c) => `caderno:${c.id}` === pedido);
  const id = existe ? pedido : lista[0]?.id ?? (cadernos[0] ? `caderno:${cadernos[0].id}` : NOVO);
  const medida = cadernos.some((c) => `caderno:${c.id}` === id && c.conta === 'medida');
  const [periodo, setPeriodo] = useState<{ id: string; quando: string }>({ id: '', quando: '' });
  const quando = periodo.id === id ? periodo.quando : medida ? 'tudo' : '', pedidoQuando = useEstado((s) => s.painelQuando);
  // Quem trouxe um extrato de dezembro não quer ver janeiro vazio.
  useEffect(() => { if (pedidoQuando) { setPeriodo({ id: pedido, quando: pedidoQuando }); useEstado.setState({ painelQuando: '' }); } }, [pedidoQuando, pedido]);
  // O retrato muda quando qualquer coisa muda. Pede de novo no máximo a cada 400 ms, e sempre depois da última mudança.
  const ultimo = useRef({ chave: '', em: 0 });
  useEffect(() => {
    if (id === NOVO) return;
    const chave = `${id}|${quando}`, espera = ultimo.current.chave === chave ? Math.max(0, 400 - (Date.now() - ultimo.current.em)) : 0;
    const t = setTimeout(() => { ultimo.current = { chave, em: Date.now() }; enviar({ tipo: 'painel', id, ...(quando ? { quando } : {}) }); }, espera);
    return () => clearTimeout(t);
  }, [id, quando, retrato]);
  const p = visto?.id === id ? visto.painel : null;
  return (
    <div className="quadro paineis">
      {(lista.length > 0 || cadernos.length > 0) && (
        <nav className="quais-paineis" aria-label="Painéis e cadernos">
          {lista.map((x) => <button key={x.id} aria-current={id === x.id} onClick={() => abrir(x.id)}>{x.nome}</button>)}
          <button aria-current={id === NOVO} onClick={() => abrir(NOVO)}>+ Painel</button>
          {cadernos.length > 0 && <span>Cadernos</span>}
          {cadernos.map((c) => <button key={c.id} aria-current={id === `caderno:${c.id}`} onClick={() => abrir(`caderno:${c.id}`)}>{c.nome}</button>)}
        </nav>
      )}
      {id === NOVO ? <Novo /> : p ? <Aberto key={id} p={p} quando={quando} aoQuando={(q) => setPeriodo({ id, quando: q })} /> : <p className="vazio-do-painel" role="status">Abrindo…</p>}
    </div>
  );
}
