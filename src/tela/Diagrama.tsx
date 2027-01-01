import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { desenharDiagrama, palavrasDoDiagrama, type CoresDoDiagrama, type DesenhoPronto } from '../../nucleo/diagrama';
import { recado, useEstado } from '../estado';
import { Icone } from './Icones';

const NOMES = ['--cor', '--fundo', '--chapa2', '--texto', '--suave'];
const coresDaTela = (): string => { const e = getComputedStyle(document.documentElement); return NOMES.map((n) => e.getPropertyValue(n).trim()).join('|'); };
const comoCores = (t: string): CoresDoDiagrama => { const [cor = '', fundo = '', chapa = '', texto = '', suave = ''] = t.split('|'); return { cor, fundo, chapa, texto, suave }; };
/** O tema muda na página, e não na conversa: quem desenhou precisa saber. */
function aoTrocarDeTema(avisar: () => void): () => void {
  const o = new MutationObserver(avisar);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema', 'style'] });
  return () => o.disconnect();
}

interface Feito { codigo: string; cores: string; desenho: DesenhoPronto | null }
/** Abrir a conversa de novo não desenha tudo outra vez. */
const guardados = new Map<string, Feito>();
async function fazer(codigo: string, cores: string): Promise<Feito> {
  const chave = `${cores}\n${codigo}`;
  const ja = guardados.get(chave);
  if (ja) return ja;
  const feito: Feito = { codigo, cores, desenho: await desenharDiagrama(codigo, comoCores(cores)).catch(() => null) };
  guardados.set(chave, feito);
  if (guardados.size > 40) guardados.delete(guardados.keys().next().value!);
  return feito;
}

/** Como imagem, e nunca solto na página: o que vier dentro do desenho não roda, não abre link e não busca nada. */
const endereco = (d: DesenhoPronto): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(d.svg)}`;

async function salvar(d: DesenhoPronto, fundo: string): Promise<void> {
  try {
    const img = new Image();
    img.src = endereco(d);
    await img.decode();
    const folga = 24, k = Math.min(3, 8000 / (Math.max(d.largura, d.altura) + folga * 2));
    const tela = document.createElement('canvas');
    tela.width = Math.round((d.largura + folga * 2) * k);
    tela.height = Math.round((d.altura + folga * 2) * k);
    const c = tela.getContext('2d')!;
    c.fillStyle = fundo;
    c.fillRect(0, 0, tela.width, tela.height);
    c.drawImage(img, folga * k, folga * k, d.largura * k, d.altura * k);
    const pronta = await new Promise<Blob | null>((ok) => { tela.toBlob(ok, 'image/png'); });
    if (!pronta) throw new Error('vazia');
    const url = URL.createObjectURL(pronta);
    Object.assign(document.createElement('a'), { href: url, download: 'diagrama.png' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch { recado('Não salvei a imagem', 'Abra o texto do diagrama e copie por lá.', 'erro'); }
}

function Ampliado({ desenho: d, alt, aoFechar, aoSalvar }: { desenho: DesenhoPronto; alt: string; aoFechar: () => void; aoSalvar: (() => void) | null }) {
  const caixa = useRef<HTMLDialogElement>(null);
  const area = useRef<HTMLDivElement>(null);
  /** Zero é do tamanho da janela. */
  const [zoom, setZoom] = useState(0);
  const [cabe, setCabe] = useState(1);
  useEffect(() => { const j = caixa.current!; j.showModal(); return () => j.close(); }, []);
  useEffect(() => {
    const a = area.current!;
    const medir = () => setCabe(Math.max(0.05, Math.min((a.clientWidth - 48) / d.largura, (a.clientHeight - 48) / d.altura, 2.5)));
    const o = new ResizeObserver(medir);
    o.observe(a);
    return () => o.disconnect();
  }, [d]);
  const agora = zoom || cabe;
  const mudar = (vezes: number) => setZoom(Math.min(6, Math.max(0.1, agora * vezes)));
  const puxar = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const a = e.currentTarget, x = e.clientX + a.scrollLeft, y = e.clientY + a.scrollTop;
    a.setPointerCapture(e.pointerId);
    a.onpointermove = (m) => { a.scrollLeft = x - m.clientX; a.scrollTop = y - m.clientY; };
    a.onpointerup = a.onpointercancel = () => { a.onpointermove = null; };
  };
  return createPortal(
    <dialog ref={caixa} className="janela diagrama-grande" aria-label="Diagrama" onCancel={(e) => { e.preventDefault(); aoFechar(); }} onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation(); }} onClick={(e) => { e.stopPropagation(); if (e.target === caixa.current) aoFechar(); }}>
      <div className="miolo">
        <header><h2>Diagrama</h2><button aria-label="Fechar" onClick={aoFechar}><Icone n="fechar" /></button></header>
        <div ref={area} className="area" tabIndex={0} onPointerDown={puxar}><img src={endereco(d)} alt={alt} draggable={false} style={{ width: d.largura * agora, height: d.altura * agora }} /></div>
        <footer>
          <button aria-label="Diminuir" onClick={() => mudar(1 / 1.25)}>−</button><output>{Math.round(agora * 100)}%</output><button aria-label="Aumentar" onClick={() => mudar(1.25)}>+</button>
          <button disabled={!zoom} onClick={() => setZoom(0)}>Caber na janela</button>
          {aoSalvar && <button onClick={aoSalvar}>Salvar imagem</button>}
        </footer>
      </div>
    </dialog>, document.body);
}

/** Um bloco de Mermaid vira desenho. `children` é o texto dele, para quem quer copiar e para quando o desenho não sai. */
export function Diagrama({ codigo, chegando, children }: { codigo: string; chegando: boolean; children: ReactNode }) {
  const cores = useSyncExternalStore(aoTrocarDeTema, coresDaTela);
  const noCelular = useEstado((s) => s.retrato?.aparelho !== undefined);
  const [feito, setFeito] = useState<Feito | null>(() => guardados.get(`${cores}\n${codigo}`) ?? null);
  const [emTexto, setEmTexto] = useState(false);
  const [grande, setGrande] = useState(false);
  useEffect(() => {
    let vale = true;
    // Uma resposta cortada no meio nunca fecha o bloco: se parou de chegar, tenta com o que veio.
    const t = setTimeout(() => { void fazer(codigo, cores).then((f) => { if (vale) setFeito(f); }); }, chegando ? 1500 : 0);
    return () => { vale = false; clearTimeout(t); };
  }, [codigo, cores, chegando]);
  const meu = feito?.codigo === codigo ? feito : null;
  if (!meu) return <p className="diagrama-montando" role="status">Desenhando...</p>;
  const d = meu.desenho;
  if (!d) return <>{children}<p className="diagrama-montando">Não consegui desenhar este diagrama: o texto dele tem um erro. Peça para eu corrigir.</p></>;
  const alt = `Diagrama: ${palavrasDoDiagrama(d.svg)}`;
  const aoSalvar = noCelular ? null : () => void salvar(d, comoCores(meu.cores).fundo);
  return (
    <figure className="diagrama">
      {emTexto ? children : <button className="desenho" aria-label="Ampliar o diagrama" onClick={() => setGrande(true)}><img src={endereco(d)} alt={alt} width={d.largura} height={d.altura} /></button>}
      <figcaption>
        {!emTexto && <button onClick={() => setGrande(true)}>Ampliar</button>}
        {!emTexto && aoSalvar && <button onClick={aoSalvar}>Salvar imagem</button>}
        <button onClick={() => setEmTexto(!emTexto)}>{emTexto ? 'Ver o desenho' : 'Ver o texto'}</button>
      </figcaption>
      {grande && <Ampliado desenho={d} alt={alt} aoFechar={() => setGrande(false)} aoSalvar={aoSalvar} />}
    </figure>
  );
}
