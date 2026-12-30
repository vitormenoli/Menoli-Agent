import { interpretar } from './intencoes';
import { limparPontas, normalizar } from './texto';

export type Paciencia = 'rapida' | 'normal' | 'calma';
const RITMO: Record<Paciencia, number> = { rapida: 0.6, normal: 1, calma: 2 };

/** Termina em palavra que pede continuação: "abre o", "me lembra de", "eu queria que". */
const NO_MEIO = /(?:^| )(?:e|ou|mas|que|de|do|da|dos|das|no|na|nos|nas|em|um|uma|o|a|os|as|ao|para|pra|pro|com|por|porque|se|quando|tipo|entao|sobre|ate|sem|meu|minha|meus|minhas|seu|sua|esse|essa|aquele|aquela|me|eu|voce|vou|quero|queria|preciso|pode|poderia|e+h*|h+u*m+|a+h+)$/;
const JA_ACABOU = /^(?:sim|nao|isso|pode|pode sim|claro|quero|quero sim|uhum|aham|beleza|ok|certo|obrigad[oa]|valeu)$/;
const CURTAS = new Set(['que_horas', 'estado_pc', 'medico_pc', 'desfazer', 'meu_dia', 'ajuda', 'abrir_programa', 'listar_janelas', 'mexer_janela', 'minimizar_tudo', 'mudar_aba', 'fechar_aba', 'listar_tarefas', 'listar_lembretes', 'ver_ajustes', 'desligar_sem_censura']);

/** Quanto silêncio a mais esperar antes de tratar o pedido como completo, em milissegundos. */
export function esperarMais(texto: string, paciencia: Paciencia, agora: Date): number {
  const n = limparPontas(normalizar(texto));
  const ritmo = RITMO[paciencia];
  if (/[,;:]\s*$|…\s*$|\.\.\.\s*$/.test(texto)) return 1800 * ritmo;
  if (JA_ACABOU.test(n)) return 200;
  if (NO_MEIO.test(n)) return 1800 * ritmo;
  const acao = n.split(' ').length <= 6 ? interpretar(texto, agora)?.acao : undefined;
  if (acao && CURTAS.has(acao)) return 250 * ritmo;
  return (/[?!]\s*$/.test(texto) ? 700 : 1000) * ritmo;
}

/** Junta dois pedaços da mesma fala. O reconhecedor põe ponto em toda pausa, mesmo no meio da frase. */
export function juntarFala(antes: string, depois: string): string {
  if (!antes) return depois.trim();
  return `${antes.replace(/\s*(?:\.+|…)\s*$/, '')} ${depois.trim()}`.trim();
}
