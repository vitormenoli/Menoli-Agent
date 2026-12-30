import { useState } from 'react';
import { APELIDOS_DO_CLAUDE, separarModelos } from '../../nucleo/modelos';
import { Texto } from './Pecas';

const MUITOS = 15;

/** Mostra todos os modelos do provedor. Lista comprida ganha um campo para filtrar, e dá para escrever um nome que não veio nela. */
export function EscolherModelo({ valor, lista, vazio, aoMudar }: { valor: string; lista: string[]; vazio: string; aoMudar: (modelo: string) => void }) {
  const [filtro, setFiltro] = useState('');
  const [escrever, setEscrever] = useState(false);
  const todos = lista.filter(Boolean);
  if (escrever || !todos.length) {
    return (
      <span className="modelo">
        <Texto aria-label="Nome do modelo" valor={valor} aoSalvar={(v) => aoMudar(v.trim())} spellCheck={false} placeholder={vazio} />
        {todos.length > 0 && <button type="button" onClick={() => setEscrever(false)}>Ver a lista</button>}
      </span>
    );
  }
  const grupos = separarModelos(todos, filtro);
  const achados = grupos.flatMap((g) => g.modelos);
  const opcao = (m: string) => <option key={m} value={m}>{APELIDOS_DO_CLAUDE[m] ?? m}</option>;
  return (
    <span className="modelo">
      {todos.length > MUITOS && <input type="search" aria-label="Filtrar modelos" placeholder="Filtrar, como: sonnet, free, qwen" value={filtro} onChange={(e) => setFiltro(e.target.value)} spellCheck={false} />}
      <select aria-label="Modelo" value={valor} onChange={(e) => aoMudar(e.target.value)}>
        <option value="">{vazio}</option>
        {valor && !achados.includes(valor) && opcao(valor)}
        {grupos.map((g) => (g.nome ? <optgroup key={g.nome} label={g.nome}>{g.modelos.map(opcao)}</optgroup> : g.modelos.map(opcao)))}
      </select>
      <button type="button" onClick={() => setEscrever(true)}>Escrever o nome</button>
      {filtro && <small role="status">{achados.length === 1 ? '1 modelo encontrado' : `${achados.length} modelos encontrados`}</small>}
    </span>
  );
}
