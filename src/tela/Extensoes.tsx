import { useEffect, useRef, useState, type DragEvent } from 'react';
import type { CampoDaExtensao, Valores } from '../../nucleo/conectores/extensao';
import type { ExtensaoNova } from '../../nucleo/protocolo';
import { enviar } from '../estado';
import { pegarToken } from '../ligacao';
import { Campo, Chave } from './Pecas';

const comecarCom = (campos: CampoDaExtensao[], valores?: Valores): Valores => Object.fromEntries(campos.map((c) => [c.id, valores?.[c.id] ?? (c.secreto ? [] : c.padrao)]));
const falta = (campos: CampoDaExtensao[], v: Valores, guardados: string[]): boolean => campos.some((c) => c.precisa && !guardados.includes(c.id) && !v[c.id]?.some((x) => x.trim()));

/** O que a extensão pergunta. Um segredo guardado nunca volta para a tela: em branco, ele continua. */
function Campos({ campos, valores, guardados, aoMudar }: { campos: CampoDaExtensao[]; valores: Valores; guardados: string[]; aoMudar: (v: Valores) => void }) {
  return campos.map((c) => {
    const por = (v: string[]) => aoMudar({ ...valores, [c.id]: v });
    const v = valores[c.id] ?? [];
    if (c.tipo === 'sim_ou_nao') return <Chave key={c.id} nome={c.nome} dica={c.dica} ligada={v[0] === 'true'} aoMudar={(s) => por([String(s)])} />;
    const lugar = c.tipo === 'pasta' ? 'caminho completo da pasta' : c.tipo === 'arquivo' ? 'caminho completo do arquivo' : '';
    const dica = [c.dica && !/[.!?…:]$/.test(c.dica) ? `${c.dica}.` : c.dica, c.varios ? `Um por linha${lugar ? `, com o ${lugar}` : ''}.` : lugar && `Ponha o ${lugar}.`, guardados.includes(c.id) ? 'Vazio, fica o que já está guardado.' : c.secreto ? 'Fica cifrado neste PC e só vai para esta extensão.' : '', c.precisa ? '' : 'Pode ficar vazio.'].filter(Boolean).join(' ');
    return (
      <Campo key={c.id} nome={c.nome} dica={dica}>
        {c.varios
          ? <textarea rows={3} value={v.join('\n')} spellCheck={false} onChange={(e) => por(e.target.value.split('\n'))} />
          : <input type={c.secreto ? 'password' : c.tipo === 'numero' ? 'number' : 'text'} step="any" min={c.minimo} max={c.maximo} autoComplete="off" spellCheck={false} maxLength={8000} value={v[0] ?? ''} onChange={(e) => por([e.target.value])} />}
      </Campo>
    );
  });
}

/** Trocar o que foi preenchido, depois de instalada. */
export function AjustarExtensao({ id, x, aoFechar }: { id: string; x: { campos: CampoDaExtensao[]; valores: Valores; guardados: string[] }; aoFechar: () => void }) {
  const [valores, setValores] = useState(() => comecarCom(x.campos.map((c) => ({ ...c, padrao: c.tipo === 'sim_ou_nao' ? c.padrao : [] })), x.valores));
  return (
    <form className="ficha-agente" onSubmit={(e) => { e.preventDefault(); enviar({ tipo: 'conector', fazer: 'configurar', id, valores }); aoFechar(); }}>
      <Campos campos={x.campos} valores={valores} guardados={x.guardados} aoMudar={setValores} />
      <p className="botoes"><button type="button" onClick={aoFechar}>Cancelar</button><button className="principal" disabled={falta(x.campos, valores, x.guardados)}>Salvar</button></p>
    </form>
  );
}

async function pedir<T>(caminho: string, corpo: BodyInit): Promise<T> {
  const r = await fetch(caminho, { method: 'POST', body: corpo, headers: { authorization: `Bearer ${pegarToken()}`, 'content-type': 'application/octet-stream' } }).catch(() => null);
  const j = await r?.json().catch(() => null) as (T & { erro?: string }) | null;
  if (!r?.ok || !j) throw new Error(j?.erro ?? 'Não consegui agora. Tente de novo.');
  return j;
}

/** A pessoa vê o que é e preenche o que falta. Até aqui nada rodou. */
export function ConfirmarExtensao({ x, aoFechar }: { x: ExtensaoNova; aoFechar: () => void }) {
  const [valores, setValores] = useState(() => comecarCom(x.campos, x.atual?.valores));
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState('');
  const nao = useRef<HTMLButtonElement>(null);
  // O foco fica no "não", mas a primeira coisa à vista é o nome do que vai ser instalado.
  useEffect(() => { nao.current?.focus({ preventScroll: true }); nao.current?.form?.scrollIntoView({ block: 'start' }); }, []);
  const guardados = x.atual?.guardados ?? [];
  const instalar = async () => {
    setIndo(true); setErro('');
    try { await pedir('/api/extensao/instalar', JSON.stringify({ id: x.id, valores })); aoFechar(); } catch (e) { setErro((e as Error).message); setIndo(false); }
  };
  return (
    <form className="ficha-agente" aria-labelledby="ext-t" onSubmit={(e) => { e.preventDefault(); if (!indo && !falta(x.campos, valores, guardados)) void instalar(); }}>
      <h3 id="ext-t">{x.atual ? 'Trocar a versão de' : 'Instalar'} {x.nome}?</h3>
      <p>{x.descricao}</p>
      <p className="dica">{x.atual ? `Você tem a versão ${x.atual.versao}, e este arquivo é da ${x.versao}` : `Versão ${x.versao}`}{x.autor && `, de ${x.autor}`}.</p>
      <section className="habilidade conferir-conector">
        <p>Vai abrir este programa no seu PC:</p>
        <pre>{x.comando}</pre>
        {x.acoes.length > 0 && <details><summary>O que ela diz que faz</summary><ul className="acoes-do-conector">{x.acoes.map((a, i) => <li key={i}>{a}</li>)}</ul></details>}
        <Campos campos={x.campos} valores={valores} guardados={guardados} aoMudar={setValores} />
      </section>
      <p className="alerta">Uma extensão roda com o mesmo acesso que você tem no PC, aos seus arquivos e à internet. O nome e o autor quem escreveu foi quem fez o arquivo, e eu não tenho como conferir. Só instale se baixou de um lugar em que confia.</p>
      {erro && <p className="ruim" role="alert">{erro}</p>}
      <p className="botoes"><button ref={nao} type="button" disabled={indo} onClick={() => { enviar({ tipo: 'conector', fazer: 'desistir' }); aoFechar(); }}>Cancelar</button><button className="principal" disabled={indo || falta(x.campos, valores, guardados)}>{indo ? 'Instalando…' : x.atual ? 'Trocar' : 'Instalar'}</button></p>
    </form>
  );
}

/** Os arquivos .mcpb, os mesmos do Claude Desktop. */
export function DeUmArquivo({ cheio, aoAbrir }: { cheio: boolean; aoAbrir: (x: ExtensaoNova) => void }) {
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState('');
  const escolher = useRef<HTMLInputElement>(null);
  const abrir = async (f?: File) => {
    if (!f || lendo) return;
    setErro(''); setLendo(true);
    try { aoAbrir(await pedir<ExtensaoNova>('/api/extensao', f)); } catch (e) { setErro((e as Error).message); setLendo(false); }
  };
  const soltar = (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); void abrir(e.dataTransfer.files[0]); };
  return (
    <section className="ficha-agente" onDragOver={(e) => e.preventDefault()} onDrop={soltar}>
      <h3>Extensão de um arquivo</h3>
      <p className="dica">São os arquivos .mcpb, os mesmos que o Claude Desktop instala. O conector vem inteiro dentro, e quase sempre não precisa de mais nada no PC. {cheio ? 'A lista está cheia, mas dá para trocar a versão de uma que você já tem.' : 'Eu mostro o que ele é antes de instalar.'}</p>
      <p className="botoes"><button type="button" disabled={lendo} onClick={() => escolher.current?.click()}>{lendo ? 'Lendo…' : 'Escolher arquivo'}</button></p>
      <input ref={escolher} type="file" accept=".mcpb,.dxt" hidden onChange={(e) => { void abrir(e.target.files?.[0]); e.target.value = ''; }} />
      {erro && <p className="ruim" role="alert">{erro}</p>}
    </section>
  );
}
