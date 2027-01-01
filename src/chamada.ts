import { fimDaChamada, interpretarChamada, novaChamada, tempoDaChamada, valeResumir, type FalaDaChamada, type PorqueAcabou } from '../nucleo/chamada';
import { gravando } from '../nucleo/gravacao';
import { enviar, recado, useEstado } from './estado';
import { aoReceber } from './ligacao';

/** O que foi dito nesta chamada. Fica só na memória, até o resumo. Som nenhum é guardado. */
let falas: FalaDaChamada[] = [];
let separado = false;
/** A IA que está ouvindo esta conversa. Trocar de IA começa outra conversa, e o resumo também: o que foi dito a uma não vai para a outra. */
let ia = '';
let relogio = 0;
const ler = useEstado.getState;
function conferirIa(): void {
  const agora = ler().retrato?.config.cerebro ?? ia;
  if (agora !== ia) { ia = agora; falas = []; }
}

/** Por que não dá para começar agora, em uma linha. Vazio quando dá. */
function porqueNao(): string {
  const { retrato: r, teleprompter } = ler();
  if (!r) return 'Ainda estou abrindo. Peça de novo em instantes.';
  if (r.aparelho) return 'A chamada por voz ainda é só no computador.';
  if (r.nuvem) return 'Na nuvem eu não uso o microfone. A chamada por voz funciona no aplicativo do computador.';
  if (r.demonstracao) return 'A chamada por voz funciona no aplicativo, e não nesta demonstração.';
  if (r.config.voz.ouvir === 'desligado') return 'A escuta está desligada. Ligue em Configurações, na aba Voz.';
  if (r.config.voz.ouvir === 'embutido' && !r.vozes.instaladas) return 'Para conversar por voz, baixe as vozes uma vez em Configurações, na aba Voz.';
  if (gravando({ gravacao: r.gravacao ?? undefined })) return 'O modo gravação está ligado. Diga "terminei de gravar" e peça de novo.';
  if (r.ditado?.ligado) return 'O ditado está ligado. Pare ele e peça de novo.';
  if (['anotando', 'pausada', 'fechando'].includes(r.reuniao?.etapa ?? '')) return 'Estou anotando uma reunião. Termine ela e peça de novo.';
  if (r.interprete?.etapa === 'ligado') return 'O intérprete está ligado. Encerre ele e peça de novo.';
  if (r.jogo?.ligado) return 'O modo jogo está ligado. Desligue ele e peça de novo.';
  return teleprompter ? 'Feche o teleprompter e peça de novo.' : '';
}

/** Ele fala, trabalha ou ouve alguém agora. Um cartão esperando o clique não segura o microfone aberto. */
export const ocupadoNaChamada = (): boolean => { const s = ler(); return s.falando || s.parcial !== '' || (s.servidor !== 'dormindo' && !s.confirmacao); };

export function comecarChamada(): boolean {
  if (ler().chamada) return true;
  const nao = porqueNao();
  if (nao) { useEstado.setState({ avisoVoz: nao }); return false; }
  falas = [];
  ia = ler().retrato!.config.cerebro;
  separado = ler().retrato!.semCensura.estado !== 'desligado';
  useEstado.setState({ chamada: novaChamada(Date.now()), resumoDaChamada: null, avisoVoz: '' });
  clearInterval(relogio);
  relogio = window.setInterval(olhar, 1000);
  return true;
}

function olhar(): void {
  const { chamada: c, retrato } = ler();
  if (!c) return clearInterval(relogio);
  conferirIa();
  separado ||= retrato?.semCensura.estado !== 'desligado';
  // Outro uso do microfone começou: a chamada dá a vez.
  if (porqueNao()) return encerrarChamada('outro');
  const ocupado = ocupadoNaChamada(), fim = fimDaChamada(c, ocupado, Date.now());
  if (fim) encerrarChamada(fim);
  else if (ocupado) useEstado.setState({ chamada: { ...c, ultima: Date.now() } });
}

export function encerrarChamada(porque: PorqueAcabou): void {
  const { chamada: c } = ler();
  if (!c) return;
  clearInterval(relogio);
  conferirIa();
  const id = crypto.randomUUID(), ditas = falas, fim = Date.now(), resumir = valeResumir(ditas);
  falas = [];
  useEstado.setState({ chamada: null, resumoDaChamada: resumir ? { id, durou: fim - c.desde, porque, fim, resposta: null } : null });
  if (!resumir) recado('Chamada', `${porque === 'silencio' ? 'Encerrei porque ninguém falou por 3 minutos' : 'Encerrada'}. Durou ${tempoDaChamada(fim - c.desde)}.`);
  if (resumir) enviar({ tipo: 'resumir_chamada', id, falas: ditas.slice(-800), ...(separado ? { separado: true as const } : {}) });
}

/** Falso quando não há chamada: aí o mudo é o da configuração. */
export function mudoDaChamada(sim: boolean): boolean {
  const { chamada: c, retrato } = ler();
  if (!c || (!sim && !c.mudo)) return false;
  useEstado.setState({ chamada: { ...c, mudo: sim, ultima: Date.now() } });
  return sim || retrato?.config.voz.mutado !== true;
}

/** Começar, encerrar e ficar no mudo se resolvem na tela. Com um cartão aberto, só vale a frase que diz "chamada". */
export function ordemDaChamada(texto: string, dito: string, solto = false): boolean {
  const { chamada, confirmacao, retrato } = ler();
  const ordem = interpretarChamada(texto, retrato?.config.nome ?? 'Menoli', chamada !== null, dito);
  // Sem ninguém chamar pelo nome, uma conversa na sala não abre a chamada.
  if (!ordem || (solto && ordem === 'comecar') || (confirmacao && !/chamada|liga[cç][aã]o/i.test(texto))) return false;
  if (ordem === 'comecar') comecarChamada();
  else if (ordem === 'mudo') mudoDaChamada(true);
  else encerrarChamada('pessoa');
  return true;
}

/** Guarda a fala da pessoa para o resumo. Diz se tem uma chamada aberta. */
export function anotarNaChamada(texto: string): boolean {
  if (!ler().chamada) return false;
  conferirIa();
  falas.push({ de: 'voce', texto });
  return true;
}
aoReceber((m) => { if (m.tipo === 'resposta' && !m.erro && ler().chamada && m.texto.trim()) { conferirIa(); falas.push({ de: 'assistente', texto: m.texto }); } });
