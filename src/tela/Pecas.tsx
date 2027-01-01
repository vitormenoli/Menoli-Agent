import { noLink } from '../../nucleo/marcas';
import type { Foto } from '../../nucleo/midia';
import type { Fonte } from '../../nucleo/internet';
import { andamento, type Etapa } from '../../nucleo/etapas';
import type { Opiniao } from '../../nucleo/opinioes';
import { escolhi, type ParaEscolher } from '../../nucleo/perguntas';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { SEM_CENSURA } from '../../nucleo/semCensura';
import { dizer, enviar, fecharRecado, useEstado } from '../estado';
import { aoMudarTela, telaVisivel } from '../visivel';
import { nivel } from '../voz/audio';
import { Icone } from './Icones';
import { Texto as Resposta } from './Texto';

const fechar = () => useEstado.setState({ janela: 'nenhuma' });

/** Barrinha com o volume do microfone, atualizada direto no elemento para não redesenhar a tela. */
export function Medidor() {
  const barra = useRef<HTMLElement>(null);
  useEffect(() => {
    // Em silêncio não há o que redesenhar: pedir um quadro a cada volta da tela mantinha a placa acordada à toa.
    let relogio: ReturnType<typeof setInterval> | undefined;
    let ultimo = '';
    const passo = () => { const v = `scaleX(${nivel.microfone.toFixed(2)})`; if (barra.current && v !== ultimo) barra.current.style.transform = ultimo = v; };
    const ligar = () => { clearInterval(relogio); if (telaVisivel()) { passo(); relogio = setInterval(passo, 33); } };
    ligar();
    const parar = aoMudarTela(ligar);
    return () => { parar(); clearInterval(relogio); };
  }, []);
  return <span className="som" aria-hidden="true"><i ref={barra} /></span>;
}

/** Vai na tela e também dentro da janela aberta: ela fica por cima de tudo, e escondia os recados. */
export function Recados() {
  const recados = useEstado((s) => s.recados);
  return (
    <div className="recados" aria-live="polite">
      {recados.map((r) => <div key={r.id} className={`recado ${r.tom}`}><b>{r.titulo}</b><p>{r.texto}</p><button type="button" aria-label="Fechar" onClick={() => fecharRecado(r.id)}><Icone n="fechar" /></button></div>)}
    </div>
  );
}

/** Um cartão que pede uma resposta. Abre por cima até das configurações e das conversas: atrás delas ninguém via, e ele vencia sozinho. */
export function Veu({ aoSair, children }: { aoSair: () => void; children: ReactNode }) {
  const caixa = useRef<HTMLDialogElement>(null);
  const janela = useEstado((s) => s.janela);
  const foco = useRef<HTMLElement | null>(null);
  // No desenho, e não depois: fechar antes de sair da página devolve o foco para onde a pessoa estava.
  useLayoutEffect(() => {
    const d = caixa.current!;
    const dentro = () => { if (document.activeElement instanceof HTMLElement && d.contains(document.activeElement)) foco.current = document.activeElement; };
    dentro();
    d.showModal();
    // Abrir leva o foco para o primeiro botão. Ele volta para o não.
    foco.current?.focus();
    return () => { dentro(); d.close(); };
  }, [janela]);
  return (
    <dialog ref={caixa} className="veu forte" role="presentation" onCancel={(e) => { e.preventDefault(); aoSair(); }} onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation(); }}>
      {children}
      <Recados />
    </dialog>
  );
}

/** O foco começa no botão de fechar, ou no que tiver `data-foco` (o `autoFocus` do React chega antes de a janela abrir). */
export function Janela({ titulo, estreita, curta, aoFechar = fechar, children }: { titulo: string; estreita?: boolean; /** Só da altura do que tem dentro. */ curta?: boolean; aoFechar?: () => void; children: ReactNode }) {
  const caixa = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = caixa.current!; d.showModal(); d.querySelector<HTMLElement>('[data-foco]')?.focus(); return () => d.close(); }, []);
  return (
    <dialog ref={caixa} className={`janela${estreita ? ' estreita' : ''}${curta ? ' curta' : ''}`} aria-label={titulo} onCancel={(e) => { e.preventDefault(); aoFechar(); }} onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation(); }} onClick={(e) => { if (e.target === caixa.current) aoFechar(); }}>
      <div className="miolo">
        <header><h2>{titulo}</h2><button aria-label="Fechar" onClick={aoFechar}><Icone n="fechar" /></button></header>
        {children}
      </div>
      <Recados />
    </dialog>
  );
}

export function Campo({ nome, dica, children }: { nome: string; dica?: ReactNode; children: ReactNode }) {
  return <label className="campo"><span>{nome}</span>{children}{dica && <small>{dica}</small>}</label>;
}

/** Campo de texto que só salva quando a pessoa termina. */
export function Texto({ valor, aoSalvar, ...resto }: { valor: string; aoSalvar: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current && document.activeElement !== ref.current) ref.current.value = valor; }, [valor]);
  return <input ref={ref} defaultValue={valor} {...resto} onBlur={(e) => { if (e.target.value !== valor) aoSalvar(e.target.value); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

/** Uma lista de textos que a pessoa aumenta e diminui. */
export function Lista({ titulo, dica, valor, aoMudar, exemplo = 'Cole o caminho completo da pasta', botao = 'Liberar' }: { titulo: string; dica: string; valor: string[]; aoMudar: (v: string[]) => void; exemplo?: string; botao?: string }) {
  const [nova, setNova] = useState('');
  return (
    <div className="campo"><span>{titulo}</span><small>{dica}</small>
      <ul className="pastas">{valor.map((p) => <li key={p}><code>{p}</code><button aria-label={`Tirar ${p}`} onClick={() => aoMudar(valor.filter((x) => x !== p))}><Icone n="fechar" /></button></li>)}</ul>
      <form className="junto" onSubmit={(e) => { e.preventDefault(); if (nova.trim()) { aoMudar([...valor, nova.trim().replace(/^"|"$/g, '')]); setNova(''); } }}>
        <input value={nova} onChange={(e) => setNova(e.target.value)} placeholder={exemplo} spellCheck={false} aria-label={`Novo item em ${titulo}`} /><button disabled={!nova.trim()}>{botao}</button>
      </form>
    </div>
  );
}

export function Escolha<T extends string>({ valor, opcoes, aoMudar, nome }: { valor: T; opcoes: ReadonlyArray<readonly [T, string]>; aoMudar: (v: T) => void; nome: string }) {
  return (
    <div className="escolha" role="radiogroup" aria-label={nome}>
      {opcoes.map(([id, texto]) => <button type="button" role="radio" aria-checked={valor === id} key={id} onClick={() => aoMudar(id)}>{texto}</button>)}
    </div>
  );
}

/** Só o domínio aparece junto do título: é o que diz se dá para confiar no link. O que o texto já lista não repete. */
export function Fontes({ lista, texto = '' }: { lista: Fonte[] | undefined; texto?: string }) {
  const faltam = lista?.filter((f) => !texto.includes(`](${noLink(f.endereco)})`));
  if (!faltam?.length) return null;
  return <ul className="fontes" aria-label="Fontes">{faltam.map((f) => <li key={f.endereco}><a href={f.endereco} target="_blank" rel="noreferrer" title={f.endereco}><span>{f.titulo}</span><small>{new URL(f.endereco).hostname.replace(/^www\./, '')}</small></a></li>)}</ul>;
}

/** O que ele acabou de salvar, para conferir sem abrir o arquivo. */
export function Fotos({ lista }: { lista: Foto[] | undefined }) {
  const nuvem = useEstado((s) => s.retrato?.nuvem === true);
  if (!lista?.length) return null;
  const abrir = (nome: string, pasta: boolean) => enviar({ tipo: 'abrir_captura', nome, pasta });
  return (
    <div className="fotos">
      {lista.map((f, i) => (
        <figure key={i} className={f.video ? 'de-video' : undefined}>
          {f.som && <audio src={`/estudio/${f.som}`} controls preload="metadata" aria-label={f.nome} onError={(e) => { e.currentTarget.hidden = true; }} />}
          {f.mini && <img src={`data:image/jpeg;base64,${f.mini}`} alt={f.video ? `Um quadro do vídeo ${f.nome}` : f.nome} title={f.nome} />}
          {f.abrir && !nuvem && <figcaption><button type="button" onClick={() => abrir(f.nome, false)}>Abrir</button><button type="button" onClick={() => abrir(f.nome, true)}>Abrir a pasta</button></figcaption>}
        </figure>
      ))}
    </div>
  );
}

/** As respostas inteiras, lado a lado, embaixo da comparação. */
export function Opinioes({ lista }: { lista: Opiniao[] | undefined }) {
  if (!lista?.length) return null;
  return <div className="opinioes">{lista.map((o) => <section key={o.id} aria-label={`Resposta de ${o.nome}`} tabIndex={0}><h4>{o.nome}</h4><Resposta texto={o.texto.replace(/\*\*/g, '')} /></section>)}</div>;
}

/** O que ele se propôs a fazer em um pedido comprido, riscado conforme termina. */
export function Etapas({ lista, andando }: { lista: Etapa[] | undefined; andando: boolean }) {
  if (!lista?.length) return null;
  return (
    <ol className={`etapas${andando ? ' andando' : ''}`} aria-label={`Etapas: ${andamento(lista)} prontas`}>
      {lista.map((e, i) => <li key={i} className={e.estado}><i aria-hidden="true" /><span>{e.texto}</span>{e.estado === 'feita' && <small className="so-leitor">feita</small>}</li>)}
    </ol>
  );
}

/** Os botões de uma resposta que termina perguntando qual opção a pessoa quer. Escrever outra coisa no campo continua valendo. */
export function Opcoes({ nomes, varias }: ParaEscolher) {
  const [marcadas, setMarcadas] = useState<readonly number[]>([]);
  const clicar = (i: number) => (varias ? setMarcadas((m) => (m.includes(i) ? m.filter((x) => x !== i) : [...m, i])) : dizer(escolhi([i])));
  return (
    <div className="para-escolher" role="group" aria-label={varias ? 'Marque as opções que você quer' : 'Escolha uma opção'}>
      {nomes.map((o, i) => <button key={o} {...(varias ? { 'aria-pressed': marcadas.includes(i) } : {})} onClick={() => clicar(i)}><i aria-hidden="true">{i + 1}</i>{o}</button>)}
      {varias && <button className="principal" disabled={!marcadas.length} onClick={() => dizer(escolhi(marcadas))}>{marcadas.length > 1 ? `Mandar as ${marcadas.length}` : 'Mandar'}</button>}
    </div>
  );
}

export function Chave({ ligada, aoMudar, nome, dica }: { ligada: boolean; aoMudar: (v: boolean) => void; nome: string; dica?: string }) {
  return (
    <label className="chave"><span>{nome}{dica && <small>{dica}</small>}</span><input type="checkbox" role="switch" checked={ligada} onChange={(e) => aoMudar(e.target.checked)} /></label>
  );
}

/** Para qual IA um texto vai, dito antes do clique. Nulo sem IA escolhida. */
export function useDestino(oque: string): { id: string; dica: string; /** O texto não sai deste PC. */ fica: boolean } | null {
  const { config, semCensura, provedores } = useEstado((s) => s.retrato!);
  if (semCensura.estado === 'ligado') return { id: SEM_CENSURA, fica: true, dica: 'O modelo sem censura roda neste PC: o texto não sai daqui.' };
  const p = provedores.find((x) => x.id === config.cerebro);
  if (!p || p.id === 'comandos') return null;
  // O endereço de uma IA local pode ter sido trocado pelo de outro computador.
  const url = config.provedores[p.id]?.url || p.url;
  const fica = p.grupo === 'local' && /^https?:\/\/(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])(?:[:/]|$)/i.test(url);
  return { id: p.id, fica, dica: fica ? `${p.nome} roda neste PC: o texto não sai daqui.` : `${oque} sai deste PC e vai para: ${p.nome}.` };
}

export const megas = (b: number): string => `${Math.round(b / 1e6)} MB`;
export const gigas = (b: number): string => (b < 1e9 ? megas(b) : `${(b / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`);
