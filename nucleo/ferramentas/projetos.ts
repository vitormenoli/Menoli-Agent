import type { Assistente } from '../assistente';
import type { Deposito } from '../deposito';
import { lerComandoDeConferir } from '../conferir';
import { esquema } from '../esquema';
import type { DoCliente, DoServidor } from '../protocolo';
import { acharProjeto, apagarProjeto, guardarProjeto, lerProjeto, MAX_INSTRUCOES_DO_PROJETO, type GuiaDaPasta, type Projeto } from '../projetos';
import { ErroFerramenta, type Ferramenta } from './registro';

export interface PartesDosProjetos {
  deposito: Deposito;
  /** Confere se a pasta existe e devolve o caminho inteiro. Sem isto, os projetos daqui não têm pasta. */
  pasta?(dita: string): Promise<string>;
  /** A pasta do projeto passa a ser uma das que ele pode ler e mudar. */
  liberar?(pasta: string): Promise<void>;
  /** Recusa o comando que não dá para deixar rodando sozinho. Sem isto, aqui não tem terminal. */
  podeConferir?(comando: string, pasta: string): void;
  /** O comando que costuma conferir um projeto como este. Vazio quando não sei. */
  sugerir?(pasta: string): Promise<string>;
  mostrar(): void;
}

export function ferramentasDosProjetos(d: PartesDosProjetos): Ferramenta[] {
  const lista = () => d.deposito.ler().projetos;
  const achar = (nome: unknown): Projeto => {
    const p = acharProjeto(lista(), String(nome ?? ''));
    if (p) return p;
    throw new ErroFerramenta(lista().length ? `Não achei esse projeto. Os que você tem: ${lista().map((x) => x.nome).join(', ')}.` : 'Você ainda não tem projetos. Diga "cria um projeto chamado tal".');
  };
  const NOME = { type: 'string', description: 'O nome do projeto', maxLength: 60 } as const;
  /** A pasta que o cartão mostrou: se ela trocar antes do clique, nada é liberado. */
  const mostradas = new WeakMap<object, string>();
  /** O que a pessoa vai conferir no cartão é exatamente o que fica guardado. */
  const montar = async (a: Record<string, unknown>) => {
    const velho = acharProjeto(lista(), String(a.nome ?? ''));
    const pasta = a.pasta === undefined ? velho?.pasta ?? '' : String(a.pasta).trim() ? d.pasta ? await d.pasta(String(a.pasta)) : '' : '';
    const lido = lerProjeto({ nome: velho?.nome ?? a.nome, instrucoes: a.instrucoes ?? velho?.instrucoes, pasta, seguirGuia: velho?.seguirGuia === true && velho.pasta === pasta, conferir: velho?.pasta === pasta ? velho.conferir : '' });
    if (!lido.ok) throw new ErroFerramenta(lido.porque);
    return { velho, novo: lido.projeto };
  };

  /** O projeto de que a pessoa fala, ou o que está aberto. */
  const comPasta = (a: Record<string, unknown>, agora: string | undefined): Projeto => {
    const p = a.nome ? achar(a.nome) : lista().find((x) => x.id === agora);
    if (!p) throw new ErroFerramenta('Abra um projeto antes, ou diga o nome dele.');
    if (!p.pasta) throw new ErroFerramenta(`O projeto ${p.nome} não tem uma pasta. Escolha uma nas instruções dele, e depois peça de novo.`);
    return p;
  };
  const conferir = (pode: NonNullable<PartesDosProjetos['podeConferir']>): Ferramenta => ({
    nome: 'conferir_projeto', titulo: 'Conferir o projeto depois de mexer', grupo: 'memoria', nivel: 'confirmar', nivelMinimo: 'confirmar', semExterno: true,
    descricao: 'O comando que o aplicativo roda depois que você muda o projeto, como "npm test". Só quando a pessoa pedir.',
    parametros: esquema({ comando: { type: 'string', description: 'Inteiro, ou "nunca" para parar', maxLength: 300 }, nome: NOME }, ['comando']),
    // Parar só deixa mais rígido.
    liberada: (a) => String(a.comando).trim().toLowerCase() === 'nunca',
    exigeSempre: (a) => (String(a.comando).trim().toLowerCase() === 'nunca' ? null : 'Ele vai rodar sem perguntar de novo, e executa o que estiver na pasta, até o que eu acabei de escrever.'),
    detalhe: (a, _c, q) => { const p = comPasta(a, q?.projeto); return `${a.comando}\n\nDepois de cada pedido que mudar arquivos do projeto ${p.nome}, na pasta ${p.pasta}`; },
    botao: () => 'Pode conferir',
    executar: (a, ctx) => {
      const p = comPasta(a, ctx.projeto);
      const nunca = String(a.comando).trim().toLowerCase() === 'nunca';
      const comando = nunca ? '' : lerComandoDeConferir(a.comando);
      if (!nunca && !comando) throw new ErroFerramenta('Esse comando é comprido demais ou tem letras que não aparecem, então não guardei.');
      if (comando) pode(comando, p.pasta);
      const por = (c: string): void => d.deposito.mudar((x) => { x.projetos = x.projetos.map((y) => (y.id === p.id ? { ...y, conferir: c } : y)); });
      por(comando);
      return {
        texto: comando ? `Certo. Quando eu mudar arquivos do projeto ${p.nome}, rodo \`${comando}\` no fim e arrumo o que quebrar.` : p.conferir ? `Parei de conferir o projeto ${p.nome}.` : `Eu já não conferia o projeto ${p.nome}.`,
        fala: comando ? 'Certo, vou conferir depois de mexer.' : 'Certo, parei de conferir.', resumo: comando || 'Não confere mais',
        desfazer: () => { por(p.conferir); return p.conferir ? `Voltei a conferir com ${p.conferir}.` : 'Não confiro mais.'; },
      };
    },
  });

  return [
    {
      nome: 'ver_projetos', titulo: 'Ver os projetos', grupo: 'memoria', nivel: 'livre', soLeitura: true,
      descricao: 'Lista os projetos da pessoa. Um projeto junta conversas do mesmo assunto, com instruções próprias e, se ela quiser, uma pasta de trabalho.',
      parametros: esquema(),
      frases: ['quais projetos eu tenho', 'quais sao os meus projetos', 'meus projetos', 'mostra os projetos', 'mostra os meus projetos', 'lista os projetos', 'abre os projetos'],
      executar: (_a, ctx) => {
        if (!lista().length) return { texto: 'Você ainda não tem projetos. Diga "cria um projeto chamado tal", e eu junto as conversas e as instruções dele.' };
        if (ctx.origem !== 'ia' && !ctx.deLonge) d.mostrar();
        return { texto: lista().map((p) => `${p.nome}${p.id === ctx.projeto ? ' (é o de agora)' : ''}${p.pasta ? `, na pasta ${p.pasta}` : ''}`).join('\n'), fala: `Você tem ${lista().length === 1 ? 'um projeto' : `${lista().length} projetos`}: ${lista().slice(0, 6).map((p) => p.nome).join(', ')}.` };
      },
    },
    {
      nome: 'abrir_projeto', titulo: 'Abrir um projeto', grupo: 'memoria', nivel: 'livre',
      descricao: 'Entra em um projeto da pessoa e começa uma conversa nova nele. Só quando ela pedir.',
      parametros: esquema({ nome: NOME }, ['nome']),
      frases: ['abre o projeto {nome}', 'abrir o projeto {nome}', 'entra no projeto {nome}', 'vai para o projeto {nome}', 'vai pro projeto {nome}', 'muda para o projeto {nome}', 'muda pro projeto {nome}', 'vamos trabalhar no projeto {nome}'],
      executar: (a, ctx) => {
        const p = achar(a.nome);
        if (!ctx.trocarProjeto) throw new ErroFerramenta('Isso só funciona na conversa principal.');
        if (p.id === ctx.projeto) return { texto: `Já estamos no projeto ${p.nome}.` };
        ctx.trocarProjeto(p.id);
        return { texto: `Pronto, estamos no projeto ${p.nome}. O que vamos fazer?`, resumo: p.nome };
      },
    },
    {
      nome: 'sair_do_projeto', titulo: 'Sair do projeto', grupo: 'memoria', nivel: 'livre',
      descricao: 'Sai do projeto de agora e começa uma conversa comum. Só quando a pessoa pedir.',
      parametros: esquema(),
      frases: ['sai do projeto', 'sair do projeto', 'fecha o projeto', 'sai desse projeto', 'sai deste projeto'],
      executar: (_a, ctx) => {
        if (!ctx.trocarProjeto) throw new ErroFerramenta('Isso só funciona na conversa principal.');
        if (!ctx.projeto) return { texto: 'Não estamos em nenhum projeto.' };
        ctx.trocarProjeto(null);
        return { texto: 'Certo, saí do projeto. A conversa dele ficou guardada.' };
      },
    },
    {
      nome: 'salvar_projeto', titulo: 'Criar ou mudar um projeto', grupo: 'memoria', nivel: 'confirmar', nivelMinimo: 'confirmar', semExterno: true,
      descricao: 'Cria um projeto, ou muda as instruções e a pasta de um que já existe. Só quando a pessoa pedir. As instruções valem em toda conversa do projeto: escreva só o que ela disse que quer sempre. Ao mudar, mande o texto inteiro.',
      parametros: esquema({
        nome: NOME,
        instrucoes: { type: 'string', description: 'Como você deve trabalhar neste projeto, com as palavras dela', maxLength: MAX_INSTRUCOES_DO_PROJETO },
        ...(d.pasta ? { pasta: { type: 'string', description: 'A pasta do projeto no PC, só se ela disser uma', maxLength: 1000 } as const } : {}),
      }, ['nome']),
      frases: ['cria um projeto chamado {nome}', 'criar um projeto chamado {nome}', 'novo projeto chamado {nome}', 'cria o projeto {nome}'],
      detalhe: async (a) => {
        const { velho, novo } = await montar(a);
        mostradas.set(a, novo.pasta);
        return `${velho ? `Mudar o projeto ${velho.nome}` : `Projeto novo: ${novo.nome}`}${novo.pasta ? `\nPasta: ${novo.pasta}\nVou poder ler e mudar os arquivos dela.` : ''}${novo.instrucoes ? `\n\n${novo.instrucoes}` : ''}`;
      },
      botao: () => 'Salvar projeto',
      executar: async (a, ctx) => {
        const { velho, novo } = await montar(a);
        if (mostradas.has(a) && mostradas.get(a) !== novo.pasta) throw new ErroFerramenta('A pasta mudou enquanto eu perguntava, então não mexi em nada.');
        const { projeto } = guardarProjeto(d.deposito, novo, velho?.id, ctx.agora());
        if (projeto.pasta) await d.liberar?.(projeto.pasta);
        if (!velho) ctx.trocarProjeto?.(projeto.id);
        return {
          texto: velho ? `Pronto, mudei o projeto ${projeto.nome}.` : `Pronto, criei o projeto ${projeto.nome}${ctx.trocarProjeto ? ', e já estamos nele' : ''}.`, resumo: projeto.nome,
          desfazer: () => { d.deposito.mudar((x) => { x.projetos = velho ? x.projetos.map((p) => (p.id === velho.id ? velho : p)) : x.projetos.filter((p) => p.id !== projeto.id); }); return velho ? 'O projeto voltou como era.' : 'O projeto saiu da lista.'; },
        };
      },
    },
    ...(d.podeConferir ? [conferir(d.podeConferir)] : []),
    {
      nome: 'apagar_projeto', titulo: 'Apagar um projeto', grupo: 'memoria', nivel: 'confirmar', nivelMinimo: 'confirmar', semExterno: true,
      descricao: 'Tira um projeto da lista. As conversas dele continuam no histórico, e a pasta não é tocada. Só quando a pessoa pedir.',
      parametros: esquema({ nome: NOME }, ['nome']),
      frases: ['apaga o projeto {nome}', 'apagar o projeto {nome}', 'exclui o projeto {nome}'],
      detalhe: (a) => `${achar(a.nome).nome}\nAs conversas dele continuam no histórico, e nenhum arquivo é apagado.`,
      botao: () => 'Apagar projeto',
      executar: (a) => {
        const p = achar(a.nome);
        const voltar = apagarProjeto(d.deposito, p.id)!;
        return { texto: `Apaguei o projeto ${p.nome}. As conversas dele continuam no histórico.`, resumo: p.nome, desfazer: () => { voltar(); return 'O projeto voltou.'; } };
      },
    },
  ];
}

/** Os cliques nos projetos. `responder` vai só para quem clicou. */
export async function mexerNosProjetos(d: Omit<PartesDosProjetos, 'mostrar'> & { assistente: Assistente; guia?(pasta: string): Promise<GuiaDaPasta | null>; responder(m: DoServidor): void; emitir(m: DoServidor): void }, m: Extract<DoCliente, { tipo: 'projeto' }>, agora: Date): Promise<void> {
  const aviso = (texto: string, tom: 'ok' | 'erro' = 'ok') => d.responder({ tipo: 'aviso', titulo: 'Projetos', texto, falar: false, tom });
  const ir = (id: string) => { d.assistente.cancelar(); d.assistente.irParaProjeto(id); d.emitir({ tipo: 'conversa_limpa' }); };
  const id = 'id' in m && typeof m.id === 'string' ? m.id : '';
  try {
    switch (m.fazer) {
      case 'salvar': {
        const lido = lerProjeto(m.projeto);
        if (!lido.ok) return aviso(lido.porque, 'erro');
        const pasta = lido.projeto.pasta && d.pasta ? await d.pasta(lido.projeto.pasta) : '';
        // A pessoa escreveu e clicou em salvar: esse é o sim dela para este comando, nesta pasta.
        if (lido.projeto.conferir && pasta) d.podeConferir?.(lido.projeto.conferir, pasta);
        const { projeto, antes } = guardarProjeto(d.deposito, { ...lido.projeto, pasta, ...(d.podeConferir ? {} : { conferir: '' }) }, id || undefined, agora);
        if (pasta) await d.liberar?.(pasta);
        if (!antes) ir(projeto.id);
        return aviso(antes ? `Mudei o projeto ${projeto.nome}. Vale da próxima conversa em diante.` : `Criei o projeto ${projeto.nome}. A conversa agora é dele.`);
      }
      case 'apagar': apagarProjeto(d.deposito, id); return;
      case 'entrar': return ir(id);
      case 'sair': return ir('');
      case 'levar': return await d.assistente.levarParaProjeto(id);
      case 'olhar': {
        if (typeof m.pasta !== 'string' || !d.pasta) return;
        // Enquanto a pessoa digita, a pasta ainda não existe: isso não é erro.
        const pasta = await d.pasta(m.pasta).catch(() => '');
        return d.responder({ tipo: 'guia_da_pasta', pasta: m.pasta, existe: pasta !== '', guia: pasta && d.guia ? await d.guia(pasta).catch(() => null) : null, sugestao: pasta && d.sugerir ? await d.sugerir(pasta).catch(() => '') : '' });
      }
    }
  } catch (e) {
    if (!(e instanceof ErroFerramenta)) throw e;
    aviso(e.message, 'erro');
  }
}
