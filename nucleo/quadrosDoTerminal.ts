import { autonomoLigado, horaDe } from './autonomo';
import { nomeDaVoz } from './ajustes';
import type { Lembranca, ParteDaMemoria } from './lembrancas';
import { porCento } from './limites';
import { JEITOS } from './personalidades';
import type { EstadoDoConector } from './protocolo';
import type { Config, Nivel } from './tipos';

// O que dá para olhar do terminal sem gastar nada da IA. Mudar continua sendo um pedido, com o cartão de sempre.

export interface AcaoNoQuadro { nome: string; titulo: string; nivel: Nivel; /** Como ela vem de fábrica. */ deFabrica: Nivel }

const sim = (v: boolean): string => (v ? 'sim' : 'não');
const nomes = (l: readonly string[], max = 12): string => `${l.slice(0, max).join(', ')}${l.length > max ? ` e mais ${l.length - max}` : ''}`;
const lista = (linhas: ReadonlyArray<readonly [string, string]>): string[] => { const largura = Math.max(...linhas.map(([n]) => n.length)) + 2; return linhas.map(([n, v]) => `  ${`${n}:`.padEnd(largura)}${v}`); };

export function modoDeAgora(c: Readonly<Config>, agora: Date): string {
  if (c.autonomo === 'total') return 'Acesso total: não peço permissão para nada, só para gastar dinheiro e para apagar um disco ou a sua pasta de usuário.';
  if (c.autonomo === 'tudo') return 'Permitir tudo: faço sem perguntar, menos o que um site ou um arquivo poderia usar contra você.';
  if (!autonomoLigado(c, agora)) return 'Pergunto antes de mudar arquivos, rodar comandos e mandar algo para fora.';
  return `Modo autônomo ${c.autonomo === 'sempre' ? 'ligado até você desligar' : `até as ${horaDe(new Date(c.autonomo))}`}: mexo nos arquivos liberados sem perguntar, e pergunto no que é sensível.`;
}

export function quadroDePermissoes(c: Readonly<Config>, acoes: readonly AcaoNoQuadro[], agora: Date, administrador: boolean): string {
  const mudadas = acoes.filter((a) => a.nivel !== a.deFabrica);
  const de = (n: Nivel): string[] => mudadas.filter((a) => a.nivel === n).map((a) => a.titulo);
  const grupos: ReadonlyArray<readonly [string, string[]]> = [['Você bloqueou', de('bloqueada')], ['Você liberou sem perguntar', de('livre')], ['Você pediu para eu perguntar', de('confirmar')]];
  return [
    modoDeAgora(c, agora), '',
    ...(c.acessoArquivos === 'pc' ? ['Arquivos: o PC inteiro, menos o sistema e as senhas.'] : c.pastasBusca.length ? ['Arquivos: só nestas pastas', ...c.pastasBusca.map((p) => `  ${p}`)] : ['Arquivos: nenhuma pasta liberada ainda.']),
    ...lista([['Ver a tela', c.verTela ? (c.telaSempre ? 'sim, sem perguntar a cada vez' : 'sim') : 'não'], ['Usar o mouse e o teclado', sim(c.usarTela)], ['Usar o navegador do Menoli', sim(c.usarNavegador)], ['Câmera', sim(c.verCamera)], ['Internet', sim(c.internet)], ...(administrador ? [['Comandos como administrador', sim(c.administrador)] as const] : [])]),
    ...grupos.filter(([, l]) => l.length).map(([t, l]) => `${t}: ${nomes(l)}.`), '',
    'Para mudar, é só pedir: "libera a pasta D:\\site", "liga o modo autônomo por 1 hora" ou "volta a perguntar antes".',
    'O que abre mais acesso só vale com um clique seu na janela. Cada ação tem a própria chave em Configurações > Permissões.',
  ].join('\n');
}

const SITUACAO: Record<EstadoDoConector['situacao'], string> = { desligado: 'desligado', abrindo: 'abrindo', pronto: 'pronto, abre no primeiro uso', aberto: 'aberto', erro: 'com erro', entrar: 'espera você entrar na conta, na janela do Menoli' };
export function quadroDosConectores(c: Readonly<Pick<Config, 'conectores'>>, estados: Readonly<Record<string, EstadoDoConector>>): string {
  if (!c.conectores.length) return 'Nenhum conector ainda. Para ligar o Notion, o GitHub e outros, abra Configurações > Conectores, na janela do Menoli.';
  return [
    ...c.conectores.flatMap((x) => {
      const e = estados[x.id];
      const acoes = e?.acoes ?? [];
      return [
        `${x.nome}: ${x.ligado ? SITUACAO[e?.situacao ?? 'pronto'] : 'desligado'}${e?.situacao === 'erro' && e.erro ? `. ${e.erro}` : ''}`,
        ...(x.ligado && acoes.length ? [`  ${acoes.length === 1 ? '1 ação' : `${acoes.length} ações`}: ${nomes(acoes.map((a) => a.titulo || a.nome), 8)}`] : []),
        ...(x.ligado && e?.prontos?.length ? [`  Comandos: ${nomes(e.prontos.map((p) => `/${p.nome}`), 8)}`] : []),
      ];
    }), '',
    'Para usar, é só pedir, como em "procura a ata no Notion". Ligar, desligar e trocar a chave é na janela, em Configurações > Conectores.',
  ].join('\n');
}

/** O título costuma ser o começo do texto: nesse caso, uma vez só basta. */
function umaLinha(l: Lembranca): string {
  const texto = (l.resumo || l.texto).replace(/\s+/g, ' ').slice(0, 220);
  return `- #${l.id} ${texto.startsWith(l.titulo.replace(/…$/, '')) ? texto : `${l.titulo}: ${texto}`}`;
}

export function quadroDaMemoria(c: Readonly<Pick<Config, 'aprender'>>, m: { total: number; partes: readonly ParteDaMemoria[]; busca?: string; achadas?: readonly Lembranca[] }): string {
  const fim = ['', 'Para guardar: "lembra que eu gosto de café". Para corrigir ou apagar, peça ou abra Configurações > Memória.'];
  if (m.busca) return m.achadas?.length ? [...m.achadas.map(umaLinha), ...fim].join('\n') : `Não achei nada guardado sobre "${m.busca}".`;
  if (!m.total) return ['Ainda não guardei nada sobre você.', ...fim].join('\n');
  // A última parte, sem nome, é um aviso escrito para a IA.
  const partes = m.partes.filter((p) => p.nome);
  const mostradas = partes.reduce((n, p) => n + p.linhas.length, 0);
  return [
    `${m.total === 1 ? '1 lembrança guardada' : `${m.total} lembranças guardadas`}. ${c.aprender ? 'Guardo sozinho o que você conta e serve para depois.' : 'Só guardo quando você pede.'}`,
    ...partes.flatMap((p) => ['', `${p.nome}:`, ...p.linhas]),
    ...(m.total > mostradas ? ['', `E mais ${m.total - mostradas}. Procure com /memoria e uma palavra.`] : []), ...fim,
  ].join('\n');
}

const PENSAR: Record<Config['pensar'], string> = { rapido: 'rápido', normal: 'normal', muito: 'com calma' };
export function quadroDosAjustes(c: Readonly<Config>, ia: string): string {
  const v = c.voz;
  const voz = v.falar === 'desligado' ? 'desligada' : v.falar === 'embutido' ? nomeDaVoz(v.vozEmbutida) : v.falar === 'google' ? `${v.vozGoogle}, do Google` : v.falar === 'navegador' ? 'a do sistema' : 'a do seu servidor';
  return [
    ...lista([
      ['Nome', c.nome], ['IA', ia], ['Pensar', PENSAR[c.pensar]], ['Jeito', JEITOS.find((j) => j.id === c.jeito)?.nome ?? 'Normal'],
      ['Voz', voz], ['Volume', porCento(v.volume)], ['Velocidade', `${String(v.velocidade).replace('.', ',')}x`], ['Microfone', v.ouvir === 'desligado' ? 'desligado' : v.mutado ? 'mutado' : v.sempreOuvindo ? 'sempre ouvindo' : 'só quando você aperta'],
      ['Notificações', sim(c.notificacoes)], ['Guardar as conversas', sim(c.guardarConversas)], ['Aprender com as conversas', sim(c.aprender)], ['Backup todo dia', sim(c.copias.automatica)], ['Avisar versão nova', sim(c.avisarVersao)],
    ]), '',
    'Para mudar, é só pedir: "volume 50", "muda a voz para homem calmo", "desliga as notificações". "O que dá para mudar em você" mostra o resto.',
  ].join('\n');
}

export function quadroDeEstado(e: { versao: string; nova?: string; ia: string; daqui: boolean; pasta: string; projeto: string; temporaria: boolean; modo: string; comandos: number; agentes: number; conectores: number }): string {
  return lista([
    ['Menoli', `${e.versao}${e.nova ? `. Saiu a ${e.nova}: atualize na janela` : ''}`], ['IA', `${e.ia}${e.daqui ? ', só neste terminal' : ''}`], ['Pasta', e.pasta || 'nenhuma: esta é do sistema, e eu não mexo nela'], ...(e.projeto ? [['Projeto', e.projeto] as const] : []),
    ['Conversa', e.temporaria ? 'temporária, não fica guardada' : 'guardada no histórico'], ['Permissões', e.modo],
    ...(e.comandos ? [['Comandos rodando', String(e.comandos)] as const] : []), ...(e.agentes ? [['Agentes trabalhando', String(e.agentes)] as const] : []), ...(e.conectores ? [['Conectores ligados', String(e.conectores)] as const] : []),
  ]).join('\n');
}
