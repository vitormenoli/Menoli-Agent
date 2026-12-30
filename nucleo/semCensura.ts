import type { Config } from './tipos';

/** Id do cérebro enquanto o modo está ligado. Não está no catálogo, então ninguém escolhe por fora. */
export const SEM_CENSURA = 'sem-censura';

export interface ModeloSemCensura { nome: string; bytes: number; /** Sabe usar ferramentas, não só conversar. */ ferramentas: boolean }
/** O modo mora só na memória: ao fechar o programa, ele volta desligado. */
export interface EstadoSemCensura { modelo: string; estado: 'desligado' | 'ligando' | 'ligado' }

/** Para quem não tem nenhum. Licença conferida em 30/12/2026; nada é baixado pelo app. */
export const SUGESTOES_SEM_CENSURA = [
  { nome: 'Qwen3.5 9B', comando: 'ollama pull huihui_ai/qwen3.5-abliterated:9b', tamanho: '6,6 GB', placa: 'placa com 8 GB ou mais', licenca: 'Apache 2.0' },
  { nome: 'Qwen3 4B', comando: 'ollama pull hf.co/IamLucif3r/Qwen3-4B-Instruct-2507-Abliterated:Q4_K_M', tamanho: '2,5 GB', placa: 'placa com 4 GB ou mais', licenca: 'Apache 2.0' },
] as const;

/** Só este computador: nem a rede de casa serve, porque a conversa não pode sair daqui. */
export function soDestePc(url: string): boolean {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) && (u.hostname === 'localhost' || u.hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(u.hostname));
  } catch { return false; }
}

/** Por que a voz atual impede o modo. Nulo quando ouvir e falar acontecem neste PC. */
export function vozQueSai(voz: Config['voz']): string | null {
  if (voz.ouvir === 'navegador') return 'A escuta pelo navegador manda a sua voz para o serviço dele. Na aba Voz, troque para a embutida ou desligue.';
  if (voz.falar === 'navegador') return 'A fala pelo navegador pode mandar o texto para o serviço dele. Na aba Voz, troque para a embutida ou desligue.';
  if (voz.falar === 'google') return 'A voz do Google manda o texto das respostas para ele. Na aba Voz, troque para a embutida ou desligue.';
  if ((voz.ouvir === 'local' || voz.falar === 'local') && !soDestePc(voz.urlLocal)) return 'O seu servidor de voz fica em outro computador. Na aba Voz, troque para a embutida ou desligue.';
  return null;
}
