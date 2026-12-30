import { useState } from 'react';
import { contar, MAX_ESCRITO } from '../../nucleo/anexos';
import { Icone } from './Icones';
import { Janela } from './Pecas';

/** O que foi colado e ainda não foi mandado. */
export function Anexos({ lista, escrito, aoTirar, aoVirarTexto }: { lista: string[]; escrito: number; aoTirar: (i: number) => void; aoVirarTexto: (i: number) => void }) {
  const [aberto, setAberto] = useState<string | null>(null);
  return (
    <>
      <ul className="anexos" aria-label="Textos colados">
        {lista.map((texto, i) => (
          <li key={i}>
            <button className="ver" title="Ver o texto" onClick={() => setAberto(texto)}><b>{texto.trim().slice(0, 60)}</b><small>Texto colado, {contar(texto)}</small></button>
            {escrito + texto.length <= MAX_ESCRITO && <button className="link" onClick={() => aoVirarTexto(i)}>Colar como texto</button>}
            <button className="tirar" aria-label={`Tirar o anexo ${i + 1}`} title="Tirar" onClick={() => aoTirar(i)}><Icone n="fechar" /></button>
          </li>
        ))}
      </ul>
      {aberto !== null && <Janela titulo={`Texto colado, ${contar(aberto)}`} aoFechar={() => setAberto(null)}><pre className="rolar texto-colado" tabIndex={0}>{aberto}</pre></Janela>}
    </>
  );
}
