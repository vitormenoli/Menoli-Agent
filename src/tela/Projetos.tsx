import { useEffect, useState } from 'react';
import { MAX_INSTRUCOES_DO_PROJETO, MAX_PROJETOS, type Projeto, type ProjetoNovo } from '../../nucleo/projetos';
import { enviar, useEstado } from '../estado';
import { Icone } from './Icones';
import { Campo, Chave } from './Pecas';

/** Vazio no `id`: ainda não existe. */
export type EmEdicao = ProjetoNovo & { id: string };
const NOVO: EmEdicao = { id: '', nome: '', instrucoes: '', pasta: '', seguirGuia: false, conferir: '' };
const nomeDaPasta = (p: string): string => p.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1) || p;

/** A parte de cima da lista de conversas: os projetos, ou o que está aberto. */
export function ProjetosNaLista({ visto, aoVer, aoEditar }: { visto: Projeto | null; aoVer: (id: string) => void; aoEditar: (p: EmEdicao) => void }) {
  const projetos = useEstado((s) => s.retrato!.projetos);
  if (visto) return (
    <header className="projeto-aberto">
      <button className="volta" onClick={() => aoVer('')}><Icone n="esquerda" />Todas as conversas</button>
      <h3>{visto.nome}</h3>
      {visto.pasta && <small title={visto.pasta}>Pasta {nomeDaPasta(visto.pasta)}</small>}
      <button className="editar" onClick={() => aoEditar(visto)}>{visto.instrucoes || visto.pasta ? 'Instruções e pasta' : 'Escrever as instruções'}</button>
    </header>
  );
  return (
    <section className="projetos">
      <h3>Projetos</h3>
      <ul>
        {projetos.map((p) => <li key={p.id}><button className="abrir" onClick={() => aoVer(p.id)}><b>{p.nome}</b></button></li>)}
        {projetos.length < MAX_PROJETOS && <li><button className="abrir criar" onClick={() => aoEditar(NOVO)}><Icone n="mais" />Novo projeto</button></li>}
      </ul>
    </section>
  );
}

export function FichaDoProjeto({ projeto, aoFechar }: { projeto: EmEdicao; aoFechar: () => void }) {
  const [p, setP] = useState(projeto);
  const [apagando, setApagando] = useState(false);
  const noCelular = useEstado((s) => s.retrato!.aparelho !== undefined);
  const tudoLiberado = useEstado((s) => s.retrato!.config.acessoArquivos === 'pc');
  const olhada = useEstado((s) => s.guiaDaPasta);
  const mudar = (v: Partial<EmEdicao>) => setP((x) => ({ ...x, ...v }));
  const pasta = p.pasta.trim();
  useEffect(() => { if (!pasta) return; const t = setTimeout(() => enviar({ tipo: 'projeto', fazer: 'olhar', pasta }), 400); return () => clearTimeout(t); }, [pasta]);
  const vista = pasta && olhada?.pasta === pasta ? olhada : null;
  const salvar = () => {
    const { id, nome, instrucoes, seguirGuia, conferir } = p;
    enviar({ tipo: 'projeto', fazer: 'salvar', ...(id ? { id } : {}), projeto: { nome, instrucoes, pasta, seguirGuia: seguirGuia && vista?.guia !== null, conferir: pasta ? conferir.trim() : '' } });
    aoFechar();
  };
  return (
    <div className="rolar ficha-agente ficha-projeto">
      <h2>{p.id ? projeto.nome : 'Projeto novo'}</h2>
      {!p.id && <p className="dica">As conversas do projeto ficam juntas, e eu sigo as instruções dele em todas elas.</p>}
      <Campo nome="Nome"><input autoFocus={!p.id} value={p.nome} maxLength={60} onChange={(e) => mudar({ nome: e.target.value })} /></Campo>
      <Campo nome="Instruções" dica="O que eu preciso saber e como devo trabalhar nele. Pode deixar vazio."><textarea rows={7} value={p.instrucoes} maxLength={MAX_INSTRUCOES_DO_PROJETO} onChange={(e) => mudar({ instrucoes: e.target.value })} /></Campo>
      {!noCelular && <Campo nome="Pasta" dica={vista && !vista.existe ? 'Não achei esta pasta, ou ela é do sistema.' : `O caminho completo. ${tudoLiberado ? 'Trabalho nela quando você pede arquivos e comandos.' : 'Salvar libera os arquivos dela para mim.'}`}>
        <input value={p.pasta} maxLength={1000} spellCheck={false} aria-invalid={vista?.existe === false} onChange={(e) => mudar({ pasta: e.target.value, seguirGuia: false, conferir: '' })} />
      </Campo>}
      {!noCelular && pasta !== '' && vista?.existe !== false && <Campo nome="Conferir depois de mexer" dica={p.conferir.trim() ? 'Quando eu mudar arquivos daqui, rodo este comando no fim, sem perguntar, e arrumo o que quebrar. Ele executa o que estiver na pasta, até o que acabei de escrever.' : 'O comando que testa o projeto. Vazio, eu não confiro.'}>
        <input value={p.conferir} maxLength={300} spellCheck={false} autoCapitalize="off" placeholder={vista?.sugestao} onChange={(e) => mudar({ conferir: e.target.value })} />
      </Campo>}
      {vista?.sugestao && !p.conferir.trim() && <p className="sugestao"><button type="button" onClick={() => mudar({ conferir: vista.sugestao })}>Usar {vista.sugestao}</button></p>}
      {vista?.guia && <>
        <Chave nome={`Seguir o ${vista.guia.arquivo} da pasta`} dica="Ligue só se você confia em quem escreveu. Ele diz como trabalhar, e não libera nenhuma permissão." ligada={p.seguirGuia} aoMudar={(v) => mudar({ seguirGuia: v })} />
        <details><summary>Ver o que ele diz</summary><pre>{vista.guia.texto}</pre></details>
      </>}
      <p className="botoes">
        <button type="button" onClick={aoFechar}>Cancelar</button>
        <button type="button" className="principal" disabled={p.nome.trim().length < 2 || vista?.existe === false} onClick={salvar}>{p.id ? 'Salvar projeto' : 'Criar projeto'}</button>
        {p.id && (apagando
          ? <button type="button" className="longe" onClick={() => { enviar({ tipo: 'projeto', fazer: 'apagar', id: p.id }); aoFechar(); }}>Apagar mesmo assim</button>
          : <button type="button" className="longe" onClick={() => setApagando(true)}>Apagar projeto</button>)}
      </p>
      {apagando && <p className="dica" role="status">As conversas dele continuam no histórico, e nenhum arquivo é apagado.</p>}
    </div>
  );
}

/** Em cima do campo de escrever: em qual projeto a conversa está. */
export function NoProjeto() {
  const p = useEstado((s) => (s.retrato!.projeto ? s.retrato!.projetos.find((x) => x.id === s.retrato!.projeto) : undefined));
  const deLa = useEstado((s) => s.retrato!.meuPc?.conversando === true || s.retrato!.semCensura.estado !== 'desligado');
  if (!p || deLa) return null;
  return (
    <p className="no-projeto">
      <button title="Ver as conversas dele" onClick={() => useEstado.setState({ janela: 'conversa', buscaDeConversas: '' })}>Projeto {p.nome}</button>
      <button aria-label={`Sair do projeto ${p.nome}`} title="Sair do projeto e começar outra conversa" onClick={() => enviar({ tipo: 'projeto', fazer: 'sair' })}><Icone n="fechar" /></button>
    </p>
  );
}
