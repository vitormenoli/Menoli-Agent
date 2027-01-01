import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { diasEntre, falarDias, MAIS_NOVOS, MAX_FRENTE, MAX_NOME_DO_BARALHO, MAX_VERSO, NOTAS, type ResumoDoBaralho } from '../../nucleo/cartoes';
import type { CartaoNaLista } from '../../nucleo/estudo';
import { diaIso } from '../../nucleo/pessoas';
import { normalizar } from '../../nucleo/texto';
import { acao, dizer, enviar, useEstado } from '../estado';
import { porNaFila, trabalhando } from '../fila';
import { Icone } from './Icones';

const pedir = (texto: string): void => { if (!trabalhando(useEstado.getState()) || !porNaFila(texto, [], [])) dizer(texto); if (matchMedia('(max-width: 1080px)').matches) useEstado.setState({ acompanhar: '' }); };
const abrir = (baralho: string): void => useEstado.setState({ baralhoAberto: baralho, estudo: null, baralhoVisto: null });
const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;
const EH_ARQUIVO = /\.(?:pdf|docx|pptx|txt|md|csv|tsv|mp4|m4v|mov|mkv|webm)$|^(?:o )?(?:meu )?[uú]ltimo v[ií]deo$/i;
const comoVai = (b: ResumoDoBaralho, hoje: string): string => [
  plural(b.total, 'cartão', 'cartões'),
  b.hoje ? `${b.hoje} para hoje` : b.proximo ? `em dia, volta ${falarDias(diasEntre(hoje, b.proximo))}` : b.total ? 'em dia' : '',
  b.prova ? `prova ${b.prova === hoje ? 'hoje' : falarDias(diasEntre(hoje, b.prova))}` : '',
].filter(Boolean).join(', ');

function Novo({ aoFechar }: { aoFechar: () => void }) {
  const [oque, setOque] = useState(''), [quantos, setQuantos] = useState(20);
  const dito = oque.trim(), arquivo = EH_ARQUIVO.test(dito);
  const noCelular = useEstado((s) => s.retrato!.aparelho !== undefined);
  return (
    <form className="novo-objetivo" onSubmit={(e) => { e.preventDefault(); if (dito.length < 3) return; pedir(`Cria ${quantos} cartões ${arquivo ? 'do' : 'sobre'} ${dito}`); aoFechar(); }}>
      <label>O que você quer estudar?<input autoFocus value={oque} maxLength={300} placeholder={noCelular ? 'Revolução Francesa' : 'aula.pdf, último vídeo ou Revolução Francesa'} onChange={(e) => setOque(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); aoFechar(); } }} /></label>
      <fieldset className="quantos-cartoes"><legend>Quantos cartões?</legend>{[10, 20, 40, 60].map((n) => <label key={n}><input type="radio" name="quantos" checked={quantos === n} onChange={() => setQuantos(n)} /><span>{n}</span></label>)}</fieldset>
      {dito.length > 2 && <p className="dica">{arquivo ? 'As perguntas saem só do que está nele.' : 'Saem do que a IA sabe, então confira antes de decorar.'}</p>}
      <p className="botoes"><button type="button" onClick={aoFechar}>Cancelar</button><button type="button" disabled={!dito || arquivo} title="Cria o baralho vazio, para você escrever as perguntas" onClick={() => { enviar({ tipo: 'cartoes', fazer: 'novo', baralho: '', nome: dito }); aoFechar(); }}>Escrever os meus</button><button className="principal" disabled={dito.length < 3}>Criar cartões</button></p>
    </form>
  );
}

function Lista() {
  const baralhos = useEstado((s) => s.retrato!.baralhos);
  const [criando, setCriando] = useState(false);
  const hoje = diaIso(new Date()), total = baralhos.reduce((n, b) => n + b.hoje, 0);
  const todos = [...baralhos].sort((a, b) => b.hoje - a.hoje || a.nome.localeCompare(b.nome, 'pt-BR'));
  return (
    <div className="quadro objetivos estudar">
      {criando ? <Novo aoFechar={() => setCriando(false)} /> : <p className="botoes topo-do-estudo"><button onClick={() => setCriando(true)}>Novo baralho</button>{baralhos.length > 0 && <span>{total ? `${plural(total, 'cartão', 'cartões')} para hoje` : 'Tudo em dia'}</span>}</p>}
      {todos.length > 0
        ? <ul>{todos.map((b) => (
          <li key={b.id} className="objetivo baralho">
            <h3><button onClick={() => abrir(b.id)}>{b.nome}</button></h3>
            <p className="como-vai">{comoVai(b, hoje)}</p>
            <p className="botoes"><button className={b.hoje ? 'estude' : ''} onClick={() => abrir(b.id)}>{b.hoje ? 'Estudar' : 'Abrir'}</button><button onClick={() => abrir(`${b.id}:cartoes`)}>Ver os cartões</button></p>
          </li>
        ))}</ul>
        : !criando && <div className="nada-no-quadro"><p>Nenhum baralho ainda.</p><p>Eu transformo um PDF, um vídeo ou um assunto em perguntas e respostas, e cada uma volta pouco antes de você esquecer. Diga, por exemplo: “cria 20 cartões do aula.pdf”.</p></div>}
    </div>
  );
}

/** Um cartão para escrever ou corrigir. */
function Escrever({ baralho, c, naMesa, aoFechar }: { baralho: string; c?: Pick<CartaoNaLista, 'id' | 'frente' | 'verso'>; naMesa?: true; aoFechar: () => void }) {
  const [frente, setFrente] = useState(c?.frente ?? ''), [verso, setVerso] = useState(c?.verso ?? '');
  const primeiro = useRef<HTMLTextAreaElement>(null), serve = frente.trim() && verso.trim();
  const salvar = (): void => {
    if (!serve) return;
    enviar({ tipo: 'cartoes', fazer: 'salvar', baralho, ...(c ? { cartao: c.id } : {}), frente, verso, ...(naMesa ? { mesa: true as const } : {}) });
    if (c) return aoFechar();
    setFrente(''); setVerso(''); primeiro.current?.focus();
  };
  return (
    <form className="escrever-cartao" onSubmit={(e) => { e.preventDefault(); salvar(); }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') aoFechar(); else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); salvar(); } }}>
      <label>Pergunta<textarea ref={primeiro} autoFocus rows={2} value={frente} maxLength={MAX_FRENTE} onChange={(e) => setFrente(e.target.value)} /></label>
      <label>Resposta<textarea rows={3} value={verso} maxLength={MAX_VERSO} onChange={(e) => setVerso(e.target.value)} /></label>
      <p className="botoes"><button type="button" onClick={aoFechar}>{c ? 'Cancelar' : 'Fechar'}</button><button className="principal" disabled={!serve}>{c ? 'Salvar' : 'Pôr no baralho'}</button></p>
    </form>
  );
}

function Mesa({ b }: { b: ResumoDoBaralho }) {
  const e = useEstado((s) => (s.estudo?.baralho === b.id ? s.estudo : null));
  const [virado, setVirado] = useState(false), [corrigindo, setCorrigindo] = useState(false), [apagando, setApagando] = useState(false);
  const caixa = useRef<HTMLDivElement>(null), c = e?.cartao ?? null, vez = `${c?.id ?? ''}/${e?.feitos ?? 0}`;
  useEffect(() => { if (!e) enviar({ tipo: 'cartoes', fazer: 'abrir', baralho: b.id }); }, [b.id, e === null]);
  useEffect(() => { setVirado(false); setCorrigindo(false); setApagando(false); }, [vez]);
  if (!e) return <p className="nada-agora">Abrindo…</p>;
  // O botão some quando é clicado. O foco fica na mesa, para o teclado continuar valendo.
  const virar = (): void => { caixa.current?.focus({ preventScroll: true }); setVirado(true); };
  const nota = (n: number): void => { if (!c) return; caixa.current?.focus({ preventScroll: true }); enviar({ tipo: 'cartoes', fazer: 'nota', baralho: b.id, cartao: c.id, nota: n }); };
  const voltar = (): void => { if (e.podeVoltar) enviar({ tipo: 'cartoes', fazer: 'voltar', baralho: b.id }); };
  const tecla = (k: KeyboardEvent): void => {
    if (corrigindo || k.ctrlKey || k.metaKey || k.altKey) return;
    const noBotao = (k.target as HTMLElement).closest('button, summary, input, textarea');
    if (!virado && (k.key === ' ' || k.key === 'Enter') && !noBotao) { k.preventDefault(); virar(); }
    else if (virado && /^[1-4]$/.test(k.key)) { k.preventDefault(); nota(Number(k.key)); }
    else if (virado && k.key === ' ' && !noBotao) { k.preventDefault(); nota(3); }
    else if (k.key === 'Backspace') { k.preventDefault(); voltar(); }
  };
  const ao = e.feitos + e.faltam;
  return (
    <div className="mesa" ref={caixa} tabIndex={-1} onKeyDown={tecla}>
      <div className="barra-do-objetivo" role="progressbar" aria-label="Quanto já foi hoje" aria-valuemin={0} aria-valuemax={ao} aria-valuenow={e.feitos}><i style={{ width: `${ao ? (e.feitos / ao) * 100 : 100}%` }} /></div>
      {c ? corrigindo ? <Escrever baralho={b.id} c={c} naMesa aoFechar={() => setCorrigindo(false)} /> : (
        <>
          <article className="cartao-de-estudo" key={vez}>
            {(c.novo || c.denovo) && <small>{c.novo ? 'Novo' : 'De novo'}</small>}
            <p className="frente">{c.frente}</p>
            {virado && <div className="verso" role="status"><p>{c.verso}</p>{c.de && <details><summary>De onde veio</summary><p>{c.de}</p></details>}</div>}
          </article>
          {virado
            ? <div className="notas" role="group" aria-label="Como foi?">{NOTAS.map(([n, nome]) => <button key={n} className={`nota-${n}`} title={`Tecla ${n}`} onClick={() => nota(n)}>{nome}<small>{c.prazos[n - 1]}</small></button>)}</div>
            : <button className="mostrar-resposta" onClick={virar}>Mostrar a resposta</button>}
          {apagando
            ? <p className="botoes"><button autoFocus onClick={() => setApagando(false)}>Manter</button><button className="para" onClick={() => enviar({ tipo: 'cartoes', fazer: 'apagar', baralho: b.id, cartao: c.id, mesa: true })}>Apagar o cartão</button></p>
            : <p className="botoes da-mesa"><span>{e.faltam === 1 ? 'Falta 1' : `Faltam ${e.faltam}`}</span>{e.podeVoltar && <button onClick={voltar}>Voltar um</button>}<button onClick={() => setCorrigindo(true)}>Corrigir</button><button onClick={() => setApagando(true)}>Apagar</button></p>}
        </>
      ) : (
        <div className="fim-do-estudo" role="status">
          <p>{e.feitos ? 'Pronto por hoje.' : b.total ? 'Nada para hoje.' : 'Este baralho está vazio.'}</p>
          <p>{[e.feitos ? `${plural(e.feitos, 'resposta', 'respostas')}, ${plural(e.certos, 'certa', 'certas')}.` : '', e.proximo ? `O próximo cartão volta ${falarDias(diasEntre(diaIso(new Date()), e.proximo))}.` : ''].filter(Boolean).join(' ')}</p>
          <p className="botoes">{e.novosGuardados > 0 && <button onClick={() => enviar({ tipo: 'cartoes', fazer: 'mais', baralho: b.id })}>Estudar mais {Math.min(MAIS_NOVOS, e.novosGuardados)}</button>}{e.podeVoltar && <button onClick={voltar}>Voltar um</button>}{!b.total && <button onClick={() => abrir(`${b.id}:cartoes`)}>Escrever cartões</button>}</p>
        </div>
      )}
    </div>
  );
}

function Um({ baralho, c, hoje }: { baralho: string; c: CartaoNaLista; hoje: string }) {
  const [mexendo, setMexendo] = useState<'' | 'corrigir' | 'apagar'>('');
  if (mexendo === 'corrigir') return <li><Escrever baralho={baralho} c={c} aoFechar={() => setMexendo('')} /></li>;
  return (
    <li>
      <div><p>{c.frente}</p><p className="verso">{c.verso}</p><small>{[c.quando === undefined ? 'Novo' : `Volta ${falarDias(diasEntre(hoje, c.quando))}`, c.erros ? `esquecido ${plural(c.erros, 'vez', 'vezes')}` : ''].filter(Boolean).join(', ')}</small></div>
      {mexendo === 'apagar'
        ? <p className="botoes"><button autoFocus onClick={() => setMexendo('')}>Manter</button><button className="para" onClick={() => enviar({ tipo: 'cartoes', fazer: 'apagar', baralho, cartao: c.id })}>Apagar</button></p>
        : <p className="botoes"><button aria-label={`Corrigir: ${c.frente}`} title="Corrigir" onClick={() => setMexendo('corrigir')}><Icone n="lapis" /></button><button aria-label={`Apagar: ${c.frente}`} title="Apagar" onClick={() => setMexendo('apagar')}><Icone n="lixo" /></button></p>}
    </li>
  );
}

const DE_UMA_VEZ = 100;
function Cartoes({ b }: { b: ResumoDoBaralho }) {
  const visto = useEstado((s) => (s.baralhoVisto?.id === b.id ? s.baralhoVisto.cartoes : null)), semExportar = useEstado((s) => s.retrato!.aparelho !== undefined);
  const [busca, setBusca] = useState(''), [escrevendo, setEscrevendo] = useState(false), [nome, setNome] = useState(b.nome), [prova, setProva] = useState(b.prova ?? ''), [apagando, setApagando] = useState(false), [quantos, setQuantos] = useState(DE_UMA_VEZ);
  useEffect(() => { enviar({ tipo: 'cartoes', fazer: 'ver', baralho: b.id }); }, [b.id, b.total]);
  const hoje = diaIso(new Date()), n = normalizar(busca).trim(), todos = (visto ?? []).filter((c) => !n || normalizar(`${c.frente} ${c.verso}`).includes(n)), mudou = nome.trim() !== b.nome || prova !== (b.prova ?? '');
  return (
    <div className="cartoes-do-baralho">
      {escrevendo ? <Escrever baralho={b.id} aoFechar={() => setEscrevendo(false)} /> : <p className="botoes"><button onClick={() => setEscrevendo(true)}>Escrever um cartão</button>{b.total > 8 && <input type="search" value={busca} aria-label="Procurar nos cartões" placeholder="Procurar" onChange={(e) => setBusca(e.target.value)} />}</p>}
      {visto === null ? <p className="nada-agora">Abrindo…</p> : todos.length > 0 ? <ul>{todos.slice(0, quantos).map((c) => <Um key={c.id} baralho={b.id} c={c} hoje={hoje} />)}</ul> : <p className="nada-agora">{n ? 'Nenhum cartão com isso.' : 'Nenhum cartão ainda. Escreva o primeiro, ou peça: “cria 20 cartões do aula.pdf”.'}</p>}
      {todos.length > quantos && <button className="link" onClick={() => setQuantos(quantos + DE_UMA_VEZ)}>Mostrar mais {Math.min(DE_UMA_VEZ, todos.length - quantos)}</button>}
      <form className="ajustes-do-baralho" onSubmit={(e) => { e.preventDefault(); if (nome.trim()) enviar({ tipo: 'cartoes', fazer: 'baralho', baralho: b.id, nome, prova }); }}>
        <label>Nome<input value={nome} maxLength={MAX_NOME_DO_BARALHO} onChange={(e) => setNome(e.target.value)} /></label>
        <label>Dia da prova, se tiver<input type="date" value={prova} min={hoje} onChange={(e) => setProva(e.target.value)} /></label>
        <button disabled={!mudou || !nome.trim()}>Salvar</button>
      </form>
      {b.fonte && <p className="dica">Saiu de {b.fonte}.</p>}
      {apagando
        ? <p className="botoes"><button autoFocus onClick={() => setApagando(false)}>Manter</button><button className="para" onClick={() => { enviar({ tipo: 'cartoes', fazer: 'apagar_baralho', baralho: b.id }); abrir(''); }}>Apagar {plural(b.total, 'cartão', 'cartões')} e o que você estudou</button></p>
        : <p className="botoes">{!semExportar && b.total > 0 && <button onClick={() => acao('estudar', { fazer: 'exportar', baralho: b.nome })}>Salvar para o Anki</button>}<button onClick={() => setApagando(true)}>Apagar o baralho</button></p>}
    </div>
  );
}

/** Cartões de pergunta e resposta: cada um volta pouco antes de ser esquecido. */
export function Estudar() {
  const aberto = useEstado((s) => s.baralhoAberto), [id = '', parte] = aberto.split(':');
  const b = useEstado((s) => s.retrato!.baralhos.find((x) => x.id === id));
  if (!b) return <Lista />;
  return (
    <div className="quadro objetivos estudar">
      <p className="botoes topo-do-estudo"><button onClick={() => abrir('')}>Baralhos</button><b>{b.nome}</b><button onClick={() => abrir(parte ? b.id : `${b.id}:cartoes`)}>{parte ? 'Estudar' : 'Ver os cartões'}</button></p>
      {parte ? <Cartoes key={b.id} b={b} /> : <Mesa key={b.id} b={b} />}
    </div>
  );
}
