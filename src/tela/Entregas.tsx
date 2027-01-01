import { useState } from 'react';
import type { Entrega } from '../../nucleo/entregas';
import { baixar } from '../entregas';
import { Icone } from './Icones';

const NO_COMECO = 3;

/** Na nuvem, os arquivos ficam no servidor: cada um que nasce ganha um botão para vir para o aparelho. */
export function Entregas({ lista }: { lista: Entrega[] | undefined }) {
  const [tudo, setTudo] = useState(false);
  if (!lista?.length) return null;
  const vistos = tudo ? lista : lista.slice(-NO_COMECO);
  return (
    <ul className="paginas" aria-label="Arquivos para baixar">
      {vistos.map((e) => <li key={e.caminho}><button type="button" title={e.pasta ? `${e.caminho}\nVai em um zip, sem node_modules, sem .git e sem arquivos de senha` : e.caminho} onClick={() => void baixar(e.caminho)}><Icone n="baixar" /><span>{e.nome}</span><small>{e.pasta ? 'Baixar em zip' : 'Baixar'}</small></button></li>)}
      {lista.length > vistos.length && <li><button type="button" onClick={() => setTudo(true)}>Mais {lista.length - vistos.length}</button></li>}
    </ul>
  );
}
