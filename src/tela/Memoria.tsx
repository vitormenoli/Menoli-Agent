import { useEffect, useRef, useState } from 'react';
import { falarContagem, lerCopia, type ModoDeVolta } from '../../nucleo/copia';
import { DIAS_GUARDADOS, tempoCurto } from '../../nucleo/diario';
import { quandoFoi, type ResumoCopia } from '../../nucleo/ferramentas/copias';
import { caminhosDaLembranca, diaFalado, type Lembranca } from '../../nucleo/lembrancas';
import { acao, configurar, enviar, useEstado } from '../estado';
import { Icone } from './Icones';
import { Pessoas } from './Pessoas';
import { Campo, Chave, Escolha, Texto } from './Pecas';

const DE_ONDE = { pedida: 'você pediu', automatica: 'automático', antes: 'antes de restaurar' };
const MAX_ARQUIVO = 40 * 1024 * 1024;

type Escolhido = { nome: string; resumo: string; conteudo?: string };
const doPc = (c: ResumoCopia): Escolhido => ({ nome: c.nome, resumo: `${quandoFoi(c.criadoEm)}, com ${falarContagem(c.contagem)}` });

function Restaurar({ copias, aoFechar }: { copias: ResumoCopia[]; aoFechar: () => void }) {
  const [de, setDe] = useState<Escolhido | null>(() => { const c = copias.find((x) => x.tipo !== 'antes') ?? copias[0]; return c ? doPc(c) : null; });
  const [modo, setModo] = useState<ModoDeVolta>('juntar');
  const [erro, setErro] = useState('');
  const arquivo = useRef<HTMLInputElement>(null);
  const abrir = async (f?: File) => {
    if (!f) return;
    setErro('');
    try {
      if (f.size > MAX_ARQUIVO) throw new Error('Esse arquivo é grande demais para ser um backup.');
      const conteudo = await f.text();
      const c = lerCopia(conteudo);
      setDe({ nome: f.name, resumo: `${quandoFoi(c.criadoEm)}, com ${falarContagem(c.contagem)}`, conteudo });
    } catch (e) { setErro(e instanceof Error ? e.message : 'Não consegui ler esse arquivo.'); }
  };
  const restaurar = () => {
    enviar({ tipo: 'copia', fazer: 'restaurar', modo, ...(de!.conteudo ? { conteudo: de!.conteudo } : { nome: de!.nome }) });
    aoFechar();
  };
  return (
    <div className="restaurar">
      <Campo nome="Qual backup">
        <select value={de?.conteudo ? '' : de?.nome ?? ''} onChange={(e) => { const c = copias.find((x) => x.nome === e.target.value); if (c) setDe(doPc(c)); }}>
          {(de?.conteudo || !copias.length) && <option value="">{de?.nome ?? 'Nenhum guardado aqui'}</option>}
          {copias.map((c) => <option key={c.nome} value={c.nome}>{quandoFoi(c.criadoEm)} ({DE_ONDE[c.tipo]})</option>)}
        </select>
      </Campo>
      <button onClick={() => arquivo.current!.click()}>Escolher um arquivo de backup</button>
      <input ref={arquivo} type="file" accept=".json,application/json" hidden onChange={(e) => { void abrir(e.target.files?.[0]); e.target.value = ''; }} />
      {erro && <p className="ruim" role="alert">{erro}</p>}
      {de && <p className="dica">{de.resumo}.</p>}
      <Escolha nome="Como restaurar" valor={modo} opcoes={[['juntar', 'Juntar com o que tem'], ['trocar', 'Trocar tudo']]} aoMudar={setModo} />
      <p className={modo === 'trocar' ? 'alerta' : 'dica'}>{modo === 'trocar' ? 'O que ele sabe hoje sai, e volta tudo como estava nesse dia, com o jeito e as cores.' : 'Volta só o que falta. Nada do que ele sabe hoje sai.'} Antes, guardo um backup de agora na lista.</p>
      <span className="junto"><button className="principal" disabled={!de} onClick={restaurar}>{modo === 'trocar' ? 'Trocar tudo por este backup' : 'Restaurar'}</button><button onClick={aoFechar}>Cancelar</button></span>
    </div>
  );
}

function Backup() {
  const r = useEstado((s) => s.retrato)!;
  const [restaurando, setRestaurando] = useState(false);
  const { automatica, pasta } = r.config.copias;
  const ultima = r.copias.find((c) => c.tipo !== 'antes');
  return (
    <section className="backup"><h3>Backup</h3>
      <p className="dica">Guarda a memória, os arquivos que ele criou com os caminhos, notas, tarefas, agenda, rotinas, formas e o jeito dele. Chaves, sua voz, pastas liberadas e permissões ficam de fora.</p>
      <span className="junto">
        <button className="principal" onClick={() => enviar({ tipo: 'copia', fazer: 'criar' })}>Fazer backup agora</button>
        <button aria-expanded={restaurando} onClick={() => setRestaurando(!restaurando)}>Restaurar backup</button>
      </span>
      <p className={ultima ? 'bom' : 'nada'}>{ultima ? `Último: ${quandoFoi(ultima.criadoEm)}.` : 'Nenhum backup ainda.'}</p>
      {restaurando && <Restaurar copias={r.copias} aoFechar={() => setRestaurando(false)} />}
      {r.copias.length > 0 && <details><summary>Ver os {r.copias.length === 1 ? 'dados do backup' : `${r.copias.length} backups`}</summary>
        <ul>{r.copias.map((c) => <li key={c.nome}><span>{quandoFoi(c.criadoEm)}<small>{DE_ONDE[c.tipo]}, {falarContagem(c.contagem)}</small></span><button onClick={() => enviar({ tipo: 'copia', fazer: 'baixar', nome: c.nome })}>Salvar em outro lugar</button></li>)}</ul>
      </details>}
      {!r.demonstracao && <>
        <Chave nome="Um backup por dia, sozinho" dica={r.aparelho ? 'Ficam os 7 últimos, dentro do aplicativo. Se você desinstalar o Menoli, eles somem: de vez em quando, salve um em outro lugar.' : 'Ficam os 14 últimos. Os que você pede nunca são apagados.'} ligada={automatica} aoMudar={(v) => configurar({ copias: { automatica: v } })} />
        {!r.aparelho && <Campo nome="Guardar outra cópia em" dica="Outro disco ou a pasta do seu OneDrive ou Google Drive. Assim a memória volta mesmo se este PC estragar.">
          <Texto valor={pasta} placeholder="D:\\Backups\\Menoli" aoSalvar={(v) => (v.trim() ? acao('pasta_do_backup', { caminho: v.trim() }) : configurar({ copias: { pasta: '' } }))} />
        </Campo>}
      </>}
    </section>
  );
}

function Item({ l }: { l: Lembranca }) {
  const caminho = l.tipo === 'arquivo' ? caminhosDaLembranca(l)[0] : undefined;
  return (
    <li><span>{caminho ? l.titulo : l.texto}<small>{caminho ? `${caminho}, ` : ''}{diaFalado(l.quando)}</small></span>
      <span className="junto">{caminho && <button onClick={() => acao('abrir_arquivo', { caminho })}>Abrir</button>}<button aria-label={`Esquecer ${l.titulo}`} title="Esquecer" onClick={() => acao('esquecer_fato', { texto: `#${l.id}` })}><Icone n="lixo" /></button></span></li>
  );
}

function OQueEleSabe() {
  const { memoria: m, config, demonstracao } = useEstado((s) => s.retrato)!;
  const achadas = useEstado((s) => s.lembrancas);
  const [busca, setBusca] = useState('');
  const termo = busca.trim();
  // O total muda quando algo é guardado ou esquecido, então a lista se atualiza junto.
  useEffect(() => { if (!termo) return; const t = setTimeout(() => enviar({ tipo: 'procurar_memoria', busca: termo }), 250); return () => clearTimeout(t); }, [termo, m.total, m.criados]);
  const lista = termo ? (achadas?.busca === termo ? achadas.itens : null) : m.ultimas;
  const total = m.total + m.criados;
  return (
    <section className="fatos"><h3>Memória</h3>
      <p className="dica">{total ? `${m.total === 1 ? '1 lembrança' : `${m.total} lembranças`} e ${m.criados === 1 ? '1 arquivo criado' : `${m.criados} arquivos criados`}. Não some com o tempo: ele leva um resumo para cada conversa e procura o resto quando precisa.` : 'Ainda vazia. Diga "lembra que eu prefiro café sem açúcar".'}{!demonstracao && total > 0 && ' Com uma IA na nuvem, esse resumo vai junto.'}</p>
      <Chave nome="Aprender sozinho" dica="Guarda preferências, regras e decisões que aparecem na conversa. Desligado, só guarda quando você pede." ligada={config.aprender} aoMudar={(aprender) => configurar({ aprender })} />
      {total > 0 && <input type="search" aria-label="Procurar na memória" placeholder="Procurar na memória" value={busca} maxLength={200} onChange={(e) => setBusca(e.target.value)} />}
      {lista && termo && !lista.length && <p className="nada">Nada sobre isso.</p>}
      {lista && lista.length > 0 && <ul>{lista.map((l) => <Item key={l.id} l={l} />)}</ul>}
      {!termo && total > m.ultimas.length && <p className="nada">Aqui estão as {m.ultimas.length} mais novas. Procure para ver as outras.</p>}
    </section>
  );
}

function MemoriaDoDia() {
  const { diario: { existe, hoje, dias }, config } = useEstado((s) => s.retrato)!;
  if (!existe) return null;
  const esquecer = (quanto: string) => acao('apagar_memoria_do_dia', { quanto });
  return (
    <section className="fatos"><h3>Memória do dia</h3>
      <Chave nome="Anotar o que eu uso no PC" dica={`O programa da frente, o título da janela e o horário, por ${DIAS_GUARDADOS} dias. Fica só neste PC, cifrado, e a IA recebe só os programas e o tempo. Senhas, bancos, navegação privada e a lista de "nunca olhar" ficam de fora, mas isso pode falhar.`} ligada={config.diario} aoMudar={(diario) => configurar({ diario })} />
      {hoje.length > 0 && <ul>{hoje.map((p) => <li key={p.programa}><span>{p.programa}<small>{tempoCurto(p.ms)} hoje</small></span></li>)}</ul>}
      {config.diario && !hoje.length && <p className="nada">Ainda sem nada hoje.</p>}
      {(config.diario || dias > 0) && <p className="dica">Pergunte "o que eu fiz ontem?", "quanto tempo fiquei no Premiere hoje?" ou "onde eu parei?".</p>}
      {dias > 0 && <span className="junto"><button onClick={() => esquecer('ultima_hora')}>Esquecer a última hora</button><button onClick={() => esquecer('hoje')}>Esquecer hoje</button><button onClick={() => esquecer('tudo')}>Apagar tudo</button></span>}
    </section>
  );
}

function HistoricoDoCopiar() {
  const { copiados: { existe, itens }, config } = useEstado((s) => s.retrato)!;
  if (!existe) return null;
  return (
    <section className="fatos"><h3>Histórico do copiar</h3>
      <Chave nome="Guardar os textos que eu copio" dica="Até 30, só enquanto o Menoli estiver aberto. Nada vai para o disco, e a IA só recebe um deles quando você pedir. O que parece senha, chave, código ou cartão fica de fora, mas isso pode falhar: apague se aparecer algo que não devia." ligada={config.guardarCopiados} aoMudar={(guardarCopiados) => configurar({ guardarCopiados })} />
      {config.guardarCopiados && (itens.length ? <>
        <span className="junto"><button onClick={() => acao('limpar_copiados', {})}>Limpar tudo</button></span>
        <ul>{itens.map((i, n) => <li key={i.id}><span>{i.previa}{i.letras > i.previa.length ? '…' : ''}<small>{n + 1}, às {new Date(i.quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</small></span><button onClick={() => acao('copiar_de_novo', { id: i.id })}>Copiar</button></li>)}</ul>
      </> : <p className="nada">Vazio. Só entra o que você copiar daqui para a frente.</p>)}
    </section>
  );
}

function Conversas() {
  const { config, aparelho } = useEstado((s) => s.retrato)!;
  const total = useEstado((s) => s.conversas?.total ?? 0);
  const mudaram = useEstado((s) => s.conversasMudaram);
  const [certeza, setCerteza] = useState(false);
  useEffect(() => { enviar({ tipo: 'conversas', busca: '' }); }, [mudaram]);
  return (
    <section className="fatos"><h3>Conversas</h3>
      <Chave nome="Guardar as conversas" dica={`Ficam só ${aparelho ? 'neste celular' : 'neste PC'}, com o texto e os links. Imagens e textos colados não entram, e o que parece chave de acesso é apagado antes. A do modo sem censura nunca é guardada.`} ligada={config.guardarConversas} aoMudar={(guardarConversas) => configurar({ guardarConversas })} />
      {!aparelho && <Chave nome="Sugerir rotinas" dica="Quando você faz o mesmo pedido em 3 dias, perto do mesmo horário, eu ofereço virar rotina. A conta é feita aqui, com as conversas guardadas, sem IA e sem mandar nada para fora." ligada={config.sugerirRotinas && config.guardarConversas} aoMudar={(sugerirRotinas) => configurar({ sugerirRotinas, ...(sugerirRotinas ? { guardarConversas: true } : {}) })} />}
      {total > 0 && <span className="junto">
        <button onClick={() => useEstado.setState({ janela: 'conversa', buscaDeConversas: '' })}>Ver {total === 1 ? 'a conversa guardada' : `as ${total} conversas`}</button>
        {certeza
          ? <><button onClick={() => { enviar({ tipo: 'conversa', fazer: 'apagar_todas' }); setCerteza(false); }}>Apagar {total === 1 ? 'a conversa' : `as ${total}`} de vez</button><button autoFocus onClick={() => setCerteza(false)}>Cancelar</button></>
          : <button onClick={() => setCerteza(true)}>Apagar todas</button>}
      </span>}
    </section>
  );
}

export function Memoria() {
  const r = useEstado((s) => s.retrato)!;
  return (
    <div className="grade">
      <Backup />
      <OQueEleSabe />
      <Pessoas />
      <Conversas />
      <MemoriaDoDia />
      <HistoricoDoCopiar />
      <section className="fatos"><h3>Notas</h3>
        {!r.notas.length && <p className="nada">Diga "anota que..." para guardar uma ideia.</p>}
        <ul>{r.notas.map((n) => <li key={n.id}><span>{n.texto}</span></li>)}</ul>
      </section>
      <Chave nome="Citar o criador quando fizer sentido" dica="Ele só sugere o canal do Vitor Menoli quando ajuda no que você pediu, sempre com outras opções." ligada={r.config.citarCriador} aoMudar={(citarCriador) => configurar({ citarCriador })} />
      {!r.aparelho && <p className="dica">Tudo fica em <code>{r.pastaDados}</code>. A memória é um texto que você pode abrir e corrigir: <code>memoria/completa.md</code>.</p>}
      {window.menoliApp && <div className="campo"><span>Registro de erros</span><button onClick={() => window.menoliApp!.abrirRegistro()}>Abrir pasta do log</button><small>Só erros do programa. Suas conversas, falas e chaves não entram nele.</small><button onClick={() => window.menoliApp!.sair()}>Fechar o assistente de vez</button></div>}
    </div>
  );
}
