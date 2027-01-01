import type { ConversaGuardada, Conversas, ResumoDeConversa } from '../conversas';
import { ehIdDeConversa } from '../conversas';
import { esquema } from '../esquema';
import { normalizar } from '../texto';
import { ErroFerramenta, type Contexto, type Ferramenta } from './registro';

const MAX_LIDO = 14_000;
const TEMPORARIA = 'Esta conversa é temporária e não está no histórico. Ela some quando você disser "conversa nova".';
const NADA = 'Ainda não tenho nenhuma conversa guardada.';

export const quandoFoiDita = (iso: string, agora: Date): string => {
  const d = new Date(iso);
  const dia = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const faz = Math.round((dia(agora) - dia(d)) / 86_400_000);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return faz === 0 ? `hoje, ${hora}` : faz === 1 ? `ontem, ${hora}` : faz > 1 && faz < 7 ? `${d.toLocaleDateString('pt-BR', { weekday: 'long' })}, ${hora}` : d.toLocaleDateString('pt-BR');
};

/** As falas em volta da que mais combina com as palavras. Nulo quando tudo cabe ou nada combina. */
export function pedaco(falas: readonly string[], sobre: string): string | null {
  const palavras = normalizar(sobre).split(/\W+/).filter((p) => p.length > 2);
  if (!palavras.length || falas.join('\n\n').length <= MAX_LIDO) return null;
  const nota = falas.map((f) => { const n = normalizar(f); return palavras.filter((p) => n.includes(p)).length; });
  const melhor = Math.max(...nota);
  if (!melhor) return null;
  let [de, ate] = [nota.indexOf(melhor), nota.indexOf(melhor) + 1];
  let total = falas[de]!.length;
  for (let mudou = true; mudou;) {
    mudou = false;
    if (ate < falas.length && total + falas[ate]!.length < MAX_LIDO - 200) { total += falas[ate++]!.length + 2; mudou = true; }
    if (de > 0 && total + falas[de - 1]!.length < MAX_LIDO - 200) { total += falas[--de]!.length + 2; mudou = true; }
  }
  return `${de ? '[…]\n\n' : ''}${falas.slice(de, ate).join('\n\n')}${ate < falas.length ? '\n\n[…]' : ''}`;
}

/** As conversas da janela que continuam em segundo plano. `trazer` é falso quando ela não está lá. */
export interface Atras { trazer(id: string): boolean; tirar(id: string): void }

export function ferramentasDeConversas(conversas: Conversas, mostrar: (busca: string) => void, atras?: Atras): Ferramenta[] {
  /** A conversa de quem pediu: a da janela, ou a de um terminal. */
  const daqui = (c?: { conversas?: Conversas }) => (c?.conversas ?? conversas).aberta;
  /** Pelo código, ou pelas palavras quando só uma combina de verdade. */
  const achar = async (a: Record<string, unknown>, agora: Date, c?: { conversas?: Conversas }): Promise<ResumoDeConversa> => {
    const cru = String(a.qual ?? '').trim();
    const lista = await conversas.listar({ max: 5000 });
    if (!lista.length) throw new ErroFerramenta(NADA);
    const esta = daqui(c)?.id;
    if (esta && /^(?:esta|essa|atual|esta conversa|a atual|daqui|aqui)$/.test(normalizar(cru))) { const x = lista.find((y) => y.id === esta); if (x) return x; }
    if (ehIdDeConversa(cru)) { const esta = lista.find((x) => x.id === cru); if (esta) return esta; }
    const abertas = lista.filter((x) => x.id !== daqui(c)?.id);
    if (/^(?:a )?(?:ultima|anterior|passada|de antes)$/.test(normalizar(cru)) && abertas.length) return [...abertas].sort((x, y) => y.mudadaEm.localeCompare(x.mudadaEm))[0]!;
    const achadas = await conversas.listar({ busca: cru, max: 6 });
    if (!achadas.length) throw new ErroFerramenta(`Não achei nenhuma conversa sobre "${cru.slice(0, 80)}".`);
    const pelo = achadas.filter((x) => normalizar(x.titulo).includes(normalizar(cru)));
    const certa = achadas.length === 1 ? achadas[0] : pelo.length === 1 ? pelo[0] : undefined;
    if (!certa) { mostrar(cru); throw new ErroFerramenta(`Achei ${achadas.length} conversas sobre isso:\n${achadas.map((x, i) => `${i + 1}. ${x.titulo} (${quandoFoiDita(x.mudadaEm, agora)})`).join('\n')}\nElas estão na tela. Clique em uma, ou diga mais uma palavra dela.`); }
    return certa;
  };
  const trocar = async (ctx: Contexto, id: string | null, temporaria = false): Promise<Readonly<ConversaGuardada> | null> => {
    if (!ctx.trocarConversa) throw new ErroFerramenta('Isso só funciona na conversa principal.');
    return ctx.trocarConversa(id, temporaria);
  };
  const QUAL = { type: 'string', description: 'O código da conversa, ou de 1 a 4 palavras dela. "última" é a anterior a esta', maxLength: 200 } as const;

  return [
    {
      nome: 'procurar_conversas', titulo: 'Procurar nas conversas', grupo: 'memoria', nivel: 'livre', soLeitura: true,
      descricao: 'Procura nas conversas antigas com a pessoa, que ficam guardadas. Use quando ela falar de algo que vocês já conversaram e não está aqui nem na memória: "o que a gente decidiu sobre o site?", "aquela receita de ontem". Devolve o código de cada uma.',
      parametros: esquema({
        busca: { type: 'string', description: 'De 1 a 4 palavras do assunto. Vazio mostra as mais novas', maxLength: 200 },
        dia: { type: 'string', description: 'Só as deste dia, como 2026-12-30', maxLength: 10 },
      }),
      frases: ['mostra as conversas', 'mostra as minhas conversas', 'mostra o historico', 'mostra o historico de conversas', 'abre o historico', 'abre as conversas', 'minhas conversas', 'historico de conversas', 'conversas antigas', 'conversas anteriores', 'procura nas conversas {busca}', 'procura nas conversas por {busca}'],
      executar: async (a, ctx) => {
        const { agora, origem } = ctx;
        const busca = String(a.busca ?? '').trim();
        const dia = /^\d{4}-\d\d-\d\d$/.test(String(a.dia ?? '')) ? String(a.dia) : '';
        if (origem !== 'ia') { mostrar(busca); return { texto: busca ? `Procurei "${busca}" nas conversas. Está na tela.` : 'Suas conversas estão na tela.' }; }
        const l = await conversas.listar({ busca, dia, max: 12 });
        if (!l.length) return { texto: busca || dia ? 'Não achei nenhuma conversa assim. Tente outra palavra.' : NADA };
        return { externo: l.some((x) => x.externo), resumo: `${l.length} na lista`, texto: l.map((x) => `[${x.id}] ${x.titulo} (${quandoFoiDita(x.mudadaEm, agora())}, ${x.falas} falas${x.id === daqui(ctx)?.id ? ', é esta conversa' : ''})${x.trecho ? `\n   ${x.trecho}` : ''}`).join('\n') };
      },
    },
    {
      nome: 'ler_conversa', titulo: 'Ler uma conversa antiga', grupo: 'memoria', nivel: 'livre', soLeitura: true,
      descricao: 'Lê o que foi dito em uma conversa antiga, sem sair desta. Use depois de procurar_conversas, com o código. Com "esta", lê o começo desta conversa que já saiu daqui.',
      parametros: esquema({ qual: QUAL, sobre: { type: 'string', description: 'Palavras do pedaço que interessa, para uma conversa comprida', maxLength: 200 } }, ['qual']),
      executar: async (a, ctx) => {
        const { agora } = ctx;
        const r = await achar(a, agora(), ctx);
        const c = await conversas.ver(r.id);
        if (!c) throw new ErroFerramenta('Não consegui ler essa conversa.');
        const falas = c.falas.map((f) => `${f.agente ? `Pedido ao agente ${f.agente}` : f.de === 'voce' ? 'Pessoa' : 'Você'}: ${f.paraIa ?? f.texto}`);
        const tudo = pedaco(falas, String(a.sobre ?? '')) ?? falas.join('\n\n');
        // O fim costuma ser a decisão. O começo diz do que era.
        const texto = tudo.length <= MAX_LIDO ? tudo : `${tudo.slice(0, 3000)}\n\n[… um pedaço do meio ficou de fora …]\n\n${tudo.slice(-(MAX_LIDO - 3000))}`;
        return { externo: c.externo === true, resumo: c.titulo, texto: `Conversa "${c.titulo}", de ${quandoFoiDita(c.mudadaEm, agora())}:\n\n${texto}` };
      },
    },
    {
      nome: 'abrir_conversa', titulo: 'Voltar para uma conversa', grupo: 'memoria', nivel: 'livre',
      descricao: 'Volta para uma conversa antiga e continua nela, no lugar desta. Só quando a pessoa pedir para voltar, abrir ou continuar outra conversa.',
      parametros: esquema({ qual: QUAL }, ['qual']),
      frases: ['abre a conversa sobre {qual}', 'volta para a conversa sobre {qual}', 'volta pra conversa sobre {qual}', 'continua a conversa sobre {qual}', 'retoma a conversa sobre {qual}', 'abre a conversa do {qual}', 'volta para a conversa do {qual}', 'volta pra conversa do {qual}', 'continua a conversa do {qual}', 'retoma a conversa do {qual}', 'abre a conversa da {qual}', 'volta para a conversa da {qual}', 'volta pra conversa da {qual}', 'continua a conversa da {qual}', 'retoma a conversa da {qual}', 'abre a conversa {qual}', 'volta para a conversa {qual}', 'volta pra conversa {qual}', 'continua a conversa {qual}', 'retoma a conversa {qual}'],
      executar: async (a, ctx) => {
        const r = await achar(a, ctx.agora(), ctx);
        if (r.id === daqui(ctx)?.id) return { texto: 'Já estamos nessa conversa.' };
        if (ctx.conversas === conversas && atras?.trazer(r.id)) return { texto: `Abrindo "${r.titulo}".`, resumo: r.titulo };
        const c = await trocar(ctx, r.id);
        if (!c) throw new ErroFerramenta('Não consegui abrir essa conversa.');
        return { texto: `Voltei para "${c.titulo}", de ${quandoFoiDita(c.mudadaEm, ctx.agora())}. Pode continuar.`, resumo: c.titulo };
      },
    },
    {
      nome: 'nova_conversa', titulo: 'Começar conversa nova', grupo: 'memoria', nivel: 'livre',
      descricao: 'Começa uma conversa do zero. A de agora fica guardada no histórico. Só quando a pessoa pedir.',
      parametros: esquema(),
      frases: ['conversa nova', 'nova conversa', 'comeca uma conversa nova', 'comeca conversa nova', 'comeca uma nova conversa', 'inicia uma conversa nova', 'inicia uma nova conversa', 'abre uma conversa nova', 'abre uma nova conversa', 'vamos comecar uma conversa nova', 'vamos comecar do zero', 'comeca do zero', 'novo chat', 'abre um novo chat'],
      executar: async (_a, ctx) => { await trocar(ctx, null); return { texto: 'Certo, conversa nova. Do que vamos falar?' }; },
    },
    {
      nome: 'conversa_temporaria', titulo: 'Conversa temporária', grupo: 'memoria', nivel: 'livre',
      descricao: 'Começa uma conversa que não entra no histórico e não usa a memória. Só quando a pessoa pedir uma conversa temporária, anônima ou que não fique guardada.',
      parametros: esquema(),
      frases: ['conversa temporaria', 'conversa anonima', 'chat temporario', 'chat anonimo', 'modo anonimo', 'comeca uma conversa temporaria', 'inicia uma conversa temporaria', 'abre uma conversa temporaria', 'abre uma conversa anonima', 'quero uma conversa temporaria', 'nao guarda essa conversa', 'nao guarda esta conversa', 'nao salva essa conversa', 'nao salva esta conversa', 'nao guarda a proxima conversa'],
      executar: async (_a, ctx) => {
        // "Não guarda essa conversa" fala do que já foi dito, e isso só some apagando.
        const antes = daqui(ctx);
        const sobrou = antes && !antes.temporaria && /\bnao (?:guarda|salva)\b.*\bess?[ae]|\bnao (?:guarda|salva)\b.*\besta\b/.test(normalizar(ctx.pedido ?? ''));
        await trocar(ctx, null, true);
        return { texto: `Conversa temporária. Ela não entra no histórico, eu não uso a memória, e ela some quando você começar outra.${sobrou ? ' A de antes continua no histórico: se quiser tirar, peça para eu apagar.' : ''}` };
      },
    },
    {
      nome: 'renomear_conversa', titulo: 'Dar nome à conversa', grupo: 'memoria', nivel: 'livre',
      descricao: 'Troca o nome desta conversa no histórico. Só quando a pessoa pedir.',
      parametros: esquema({ nome: { type: 'string', description: 'O nome novo', maxLength: 120 } }, ['nome']),
      frases: ['chama esta conversa de {nome}', 'chama essa conversa de {nome}', 'renomeia esta conversa para {nome}', 'renomeia essa conversa para {nome}', 'muda o nome da conversa para {nome}', 'muda o nome dessa conversa para {nome}'],
      executar: async (a, ctx) => {
        const aberta = daqui(ctx);
        if (!aberta) throw new ErroFerramenta('Esta conversa ainda não começou. Diga alguma coisa antes.');
        if (aberta.temporaria) throw new ErroFerramenta(TEMPORARIA);
        const { id, titulo } = aberta;
        await conversas.renomear(id, String(a.nome));
        return { texto: `Pronto, esta conversa agora se chama "${daqui(ctx)?.titulo ?? String(a.nome)}".`, desfazer: async () => { await conversas.renomear(id, titulo); return 'Voltei o nome.'; } };
      },
    },
    {
      nome: 'apagar_conversa', titulo: 'Apagar uma conversa', grupo: 'memoria', nivel: 'confirmar', nivelMinimo: 'confirmar',
      descricao: 'Apaga uma conversa do histórico. Só quando a pessoa pedir. Sem dizer qual, é a de agora.',
      parametros: esquema({ qual: QUAL }),
      frases: ['apaga esta conversa', 'apaga essa conversa', 'apaga a conversa sobre {qual}', 'apaga a conversa do {qual}', 'apaga a conversa da {qual}', 'apaga a conversa {qual}'],
      detalhe: async (a, _c, q) => {
        const r = await desta(a, q);
        return `${r.titulo}\n${quandoFoiDita(r.mudadaEm, new Date())}, ${r.falas} falas`;
      },
      botao: () => 'Apagar',
      executar: async (a, ctx) => {
        const r = await desta(a, ctx);
        const agora = r.id === daqui(ctx)?.id;
        // Trabalhando, ela gravaria de novo no fim.
        atras?.tirar(r.id);
        const voltar = await conversas.apagar(r.id);
        if (!voltar) throw new ErroFerramenta('Não achei mais essa conversa.');
        if (agora) await ctx.trocarConversa?.(null);
        return { texto: `Apaguei a conversa "${r.titulo}".`, resumo: r.titulo, desfazer: () => { voltar(); return 'A conversa voltou para o histórico.'; } };
      },
    },
  ];
  async function desta(a: Record<string, unknown>, c?: { conversas?: Conversas }): Promise<ResumoDeConversa> {
    const aberta = daqui(c);
    if (!a.qual || /^(?:esta|essa|a de agora|atual|esta conversa|essa conversa)$/.test(normalizar(String(a.qual)).trim())) {
      if (!aberta) throw new ErroFerramenta('Esta conversa ainda não começou.');
      if (aberta.temporaria) throw new ErroFerramenta(TEMPORARIA);
      return { id: aberta.id, titulo: aberta.titulo, mudadaEm: aberta.mudadaEm, falas: aberta.falas.length };
    }
    return achar(a, new Date(), c);
  }
}
