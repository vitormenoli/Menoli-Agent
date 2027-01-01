import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { pedacosDoPedido } from '../../nucleo/conectores/recursos';
import type { ResumoDeConversa } from '../../nucleo/conversas';
import type { Fonte } from '../../nucleo/internet';
import type { Foto } from '../../nucleo/midia';
import type { Entrega } from '../../nucleo/entregas';
import type { Etapa } from '../../nucleo/etapas';
import type { Previa } from '../../nucleo/previa';
import { Entregas } from './Entregas';
import { Paginas } from './Previa';
import type { Opiniao } from '../../nucleo/opinioes';
import { Comparado } from './Comparacao';
import { Fechado } from './Fechamento';
import { Voltar } from './Voltar';
import { VerMudancas } from './Mudancas';
import { aprovarPlano, continuarDaqui, conversaNova, enviar, recado, refazer, ultimoPedido, useEstado, type Fala } from '../estado';
import { Icone } from './Icones';
import { Etapas, Fontes, Fotos, Janela, Opcoes, Opinioes } from './Pecas';
import { FichaDoProjeto, ProjetosNaLista, type EmEdicao } from './Projetos';
import { Achar } from './Achar';
import { useSeguir } from './seguir';
import { copiarTexto, Texto } from './Texto';

const GRUPOS = ['Fixadas', 'Hoje', 'Ontem', 'Últimos 7 dias', 'Últimos 30 dias', 'Mais antigas'] as const;
const comecoDoDia = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Em que parte da lista a conversa entra. */
export function grupoDe(c: Pick<ResumoDeConversa, 'fixa' | 'mudadaEm'>, agora: Date): (typeof GRUPOS)[number] {
  if (c.fixa) return 'Fixadas';
  const dias = Math.round((comecoDoDia(agora) - comecoDoDia(new Date(c.mudadaEm))) / 86_400_000);
  return dias <= 0 ? 'Hoje' : dias === 1 ? 'Ontem' : dias < 7 ? 'Últimos 7 dias' : dias < 30 ? 'Últimos 30 dias' : 'Mais antigas';
}

function Item({ c, aberta, atras, aoAbrir }: { c: ResumoDeConversa; aberta: boolean; /** Trabalhando em segundo plano. */ atras: boolean; aoAbrir: () => void }) {
  const [nome, setNome] = useState<string | null>(null);
  const salvar = () => { if (nome?.trim() && nome.trim() !== c.titulo) enviar({ tipo: 'conversa', fazer: 'renomear', id: c.id, titulo: nome }); setNome(null); };
  if (nome !== null) return (
    <li><input autoFocus aria-label="Nome da conversa" value={nome} maxLength={120} onFocus={(e) => e.target.select()} onChange={(e) => setNome(e.target.value)} onBlur={salvar}
      onKeyDown={(e) => { if (e.key === 'Enter') salvar(); else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setNome(null); } }} /></li>
  );
  return (
    <li className={aberta ? 'aberta' : ''}>
      <button className="abrir" aria-current={aberta} onClick={aoAbrir}><b>{c.titulo}</b>{atras && <small className="atras">Trabalhando em segundo plano</small>}{c.trecho && <small>{c.trecho}</small>}</button>
      <span className="mexer">
        <button aria-label={`${c.fixa ? 'Soltar' : 'Fixar no topo'}: ${c.titulo}`} title={c.fixa ? 'Soltar' : 'Fixar no topo'} aria-pressed={c.fixa === true} onClick={() => enviar({ tipo: 'conversa', fazer: c.fixa ? 'soltar' : 'fixar', id: c.id })}><Icone n="fixar" /></button>
        <button aria-label={`Mudar o nome: ${c.titulo}`} title="Mudar o nome" onClick={() => setNome(c.titulo)}><Icone n="lapis" /></button>
        <button aria-label={`Apagar: ${c.titulo}`} title="Apagar. Dá para desfazer em O que eu fiz" onClick={() => enviar({ tipo: 'conversa', fazer: 'apagar', id: c.id })}><Icone n="lixo" /></button>
      </span>
    </li>
  );
}

function Anteriores({ aoAbrir, aoEditar, visto, aoVer }: { aoAbrir: () => void; aoEditar: (p: EmEdicao) => void; /** Só as conversas deste projeto. */ visto: string; aoVer: (id: string) => void }) {
  const projeto = useEstado((s) => s.retrato?.projetos.find((p) => p.id === visto) ?? null);
  const dentro = useEstado((s) => s.retrato?.projeto ?? '');
  const so = projeto?.id ?? '';
  const lista = useEstado((s) => s.conversas);
  const mudaram = useEstado((s) => s.conversasMudaram);
  const fundo = useEstado((s) => s.retrato?.fundo);
  /** As que ainda estão na primeira resposta, e por isso não entraram no histórico. */
  const soAtras = fundo?.filter((c) => !c.conversa && !c.fim) ?? [];
  const pedida = useEstado((s) => s.buscaDeConversas);
  const guarda = useEstado((s) => s.retrato?.config.guardarConversas !== false);
  const semCensura = useEstado((s) => s.retrato?.semCensura.estado !== 'desligado');
  const [busca, setBusca] = useState(pedida ?? '');
  const termo = busca.trim();
  const procurar = useEstado((s) => s.procurar);
  useEffect(() => () => useEstado.setState({ procurar: false }), []);
  useEffect(() => { if (pedida !== null) { setBusca(pedida); useEstado.setState({ buscaDeConversas: null }); } }, [pedida]);
  useEffect(() => { const t = setTimeout(() => enviar({ tipo: 'conversas', busca: termo, ...(so ? { projeto: so } : {}) }), termo ? 250 : 0); return () => clearTimeout(t); }, [termo, mudaram, so]);
  const grupos = useMemo(() => {
    if (!lista) return [];
    // A busca vem na ordem do que mais combina: separar por dia estragaria.
    if (lista.busca) return [['', lista.itens]] as Array<[string, ResumoDeConversa[]]>;
    const agora = new Date();
    return GRUPOS.map((g): [string, ResumoDeConversa[]] => [g, lista.itens.filter((c) => grupoDe(c, agora) === g)]).filter(([, l]) => l.length);
  }, [lista]);
  const total = lista?.total ?? 0;
  return (
    <aside className="anteriores">
      <div className="comecar"><button className="nova" onClick={() => { if (so !== dentro) enviar(so ? { tipo: 'projeto', fazer: 'entrar', id: so } : { tipo: 'projeto', fazer: 'sair' }); else conversaNova(); aoAbrir(); }}><Icone n="nova" />Conversa nova</button>
        <button className="nova" title="Não entra no histórico e não usa a memória" onClick={() => { conversaNova(true); aoAbrir(); }}><Icone n="fantasma" />Temporária</button></div>
      {total > 0 && <input type="search" autoFocus={procurar} data-foco={procurar || undefined} aria-label="Procurar nas conversas" placeholder="Procurar" value={busca} maxLength={200} onChange={(e) => setBusca(e.target.value)} />}
      <div className="lista">
        {!termo && <ProjetosNaLista visto={projeto} aoVer={aoVer} aoEditar={aoEditar} />}
        {!termo && !so && soAtras.length > 0 && <section><h3>Em segundo plano</h3><ul>{soAtras.map((c) => <li key={c.id}><button className="abrir" onClick={() => { enviar({ tipo: 'fundo', fazer: 'abrir', id: c.id }); aoAbrir(); }}><b>{c.titulo}</b><small className="atras">{c.estado === 'esperando' ? 'Esperando o seu sim' : 'Trabalhando'}</small></button></li>)}</ul></section>}
        {grupos.map(([g, l]) => <section key={g}>{g && <h3>{g}</h3>}<ul>{l.map((c) => <Item key={c.id} c={c} aberta={c.id === lista!.atual} atras={fundo?.some((f) => f.conversa === c.id && (f.estado === 'rodando' || f.estado === 'esperando')) === true} aoAbrir={() => { if (c.id !== lista!.atual) enviar({ tipo: 'conversa', fazer: 'abrir', id: c.id }); aoAbrir(); }} />)}</ul></section>)}
        {lista?.busca === termo && termo && !lista.itens.length && <p className="nada">Nenhuma conversa com isso.</p>}
        {lista && lista.projeto === so && so && !termo && !lista.itens.length && <p className="nada">Nenhuma conversa neste projeto ainda.</p>}
        {lista && !total && !so && <p className="nada">{guarda ? 'As conversas ficam guardadas aqui, para você voltar quando quiser.' : 'O histórico está desligado. Para ligar, abra Configurações, na aba Memória.'}</p>}
        {semCensura && <p className="nada">A conversa do modo sem censura não fica guardada.</p>}
      </div>
    </aside>
  );
}

/** Em cima do campo de escrever, para a pessoa nunca esquecer em qual tipo de conversa está. */
export function Temporaria() {
  const sim = useEstado((s) => s.retrato?.temporaria === true && s.retrato.meuPc?.conversando !== true);
  if (!sim) return null;
  return (
    <p className="no-projeto temporaria">
      <span><Icone n="fantasma" />Conversa temporária</span>
      <button aria-label="Terminar a conversa temporária" title="Terminar: tudo que foi dito nela some" onClick={() => conversaNova()}><Icone n="fechar" /></button>
    </p>
  );
}

/** Uma fala da tela. Só redesenha quando ela mesma muda: a conversa pode ter centenas. */
const Uma = memo(function Uma({ f, nome, fontes, fotos, opinioes, etapas, paginas, entregas, andando, acoes }: { entregas: Entrega[] | undefined; f: Fala; nome: string; fontes: Fonte[] | undefined; fotos: Foto[] | undefined; opinioes: Opiniao[] | undefined; etapas: Etapa[] | undefined; paginas: Previa[] | undefined; andando: boolean; /** O que dá para fazer com esta fala. `daqui`: ela não é a última, então a conversa se divide. */ acoes: '' | 'corrigir' | 'refazer' | 'daqui' }) {
  const [copiado, setCopiado] = useState(false);
  const copiar = () => {
    if (!copiarTexto(f.texto)) return recado('Não copiei', 'Selecione o texto e use Ctrl+C.', 'erro');
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  };
  return (
    <article className={f.de}>
      <b>{f.de === 'voce' ? 'Você' : nome}</b>
      <Etapas lista={etapas} andando={andando} />
      {f.texto && (f.de === 'voce' ? <p>{pedacosDoPedido(f.texto).map((p, i) => (typeof p === 'string' ? p : <b key={i} className="citado" title={`Do conector ${p.conector}`}>{p.nome}</b>))}</p> : <Texto texto={f.texto} />)}
      <Opinioes lista={opinioes} /><Comparado id={f.id} /><Fechado id={f.id} /><Paginas lista={paginas} /><Entregas lista={entregas} /><Fotos lista={fotos} /><Fontes lista={fontes} texto={f.texto} />
      {f.colados?.map((c, i) => <small key={i}>{c}</small>)}
      {f.faltou && <small>Aqui tinha {f.faltou}. Só o texto da conversa fica guardado.</small>}
      {f.vistos?.map((v, i) => <figure key={i}>{v.mini && <img src={v.mini} alt="" />}<figcaption>{v.nome}</figcaption></figure>)}
      {acoes === 'refazer' && f.pronta && f.escolher && <Opcoes {...f.escolher} />}
      {f.pronta && <span className="acoes">
        {f.texto && <button onClick={copiar}>{copiado ? 'Copiado' : 'Copiar'}</button>}
        {acoes === 'corrigir' && <button title="Volta para o campo, e a resposta sai da conversa" onClick={() => refazer(true)}>Corrigir</button>}
        {acoes === 'daqui' && f.texto && <button title={f.de === 'voce' ? 'Abre uma cópia da conversa até aqui, com este pedido no campo para você mudar. A inteira continua no histórico' : 'Abre uma cópia da conversa até esta resposta. A inteira continua no histórico'} onClick={() => continuarDaqui(f)}>{f.de === 'voce' ? 'Pedir de outro jeito' : 'Continuar daqui'}</button>}
        {acoes === 'refazer' && f.plano && <button title={f.plano === 'revisao' ? 'Eu arrumo o que apontei' : 'Eu começo a fazer o que está no plano'} onClick={() => aprovarPlano(f.plano)}>{f.plano === 'revisao' ? 'Corrigir o código' : 'Pode fazer'}</button>}
        {acoes === 'refazer' && <button title="Manda o último pedido de novo" onClick={() => refazer(false)}>Refazer</button>}
        {f.de === 'assistente' && <><VerMudancas id={f.id} /><Voltar id={f.id} /></>}
      </span>}
    </article>
  );
});

function Atual() {
  const falas = useEstado((s) => s.falas);
  const fontes = useEstado((s) => s.fontes);
  const fotos = useEstado((s) => s.fotos);
  const opinioes = useEstado((s) => s.opinioes);
  const etapas = useEstado((s) => s.etapas);
  const paginas = useEstado((s) => s.paginas);
  const entregas = useEstado((s) => s.entregas);
  const trabalhando = useEstado((s) => s.servidor !== 'dormindo');
  const nome = useEstado((s) => s.retrato?.config.nome ?? 'Menoli');
  const temporaria = useEstado((s) => s.retrato?.temporaria === true);
  // Com o celular mandando no PC, a conversa é de lá, e não dá para voltar um pedido daqui.
  const minha = useEstado((s) => s.retrato?.meuPc?.conversando !== true);
  const livre = useEstado((s) => s.servidor === 'dormindo' && s.aoVivo === null);
  const semCensura = useEstado((s) => s.retrato?.semCensura.estado !== 'desligado');
  const caixa = useRef<HTMLDivElement>(null);
  const achando = useEstado((s) => s.achar > 0);
  // Uma resposta que chega não tira da tela o que a pessoa achou. Um pedido dela tira.
  const { aoRolar } = useSeguir(caixa, falas.at(-1)?.texto, `${falas[0]?.id} ${falas.length}`, achando && falas.at(-1)?.de === 'assistente');
  const u = minha && livre ? ultimoPedido(falas) : null;
  const ultima = falas.at(-1);
  const ateAqui = u && !semCensura ? falas.indexOf(u.fala) : 0;
  useEffect(() => () => useEstado.setState({ achar: 0 }), []);
  return <>
    {achando && falas.length > 0 && <Achar caixa={caixa} mudou={`${falas[0]!.id} ${falas.length} ${ultima!.texto.length}`} />}
    <div className="rolar conversa" ref={caixa} onScroll={aoRolar}>
      {!falas.length && <p className="nada">{temporaria ? 'Esta conversa é temporária: ela não entra no histórico, a memória fica de fora, e tudo some quando você começar outra.' : 'O que vocês conversarem aparece aqui.'}</p>}
      {falas.map((f, i) => <Uma key={f.id} f={f} nome={nome} fontes={fontes[f.id]} fotos={fotos[f.id]} opinioes={opinioes[f.id]} etapas={etapas[f.id]} paginas={paginas[f.id]} entregas={entregas[f.id]} andando={!f.pronta && trabalhando}
        acoes={!u ? '' : f === u.fala && u.corrigir ? 'corrigir' : f === ultima && f.de === 'assistente' && u.refazer ? 'refazer' : f.pronta && i < ateAqui ? 'daqui' : ''} />)}
    </div>
  </>;
}

export function JanelaDeConversas() {
  const temFalas = useEstado((s) => s.falas.length > 0);
  const lista = useEstado((s) => s.conversas);
  const projetos = useEstado((s) => s.retrato?.projetos ?? []);
  const dentro = useEstado((s) => s.retrato?.projeto ?? '');
  const semCensura = useEstado((s) => s.retrato?.semCensura.estado !== 'desligado');
  const [visto, setVisto] = useState(dentro);
  const [ficha, setFicha] = useState<EmEdicao | null>(null);
  // Entrou em um projeto, ou acabou de criar um: a lista mostra o que é dele.
  useEffect(() => { if (dentro) setVisto(dentro); }, [dentro]);
  const [lado, setLado] = useState(() => useEstado.getState().buscaDeConversas !== null || useEstado.getState().procurar);
  const pedida = useEstado((s) => s.buscaDeConversas);
  useEffect(() => { if (pedida !== null) setLado(true); }, [pedida]);
  const achar = useEstado((s) => s.achar);
  useEffect(() => { if (achar) { setFicha(null); setLado(false); } }, [achar]);
  // Aberta agora e já guardada: dá para levar em um arquivo.
  const guardada = temFalas && lista?.atual && lista.itens.some((c) => c.id === lista.atual) ? lista.atual : '';
  return (
    <Janela titulo="Conversas">
      <div className={`conversas${lado ? ' na-lista' : ''}`}>
        <div className="escolha" role="radiogroup" aria-label="O que mostrar">
          <button role="radio" aria-checked={!lado} onClick={() => setLado(false)}>Esta conversa</button>
          <button role="radio" aria-checked={lado} onClick={() => setLado(true)}>Anteriores</button>
        </div>
        <Anteriores visto={visto} aoVer={setVisto} aoAbrir={() => { setFicha(null); setLado(false); }} aoEditar={(p) => { setFicha(p); setLado(false); }} />
        <div className="atual">{ficha ? <FichaDoProjeto key={ficha.id} projeto={ficha} aoFechar={() => setFicha(null)} /> : <><Atual />
          {temFalas && <footer className="rodape">
            <button onClick={() => useEstado.setState({ achar: achar ? 0 : 1 })} aria-pressed={achar > 0} title="Procurar nesta conversa (Ctrl+F)">Procurar aqui</button>
            {guardada && !semCensura && <button onClick={() => enviar({ tipo: 'conversa', fazer: 'exportar', id: guardada })}>Salvar em um arquivo</button>}
            {projetos.length > 0 && !semCensura && <label>Projeto <select value={dentro} onChange={(e) => { enviar({ tipo: 'projeto', fazer: 'levar', id: e.target.value }); if (!e.target.value) setVisto(''); }}>
              <option value="">Nenhum</option>
              {projetos.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </select></label>}
          </footer>}</>}
        </div>
      </div>
    </Janela>
  );
}
