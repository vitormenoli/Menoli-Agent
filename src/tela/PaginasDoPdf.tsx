import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { entre, levar, passo, virar } from '../../nucleo/arrumarPaginas';
import { escreverMontagem, type PaginaMontada } from '../../nucleo/mexerPdf';
import { baixar } from '../entregas';
import { acao, recado, useEstado } from '../estado';
import { pegarToken } from '../ligacao';
import type { PdfAberto } from '../pdf';
import { Janela } from './Pecas';

export interface PdfParaArrumar { id: string; nome: string; pdf: PdfAberto; sinal: AbortSignal; /** Diz ao servidor que a pessoa ainda está aqui. */ viva(): void }

/** Abre a janela das páginas e espera a pessoa fechar. */
export function arrumarPaginas(o: PdfParaArrumar): Promise<void> {
  return new Promise((ok) => {
    const relogio = setInterval(o.viva, 30_000), fechar = (): void => {
      clearInterval(relogio);
      o.sinal.removeEventListener('abort', fechar);
      if (useEstado.getState().paginasDoPdf === desenho) useEstado.setState({ paginasDoPdf: null });
      ok();
    }, desenho = () => <PaginasDoPdf key={o.id} {...o} aoFechar={fechar} />;
    o.sinal.addEventListener('abort', fechar, { once: true });
    useEstado.setState({ paginasDoPdf: desenho, janela: 'nenhuma' });
  });
}

/** Uma página desenhada de cada vez: várias juntas só deixariam a primeira demorar mais. */
let vez: Promise<unknown> = Promise.resolve();
function usarDesenho(pdf: PdfAberto, pagina: number, lado: number, visivel: boolean): string | null {
  const [onde, setOnde] = useState<string | null>(null);
  useEffect(() => {
    if (!visivel) return;
    const corte = new AbortController();
    let url = '';
    vez = vez.then(async () => {
      if (corte.signal.aborted) return;
      const t = await pdf.desenhar(pagina, lado, corte.signal), b = await new Promise<Blob | null>((ok) => t.toBlob(ok, 'image/jpeg', 0.85));
      if (b && !corte.signal.aborted) setOnde(url = URL.createObjectURL(b));
    }).catch(() => { if (!corte.signal.aborted) setOnde(''); });
    return () => { corte.abort(); if (url) URL.revokeObjectURL(url); setOnde(null); };
  }, [pdf, pagina, lado, visivel]);
  return onde;
}
const Desenho = ({ onde, giro, alt }: { onde: string | null; giro: number; alt: string }) => (
  <span className="folha-do-pdf">{onde ? <img src={onde} alt={alt} draggable={false} className={giro % 180 ? 'deitada' : undefined} style={giro ? { rotate: `${giro}deg` } : undefined} /> : <small>{onde === '' ? 'Não consegui desenhar' : ''}</small>}</span>
);

/** Só desenha o que está na tela, e solta o que saiu dela. */
function Miniatura({ pdf, x }: { pdf: PdfAberto; x: PaginaMontada }) {
  const caixa = useRef<HTMLSpanElement>(null), [visivel, setVisivel] = useState(false);
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => setVisivel(e!.isIntersecting), { root: caixa.current!.closest('ul'), rootMargin: '300px' });
    o.observe(caixa.current!);
    return () => o.disconnect();
  }, []);
  return <span ref={caixa}><Desenho onde={usarDesenho(pdf, x.pagina + 1, 300, visivel)} giro={x.giro} alt="" /><b>{x.pagina + 1}</b></span>;
}

function Maior({ pdf, lista, x, aoIr, aoVoltar }: { pdf: PdfAberto; lista: PaginaMontada[]; x: PaginaMontada; aoIr(p: number): void; aoVoltar(): void }) {
  const i = lista.indexOf(x), onde = usarDesenho(pdf, x.pagina + 1, 1600, true);
  return (
    <div className="pagina-maior" onKeyDown={(e) => { const v = lista[i + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0)]; if (v && v !== x) aoIr(v.pagina); }}>
      <p className="junto"><button type="button" data-foco autoFocus onClick={aoVoltar}>Voltar</button><button type="button" disabled={i === 0} onClick={() => aoIr(lista[i - 1]!.pagina)}>Anterior</button><button type="button" disabled={i === lista.length - 1} onClick={() => aoIr(lista[i + 1]!.pagina)}>Próxima</button><span role="status">Página {x.pagina + 1}</span></p>
      <Desenho onde={onde} giro={x.giro} alt={`Página ${x.pagina + 1}`} />
    </div>
  );
}

function PaginasDoPdf({ id, nome, pdf, aoFechar }: PdfParaArrumar & { aoFechar(): void }) {
  const inteiro = useRef(Array.from({ length: pdf.total }, (_, pagina): PaginaMontada => ({ pagina, giro: 0 }))).current;
  const [lista, setLista] = useState(inteiro), [antes, setAntes] = useState<PaginaMontada[][]>([]), [quais, setQuais] = useState<ReadonlySet<number>>(new Set()), [foco, setFoco] = useState(0);
  const [alvo, setAlvo] = useState(-1), [maior, setMaior] = useState(-1), [saindo, setSaindo] = useState(false), [salvando, setSalvando] = useState(false), [salvo, setSalvo] = useState<{ como: string; texto: string; caminho: string } | null>(null);
  const grade = useRef<HTMLUListElement>(null), ultima = useRef(0), nuvem = useEstado((s) => s.retrato?.nuvem === true);
  const como = escreverMontagem(lista), mudou = como !== escreverMontagem(inteiro), pendente = mudou && salvo?.como !== como, tem = quais.size;

  const focar = (p: number): void => { setFoco(p); requestAnimationFrame(() => grade.current?.querySelector<HTMLElement>(`[data-pagina="${p}"]`)?.focus()); };
  const mudar = (nova: PaginaMontada[]): void => {
    if (escreverMontagem(nova) === como) return;
    setAntes((a) => [...a.slice(-99), lista]); setLista(nova); setSaindo(false);
    setQuais((q) => new Set([...q].filter((p) => nova.some((x) => x.pagina === p))));
  };
  const tirar = (): void => {
    if (!tem || tem === lista.length) return;
    const i = lista.findIndex((x) => quais.has(x.pagina)), nova = lista.filter((x) => !quais.has(x.pagina));
    mudar(nova); focar(nova[Math.min(i, nova.length - 1)]!.pagina);
  };
  const desfazer = (): void => { const a = antes.at(-1); if (a) { setLista(a); setAntes(antes.slice(0, -1)); } };
  const escolher = (p: number, ate: boolean): void => {
    const n = new Set(quais);
    if (ate) for (const x of entre(lista, ultima.current, p)) n.add(x); else if (!n.delete(p)) n.add(p);
    ultima.current = p; setQuais(n); setFoco(p);
  };
  const salvar = async (): Promise<void> => {
    setSalvando(true);
    try {
      const r = await fetch(`/api/midia/${id}/salvar`, { method: 'POST', headers: { authorization: `Bearer ${pegarToken()}`, 'content-type': 'text/plain' }, body: como }), v = (await r.json()) as { texto?: string; caminho?: string; erro?: string };
      if (v.texto) { setSalvo({ como, texto: v.texto.replaceAll('**', ''), caminho: v.caminho ?? '' }); setSaindo(false); } else if (v.erro) recado('Não salvei', v.erro, 'erro');
    } catch { recado('Não salvei', 'Não consegui falar com o Menoli. As páginas continuam aqui: tente de novo.', 'erro'); }
    setSalvando(false);
  };
  const sair = (): void => { if (maior >= 0) { setMaior(-1); focar(maior); } else if (pendente && !saindo) setSaindo(true); else aoFechar(); };

  const naTecla = (e: KeyboardEvent): void => {
    const ctrl = e.ctrlKey || e.metaKey, i = lista.findIndex((x) => x.pagina === foco), filhos = [...grade.current!.children] as HTMLElement[], colunas = Math.max(1, filhos.filter((f) => f.offsetTop === filhos[0]!.offsetTop).length);
    const anda = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: colunas, ArrowUp: -colunas, Home: -i, End: lista.length - 1 - i } as Record<string, number>)[e.key];
    if (ctrl && e.key.toLowerCase() === 'z') desfazer();
    else if (ctrl && e.key.toLowerCase() === 'a') setQuais(new Set(lista.map((x) => x.pagina)));
    else if (e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { mudar(passo(lista, tem ? quais : new Set([foco]), e.key === 'ArrowRight' ? 1 : -1)); focar(foco); }
    else if (anda !== undefined) { const p = lista[i + anda]?.pagina; if (p === undefined) return; if (e.shiftKey) escolher(p, true); focar(p); }
    else if (e.key === ' ') escolher(foco, e.shiftKey);
    else if (e.key === 'Enter') setMaior(foco);
    else if (e.key === 'Delete' || e.key === 'Backspace') tirar();
    else return;
    e.preventDefault();
  };
  const ondeCai = (e: DragEvent): number => {
    const li = (e.target as HTMLElement).closest('li');
    if (!li) return alvo;
    const c = li.getBoundingClientRect();
    return [...grade.current!.children].indexOf(li) + (e.clientX > c.left + c.width / 2 ? 1 : 0);
  };

  const ampliada = lista.find((x) => x.pagina === maior);
  return (
    <Janela titulo={`Páginas de ${nome}`} aoFechar={sair}>
      {ampliada ? <Maior pdf={pdf} lista={lista} x={ampliada} aoIr={setMaior} aoVoltar={sair} /> : (
        <div className="paginas-do-pdf">
          <div className="junto" role="toolbar" aria-label="O que fazer com as páginas escolhidas">
            <button type="button" disabled={!tem} onClick={() => mudar(virar(lista, quais))}>Girar</button>
            <button type="button" disabled={!tem || tem === lista.length} onClick={tirar}>Tirar</button>
            <button type="button" disabled={!tem || tem === lista.length} onClick={() => mudar(lista.filter((x) => quais.has(x.pagina)))}>Só estas</button>
            <button type="button" disabled={!tem} onClick={() => mudar(passo(lista, quais, -1))}>Para trás</button>
            <button type="button" disabled={!tem} onClick={() => mudar(passo(lista, quais, 1))}>Para a frente</button>
            <button type="button" disabled={tem !== 1} onClick={() => setMaior([...quais][0]!)}>Ver maior</button>
            <button type="button" onClick={() => setQuais(tem ? new Set() : new Set(lista.map((x) => x.pagina)))}>{tem ? 'Limpar' : 'Escolher todas'}</button>
            <button type="button" disabled={!antes.length} onClick={desfazer}>Desfazer</button>
          </div>
          <ul ref={grade} role="listbox" aria-multiselectable="true" aria-label="Páginas" onKeyDown={naTecla}
            onDragOver={(e) => { if (alvo < 0) return; e.preventDefault(); setAlvo(ondeCai(e)); }} onDrop={(e) => { if (alvo < 0) return; e.preventDefault(); mudar(levar(lista, quais, ondeCai(e))); setAlvo(-1); }}>
            {lista.map((x, i) => (
              <li key={x.pagina} data-pagina={x.pagina} role="option" aria-selected={quais.has(x.pagina)} aria-label={`Página ${x.pagina + 1}${x.giro ? `, girada ${x.giro} graus` : ''}`} tabIndex={x.pagina === foco || (i === 0 && !lista.some((y) => y.pagina === foco)) ? 0 : -1}
                className={alvo === i ? 'antes' : alvo === i + 1 && i === lista.length - 1 ? 'depois' : undefined} draggable
                onClick={(e: MouseEvent) => escolher(x.pagina, e.shiftKey)} onDoubleClick={() => setMaior(x.pagina)} onFocus={() => setFoco(x.pagina)}
                onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', `Página ${x.pagina + 1}`); setTimeout(() => { if (!quais.has(x.pagina)) setQuais(new Set([x.pagina])); setAlvo(i); }); }} onDragEnd={() => setAlvo(-1)}>
                <Miniatura pdf={pdf} x={x} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <footer className="rodape-do-pdf">
        {saindo ? <><p role="alert">Você mexeu nas páginas e ainda não salvou.</p><button type="button" onClick={aoFechar}>Fechar sem salvar</button><button type="button" onClick={() => setSaindo(false)}>Continuar aqui</button></>
          : salvo?.como === como ? <><p role="status">{salvo.texto}</p>{nuvem ? <button type="button" onClick={() => void baixar(salvo.caminho)}>Baixar</button> : <><button type="button" onClick={() => acao('abrir_arquivo', { caminho: salvo.caminho })}>Abrir</button><button type="button" onClick={() => acao('abrir_arquivo', { caminho: salvo.caminho.replace(/[\\/][^\\/]*$/, '') })}>Abrir a pasta</button></>}</>
          : <p role="status">{lista.length === pdf.total ? `${pdf.total} ${pdf.total === 1 ? 'página' : 'páginas'}` : `Ficam ${lista.length} de ${pdf.total} páginas`}{tem ? `, ${tem} ${tem === 1 ? 'escolhida' : 'escolhidas'}` : mudou ? '' : '. Clique para escolher, arraste para mudar a ordem.'}</p>}
        <button type="button" className="principal" disabled={!pendente || salvando} onClick={() => void salvar()}>{salvando ? 'Salvando' : 'Salvar em outro PDF'}</button>
      </footer>
    </Janela>
  );
}
