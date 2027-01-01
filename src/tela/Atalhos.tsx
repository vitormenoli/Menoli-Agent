import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { atalhosDaBarra, citados, digitando, filtrar, type FazAtalho } from '../../nucleo/atalhos';
import { escreverPronto, type ProntoDoConector } from '../../nucleo/conectores/prontos';
import { semMarcas } from '../../nucleo/conectores/recursos';
import { separarLinhas } from '../../nucleo/texto';
import { conversaNova, enviar, useEstado } from '../estado';
import { trabalhando, type NaFila } from '../fila';
import { Icone } from './Icones';
import { Campo, Janela } from './Pecas';

interface Item { id: string; nome: string; dica: string; escolher(): void }
const LISTA = 'lista-de-atalhos';

/** O menu que abre com / no começo do campo e com @ em qualquer lugar dele. */
export function useMenuDoCampo(texto: string, cursor: number, trocar: (texto: string, cursor: number) => void, pedir: (texto: string) => void) {
  const [fechado, setFechado] = useState('');
  const [onde, setOnde] = useState(0);
  const [preencher, setPreencher] = useState<ProntoDoConector | null>(null);
  const retrato = useEstado((s) => s.retrato);
  const nomes = useEstado((s) => s.nomes);
  const d = useMemo(() => digitando(texto, cursor), [texto, cursor]);
  const chave = d ? `${d.tipo}${d.de}` : '';
  const arquivos = d?.tipo === '@' && retrato?.aparelho === undefined;
  const termo = d?.termo ?? '';
  const busca = separarLinhas(termo).nome;
  useEffect(() => { if (!chave) setFechado(''); }, [chave]);
  useEffect(() => { setOnde(0); }, [chave, termo]);
  useEffect(() => {
    if (!arquivos) return;
    const espera = setTimeout(() => enviar({ tipo: 'procurar_nomes', busca }), 140);
    return () => clearTimeout(espera);
  }, [arquivos, busca]);
  const fazer = (faz: FazAtalho): void => {
    trocar(faz.tipo === 'escrever' ? faz.texto : '', faz.tipo === 'escrever' ? faz.texto.length : 0);
    if (faz.tipo === 'pedir') pedir(faz.texto);
    else if (faz.tipo === 'pronto') { if (faz.p.campos.length) setPreencher(faz.p); else pedir(escreverPronto(faz.p.barra, {})); }
    else if (faz.tipo === 'nova') conversaNova(faz.temporaria);
    else if (faz.tipo === 'conversas') useEstado.setState({ janela: 'conversa' });
    else if (faz.tipo === 'salvar') enviar({ tipo: 'conversa', fazer: 'exportar', id: '' });
    else if (faz.tipo === 'teclado') useEstado.setState({ janela: 'teclado' });
    else if (faz.tipo === 'mudancas') useEstado.setState({ vendoMudancas: faz.id });
    else if (faz.tipo === 'ajustes') useEstado.setState({ janela: 'config', aba: faz.aba });
    else if (faz.tipo === 'projeto') enviar(faz.id ? { tipo: 'projeto', fazer: 'entrar', id: faz.id } : { tipo: 'projeto', fazer: 'sair' });
  };
  const itens: Item[] = !d || !retrato || fechado === chave ? []
    : d.tipo === '/' ? filtrar(atalhosDaBarra(retrato), d.termo).map((a) => ({ id: a.id, nome: `/${a.id}`, dica: a.dica, escolher: () => fazer(a.faz) }))
      : citados(retrato.equipe.agentes, arquivos && nomes?.busca === busca ? nomes.itens : [], d.termo, d.de === 0 && cursor === texto.length, arquivos && nomes?.busca === busca ? nomes.recursos : [])
        .map((c) => ({ ...c, escolher: () => trocar(texto.slice(0, d.de) + c.texto + texto.slice(cursor).trimStart(), d.de + c.texto.length) }));
  const atual = Math.min(onde, itens.length - 1);
  const aberto = itens.length > 0;
  return {
    itens, atual, setOnde,
    /** A janela de um comando que pede algo antes. Sai do campo de pedido para não pegar o estilo dele. */
    janela: preencher && createPortal(<Preencher p={preencher} aoFechar={() => setPreencher(null)} aoUsar={(t) => { setPreencher(null); pedir(t); }} />, document.body),
    campo: aberto ? { 'aria-expanded': true, 'aria-controls': LISTA, 'aria-activedescendant': `${LISTA}-${atual}` } as const : {},
    /** Devolve verdadeiro quando a tecla era do menu. */
    tecla(e: React.KeyboardEvent): boolean {
      if (!aberto || e.nativeEvent.isComposing) return false;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') setOnde((atual + (e.key === 'ArrowDown' ? 1 : itens.length - 1)) % itens.length);
      else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') itens[atual]!.escolher();
      // Só fecha a lista: o Esc que interrompe é o próximo.
      else if (e.key === 'Escape') { setFechado(chave); e.nativeEvent.stopImmediatePropagation(); }
      else return false;
      e.preventDefault(); e.stopPropagation();
      return true;
    },
  };
}

/** O que um comando de conector pergunta antes de rodar. */
function Preencher({ p, aoFechar, aoUsar }: { p: ProntoDoConector; aoFechar: () => void; aoUsar: (pedido: string) => void }) {
  const [valores, setValores] = useState<Record<string, string>>({});
  const pronto = p.campos.every((c) => !c.precisa || valores[c.nome]?.trim());
  return (
    <Janela titulo={`${p.conector.nome}: ${p.titulo}`} estreita curta aoFechar={aoFechar}>
      <form className="rolar ficha-agente" onSubmit={(e) => { e.preventDefault(); if (pronto) aoUsar(escreverPronto(p.barra, valores)); }}>
        {p.descricao && <p className="dica">{p.descricao}</p>}
        {p.campos.map((c, i) => (
          <Campo key={c.nome} nome={c.titulo} dica={[c.descricao, c.precisa ? '' : 'Pode ficar vazio.'].filter(Boolean).join(' ')}>
            <textarea rows={1} data-foco={i === 0 || undefined} maxLength={4000} value={valores[c.nome] ?? ''} onChange={(e) => setValores({ ...valores, [c.nome]: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
          </Campo>
        ))}
        <p className="botoes"><button type="button" onClick={aoFechar}>Cancelar</button><button className="principal" disabled={!pronto}>Usar</button></p>
      </form>
    </Janela>
  );
}

export function MenuDoCampo({ m }: { m: ReturnType<typeof useMenuDoCampo> }) {
  const lista = useRef<HTMLUListElement>(null);
  useEffect(() => { lista.current?.children[m.atual]?.scrollIntoView({ block: 'nearest' }); }, [m.atual]);
  if (!m.itens.length) return null;
  return (
    <ul className="menu-do-campo" id={LISTA} role="listbox" aria-label="Atalhos" ref={lista}>
      {m.itens.map((x, i) => (
        <li key={x.id} id={`${LISTA}-${i}`} role="option" aria-selected={i === m.atual} onPointerMove={() => i !== m.atual && m.setOnde(i)}
          onMouseDown={(e) => e.preventDefault()} onClick={x.escolher}><b>{x.nome}</b><small>{x.dica}</small></li>
      ))}
    </ul>
  );
}

const PARADA = { '': 'Na fila', interrompido: 'Fila parada, porque você me interrompeu', erro: 'Fila parada, porque o último pedido deu erro', outra: 'Fila parada, porque você mudou de conversa' } as const;

const COMO_ESTA = { esperando: 'Esperando o seu sim', pronta: 'Terminei', erro: 'Parou com um erro', parada: 'Parada' } as const;

/** As conversas que continuam trabalhando enquanto a pessoa usa esta. */
export function NoFundo() {
  const lista = useEstado((s) => s.retrato?.fundo);
  if (!lista?.length) return null;
  return (
    <section className="fila fundo" aria-label="Conversas em segundo plano">
      <ul>
        {lista.map((c) => {
          const andando = c.estado === 'rodando' || c.estado === 'esperando';
          return (
            <li key={c.id} className={c.estado}>
              <i aria-hidden="true" />
              <span title={c.titulo}>{c.titulo}<small role="status">{c.estado === 'rodando' ? c.andamento : c.estado === 'pronta' && c.negou ? 'Respondi, sem fazer o que você negou' : COMO_ESTA[c.estado]}</small></span>
              <button title={andando ? 'Volta para esta conversa, no meio do pedido' : 'Volta para esta conversa'} onClick={() => enviar({ tipo: 'fundo', fazer: 'abrir', id: c.id })}>Abrir</button>
              {andando
                ? <button title="Para o que ela está fazendo" onClick={() => enviar({ tipo: 'fundo', fazer: 'parar', id: c.id })}>Parar</button>
                : <button className="tirar" aria-label={`Tirar daqui: ${c.titulo}`} title="Tirar daqui. A conversa continua no histórico" onClick={() => enviar({ tipo: 'fundo', fazer: 'tirar', id: c.id })}><Icone n="fechar" /></button>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Fila({ aoEditar, aoJuntar, aoMandar, aoTirar }: { aoEditar(x: NaFila): void; aoJuntar(x: NaFila): void; aoMandar(x: NaFila): void; aoTirar(x: NaFila): void }) {
  const fila = useEstado((s) => s.fila);
  const parada = useEstado((s) => s.filaParada);
  const ocupado = useEstado(trabalhando);
  const juntando = useEstado((s) => s.juntando);
  if (!fila.length) return null;
  return (
    <section className="fila" aria-label="Pedidos na fila">
      <p role="status">{PARADA[parada]}</p>
      <ul>
        {fila.map((x) => {
          const junto = x.anexos.length + x.vistos.length;
          return (
            <li key={x.id}>
              <span>{semMarcas(x.texto) || x.vistos[0]?.nome || 'Texto colado'}{x.texto && junto > 0 && <small>{junto === 1 ? '1 anexo' : `${junto} anexos`}</small>}</span>
              {ocupado && !junto && <button disabled={juntando === x.id} title="Entra no que estou fazendo agora, sem interromper" onClick={() => aoJuntar(x)}>Juntar a este</button>}
              <button title={ocupado ? 'Interrompe o que estou fazendo e manda este' : 'Manda este agora'} onClick={() => aoMandar(x)}>Mandar agora</button>
              {!x.vistos.length && <button title="Volta para o campo" onClick={() => aoEditar(x)}>Editar</button>}
              <button className="tirar" aria-label="Tirar da fila" title="Tirar da fila" onClick={() => aoTirar(x)}><Icone n="fechar" /></button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
