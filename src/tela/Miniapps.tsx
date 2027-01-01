import { useState } from 'react';
import type { Miniapp } from '../../nucleo/miniapps';
import { acao, dizer, enviar, useEstado } from '../estado';
import { Icone } from './Icones';

/** O que ajuda quem nunca fez um. Cada pedido diz o bastante para sair bom com qualquer IA. */
const IDEIAS: Array<[icone: string, nome: string, pedido: string]> = [
  ['🍅', 'Pomodoro', 'Cria um miniapp de pomodoro: 25 minutos de foco e 5 de pausa, com os tempos que eu posso mudar, quantos ciclos eu fiz hoje e um aviso em voz alta quando o tempo acabar.'],
  ['💧', 'Água', 'Cria um miniapp de controle de água: um botão para cada copo, a meta do dia, e um gráfico dos últimos 7 dias.'],
  ['🎯', 'Placar', 'Cria um miniapp de placar para dois times: nome de cada um, botões de mais e menos bem grandes, e o histórico das partidas.'],
  ['🎲', 'Sorteio', 'Cria um miniapp de sorteio: eu colo uma lista de nomes, ele gira e mostra quem ganhou, sem repetir quem já saiu.'],
  ['🧾', 'Preço do serviço', 'Cria um miniapp que calcula quanto cobrar por um serviço: horas, valor da hora, custos e imposto, com o preço final e um texto pronto para copiar e mandar ao cliente.'],
  ['💡', 'Ideias com IA', 'Cria um miniapp de ideias: eu escrevo um assunto, ele pergunta para a IA e mostra dez ideias em cartões, e eu guardo as que gostei.'],
];

const quando = (iso: string | undefined): string => {
  if (!iso) return 'Ainda não usou';
  const dias = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000);
  return dias <= 0 ? 'Usado hoje' : dias === 1 ? 'Usado ontem' : dias < 30 ? `Usado há ${dias} dias` : `Usado em ${new Date(iso).toLocaleDateString('pt-BR')}`;
};
export const letraOuIcone = (m: Pick<Miniapp, 'nome' | 'icone'>): string => m.icone || (m.nome[0] ?? '?').toUpperCase();

function Cartao({ m }: { m: Miniapp }) {
  const [nome, setNome] = useState<string | null>(null);
  const trocar = (): void => { const novo = nome?.trim(); if (novo && novo !== m.nome) acao('miniapp', { fazer: 'renomear', nome: m.id, novo }); setNome(null); };
  return (
    <li>
      <button className="abrir-miniapp" onClick={() => acao('miniapp', { fazer: 'abrir', nome: m.id })}><i aria-hidden="true">{letraOuIcone(m)}</i><b>{m.nome}</b><small>{quando(m.usadoEm)}</small></button>
      {nome === null ? (
        <p>
          <button aria-label={`Mudar o nome de ${m.nome}`} title="Mudar o nome" onClick={() => setNome(m.nome)}><Icone n="lapis" /></button>
          <button aria-label={`Abrir a pasta de ${m.nome}`} title="Abrir a pasta" onClick={() => enviar({ tipo: 'miniapp', fazer: 'pasta', id: m.id })}><Icone n="pasta" /></button>
          <button aria-label={`Tirar ${m.nome} da lista`} title="Tirar da lista. O arquivo continua na pasta" onClick={() => acao('miniapp', { fazer: 'tirar', nome: m.id })}><Icone n="lixo" /></button>
          {m.ia && <button className="usa-ia" title="Ele pergunta coisas para a sua IA. Clique para cortar" aria-label={`Cortar a IA de ${m.nome}`} onClick={() => enviar({ tipo: 'miniapp', fazer: 'sem_ia', id: m.id })}>IA</button>}
        </p>
      ) : <form onSubmit={(e) => { e.preventDefault(); trocar(); }}><input aria-label="Nome do miniapp" autoFocus maxLength={40} value={nome} onChange={(e) => setNome(e.target.value)} onBlur={trocar} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setNome(null); } }} /></form>}
    </li>
  );
}

/** As páginas que a pessoa usa sempre. Cada uma abre aqui do lado, e lembra o que ela pôs. */
export function Miniapps() {
  const lista = useEstado((s) => s.retrato!.miniapps) ?? [];
  const semIa = useEstado((s) => s.retrato!.config.cerebro === 'comandos');
  const [ideia, setIdeia] = useState('');
  const emOrdem = [...lista].sort((a, b) => (b.usadoEm ?? b.criadoEm).localeCompare(a.usadoEm ?? a.criadoEm));
  const pedir = (texto: string): void => { dizer(texto); setIdeia(''); useEstado.setState({ acompanhar: '' }); };
  return (
    <div className="quadro miniapps">
      {emOrdem.length > 0 && <ul className="grade-de-miniapps">{emOrdem.map((m) => <Cartao key={m.id} m={m} />)}</ul>}
      <section aria-label="Criar um miniapp">
        <h3>{lista.length ? 'Criar outro' : 'Crie o seu primeiro miniapp'}</h3>
        <p className="dica">Uma telinha só sua, para o que você usa sempre. Ela fica guardada, abre pelo nome e lembra o que você pôs.</p>
        {semIa ? <p className="dica">Para criar, escolha uma IA em Configurações, na aba Cérebro. Uma página HTML que você já tem também vira miniapp: abra a prévia dela e clique em Guardar como miniapp.</p> : (
          <>
            <form onSubmit={(e) => { e.preventDefault(); if (ideia.trim()) pedir(`Cria um miniapp: ${ideia.trim()}`); }}>
              <input aria-label="O que ele faz" placeholder="O que ele faz? Por exemplo: contar as séries do treino" maxLength={500} value={ideia} onChange={(e) => setIdeia(e.target.value)} />
              <button className="principal" disabled={!ideia.trim()}>Criar</button>
            </form>
            <ul className="ideias-de-miniapp">{IDEIAS.filter(([, nome]) => !lista.some((m) => m.nome === nome)).map(([icone, nome, pedido]) => <li key={nome}><button onClick={() => pedir(pedido)} title={pedido}><i aria-hidden="true">{icone}</i>{nome}</button></li>)}</ul>
          </>
        )}
      </section>
    </div>
  );
}
