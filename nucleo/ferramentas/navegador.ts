import { tudoLiberado } from '../autonomo';
import { esquema } from '../esquema';
import { SITES } from '../intencoes';
import { enderecosNoTexto, mesmoEndereco } from '../internet';
import { ErroDaMao, type MexedorDoNavegador } from '../maozinha';
import { daCasaDaPessoa, enderecoEscrito, pesquisaNoSite } from '../navegador';
import { dominio } from '../regras';
import { normalizar } from '../texto';
import type { Config } from '../tipos';
import { Operador, pediuMaozinha, type Mostrador, type Trabalho } from '../usarTela';
import { ENDERECO_ADIVINHADO, ENDERECO_ESTRANHO, soOSite } from './pc';
import { ErroFerramenta, type Ferramenta, type RegraNoMeio } from './registro';
import { semOlhos } from './tela';

export interface FontesDoNavegador {
  /** Por que não dá aqui. Vazio quando dá. */
  semPoder(): string;
  mexedor(sinal?: AbortSignal): MexedorDoNavegador;
  /** `parar`: para o pedido que está usando o navegador. */
  mostrar(parar?: (texto: string) => void): Mostrador;
  /** Há uma pergunta na janela grande: em um monitor só, ela passa para a frente. */
  pergunta(sim: boolean): void;
  /** A pessoa usa esta janela um pouco. Resolve quando ela clica em "Já fiz" na barra. Nulo: voltou a vez dele. */
  vez(texto: string | null): Promise<void>;
  naoPode: Trabalho['naoPode'];
  /** A pessoa aceitou o primeiro cartão: das próximas vezes, vai direto. */
  lembrar(): void;
  dormir(ms: number, sinal: AbortSignal): Promise<void>;
  /** `limpar` apaga os logins e os dados dos sites deste navegador. */
  janela(fazer: 'mostrar' | 'fechar' | 'limpar'): Promise<void>;
}

export const NAVEGADOR_DETALHE = 'Abre uma janela de navegador só minha, separada do seu. Eu clico, escrevo e leio nela, e o seu mouse e teclado continuam livres. Você vê tudo e para quando quiser, no botão Parar.\nOs seus logins do Chrome ou do Edge não vão para lá. Se você entrar em uma conta nessa janela, eu passo a usar essa conta quando você pedir algo nesse site.\nEnquanto trabalho, o texto e fotos da página vão para a IA que você estiver usando. Antes de enviar, apagar, comprar, baixar ou dar permissão, eu pergunto. Senha, cartão e captcha são sempre com você.';

/** A pessoa pediu, com as palavras dela, algo que se faz em um site. */
export const pediuNavegador = (texto: string): boolean => pediuMaozinha(texto) || /\b(?:sites?|paginas?|internet|web|links?|online|lojas?|formularios?|cadastro|reserv\w+|agend\w+|consult\w+|compar\w+|prec[oa]s?|passage(?:m|ns)|hote(?:l|is)|boletos?|segunda via)\b/.test(normalizar(texto)) || enderecosNoTexto(texto).length > 0;

const CASA = (url: string): string => { try { return new URL(url).host.replace(/^www\./, ''); } catch { return ''; } };
/** Só o site, sem nada depois: quase não cabe dado de ninguém em um endereço assim. */
const soACasa = (url: string): boolean => { const u = new URL(url); return u.pathname === '/' && !u.search && !u.hash && !u.port && u.hostname.replace(/^www\./, '').split('.').length <= 3 && u.hostname.length < 40; };

/** "Entra em localhost:3000/painel": o endereço de um projeto dela, com a porta e o caminho que ela disse. */
const falouDaCasa = (url: string, pedido: string): boolean => { const u = new URL(url); return daCasaDaPessoa(u.hostname) && !u.search && normalizar(pedido).split(/[\s,;"'()]+/).some((p) => p.replace(/^https?:\/\//, '').replace(/[/.!?]+$/, '') === normalizar(`${u.host}${u.pathname}`).replace(/\/+$/, '')); };

export function ferramentasDoNavegador(f: FontesDoNavegador): Ferramenta[] {
  const conferir = (c?: Readonly<Config>): void => {
    const nao = f.semPoder() || (c && !c.internet ? 'A minha internet está desligada. Diga "pode usar a internet" e peça de novo.' : '');
    if (nao) throw new ErroFerramenta(nao);
  };
  return [{
    nome: 'usar_navegador', titulo: 'Usar o navegador do Menoli', grupo: 'tela', nivel: 'confirmar', nivelMinimo: 'confirmar', autonoma: 'sem-externo', sigilosa: true, sai: true,
    descricao: 'Entra em sites em uma janela própria, sem o mouse da pessoa: clica, preenche, compara e lê o que só aparece clicando. Em site, prefira a usar_tela. Só tem os logins feitos nela. Para só ler ou pesquisar, use ler_pagina e pesquisar_na_web.',
    parametros: esquema({
      objetivo: { type: 'string', description: 'O resultado esperado, com todos os detalhes que a pessoa deu', maxLength: 1500 },
      endereco: { type: 'string', description: 'Se ela disse ou já apareceu na conversa', maxLength: 2000 },
    }, ['objetivo']),
    liberada: (_a, c, { pedido, externo }) => c.usarNavegador && (!externo || pediuNavegador(pedido)),
    // A primeira vez pergunta sempre, até com "Permitir tudo": a pessoa precisa saber que esta janela existe e o que sai dela.
    botao: (_a, c) => (c.usarNavegador ? undefined : 'Permitir usar'),
    exigeSempre: (_a, c, { ia, externo, pedido }) => {
      conferir(c);
      return !c.usarNavegador ? 'É a primeira vez que eu uso o meu navegador.' : ia && externo && !pediuNavegador(pedido) ? 'Você não pediu para eu entrar em um site: a ideia foi minha.' : null;
    },
    detalhe: (a, c) => `${String(a.objetivo)}${a.endereco ? `\nComeçando em: ${String(a.endereco)}` : ''}${c.usarNavegador ? '' : `\n\n${NAVEGADOR_DETALHE}`}`,
    executar: async (a, ctx) => {
      const { config } = ctx.deposito.ler();
      conferir(config);
      const objetivo = String(a.objetivo);
      if (!config.usarNavegador && !ctx.total) f.lembrar();
      const tudo = tudoLiberado(config);
      const mexedor = f.mexedor(ctx.sinal), mostrar = f.mostrar(ctx.interromper);
      const perguntar: Trabalho['perguntar'] = async (p) => {
        const feito = p.ajuda ? f.vez(p.detalhe) : undefined;
        if (!p.ajuda) f.pergunta(true);
        try { return await ctx.perguntar!({ ...p, ...(feito ? { feito } : {}) }); } finally { if (p.ajuda) void f.vez(null); else f.pergunta(false); }
      };
      /** O que já apareceu como link neste trabalho: abrir é o mesmo que clicar. */
      const vistos = new Set<string>();
      const negados = new Set<string>();
      /** Os sites que a pessoa deixou abrir agora, por uma regra de perguntar. */
      const deixados = new Set<string>();
      const doSite = (e: string): RegraNoMeio | null => { const s = dominio(e); return s && !deixados.has(s) ? ctx.regra?.({ sites: [s] }) ?? null : null; };
      let casa = '', leu = ctx.externo === true;
      const olheiro: MexedorDoNavegador = {
        ...mexedor,
        olhar: async (m, comAlvos) => {
          const v = await mexedor.olhar(m, comAlvos);
          const p = v.pagina;
          if (p?.endereco) { casa = CASA(p.endereco); leu ||= p.texto !== ''; }
          for (const e of [p?.endereco, ...v.alvos.map((x) => x.endereco)]) { const igual = e && mesmoEndereco(e); if (igual) vistos.add(igual); }
          return v;
        },
      };
      const abrir = async (oQue: string, outraAba = false): Promise<{ texto: string; erro: boolean }> => {
        const nome = normalizar(oQue).trim();
        const url = Object.hasOwn(SITES, nome) ? SITES[nome]! : enderecoEscrito(oQue);
        const daPesquisa = url ? null : doSite(pesquisaNoSite(oQue));
        if (daPesquisa) return { texto: daPesquisa.texto, erro: true };
        if (!url) { await mexedor.ir(pesquisaNoSite(oQue), outraAba); return { texto: 'Pesquisado.', erro: false }; }
        const regra = doSite(url);
        if (regra?.fazer === 'nao') return { texto: regra.texto, erro: true };
        if (regra) {
          if (negados.has(url) || !await perguntar({ titulo: 'Abrir este endereço', detalhe: url, motivo: regra.texto, botao: 'Abrir' })) { negados.add(url); return { texto: 'A pessoa não deixou abrir esse endereço. Não tente ele de novo.', erro: true }; }
          deixados.add(dominio(url));
        }
        const alvo = mesmoEndereco(url);
        const dito = Object.values(SITES).includes(url) || (alvo !== null && (vistos.has(alvo) || enderecosNoTexto(ctx.pedido).some((e) => mesmoEndereco(e) === alvo))) || soOSite(url, ctx.pedido) || falouDaCasa(url, ctx.pedido) || (casa !== '' && CASA(url) === casa);
        const direto = dito || ctx.total === true || (tudo && !daCasaDaPessoa(new URL(url).hostname) && (!leu || soACasa(url)));
        if (!direto && (negados.has(url) || !await perguntar({ titulo: 'Abrir este endereço', detalhe: url, motivo: leu ? ENDERECO_ESTRANHO : ENDERECO_ADIVINHADO, botao: 'Abrir' }))) { negados.add(url); return { texto: 'A pessoa não deixou abrir esse endereço. Não tente ele de novo.', erro: true }; }
        try { await mexedor.ir(url, outraAba); } catch (e) {
          if (e instanceof ErroDaMao && e.motivo === 'barrado') return { texto: 'Esse endereço não abre aqui.', erro: true };
          throw e;
        }
        return { texto: `Aberto: ${CASA(url)}.`, erro: false };
      };
      try {
        if (a.endereco) {
          await mostrar.comecar({ x: 0, y: 0, l: 0, a: 0 });
          ctx.contar?.(`Abrindo ${CASA(enderecoEscrito(String(a.endereco)) ?? '') || 'uma pesquisa'}`);
          // Se a pessoa assumiu logo no começo, vale a página em que ela deixou.
          const r = await abrir(String(a.endereco)).catch((e: unknown) => { if (e instanceof ErroDaMao && e.motivo === 'mudou' && !ctx.sinal.aborted) return { texto: '', erro: false }; throw e; });
          if (r.erro) throw new ErroFerramenta(r.texto.replace('A pessoa não deixou abrir esse endereço. Não tente ele de novo.', 'Tudo bem, não abri.'));
        }
        const fim = await new Operador({
          objetivo, pedido: ctx.pedido, nome: config.nome, tudo, total: ctx.total === true, mexedor: semOlhos(config) ? { ...olheiro, olhar: (m) => olheiro.olhar(m, false) } : olheiro, navegador: olheiro, mostrar, sinal: ctx.sinal, naoPode: (j) => f.naoPode(j) ?? (j[0]?.programa.includes('.') ? doSite(j[0].programa)?.texto ?? null : null), ...(ctx.regra ? { regra: ctx.regra } : {}),
          ...(ctx.pensar ? { pensar: ctx.pensar } : {}), perguntar, abrir, contar: (t) => ctx.contar?.(t), dormir: (ms) => f.dormir(ms, ctx.sinal), agora: () => ctx.agora().getTime(),
        }).trabalhar();
        return { texto: fim.conseguiu ? fim.texto : `Não terminei. ${fim.texto}`, externo: true, uso: fim.uso, resumo: `${objetivo.slice(0, 90)} (${fim.acoes} ${fim.acoes === 1 ? 'ação' : 'ações'})` };
      } catch (e) {
        mostrar.fim();
        if (e instanceof ErroDaMao) throw new ErroFerramenta(e.motivo === 'fechou' ? 'O meu navegador foi fechado, então parei.' : 'O meu navegador não respondeu. Tente de novo.');
        throw e;
      }
    },
  }, {
    nome: 'mostrar_navegador', titulo: 'Abrir ou fechar o navegador do Menoli', grupo: 'tela', nivel: 'livre', quieta: true,
    descricao: 'Abre, fecha ou limpa o navegador próprio do assistente, para a pessoa usar ou entrar nas contas dela.',
    parametros: esquema({ fazer: { type: 'string', description: 'limpar apaga os logins e dados dos sites de lá', enum: ['abrir', 'fechar', 'limpar'] } }, ['fazer']),
    perguntar: (a) => (a.fazer === 'limpar' ? { titulo: 'Limpar o meu navegador', detalhe: 'Saio de todas as contas abertas no meu navegador e apago os dados dos sites de lá. O Chrome e o Edge não mudam.', botao: 'Limpar' } : null),
    executar: async (a) => {
      conferir();
      await f.janela(a.fazer === 'abrir' ? 'mostrar' : a.fazer as 'fechar' | 'limpar');
      return { texto: a.fazer === 'abrir' ? 'Meu navegador está aberto. Se quiser que eu use uma conta sua em algum site, entre nela por lá.' : a.fazer === 'fechar' ? 'Navegador fechado.' : 'Pronto, limpei. Ninguém está conectado em nada no meu navegador.' };
    },
  }];
}
