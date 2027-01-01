import { Fragment, memo, useMemo, useRef, useState } from 'react';
import { pintar, type LinhaPintada, type Pedaco } from '../../nucleo/cores';
import { partes, type Trecho } from '../../nucleo/marcas';
import { recado } from '../estado';
import { Diagrama } from './Diagrama';

/** Só no clique da pessoa. Pela seleção, porque o aplicativo não libera a área de transferência para páginas. */
export function copiarTexto(texto: string): boolean {
  const foco = document.activeElement as HTMLElement | null;
  const caixa = document.createElement('textarea');
  caixa.value = texto;
  caixa.setAttribute('readonly', '');
  caixa.style.cssText = 'position:fixed;top:0;left:-9999px';
  document.body.append(caixa);
  caixa.select();
  let deu = false;
  try { deu = document.execCommand('copy'); } catch { /* o navegador não deixou */ }
  caixa.remove();
  foco?.focus();
  return deu;
}

export const Pedacos = ({ lista }: { lista: readonly Pedaco[] }) => <>{lista.map((p, i) => (p.cor ? <span key={i} className={`c-${p.cor}`}>{p.texto}</span> : <Fragment key={i}>{p.texto}</Fragment>))}</>;
/** Só redesenha quando ela mesma muda: a resposta cresce a cada palavra. */
const Linha = memo(function Linha({ l, quebra }: { l: LinhaPintada; quebra: boolean }) { return <><Pedacos lista={l.pedacos} />{quebra && '\n'}</>; });
function Colorido({ texto, lingua }: { texto: string; lingua: string }) {
  const antes = useRef<LinhaPintada[]>([]);
  const linhas = useMemo(() => pintar(texto, lingua, antes.current), [texto, lingua]);
  antes.current = linhas ?? [];
  return linhas ? <>{linhas.map((l, i) => <Linha key={i} l={l} quebra={i < linhas.length - 1} />)}</> : <>{texto}</>;
}

export function Bloco({ texto, lingua }: { texto: string; lingua?: string }) {
  const [copiado, setCopiado] = useState(false);
  const copiar = () => {
    if (!copiarTexto(texto)) return recado('Não copiei', 'Selecione o texto e use Ctrl+C.', 'erro');
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  };
  return <div className="codigo"><pre tabIndex={0}>{lingua ? <Colorido key={lingua} texto={texto} lingua={lingua} /> : texto}</pre><button onClick={copiar}>{copiado ? 'Copiado' : 'Copiar'}</button></div>;
}

function Trechos({ lista }: { lista: Trecho[] }) {
  return <>{lista.map((t, i) => {
    switch (t.tipo) {
      case 'texto': return <Fragment key={i}>{t.texto}</Fragment>;
      case 'codigo': return <code key={i}>{t.texto}</code>;
      case 'forte': return <strong key={i}><Trechos lista={t.dentro} /></strong>;
      case 'inclinado': return <em key={i}><Trechos lista={t.dentro} /></em>;
      case 'riscado': return <s key={i}><Trechos lista={t.dentro} /></s>;
      // O endereço de verdade aparece ao passar o mouse, porque o texto do link é a IA quem escolhe.
      case 'link': return <a key={i} href={t.endereco} title={t.endereco} target="_blank" rel="noreferrer"><Trechos lista={t.dentro} /></a>;
    }
  })}</>;
}

/** Uma resposta com títulos, listas, tabelas e código. Comando é para copiar: nada daqui roda sozinho. */
export const Texto = memo(function Texto({ texto }: { texto: string }) {
  const lista = useMemo(() => partes(texto), [texto]);
  return <>{lista.map((p, i) => {
    switch (p.tipo) {
      case 'paragrafo': return <p key={i}><Trechos lista={p.trechos} /></p>;
      case 'citacao': return <blockquote key={i}><Trechos lista={p.trechos} /></blockquote>;
      case 'titulo': return <p key={i} className={`titulo t${Math.min(p.nivel, 3)}`} role="heading" aria-level={Math.min(p.nivel + 2, 6)}><Trechos lista={p.trechos} /></p>;
      case 'codigo': return p.diagrama ? <Diagrama key={i} codigo={p.diagrama} chegando={p.chegando === true}><Bloco texto={p.texto} /></Diagrama> : <Bloco key={i} texto={p.texto} {...(p.lingua ? { lingua: p.lingua } : {})} />;
      case 'linha': return <hr key={i} />;
      case 'lista': return <ul key={i} className="lista">{p.itens.map((x, k) => <li key={k} style={x.nivel ? { marginLeft: `${x.nivel * 1.3}em` } : undefined}><span className="marca" role="img" aria-label={x.feito === undefined ? undefined : x.feito ? 'Feito' : 'Falta'}>{x.feito === undefined ? x.numero === undefined ? '•' : `${x.numero}.` : x.feito ? '✓' : '○'}</span><span><Trechos lista={x.trechos} /></span></li>)}</ul>;
      case 'tabela': return <div key={i} className="tabela" tabIndex={0}><table><thead><tr>{p.cabeca.map((c, k) => <th key={k}><Trechos lista={c} /></th>)}</tr></thead><tbody>{p.linhas.map((l, k) => <tr key={k}>{l.map((c, j) => <td key={j}><Trechos lista={c} /></td>)}</tr>)}</tbody></table></div>;
    }
  })}</>;
});
