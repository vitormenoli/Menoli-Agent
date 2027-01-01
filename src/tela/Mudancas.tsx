import { useEffect, useMemo } from 'react';
import { linguaDoArquivo, pintarLinha, recortar, type Pedaco } from '../../nucleo/cores';
import { contaDaDiferenca, noMeio, type Diferenca, type LinhaMudada, type TrechoMudado } from '../../nucleo/diferenca';
import { enviar, useEstado } from '../estado';
import { Janela } from './Pecas';
import { Pedacos } from './Texto';

const partir = (caminho: string): [pasta: string, nome: string] => { const i = Math.max(caminho.lastIndexOf('/'), caminho.lastIndexOf('\\')); return [caminho.slice(0, Math.max(i, 0)), caminho.slice(i + 1)]; };

function Conta({ d }: { d: Pick<Diferenca, 'mais' | 'menos'> }) {
  if (!d.mais && !d.menos) return <small>{contaDaDiferenca(d)}</small>;
  return <small className="conta">{d.mais > 0 && <b className="entra">+{d.mais}</b>}{d.menos > 0 && <b className="sai">−{d.menos}</b>}</small>;
}

/** Quando saem e entram a mesma quantidade de linhas, cada uma faz par com a sua, e só o pedaço diferente fica forte. */
function pares(linhas: readonly LinhaMudada[]): Map<number, { de: number; ate: number }> {
  const m = new Map<number, { de: number; ate: number }>();
  for (let i = 0; i < linhas.length;) {
    if (linhas[i]!.t !== '-') { i++; continue; }
    let s = i; while (linhas[s]?.t === '-') s++;
    let e = s; while (linhas[e]?.t === '+') e++;
    if (s - i === e - s) for (let k = 0; k < s - i; k++) {
      const x = noMeio(linhas[i + k]!.texto, linhas[s + k]!.texto);
      // Linhas sem nada em comum ficam só com a cor do fundo.
      if (x.de + linhas[i + k]!.texto.length - x.a < 3) continue;
      m.set(i + k, { de: x.de, ate: x.a }).set(s + k, { de: x.de, ate: x.b });
    }
    i = e;
  }
  return m;
}

/** As cores de cada linha. O que saiu e o que entrou são dois arquivos: um comentário aberto em um não passa para o outro. */
function coresDe(linhas: readonly LinhaMudada[], lingua: string): Pedaco[][] {
  let a = '', b = '';
  return linhas.map((l) => {
    const p = pintarLinha(l.texto, lingua, l.t === '-' ? a : b);
    if (l.t !== '+') a = l.t === '-' ? p.aberto : pintarLinha(l.texto, lingua, a).aberto;
    if (l.t !== '-') b = p.aberto;
    return p.pedacos;
  });
}

function Trecho({ t, lingua }: { t: TrechoMudado; lingua: string }) {
  const fortes = useMemo(() => pares(t.linhas), [t]);
  const cores = useMemo(() => coresDe(t.linhas, lingua), [t, lingua]);
  let a = t.antes, b = t.depois;
  return (
    <div className="trecho">
      {t.linhas.map((l, i) => {
        const n = l.t === '-' ? a : b;
        if (l.t !== '+') a++;
        if (l.t !== '-') b++;
        const f = fortes.get(i);
        return (
          <div key={i} className={l.t === '+' ? 'entra' : l.t === '-' ? 'sai' : ''}>
            <i aria-hidden="true">{n}</i><b>{l.t === '-' ? '−' : l.t}</b>
            <code>{f && f.ate > f.de ? <><Pedacos lista={recortar(cores[i]!, 0, f.de)} /><mark><Pedacos lista={recortar(cores[i]!, f.de, f.ate)} /></mark><Pedacos lista={recortar(cores[i]!, f.ate)} /></> : l.texto ? <Pedacos lista={cores[i]!} /> : ' '}</code>
          </div>
        );
      })}
    </div>
  );
}

/** O que muda em um arquivo, linha por linha. */
export function DiferencaNaTela({ d }: { d: Diferenca }) {
  const lingua = linguaDoArquivo(d.caminho);
  return (
    <div className="diferenca">
      {d.trechos.map((t, i) => <Trecho key={i} t={t} lingua={lingua} />)}
      {!d.trechos.length && <p className="dica">{d.novo ? 'O arquivo nasceu vazio.' : 'Só mudaram as quebras de linha.'}</p>}
      {d.faltam !== undefined && <p className="dica">Mais {d.faltam === 1 ? '1 linha mudou' : `${d.faltam.toLocaleString('pt-BR')} linhas mudaram`} e não {d.faltam === 1 ? 'aparece' : 'aparecem'} aqui.</p>}
    </div>
  );
}

const somar = (l: ReadonlyArray<Pick<Diferenca, 'mais' | 'menos'>>) => l.reduce((s, x) => ({ mais: s.mais + x.mais, menos: s.menos + x.menos }), { mais: 0, menos: 0 });

/** Abre o que um pedido mudou nos textos. Some quando não há o que mostrar. */
export function VerMudancas({ id }: { id: string }) {
  const atividades = useEstado((s) => s.retrato?.atividades);
  const mudou = useMemo(() => atividades?.filter((a) => a.pedido === id && a.podeDesfazer && a.dif).map((a) => a.dif!) ?? [], [atividades, id]);
  if (!mudou.length) return null;
  const arquivos = new Set(mudou.map((d) => d.caminho)).size;
  return <button className="voltar" title={arquivos === 1 ? 'Um arquivo mudou' : `${arquivos} arquivos mudaram`} onClick={() => useEstado.setState({ vendoMudancas: id })}>Ver mudanças <Conta d={somar(mudou)} /></button>;
}

export function JanelaDeMudancas() {
  const id = useEstado((s) => s.vendoMudancas);
  return id ? <Aberta key={id} id={id} /> : null;
}

function Aberta({ id }: { id: string }) {
  const chegou = useEstado((s) => s.mudancas);
  // Ao desfazer um arquivo, o que resta precisa vir de novo.
  const quantas = useEstado((s) => s.retrato?.atividades.filter((a) => (a.pedido === id || a.id === id) && a.podeDesfazer).length ?? 0);
  useEffect(() => { enviar({ tipo: 'diferencas', id }); }, [id, quantas]);
  const lista = chegou?.id === id ? chegou.arquivos : null;
  const total = somar(lista ?? []);
  return (
    <Janela titulo="O que mudou" aoFechar={() => useEstado.setState({ vendoMudancas: '', mudancas: null })}>
      <div className="rolar mudancas">
        {lista && (lista.length
          ? <p className="dica">{lista.length === 1 ? '1 arquivo' : `${lista.length} arquivos`} <Conta d={total} /></p>
          : <p className="dica">Nada para mostrar: o que mudou já foi desfeito, ou o programa foi reaberto depois.</p>)}
        {lista?.map((d, i) => {
          const [pasta, nome] = partir(d.caminho);
          return (
            <details key={d.caminho} open={i < 6}>
              <summary><b>{nome}</b>{d.novo && <small className="novo">novo</small>}<Conta d={d} /><small className="pasta" title={d.caminho}>{pasta}</small></summary>
              <DiferencaNaTela d={d} />
              <p className="botoes"><button title={d.novo ? 'O arquivo vai para a Lixeira' : 'O arquivo volta para como estava antes do pedido'} onClick={() => enviar({ tipo: 'desfazer', id, caminho: d.caminho })}>Desfazer neste arquivo</button></p>
            </details>
          );
        })}
      </div>
    </Janela>
  );
}
