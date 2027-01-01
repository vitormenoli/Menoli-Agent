import { useState } from 'react';
import { camposQueFaltam, ErroDeLigacao, lerConectores, MAX_CONECTORES, preencher, SUGESTOES, type Conector, type ConectorNovo } from '../../nucleo/conectores/ligacao';
import type { EstadoDoConector, ExtensaoNova } from '../../nucleo/protocolo';
import { enviar, useEstado } from '../estado';
import { AjustarExtensao, ConfirmarExtensao, DeUmArquivo } from './Extensoes';
import { Campo, Chave } from './Pecas';

/** O comando inteiro, para a pessoa ver o que vai rodar. As chaves aparecem só pelo nome. */
const porInteiro = ({ ligacao: l }: ConectorNovo): string => (l.tipo === 'programa' ? [l.comando, ...l.args].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ') : l.url);
const guardados = ({ ligacao: l }: ConectorNovo): string[] => Object.keys(l.tipo === 'programa' ? l.ambiente : l.cabecalhos);

/** A pessoa confere e preenche antes de qualquer coisa rodar. */
function Conferir({ novos, aoFechar }: { novos: ConectorNovo[]; aoFechar: () => void }) {
  const [nomes, setNomes] = useState(novos.map((n) => n.nome));
  const [valores, setValores] = useState<Array<Record<string, string>>>(novos.map(() => ({})));
  const campos = novos.map((n) => camposQueFaltam(n.ligacao));
  const pronto = nomes.every((n) => n.trim()) && campos.every((l, i) => l.every((c) => valores[i]![c.onde]?.trim()));
  const programas = novos.some((n) => n.ligacao.tipo === 'programa');
  const adicionar = () => {
    novos.forEach((n, i) => enviar({ tipo: 'conector', fazer: 'adicionar', nome: nomes[i]!.trim(), ligacao: preencher(n.ligacao, valores[i]!) }));
    aoFechar();
  };
  return (
    <form className="ficha-agente" onSubmit={(e) => { e.preventDefault(); if (pronto) adicionar(); }}>
      <h3>Confira antes de ligar</h3>
      {novos.map((n, i) => (
        <section key={i} className="habilidade conferir-conector">
          <Campo nome="Nome"><input value={nomes[i]} maxLength={40} onChange={(e) => setNomes(nomes.map((x, j) => (j === i ? e.target.value : x)))} /></Campo>
          <p>{n.ligacao.tipo === 'programa' ? 'Vai abrir este programa no seu PC:' : 'Vai falar com este endereço:'}</p>
          <pre>{porInteiro(n)}</pre>
          {campos[i]!.map((c) => (
            <Campo key={c.onde} nome={c.nome} dica="Fica cifrado neste PC e só vai para este conector.">
              <input type={c.secreto ? 'password' : 'text'} autoComplete="off" spellCheck={false} maxLength={8000} value={valores[i]![c.onde] ?? ''} onChange={(e) => setValores(valores.map((x, j) => (j === i ? { ...x, [c.onde]: e.target.value } : x)))} />
            </Campo>
          ))}
          {guardados(n).filter((g) => !campos[i]!.some((c) => c.onde === `v:${g}`)).map((g) => <p key={g} className="dica">{g}: já veio preenchido no que você colou.</p>)}
        </section>
      ))}
      <p className="alerta">{programas ? 'Um programa destes roda com o mesmo acesso que você tem no PC, aos seus arquivos e à internet. Só ligue se confia em quem fez.' : 'O que a IA mandar para as ações dele sai deste PC. Só ligue se confia em quem fez.'}</p>
      <p className="botoes"><button type="button" onClick={aoFechar}>Cancelar</button><button className="principal" disabled={!pronto}>{novos.length > 1 ? `Ligar os ${novos.length}` : 'Ligar conector'}</button></p>
    </form>
  );
}

const FRASES: Record<EstadoDoConector['situacao'], string> = { desligado: 'Desligado', abrindo: 'Conectando. Na primeira vez pode demorar um pouco.', pronto: 'Pronto, abre sozinho quando eu precisar', aberto: 'Conectado', erro: 'Não conectou', entrar: 'Precisa que você se identifique' };

function UmConector({ c, e }: { c: Conector; e: EstadoDoConector | undefined }) {
  const [fazendo, setFazendo] = useState<'' | 'apagar' | 'chaves' | 'sair' | 'ajustar'>('');
  const [valores, setValores] = useState<Record<string, string>>({});
  const situacao = e?.situacao ?? 'desligado';
  const acoes = e?.acoes ?? [];
  const esperando = e?.conta === 'esperando';
  const ruim = situacao === 'erro' || situacao === 'entrar';
  /** Um endereço que veio sem chave também aceita uma, para quem não quer ou não pode entrar pelo navegador. */
  const campos = e?.campos.length ? e.campos : c.tipo === 'endereco' && situacao === 'entrar' ? ['Authorization'] : [];
  const temChave = Boolean(e?.campos.length);
  return (
    <section className="habilidade um-agente">
      <Chave nome={c.nome} dica={c.resumo} ligada={c.ligado} aoMudar={(v) => enviar({ tipo: 'conector', fazer: v ? 'ligar' : 'desligar', id: c.id })} />
      <p role="status" className={ruim && !esperando ? 'ruim' : 'dica'}>{esperando ? 'Abri o navegador para você entrar. Termine lá e volte aqui.' : <>{situacao === 'entrar' && e?.erro ? e.erro : FRASES[situacao]}{!ruim && c.ligado && acoes.length ? `. ${acoes.length === 1 ? '1 ação' : `${acoes.length} ações`}` : ''}{!ruim && e?.conta === 'dentro' ? '. Entrou com a sua conta' : ''}{situacao === 'erro' && e?.erro ? `. ${e.erro}` : ''}</>}</p>
      {c.ligado && acoes.some((a) => a.soLe) && <Chave nome="Consultar sem perguntar" dica="Vale para as ações que ele diz que só leem. Quem diz é o próprio conector, então ligue só se confia nele." ligada={c.consultas} aoMudar={(sim) => enviar({ tipo: 'conector', fazer: 'consultas', id: c.id, sim })} />}
      {acoes.length > 0 && <details><summary>Ver as ações</summary><ul className="acoes-do-conector">{acoes.map((a, i) => <li key={i}><b>{a.titulo}</b>{a.soLe && <small> só consulta</small>}{a.descricao && <p className="dica">{a.descricao}</p>}</li>)}</ul></details>}
      {c.ligado && Boolean(e?.prontos?.length) && <p className="dica">{e!.prontos!.length === 1 ? 'Traz um comando pronto' : `Traz ${e!.prontos!.length} comandos prontos`}. Digite / no campo de pedido para usar.</p>}
      {fazendo === 'ajustar' && e?.extensao && <AjustarExtensao id={c.id} x={e.extensao} aoFechar={() => setFazendo('')} />}
      {fazendo === 'chaves' && (
        <form className="ficha-agente" onSubmit={(ev) => { ev.preventDefault(); enviar({ tipo: 'conector', fazer: 'valores', id: c.id, valores }); setValores({}); setFazendo(''); }}>
          {campos.map((n) => <Campo key={n} nome={temChave ? n : 'Chave'} dica={temChave ? 'Vazio, fica a que já está guardada.' : 'Você cria no site do serviço. Fica cifrada neste PC e só vai para este conector.'}><input type="password" autoComplete="off" spellCheck={false} maxLength={8000} value={valores[n] ?? ''} onChange={(ev) => setValores({ ...valores, [n]: ev.target.value })} /></Campo>)}
          <p className="botoes"><button type="button" onClick={() => { setValores({}); setFazendo(''); }}>Cancelar</button><button className="principal" disabled={!Object.values(valores).some((v) => v.trim())}>{temChave ? 'Trocar' : 'Usar esta chave'}</button></p>
        </form>
      )}
      {fazendo !== 'chaves' && fazendo !== 'ajustar' && (
        <p className="botoes">
          {c.tipo === 'endereco' && situacao === 'entrar' && <button type="button" className="principal" onClick={() => enviar({ tipo: 'conector', fazer: 'entrar', id: c.id })}>{esperando ? 'Abrir de novo' : 'Entrar com a conta'}</button>}
          {ruim && !esperando && <button type="button" onClick={() => enviar({ tipo: 'conector', fazer: 'tentar', id: c.id })}>Tentar de novo</button>}
          {campos.length > 0 && <button type="button" onClick={() => setFazendo('chaves')}>{temChave ? 'Trocar a chave' : 'Usar uma chave'}</button>}
          {Boolean(e?.extensao?.campos.length) && <button type="button" onClick={() => setFazendo('ajustar')}>Mudar os campos</button>}
          {e?.conta === 'dentro' && (fazendo === 'sair'
            ? <><button type="button" onClick={() => setFazendo('')}>Continuar dentro</button><button type="button" onClick={() => { setFazendo(''); enviar({ tipo: 'conector', fazer: 'sair', id: c.id }); }}>Sair do {c.nome}</button></>
            : <button type="button" onClick={() => setFazendo('sair')}>Sair da conta</button>)}
          {fazendo === 'apagar'
            ? <><button type="button" onClick={() => setFazendo('')}>Não apagar</button><button type="button" onClick={() => enviar({ tipo: 'conector', fazer: 'apagar', id: c.id })}>Apagar {c.nome}</button></>
            : <button type="button" onClick={() => setFazendo('apagar')}>Apagar</button>}
        </p>
      )}
    </section>
  );
}

function DoClaudeDesktop() {
  const achados = useEstado((s) => s.achados);
  const [fora, setFora] = useState<string[]>([]);
  const procurar = () => { useEstado.setState({ achados: null }); enviar({ tipo: 'conector', fazer: 'procurar' }); };
  if (!achados) return <p className="botoes"><button type="button" onClick={procurar}>Trazer do Claude Desktop</button></p>;
  const novos = achados.filter((a) => !a.tem);
  if (!novos.length) return <p className="dica">{achados.length ? 'Os conectores do seu Claude Desktop já estão aqui.' : 'Não achei conectores no Claude Desktop deste PC.'}</p>;
  const nomes = novos.map((a) => a.nome).filter((n) => !fora.includes(n));
  return (
    <div className="ficha-agente">
      <h3>No seu Claude Desktop</h3>
      {novos.map((a) => <Chave key={a.nome} nome={a.nome} dica={a.resumo} ligada={!fora.includes(a.nome)} aoMudar={(v) => setFora(v ? fora.filter((n) => n !== a.nome) : [...fora, a.nome])} />)}
      <p className="dica">As chaves deles vêm junto e ficam cifradas neste PC.</p>
      <p className="botoes"><button type="button" onClick={() => useEstado.setState({ achados: null })}>Agora não</button><button type="button" className="principal" disabled={!nomes.length} onClick={() => { enviar({ tipo: 'conector', fazer: 'trazer', nomes }); useEstado.setState({ achados: null }); }}>Trazer</button></p>
    </div>
  );
}

export function Conectores() {
  const r = useEstado((s) => s.retrato!);
  const { conectores } = r.config;
  const [colado, setColado] = useState('');
  const [erro, setErro] = useState('');
  const [novos, setNovos] = useState<ConectorNovo[] | null>(null);
  const [extensao, setExtensao] = useState<ExtensaoNova | null>(null);
  const ler = (texto: string, nome?: string) => {
    try {
      const l = lerConectores(texto);
      setErro('');
      setNovos(nome ? [{ ...l[0]!, nome }] : l);
    } catch (e) { setErro(e instanceof ErroDeLigacao ? e.message : 'Não entendi. Cole de novo.'); }
  };
  if (novos) return <div className="grade habilidades"><Conferir novos={novos} aoFechar={() => { setNovos(null); setColado(''); }} /></div>;
  if (extensao) return <div className="grade habilidades"><ConfirmarExtensao x={extensao} aoFechar={() => setExtensao(null)} /></div>;
  const cheio = conectores.length >= MAX_CONECTORES;
  const faltam = SUGESTOES.filter((s) => !conectores.some((c) => c.nome === s.nome));
  return (
    <div className="grade habilidades">
      <p className="dica">Um conector me dá ferramentas novas: usar um navegador, cuidar do GitHub, montar uma cena no Blender. É o padrão MCP, o mesmo do Claude e do Cursor, então os que você já usa lá servem aqui. Antes de cada ação eu mostro o que vou mandar e pergunto.</p>
      {r.demonstracao && <p className="nada">Na demonstração, os conectores aparecem aqui, mas não abrem de verdade.</p>}
      {conectores.map((c) => <UmConector key={c.id} c={c} e={r.conectores[c.id]} />)}
      {!cheio && (
        <form className="ficha-agente" onSubmit={(e) => { e.preventDefault(); if (colado.trim()) ler(colado); }}>
          <Campo nome={conectores.length ? 'Adicionar outro' : 'Adicionar um conector'} dica="A documentação dele mostra um endereço, um comando com npx ou uvx, ou um bloco de JSON. Cole do jeito que está.">
            <textarea rows={3} value={colado} spellCheck={false} placeholder="https://… ou npx …" onChange={(e) => { setColado(e.target.value); setErro(''); }} />
          </Campo>
          {erro && <p className="ruim" role="alert">{erro}</p>}
          <p className="botoes"><button className="principal" disabled={!colado.trim()}>Continuar</button></p>
        </form>
      )}
      {!r.demonstracao && <DeUmArquivo cheio={cheio} aoAbrir={setExtensao} />}
      {!r.demonstracao && !cheio && <DoClaudeDesktop />}
      {!cheio && faltam.length > 0 && (
        <>
          <h3>Para começar</h3>
          {faltam.map((s) => (
            <section key={s.nome} className="habilidade sugestao-de-conector">
              <div><b>{s.nome}</b><p className="dica">{s.faz}{s.precisa ? ` Precisa de ${s.precisa}.` : ''}</p></div>
              <button type="button" onClick={() => ler(s.colar, s.nome)}>Adicionar</button>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
