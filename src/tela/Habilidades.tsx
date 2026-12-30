import { useEffect, useRef, useState } from 'react';
import { lerHabilidade, MAX_TEXTO, type Lida } from '../../nucleo/habilidades';
import { LOJA } from '../../nucleo/lojaDeHabilidades';
import { enviar, useEstado } from '../estado';
import { Chave } from './Pecas';

const GRUPOS = [...new Set(LOJA.map((h) => h.grupo))];
const ligar = (id: string, sim: boolean) => enviar({ tipo: 'habilidade', fazer: sim ? 'ligar' : 'desligar', id });

function Guia({ id, texto }: { id: string; texto?: string }) {
  const pedido = useEstado((s) => (s.habilidade?.id === id ? s.habilidade.texto : ''));
  return (
    <details onToggle={(e) => { if (!texto && e.currentTarget.open) enviar({ tipo: 'habilidade', fazer: 'ver', id }); }}>
      <summary>Ver o guia</summary><pre>{texto ?? (pedido || 'Abrindo...')}</pre>
    </details>
  );
}

/** O texto entra nas instruções da IA, então a pessoa vê tudo antes de aceitar. */
function DeArquivo() {
  const [aberto, abrir] = useState<{ cru: string; lida: Lida } | null>(null);
  const nao = useRef<HTMLButtonElement>(null);
  const escolher = useRef<HTMLInputElement>(null);
  useEffect(() => { if (aberto) nao.current?.focus(); }, [aberto]);
  const ler = async (f?: File) => {
    if (!f) return;
    if (f.size > MAX_TEXTO * 4) return abrir({ cru: '', lida: { ok: false, porque: 'Esse arquivo é grande demais para uma habilidade.' } });
    const cru = await f.text();
    abrir({ cru, lida: lerHabilidade(cru) });
  };
  const fechar = () => abrir(null);
  return (
    <section className="fatos"><h3>De um arquivo</h3>
      <p className="dica">Uma habilidade é um arquivo de texto com nome, descrição e o jeito de trabalhar. Também abre SKILL.md de uma página só. Ela não roda nada e não dá permissão nenhuma.</p>
      <span className="junto"><button onClick={() => escolher.current?.click()}>Escolher arquivo</button></span>
      <input ref={escolher} type="file" accept=".md,.txt,text/markdown,text/plain" hidden onChange={(e) => { void ler(e.target.files?.[0]); e.target.value = ''; }} />
      {aberto && !aberto.lida.ok && <p className="alerta" role="alert">{aberto.lida.porque}</p>}
      {aberto?.lida.ok && (
        <div className="conectar previa-habilidade" role="alertdialog" aria-labelledby="hab-t"><h3 id="hab-t">Adicionar {aberto.lida.nome}?</h3>
          <p>{aberto.lida.descricao}</p>
          <p className="dica">Leia o guia inteiro antes. A IA vai seguir este texto, então só adicione se vier de alguém em quem você confia.</p>
          <pre tabIndex={0} aria-label="Guia inteiro">{aberto.lida.texto}</pre>
          <span className="junto"><button ref={nao} onClick={fechar}>Não adicionar</button><button className="principal" onClick={() => { enviar({ tipo: 'habilidade', fazer: 'adicionar', conteudo: aberto.cru }); fechar(); }}>Adicionar</button></span>
        </div>
      )}
    </section>
  );
}

export function Habilidades() {
  const h = useEstado((s) => s.retrato!.habilidades);
  const semIa = useEstado((s) => s.retrato!.config.cerebro === 'comandos');
  return (
    <div className="grade habilidades">
      <p className="dica">Cada habilidade ensina um jeito de fazer um trabalho. Ligada, eu uso quando o pedido combinar. Você também pode dizer "usa a habilidade revisar texto", mesmo com ela desligada.</p>
      {semIa && <p className="alerta">Para usar habilidades, escolha uma IA na aba Cérebro.</p>}
      {h.suas.length > 0 && <section className="grade"><h3>Suas</h3>
        {h.suas.map((s) => <div key={s.id} className="habilidade">
          <Chave nome={s.nome} dica={s.descricao} ligada={h.ligadas.includes(s.id)} aoMudar={(v) => ligar(s.id, v)} />
          <Guia id={s.id} /><button className="apagar" onClick={() => enviar({ tipo: 'habilidade', fazer: 'apagar', id: s.id })}>Apagar</button>
        </div>)}
      </section>}
      {GRUPOS.map((g) => <section key={g} className="grade"><h3>{g}</h3>
        {LOJA.filter((x) => x.grupo === g).map((x) => <div key={x.id} className="habilidade">
          <Chave nome={x.nome} dica={`${x.descricao} Diga: "${x.exemplo}".`} ligada={h.ligadas.includes(x.id)} aoMudar={(v) => ligar(x.id, v)} />
          <Guia id={x.id} texto={x.texto} />
        </div>)}
      </section>)}
      <DeArquivo />
    </div>
  );
}

export function FaixaHabilidade() {
  const nome = useEstado((s) => s.retrato?.habilidades.usando);
  if (!nome) return null;
  return <div className="sem-censura habilidade-em-uso" role="status"><span><b>Usando uma habilidade</b>{nome}</span><button onClick={() => enviar({ tipo: 'habilidade', fazer: 'soltar' })}>Parar</button></div>;
}
