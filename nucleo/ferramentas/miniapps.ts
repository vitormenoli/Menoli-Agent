import type { Deposito } from '../deposito';
import { esquema } from '../esquema';
import { iconeDe, MAX_MINIAPPS, nomeDoMiniapp, procurarMiniapp, type Miniapp } from '../miniapps';
import { normalizar } from '../texto';
import { novoId } from '../tipos';
import { ErroFerramenta, type Contexto, type Ferramenta, type Resultado } from './registro';

export interface PartesDosMiniapps {
  deposito: Deposito;
  /** Escreve a página na pasta dos miniapps e devolve onde ficou. */
  escrever(nome: string, html: string): Promise<Pick<Resultado, 'rastro' | 'mudou' | 'desfazer'> & { arquivo: string }>;
  /** O que com certeza não funciona na página, sem rodar. */
  defeitos?(html: string): string[];
  /** Abre a página escondida, clica no botão que começa e conta o que não andou. Vazio quando não dá para testar. */
  provar?(html: string, sinal: AbortSignal): Promise<string[]>;
  /** Uma página que já existe: pelo caminho, pelo nome, a última criada, ou "aberta". */
  achar(pagina: string, pasta: string | undefined): Promise<{ arquivo: string; titulo: string }>;
  existe(arquivo: string): Promise<boolean>;
  /** Mostra ao lado da conversa. */
  abrir(m: Miniapp): Promise<void>;
  /** A lista, na tela. */
  mostrar(): void;
  guardado: { ler(id: string): Record<string, string>; gravar(id: string, dados: Record<string, string>): void; apagar(id: string): void };
}

const MAX_LIDO = 20_000;
/** Página que não roda volta para a IA arrumar. Depois disso, entra assim mesmo, e a pessoa fica sabendo. */
const MAX_DEVOLVIDAS = 2;
const COM = ['ver', 'abrir', 'dados', 'renomear', 'tirar'] as const;

export function ferramentasDeMiniapps(p: PartesDosMiniapps): Ferramenta[] {
  const { deposito } = p;
  let devolvida = { pedido: '', vezes: 0 };
  const lista = (): readonly Miniapp[] => deposito.ler().miniapps;
  const qual = (dito: unknown): Miniapp => {
    const m = procurarMiniapp(lista(), String(dito ?? ''));
    if (m) return m;
    throw new ErroFerramenta(lista().length ? `Não achei esse miniapp. Você tem: ${lista().map((x) => x.nome).join(', ')}.` : 'Você ainda não tem nenhum miniapp. Diga, por exemplo: "cria um miniapp de pomodoro".');
  };
  const mudar = (id: string, fn: (m: Miniapp) => Miniapp): void => deposito.mudar((d) => { d.miniapps = d.miniapps.map((m) => (m.id === id ? fn(m) : m)); });
  /** "Placar" já existe: o novo é "Placar 2". */
  const nomeSolto = (nome: string, menos = ''): string => {
    for (let n = 1; ; n++) { const x = n > 1 ? `${nome.slice(0, 36)} ${n}` : nome; if (!lista().some((m) => m.id !== menos && normalizar(m.nome) === normalizar(x))) return x; }
  };
  const naTela = async (m: Miniapp, ctx: Contexto): Promise<string> => {
    if (ctx.deLonge) return 'Ele abre na janela do Menoli, no PC.';
    await p.abrir(m);
    return 'A pessoa está vendo ele na janela.';
  };
  const comoMudar = (m: Miniapp): string => `Para mudar, use editar_arquivo em ${m.arquivo}: a tela atualiza sozinha, e o que ela guardou continua.`;
  return [
    {
      nome: 'criar_miniapp', titulo: 'Criar um miniapp', grupo: 'arquivos', nivel: 'confirmar', autonoma: 'sempre',
      descricao: 'Cria um miniapp para a pessoa usar sempre dentro do Menoli, como pomodoro, placar ou calculadora. Lembra o que ela pôs. Não é para site, nem para projeto de código.',
      parametros: esquema({
        nome: { type: 'string', description: 'Nome curto, como "Pomodoro"', maxLength: 40 },
        icone: { type: 'string', description: 'Um emoji', maxLength: 16 },
        html: { type: 'string', description: 'A página inteira em um arquivo só, com CSS e JavaScript dentro, sem nada da internet, que caiba em tela estreita. Só o que foi pedido: cronômetro conta para cima, timer para baixo. Guarde com localStorage. Cores do app: var(--app-cor), --app-fundo, --app-chapa, --app-texto e --app-suave. menoli.avisar(texto) fala em voz alta. await menoli.perguntar(texto) devolve a resposta da IA', maxLength: 200_000 },
        pagina: { type: 'string', description: 'No lugar de html: uma página que já existe', maxLength: 1000 },
      }),
      detalhe: (a) => (a.html ? `${nomeDoMiniapp(a.nome) || 'Miniapp'}\n\nUma página nova na pasta Miniapps, em Documentos. Ela roda presa: sem internet e sem acesso ao PC.` : `Guardar como miniapp: ${String(a.pagina || 'a última página que eu criei')}`),
      executar: async (a, ctx): Promise<Resultado> => {
        if (lista().length >= MAX_MINIAPPS) throw new ErroFerramenta(`Você já tem ${MAX_MINIAPPS} miniapps. Tire um que não usa mais.`);
        const html = String(a.html ?? '').trim(), dito = nomeDoMiniapp(a.nome);
        if (html && !/<[a-z!]/i.test(html)) throw new ErroFerramenta('O html precisa ser a página, com as marcas dela.');
        const deste = `${ctx.conversa} ${ctx.pedido}`;
        let defeitos = html ? p.defeitos?.(html) ?? [] : [];
        if (html && !defeitos.length && ctx.origem === 'ia' && p.provar) {
          ctx.contar?.('Testando a página antes de mostrar');
          defeitos = await p.provar(html, ctx.sinal);
          if (ctx.sinal.aborted) throw new ErroFerramenta('Cancelado.');
        }
        if (defeitos.length && ctx.origem === 'ia') {
          devolvida = { pedido: deste, vezes: devolvida.pedido === deste ? devolvida.vezes + 1 : 1 };
          if (devolvida.vezes <= MAX_DEVOLVIDAS) throw new ErroFerramenta(`Não criei, porque a página não funciona assim:\n${defeitos.map((x) => `- ${x}`).join('\n')}\nCorrija e mande criar_miniapp de novo, com a página inteira.`);
        }
        const aviso = defeitos.length ? ` Mas a página tem um defeito que eu não consegui arrumar: ${defeitos[0]}` : '';
        const feito = html ? await p.escrever(nomeSolto(dito || 'Miniapp'), html) : null;
        const { arquivo, titulo } = feito ? { arquivo: feito.arquivo, titulo: '' } : await p.achar(String(a.pagina ?? '').trim(), ctx.pasta);
        const tem = lista().find((m) => m.arquivo === arquivo);
        if (tem) return { texto: `Essa página já é o miniapp ${tem.nome}.`, paraIa: `Já é o miniapp ${tem.nome}. ${await naTela(tem, ctx)} ${comoMudar(tem)}` };
        const m: Miniapp = { id: novoId(), nome: nomeSolto(dito || titulo || 'Miniapp'), icone: iconeDe(a.icone), arquivo, criadoEm: ctx.agora().toISOString(), usadoEm: ctx.agora().toISOString() };
        deposito.mudar((d) => { d.miniapps = [...d.miniapps, m]; });
        // A que nasceu de um pedido aparece pela resposta, que sabe se tem espaço na tela.
        const onde = feito && ctx.origem === 'ia' && !ctx.deLonge ? '' : `${await naTela(m, ctx)} `;
        return {
          texto: aviso ? `Criei o miniapp ${m.nome}.${aviso}` : `O miniapp ${m.nome} está pronto. Para abrir depois, diga "abre o ${m.nome}".`, paraIa: `Criei o miniapp ${m.nome}.${aviso && `${aviso} Conte isso a ela, e não diga que está pronto.`} ${onde}Depois, "abre o ${m.nome}" traz ele de volta. ${comoMudar(m)}`, resumo: m.nome,
          ...(feito?.rastro ? { rastro: feito.rastro } : {}), ...(feito?.mudou ? { mudou: feito.mudou } : {}),
          desfazer: async () => {
            deposito.mudar((d) => { d.miniapps = d.miniapps.filter((x) => x.id !== m.id); });
            p.guardado.apagar(m.id);
            return `Tirei o miniapp ${m.nome}. ${await feito?.desfazer?.() ?? 'O arquivo continua no lugar.'}`;
          },
        };
      },
    },
    {
      nome: 'miniapp', titulo: 'Miniapps', grupo: 'dia', nivel: 'livre', autonoma: 'sem-externo',
      descricao: 'Os miniapps que a pessoa já tem: lista com o arquivo de cada um, abre, lê o que ela guardou em um deles, muda o nome ou tira da lista.',
      parametros: esquema({
        fazer: { type: 'string', description: 'O que fazer', enum: [...COM] },
        nome: { type: 'string', description: 'Qual deles', maxLength: 60 },
        novo: { type: 'string', description: 'O nome novo, em renomear', maxLength: 40 },
      }, ['fazer']),
      executar: async (a, ctx): Promise<Resultado> => {
        if (a.fazer === 'ver' && !a.nome) {
          if (ctx.origem !== 'ia' && !ctx.deLonge) p.mostrar();
          const l = lista();
          if (!l.length) return { texto: 'Você ainda não tem nenhum miniapp. Diga, por exemplo: "cria um miniapp de pomodoro".' };
          return { texto: `Você tem ${l.length === 1 ? 'um miniapp' : `${l.length} miniapps`}: ${l.map((m) => m.nome).join(', ')}.`, paraIa: l.map((m) => `- ${m.nome}: ${m.arquivo}`).join('\n') };
        }
        const m = qual(a.nome);
        if (a.fazer === 'ver') return { texto: `${m.nome} fica em ${m.arquivo}.`, paraIa: `${m.nome}: ${m.arquivo}. ${comoMudar(m)}` };
        if (a.fazer === 'dados') {
          const d = p.guardado.ler(m.id), nomes = Object.keys(d);
          if (!nomes.length) return { texto: `O ${m.nome} ainda não guardou nada.` };
          const t = JSON.stringify(d, null, 1);
          return { externo: true, texto: `O que está guardado em ${m.nome}:\n${t.slice(0, MAX_LIDO)}${t.length > MAX_LIDO ? '\n(continua)' : ''}`, resumo: `${m.nome}: ${nomes.length === 1 ? '1 item' : `${nomes.length} itens`}` };
        }
        if (a.fazer === 'renomear') {
          const novo = nomeDoMiniapp(a.novo);
          if (!novo) throw new ErroFerramenta('Diga o nome novo.');
          const nome = nomeSolto(novo, m.id);
          mudar(m.id, (x) => ({ ...x, nome }));
          return { texto: `O ${m.nome} agora se chama ${nome}.`, desfazer: () => { mudar(m.id, (x) => ({ ...x, nome: m.nome })); return `Voltou a ser ${m.nome}.`; } };
        }
        if (a.fazer === 'tirar') {
          const dados = p.guardado.ler(m.id), onde = lista().findIndex((x) => x.id === m.id);
          deposito.mudar((d) => { d.miniapps = d.miniapps.filter((x) => x.id !== m.id); });
          p.guardado.apagar(m.id);
          return {
            texto: `Tirei o ${m.nome} da lista, com o que ele guardava. O arquivo continua em ${m.arquivo}.`, resumo: m.nome,
            desfazer: () => { deposito.mudar((d) => { if (!d.miniapps.some((x) => x.id === m.id)) d.miniapps = [...d.miniapps.slice(0, onde), m, ...d.miniapps.slice(onde)]; }); p.guardado.gravar(m.id, dados); return `O ${m.nome} voltou.`; },
          };
        }
        if (!await p.existe(m.arquivo)) throw new ErroFerramenta(`O arquivo do ${m.nome} não está mais em ${m.arquivo}. Se ele mudou de lugar, diga onde está e eu guardo de novo.`);
        const onde = await naTela(m, ctx);
        mudar(m.id, (x) => ({ ...x, usadoEm: ctx.agora().toISOString() }));
        return { texto: ctx.deLonge ? onde : `Aqui está o ${m.nome}.`, paraIa: `${onde} ${comoMudar(m)}`, resumo: m.nome };
      },
    },
  ];
}
