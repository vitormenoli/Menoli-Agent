import { esquema } from '../esquema';
import { falarLimites, venceu, type Limite } from '../limites';
import type { Ferramenta } from './registro';

/** Com um número recente na mão, ninguém espera o programa responder. */
const ESPERA_MS = 1500;
const RECENTE_MS = 10 * 60_000;

export interface PainelDeLimites {
  lista(): Limite[];
  /** Pergunta de novo para quem dá para perguntar sem gastar uso. */
  olhar(ids: readonly string[]): Promise<void>;
  cerebro(): string;
  /** As IAs prontas para usar que têm limite: as que rodam no PC ficam de fora. */
  prontas(): Array<{ id: string; nome: string }>;
}

export function ferramentasDeLimites(p: PainelDeLimites): Ferramenta[] {
  return [{
    nome: 'ver_limites', titulo: 'Ver meus limites', grupo: 'ajustes', nivel: 'livre', soLeitura: true,
    descricao: 'Diz quanto resta do limite de uso da IA em uso: sessão de 5 horas e semana no Claude Code e no Codex, e o que cada API informar. Com "todos", mostra as outras também. Não é limite de banco nem de cartão.',
    parametros: esquema({ todos: { type: 'boolean', description: 'true para todas as IAs configuradas' } }),
    executar: async (a, { agora }) => {
      const prontas = p.prontas();
      const [atual] = prontas.filter((x) => x.id === p.cerebro());
      // Sem número da IA em uso, os das outras ainda ajudam.
      const ids = a.todos || !atual ? prontas.map((x) => x.id) : [atual.id];
      const meus = p.lista().filter((l) => ids.includes(l.provedor));
      const agoraMs = agora().getTime();
      const recente = meus.length > 0 && meus.every((l) => agoraMs - l.vistoEm < RECENTE_MS && !venceu(l, agoraMs));
      const olhando = p.olhar(ids);
      await (recente ? Promise.race([olhando, new Promise((r) => { setTimeout(r, ESPERA_MS); })]) : olhando);
      const falar = (x: { id: string; nome: string }) => falarLimites(p.lista(), x.id, x.nome, agora().getTime());
      if (atual && !a.todos) return { texto: falar(atual) ?? `${atual.nome} ainda não informou nenhum limite.` };
      const linhas = prontas.map((x) => falar(x) ?? `${x.nome}: não informa.`);
      return { texto: linhas.length ? linhas.join('\n') : 'Nenhuma das suas IAs tem limite de uso para mostrar.', ...(linhas.length > 1 ? { fala: 'Os limites estão na tela.' } : {}) };
    },
  }];
}
