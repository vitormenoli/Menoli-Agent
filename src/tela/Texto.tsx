import { useState } from 'react';
import { recado } from '../estado';

/** O texto de uma resposta em pedaços. O que está entre três crases vira um bloco, mesmo antes de terminar de chegar. */
export function pedacos(texto: string): Array<{ codigo: boolean; texto: string }> {
  return texto.split(/```/).map((t, i) => (i % 2 ? { codigo: true, texto: t.replace(/^[ \t]*[\w+#.-]*[ \t]*\r?\n/, '').trim() } : { codigo: false, texto: t.trim() })).filter((p) => p.texto);
}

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

function Bloco({ texto }: { texto: string }) {
  const [copiado, setCopiado] = useState(false);
  const copiar = () => {
    if (!copiarTexto(texto)) return recado('Não copiei', 'Selecione o texto e use Ctrl+C.', 'erro');
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  };
  return <div className="codigo"><pre tabIndex={0}>{texto}</pre><button onClick={copiar}>{copiado ? 'Copiado' : 'Copiar'}</button></div>;
}

/** Comando é para copiar: nada daqui roda sozinho. */
export function Texto({ texto }: { texto: string }) {
  if (!texto.includes('```')) return <p>{texto}</p>;
  return <>{pedacos(texto).map((p, i) => (p.codigo ? <Bloco key={i} texto={p.texto} /> : <p key={i}>{p.texto}</p>))}</>;
}
