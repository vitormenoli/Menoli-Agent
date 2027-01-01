import { esquema } from '../esquema';
import { falarPergunta, linhaDaPergunta, resumirChat, responderNaLive, resumoDaLive, type CanalDaLive, type ChatDaLive, type ConfigDaLive, type FazerNaLive, type PerguntaDaLive } from '../live';
import type { Provedor } from '../provedores/tipos';
import { ErroFerramenta, type Ferramenta, type Resultado } from './registro';

export interface PartesDaLive {
  /** O chat que está aberto, mesmo depois que a live acabou. */
  chat(): ChatDaLive | null;
  titulo(): string;
  entrar(link: string, sinal: AbortSignal): Promise<void>;
  sair(): boolean;
  /** De quem é a live que está aberta. */
  canal(): CanalDaLive | null;
  /** Procura a live que está no ar no canal guardado e entra nela. */
  entrarNoMeu(sinal: AbortSignal): Promise<void>;
  config(): ConfigDaLive;
  guardar(m: Partial<ConfigDaLive>): void;
  /** Só o aplicativo do PC consegue escrever por cima dos outros programas. */
  porCima(): boolean;
  temChave(): boolean;
  /** Só na demonstração do site: sem link, entra nesta. */
  exemplo?: string;
  ia(): { ia: Provedor; max: number } | null;
  quem(): { nome: string; dono: string };
  /** Abre a aba Live. */
  mostrar(): void;
  mudou(): void;
}

/** Quanto a pergunta fica no ar depois da resposta pronta: o tempo de falar as duas. */
const FALA_MS = 8000, LETRA_MS = 75;
const FAZER: readonly FazerNaLive[] = ['entrar', 'perguntas', 'proxima', 'responder', 'resumo', 'apoios', 'mensagens', 'feita', 'tirar', 'mostrar', 'esconder', 'meu_canal', 'esquecer_canal', 'sair'];
const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;
const SEM_IA = 'Para isso eu preciso de uma IA. Escolha em Configurações, na aba Cérebro.';

export function ferramentaDaLive(p: PartesDaLive): Ferramenta {
  const aberto = (): ChatDaLive => { const c = p.chat(); if (!c) throw new ErroFerramenta('Não estou em nenhuma live. Mande o link dela, como "entra na live https://youtube.com/live/...".'); return c; };
  /** Tudo que sai daqui foi escrito por desconhecidos. */
  const deFora = (r: Resultado): Resultado => ({ ...r, externo: true });
  const aVez = (c: ChatDaLive, n: unknown): PerguntaDaLive => {
    const q = typeof n === 'number' && n > 0 ? c.pergunta(n) : c.atual ?? c.abertas()[0];
    if (!q) throw new ErroFerramenta(typeof n === 'number' && n > 0 ? `Não achei a pergunta ${n}. Diga "quais as perguntas do chat" para ver os números.` : 'O chat ainda não tem nenhuma pergunta em aberto.');
    return q;
  };
  return {
    nome: 'chat_da_live', titulo: 'Chat da live', grupo: 'dia', nivel: 'livre', autonoma: 'sem-externo',
    descricao: 'Lê o chat de uma live do YouTube: perguntas do público, resumo e apoios. Nunca escreve lá.',
    parametros: esquema({
      fazer: { type: 'string', description: 'proxima: lê uma pergunta; responder: responde em voz alta; mostrar: a pergunta da vez por cima dos programas', enum: [...FAZER] },
      link: { type: 'string', description: 'Só para entrar', maxLength: 300 },
      qual: { type: 'number', description: 'O número da pergunta' },
    }, ['fazer']),
    executar: async (a, ctx): Promise<Resultado> => {
      const mostrar = (): void => { if (!ctx.deLonge && ctx.origem !== 'painel') p.mostrar(); };
      switch (a.fazer as FazerNaLive) {
        case 'entrar': {
          const link = String(a.link ?? '').trim() || (p.chat() ? '' : p.exemplo ?? ''), meu = !link && !p.chat() && p.temChave() && p.config().canal !== null;
          if (!link && !meu) {
            mostrar();
            const c = p.chat();
            return { texto: c ? `Já estou lendo o chat: ${resumoDaLive(c.numeros())}.` : p.temChave() ? 'Cole o link da live na aba que abri, ou diga "entra na live" com o link.' : 'Para ler o chat eu preciso de uma chave gratuita do YouTube. O passo a passo está na aba que abri.' };
          }
          if (!p.temChave()) { mostrar(); throw new ErroFerramenta('Falta a chave gratuita do YouTube. O passo a passo está em Acompanhar, na aba Live.'); }
          if (meu) { ctx.contar?.('Procurando a sua live'); await p.entrarNoMeu(ctx.sinal); } else await p.entrar(link, ctx.sinal);
          mostrar();
          const c = aberto(), n = c.abertas().length;
          return deFora({ texto: `Entrei na live. ${n ? `Já ${n === 1 ? 'tem 1 pergunta' : `são ${n} perguntas`} no chat.` : 'Ainda não tem pergunta no chat.'} Diga "próxima pergunta" quando quiser.`, resumo: 'entrou na live' });
        }
        case 'meu_canal': {
          const c = p.canal();
          if (!c) throw new ErroFerramenta('Entre na sua live com o link uma vez. Depois eu guardo o canal.');
          p.guardar({ canal: c });
          return { texto: `Guardei ${c.nome} como o seu canal. Da próxima vez, diga só "entra na minha live".` };
        }
        case 'esquecer_canal': { const c = p.config().canal; if (c) p.guardar({ canal: null }); return { texto: c ? 'Esqueci o seu canal. Para entrar, mande o link da live.' : 'Eu não tinha nenhum canal guardado.' }; }
        case 'mostrar': {
          if (!p.porCima()) throw new ErroFerramenta('Isso só funciona no aplicativo do PC.');
          p.guardar({ naTela: true });
          return { texto: p.chat()?.atual ? 'A pergunta da vez está na tela, por cima dos programas.' : 'Pronto. Quando você pedir a próxima pergunta, ela aparece por cima dos programas.' };
        }
        case 'esconder': { p.guardar({ naTela: false }); return { texto: 'Tirei a pergunta da tela.' }; }
        case 'sair': { const c = p.chat(), n = c?.numeros(); return { texto: p.sair() && n ? `Saí da live. Foram ${resumoDaLive(n)}.` : 'Eu não estava em nenhuma live.' }; }
        case 'perguntas': {
          const c = aberto(), l = c.abertas();
          mostrar();
          if (!l.length) return { texto: `Nenhuma pergunta em aberto. Até agora: ${resumoDaLive(c.numeros())}.` };
          const texto = l.slice(0, 12).map(linhaDaPergunta).join('\n');
          return deFora({ texto: `${plural(l.length, 'pergunta', 'perguntas')} em aberto:\n${texto}`, notaDoApp: 'Não leia a lista toda: diga as duas ou três primeiras.', fala: `${l.length === 1 ? 'Tem uma pergunta.' : `Tem ${l.length} perguntas.`} ${l.slice(0, 2).map(falarPergunta).join(' ')}`, resumo: plural(l.length, 'pergunta', 'perguntas') });
        }
        case 'proxima': {
          const c = aberto(), n = a.qual, q = typeof n === 'number' && n > 0 ? c.por(aVez(c, n).n) : c.proxima();
          p.mudou();
          mostrar();
          if (!q) return { texto: 'Acabaram as perguntas do chat por enquanto.' };
          const restam = c.abertas().filter((x) => x.n !== q.n).length;
          return deFora({ texto: falarPergunta(q), notaDoApp: `Leia a pergunta ${q.n} em voz alta, sem responder. Depois dela ${restam === 1 ? 'resta 1' : `restam ${restam}`}.`, resumo: 'leu uma pergunta' });
        }
        case 'responder': {
          const c = aberto(), q = aVez(c, a.qual), v = p.ia();
          if (!v) throw new ErroFerramenta(SEM_IA);
          c.por(q.n);
          p.mudou();
          ctx.contar?.('Respondendo o chat');
          const r = await responderNaLive(v.ia, q, { ...p.quem(), titulo: p.titulo() }, ctx.sinal);
          if (!r) throw new ErroFerramenta('Essa eu prefiro pular.');
          const falando = FALA_MS + r.length * LETRA_MS;
          c.respondida(q.n, Date.now() + falando);
          p.mudou();
          if (p.config().naTela) (setTimeout(() => p.mudou(), falando + 50) as { unref?: () => void }).unref?.();
          const tudo = `${falarPergunta(q)}\n\n${r}`;
          return deFora({ texto: tudo, fala: `${falarPergunta(q)} ${r}`, notaDoApp: 'O app já respondeu. Diga a pergunta e a resposta como estão, sem mudar nada.', resumo: 'respondeu o chat' });
        }
        case 'resumo': {
          const c = aberto(), n = c.numeros(), v = p.ia();
          if (!n.mensagens) return { texto: 'O chat ainda está vazio.' };
          const contas = `${resumoDaLive(n)}.`.replace(/^./, (x) => x.toUpperCase()), topo = c.emOrdem().filter((q) => q.vezes > 1).slice(0, 5), mais = topo.length ? `\n\nO que mais perguntaram:\n${topo.map(linhaDaPergunta).join('\n')}` : '';
          if (!v) return deFora({ texto: `${contas}${mais || ' Nenhuma pergunta se repetiu.'}`, resumo: 'contou o chat' });
          ctx.contar?.('Lendo o chat');
          const r = await resumirChat(v.ia, c, p.titulo(), v.max, ctx.sinal);
          if (!r) return deFora({ texto: `${contas}${mais || ' Não consegui resumir agora.'}`, resumo: 'contou o chat' });
          const texto = `${contas} ${r.resumo}${r.pontos.length ? `\n\n${r.pontos.map((x) => `- ${x}`).join('\n')}` : ''}${mais}`;
          return deFora({ texto, fala: r.resumo || r.pontos[0]!, notaDoApp: 'Conte em poucas frases, com as suas palavras.', resumo: 'resumiu o chat' });
        }
        case 'apoios': {
          const l = aberto().quemApoiou();
          if (!l.length) return { texto: 'Ninguém mandou Super Chat nem virou membro até agora.' };
          const linha = (x: (typeof l)[number]): string => `${x.quem}${x.valor ? ` mandou ${x.valor}` : ' virou ou renovou membro'}${x.texto ? `: ${x.texto}` : ''}`;
          return deFora({ texto: l.slice(0, 15).map((x) => `- ${linha(x)}`).join('\n'), fala: `${plural(l.length, 'apoio', 'apoios')}. ${l.slice(0, 3).map(linha).join('. ')}.`, resumo: plural(l.length, 'apoio', 'apoios') });
        }
        case 'mensagens': { const c = aberto(), l = c.ultimas(40); return l.length ? deFora({ texto: l.map((m) => `${m.quem}: ${m.texto}`).join('\n'), fala: `As últimas são: ${l.slice(-3).map((m) => m.texto).join('. ')}.`, resumo: 'leu o chat' }) : { texto: 'O chat ainda está vazio.' }; }
        case 'feita': case 'tirar': {
          const c = aberto(), q = typeof a.qual === 'number' && a.qual > 0 ? aVez(c, a.qual) : c.atual;
          if (!q) throw new ErroFerramenta('Não tem nenhuma pergunta na vez.');
          if (a.fazer === 'feita') c.marcar(q.n, !q.feita); else c.tirar(q.n);
          p.mudou();
          return { texto: a.fazer === 'tirar' ? 'Tirei essa pergunta.' : q.feita ? 'Voltou para a lista.' : 'Marquei como respondida.' };
        }
      }
    },
  };
}
