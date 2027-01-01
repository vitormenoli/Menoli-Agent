import { realpath, stat } from 'node:fs/promises';
import { parse, resolve } from 'node:path';
import { falouDoAgente, type Agente } from '../../nucleo/agentes';
import { esquema } from '../../nucleo/esquema';
import { ErroFerramenta, type Ferramenta } from '../../nucleo/ferramentas/registro';
import { esconderChaves } from '../../nucleo/provedores/compativel';
import { normalizar } from '../../nucleo/texto';
import { novoId, type AgenteId, type ModoAgente, type Servico } from '../../nucleo/tipos';
import { iniciar } from '../processos';
import { acharAgente, conversarComAgente, NOMES_AGENTES, travarOpenCode } from '../provedores/agentes';

const MAX_AO_MESMO_TEMPO = 2;
const MODOS: Record<ModoAgente, string> = { analisar: 'só analisar, sem mudar arquivos', editar: 'pode criar e editar arquivos nesta pasta' };

/** Trabalhos longos entregues ao Claude Code ou ao OpenCode, em segundo plano. */
export class Servicos {
  readonly lista: Servico[] = [];
  private readonly controles = new Map<string, AbortController>();

  constructor(private readonly mudou: () => void, private readonly terminou: (s: Servico) => void) {}

  async mandar(agente: AgenteId, pasta: string, modo: ModoAgente, pedido: string): Promise<Servico> {
    const programa = acharAgente(agente);
    if (!programa) throw new ErroFerramenta(`Não achei o ${NOMES_AGENTES[agente]} neste PC.`);
    let real: string;
    try {
      real = await realpath(pasta);
      if (!(await stat(real)).isDirectory()) throw new Error();
    } catch { throw new ErroFerramenta('A pasta de trabalho não existe mais.'); }
    if (real === parse(real).root) throw new ErroFerramenta('Escolha uma pasta de projeto, não o disco inteiro.');
    const rodando = this.lista.filter((s) => s.estado === 'rodando');
    if (rodando.some((s) => s.pasta === real)) throw new ErroFerramenta('Já tem um serviço rodando nessa pasta.');
    if (rodando.length >= MAX_AO_MESMO_TEMPO) throw new ErroFerramenta('Já tem dois serviços rodando. Espere um terminar.');

    const trava = travarOpenCode(modo);
    // Nunca pula permissões: o que passar do modo escolhido é negado, e o resultado avisa.
    // Sem configurações nem MCP de fora: um hook na pasta do projeto rodaria comandos até no modo de análise.
    const args = agente === 'claude-code'
      ? ['-p', '--output-format', 'stream-json', '--verbose', '--strict-mcp-config', '--setting-sources=', '--permission-mode', modo === 'editar' ? 'acceptEdits' : 'plan']
      : ['run', ...trava.args, '--format', 'json'];
    let proc: ReturnType<typeof iniciar>;
    try { proc = iniciar(programa, args, real, agente === 'opencode' ? trava.env : {}); } catch { throw new ErroFerramenta(`Não consegui iniciar o ${NOMES_AGENTES[agente]}.`); }
    const s: Servico = { id: novoId(), agente, pasta: real, pedido, modo, estado: 'rodando', andamento: 'Começando', inicio: new Date().toISOString() };
    const controle = new AbortController();
    this.controles.set(s.id, controle);
    this.lista.unshift(s);
    this.lista.length = Math.min(this.lista.length, 20);
    this.mudou();
    void conversarComAgente(agente, proc, pedido, controle.signal, (e) => {
      const novo = e.ferramenta ? `Usando ${e.ferramenta}` : e.texto ? 'Escrevendo' : s.andamento;
      if (novo !== s.andamento) { s.andamento = novo; this.mudou(); }
    }).then((fim) => {
      s.estado = fim.erro ? 'erro' : 'pronto';
      s.resultado = esconderChaves(fim.texto).slice(0, 8000);
      if (fim.negadas) s.negadas = fim.negadas;
    }, () => { s.estado = controle.signal.aborted ? 'cancelado' : 'erro'; }).finally(() => {
      s.fim = new Date().toISOString();
      s.andamento = '';
      this.controles.delete(s.id);
      this.mudou();
      if (s.estado !== 'cancelado') this.terminou(s);
    });
    return s;
  }

  cancelar(id: string): void { this.controles.get(id)?.abort(); }
  cancelarTodos(): void { for (const c of this.controles.values()) c.abort(); }
}

/** "Manda o Beto arrumar": o Beto é um agente que ela criou, e não o Claude Code. Uma IA pequena troca os dois. */
function conferirQuem(agentes: readonly Agente[], pedido: string): void {
  if (/\b(?:claude|open ?code)\b/.test(normalizar(pedido))) return;
  const x = agentes.find((a) => falouDoAgente(a, pedido));
  if (x) throw new ErroFerramenta(`Não mandei: a pessoa falou do agente ${x.nome}, que é dela, e não do Claude Code nem do OpenCode. Use chamar_agente com agente "${x.nome}".`);
}

export function ferramentasDeServico(servicos: Servicos, agentes: () => readonly Agente[]): Ferramenta[] {
  return [{
    nome: 'mandar_servico', titulo: 'Mandar serviço para um agente', grupo: 'agentes', nivel: 'confirmar', nivelMinimo: 'confirmar', autonoma: 'sem-externo',
    descricao: 'Entrega uma tarefa de programação ao Claude Code ou ao OpenCode, que trabalha em segundo plano em uma pasta escolhida pela pessoa.',
    parametros: esquema({
      pedido: { type: 'string', description: 'O que o agente deve fazer, completo', maxLength: 6000 },
      agente: { type: 'string', description: 'Qual agente; sem isto usa o padrão', enum: ['claude-code', 'opencode'] },
      pasta: { type: 'string', description: 'Só se a pessoa disser qual: uma das pastas de trabalho dela', maxLength: 500 },
    }, ['pedido']),
    detalhe: (a, c, quando) => {
      conferirQuem(agentes(), quando?.pedido ?? '');
      const t = c.trabalhador;
      return `${NOMES_AGENTES[(a.agente as AgenteId) ?? t.agente]} em ${String(a.pasta ?? t.pastas[0] ?? '(nenhuma pasta escolhida)')}\nModo: ${MODOS[t.modo]}\n\n${String(a.pedido)}`;
    },
    executar: async (a, { deposito, pedido }) => {
      conferirQuem(agentes(), pedido);
      const t = deposito.ler().config.trabalhador;
      if (!t.pastas.length) throw new ErroFerramenta('Escolha antes, nas configurações, a pasta onde o agente vai trabalhar.');
      const pasta = a.pasta ? t.pastas.find((p) => resolve(p).toLowerCase() === resolve(String(a.pasta)).toLowerCase()) : t.pastas[0];
      if (!pasta) throw new ErroFerramenta('Essa pasta não está na lista de pastas de trabalho.');
      const agente = (a.agente as AgenteId | undefined) ?? t.agente;
      const s = await servicos.mandar(agente, pasta, t.modo, String(a.pedido));
      return { texto: `Mandei para o ${NOMES_AGENTES[agente]}. Te aviso quando terminar.`, resumo: String(a.pedido), desfazer: () => { servicos.cancelar(s.id); return 'Cancelei o serviço. O que ele já tinha mudado nos arquivos continua lá.'; } };
    },
  }];
}
