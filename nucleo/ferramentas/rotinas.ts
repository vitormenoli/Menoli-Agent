import type { Deposito } from '../deposito';
import { esquema } from '../esquema';
import type { Pedido } from '../intencoes';
import { acharRotinas, agendaDe, diaLocal, extrairAgenda, falarAgenda, lerPasso, MAX_PASSOS, MAX_ROTINAS, passoPronto, pedidoDeRotina, type Agenda } from '../rotinas';
import { limparPontas, normalizar } from '../texto';
import { novoId, type Rotina } from '../tipos';
import { ErroFerramenta, type Ferramenta } from './registro';

const RESERVADO = /^(?:sim|nao|ok|oi|ola|para|pare|pode|cancela|cancelar|isso|ta|chega|silencio|continua|desfaz)$/;
const EXEMPLO = 'Diga os dias e a hora, como "todo dia às 8" ou "de segunda a sexta às 9h30".';

/** `comando`: o que ele entende da frase, sem IA. `comIa`: tem uma IA ligada para os passos livres. */
export function ferramentasDeRotinas(d: { deposito: Deposito; comando(texto: string): Pedido[] | null; comIa(): boolean }): Ferramenta[] {
  const { deposito } = d;
  const achar = (nome: string): Rotina => {
    const lista = deposito.ler().rotinas;
    const achadas = acharRotinas(lista, nome);
    if (achadas.length === 1) return achadas[0]!;
    if (achadas.length) throw new ErroFerramenta(`Tenho mais de uma: ${achadas.slice(0, 5).map((r) => `"${r.nome}"`).join(', ')}. Qual delas?`);
    throw new ErroFerramenta(lista.length ? `Não tenho a rotina "${nome.slice(0, 40)}". Tenho: ${lista.slice(0, 8).map((r) => r.nome).join(', ')}.` : 'Você ainda não tem rotinas. Diga, por exemplo, "quando eu falar modo live, abre o OBS e o Discord".');
  };
  const agendaDita = (texto: string): Agenda => {
    const a = extrairAgenda(texto, new Date());
    if (!a) throw new ErroFerramenta(`Não entendi quando. ${EXEMPLO}`);
    return { hora: a.hora, dias: a.dias };
  };
  /** Se o horário de hoje já passou, a primeira vez é no próximo dia. */
  const jaFoi = (a: Agenda, agora: Date) => {
    const [h, m] = a.hora.split(':').map(Number) as [number, number];
    return a.dias.includes(agora.getDay()) && h * 60 + m <= agora.getHours() * 60 + agora.getMinutes() ? { ultima: diaLocal(agora) } : {};
  };
  const guardar = (r: Rotina) => deposito.mudar((x) => { x.rotinas = x.rotinas.map((y) => (y.id === r.id ? r : y)); });

  /** Confere tudo antes de perguntar, para a pessoa não autorizar algo que não vai funcionar. */
  const montar = (a: Record<string, unknown>): { nome: string; passos: string[]; livres: Set<string>; agenda: Agenda | null; velha?: Rotina } => {
    const nome = limparPontas(String(a.nome).replace(/["“”\n]/g, ' '));
    const n = normalizar(nome);
    if (n.length < 2) throw new ErroFerramenta('Dê um nome para a rotina.');
    if (RESERVADO.test(n) || n === normalizar(deposito.ler().config.nome) || d.comando(nome)) throw new ErroFerramenta(`"${nome}" já é um comando meu. Escolha outro nome para a rotina.`);
    const passos = String(a.passos).split(/\n|;/).map((p) => limparPontas(p.replace(/^\s*(?:\d{1,2}[.)]|[-*•])\s+/, ''))).filter(Boolean);
    if (!passos.length) throw new ErroFerramenta('Diga o que a rotina deve fazer.');
    if (passos.length > MAX_PASSOS) throw new ErroFerramenta(`Uma rotina vai até ${MAX_PASSOS} passos.`);
    const longo = passos.find((p) => p.length > 300);
    if (longo) throw new ErroFerramenta('Um dos passos é comprido demais. Divida em dois.');
    const livres = new Set<string>();
    for (const p of passos) {
      if (pedidoDeRotina(p, new Date()) || acharRotinas(deposito.ler().rotinas, p).some((r) => normalizar(r.nome) === normalizar(p))) throw new ErroFerramenta('Uma rotina não pode mexer em outra rotina.');
      if (lerPasso(p, new Date()) || passoPronto(d.comando(p))) continue;
      if (!d.comIa()) throw new ErroFerramenta(`Não entendi o passo "${p.slice(0, 80)}" só com comandos. Diga de outro jeito ou ligue uma IA.`);
      livres.add(p);
    }
    const lista = deposito.ler().rotinas;
    const velha = a.trocar ? achar(String(a.trocar)) : lista.find((r) => normalizar(r.nome) === n);
    if (velha && lista.some((r) => r !== velha && normalizar(r.nome) === n)) throw new ErroFerramenta(`Você já tem outra rotina chamada "${nome}".`);
    if (!velha && lista.length >= MAX_ROTINAS) throw new ErroFerramenta(`Você já tem ${MAX_ROTINAS} rotinas. Apague uma antes.`);
    const quando = a.quando ? String(a.quando) : '';
    const agenda = /^nunca$/i.test(quando) ? null : quando ? agendaDita(quando) : velha ? agendaDe(velha) : null;
    return { nome, passos, livres, agenda, ...(velha ? { velha } : {}) };
  };

  const nome = { type: 'string' as const, description: 'Nome da rotina', maxLength: 60 };
  return [
    {
      nome: 'salvar_rotina', titulo: 'Salvar rotina', grupo: 'dia', nivel: 'confirmar', nivelMinimo: 'confirmar', semExterno: true, autonoma: 'sem-externo',
      descricao: 'Guarda uma sequência de passos com um nome, para rodar quando a pessoa disser o nome ou em um horário. Use para "quando eu falar X, faz Y e Z" e "todo dia às 8, faz Y".',
      parametros: esquema({
        nome: { type: 'string', description: 'Nome curto, que também serve para chamar', maxLength: 40 },
        passos: { type: 'string', description: 'Um passo por linha, como a pessoa pediria: "abre o OBS", "volume 30%", "diz Bom dia", "espera 5 segundos"', maxLength: 4000 },
        quando: { type: 'string', description: 'Só se tiver horário: "todo dia às 8", "de segunda a sexta às 9h30". "nunca" tira o horário', maxLength: 80 },
        trocar: { type: 'string', description: 'Nome atual, só para mudar uma rotina que já existe', maxLength: 60 },
      }, ['nome', 'passos']),
      detalhe: (a) => {
        const r = montar(a);
        return [
          r.velha ? `No lugar da rotina "${r.velha.nome}" de agora.` : '',
          `"${r.nome}"${r.agenda ? `, ${falarAgenda(r.agenda)}` : ''}`,
          ...r.passos.map((p, i) => `${i + 1}. ${p}${r.livres.has(p) ? ' (com a IA)' : ''}`),
        ].filter(Boolean).join('\n');
      },
      executar: (a, { agora, origem }) => {
        const m = montar(a);
        const { velha } = m;
        const nova: Rotina = {
          id: velha?.id ?? novoId(), nome: m.nome, passos: m.passos, criadaEm: velha?.criadaEm ?? agora().toISOString(), ligada: Boolean(m.agenda),
          ...(m.agenda ? { ...m.agenda, ...jaFoi(m.agenda, agora()) } : {}), ...(origem === 'ia' ? { daIa: true as const } : {}),
        };
        deposito.mudar((x) => { x.rotinas = velha ? x.rotinas.map((y) => (y.id === velha.id ? nova : y)) : [...x.rotinas, nova]; });
        const passos = `${nova.passos.length} ${nova.passos.length === 1 ? 'passo' : 'passos'}`;
        return {
          texto: `Salvei a rotina "${nova.nome}", com ${passos}. ${m.agenda ? `Ela roda ${falarAgenda(m.agenda)}, ou quando você disser "${nova.nome}".` : `É só dizer "${nova.nome}".`}`,
          resumo: `${nova.nome}, ${passos}`,
          desfazer: () => {
            deposito.mudar((x) => { x.rotinas = velha ? x.rotinas.map((y) => (y.id === nova.id ? velha : y)) : x.rotinas.filter((y) => y.id !== nova.id); });
            return velha ? `A rotina "${velha.nome}" voltou como era.` : `Tirei a rotina "${nova.nome}".`;
          },
        };
      },
    },
    {
      nome: 'rodar_rotina', titulo: 'Rodar rotina', grupo: 'dia', nivel: 'livre',
      descricao: 'Roda agora uma rotina salva, pelo nome. Cada passo segue as permissões normais.',
      parametros: esquema({ nome }, ['nome']), detalhe: (a) => { const r = achar(String(a.nome)); return [`"${r.nome}"`, ...r.passos.map((p, i) => `${i + 1}. ${p}`)].join('\n'); },
      executar: (a, ctx) => {
        const r = achar(String(a.nome));
        if (!ctx.rodar) throw new ErroFerramenta('Não consigo rodar uma rotina por aqui.');
        return ctx.rodar(r);
      },
    },
    {
      nome: 'listar_rotinas', titulo: 'Ler as rotinas', grupo: 'dia', nivel: 'livre', soLeitura: true,
      descricao: 'Lista as rotinas salvas, com passos e horário.', parametros: esquema(),
      executar: (_a, ctx) => {
        const l = deposito.ler().rotinas;
        if (!l.length) return { texto: 'Você ainda não tem rotinas. Diga, por exemplo, "quando eu falar modo live, abre o OBS e o Discord".' };
        const quando = (r: Rotina) => { const g = agendaDe(r); return g ? `, ${falarAgenda(g)}${r.ligada ? '' : ' (pausada)'}` : ''; };
        const nomes = l.map((r) => `${r.nome}${quando(r)}`);
        return { fala: `Você tem ${l.length === 1 ? 'uma rotina' : `${l.length} rotinas`}: ${nomes.slice(0, 8).join('; ')}.`, texto: ctx.origem === 'ia' ? l.map((r) => `${r.nome}${quando(r)}: ${r.passos.map((p) => (lerPasso(p, new Date())?.tipo === 'manual' ? 'um passo que a pessoa faz' : p)).join(' > ')}`).join('\n') : `Suas rotinas: ${nomes.join('; ')}.` };
      },
    },
    {
      nome: 'agendar_rotina', titulo: 'Mudar o horário da rotina', grupo: 'dia', nivel: 'livre', semExterno: true,
      descricao: 'Muda quando uma rotina roda sozinha, pausa ou retoma.',
      parametros: esquema({ nome, quando: { type: 'string', description: '"todo dia às 8", "toda segunda e quarta às 7h30", "nunca" para pausar ou "voltar" para retomar', maxLength: 80 } }, ['nome', 'quando']),
      executar: (a, { agora }) => {
        const r = achar(String(a.nome));
        const quando = String(a.quando).trim().toLowerCase();
        const antiga = agendaDe(r);
        let nova: Rotina;
        if (quando === 'nunca') {
          if (!antiga || !r.ligada) throw new ErroFerramenta(`A rotina "${r.nome}" já não roda sozinha.`);
          nova = { ...r, ligada: false };
        } else {
          const agenda = quando === 'voltar' ? antiga : agendaDita(quando);
          if (!agenda) throw new ErroFerramenta(`A rotina "${r.nome}" ainda não tem horário. ${EXEMPLO}`);
          const { ultima: _u, ...resto } = r;
          nova = { ...resto, ...agenda, ligada: true, ...jaFoi(agenda, agora()) };
        }
        guardar(nova);
        const agenda = agendaDe(nova)!;
        return { texto: nova.ligada ? `A rotina "${r.nome}" roda ${falarAgenda(agenda)}.` : `Pausei a rotina "${r.nome}". Ela só roda quando você pedir.`, desfazer: () => { guardar(r); return `O horário da rotina "${r.nome}" voltou como era.`; } };
      },
    },
    {
      nome: 'apagar_rotina', titulo: 'Apagar rotina', grupo: 'dia', nivel: 'livre',
      descricao: 'Apaga uma rotina salva.', parametros: esquema({ nome }, ['nome']),
      executar: (a) => {
        const r = achar(String(a.nome));
        deposito.mudar((x) => { x.rotinas = x.rotinas.filter((y) => y.id !== r.id); });
        return { texto: `Apaguei a rotina "${r.nome}".`, desfazer: () => { deposito.mudar((x) => { x.rotinas = [...x.rotinas, r]; }); return `A rotina "${r.nome}" voltou.`; } };
      },
    },
  ];
}
