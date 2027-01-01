import { esquema } from '../esquema';
import { SITES } from '../intencoes';
import type { Mexedor } from '../maozinha';
import { normalizar } from '../texto';
import type { Config } from '../tipos';
import { tudoLiberado } from '../autonomo';
import { interpretarDireto, Operador, pediuMaozinha, type Mostrador, type Trabalho } from '../usarTela';
import { enderecoSeguro } from './pc';
import { ErroFerramenta, type Contexto, type Ferramenta } from './registro';
import { IA_QUE_VE, semOlhos } from './tela';

export interface FontesDaMaozinha {
  /** Por que não dá aqui. Vazio quando dá. */
  semPoder(): string;
  mexedor(): Mexedor;
  /** `parar`: para o pedido que está usando a mãozinha, mesmo que a pessoa já esteja em outra conversa. */
  mostrar(parar?: (texto: string) => void): Mostrador;
  naoPode: Trabalho['naoPode'];
  /** A pessoa aceitou o primeiro cartão: das próximas vezes, vai direto. */
  lembrar(): void;
  dormir(ms: number, sinal: AbortSignal): Promise<void>;
  /** A tela é a de um celular. */
  celular?: boolean;
}

export const MAOZINHA_DETALHE = 'Uma mãozinha minha aparece na tela, e eu clico, escrevo, arrasto e rolo com o seu mouse e teclado. Você vê tudo e para quando quiser: aperte Esc ou clique em Parar.\nEnquanto trabalho, fotos da tela vão para a IA que você estiver usando, e não ficam guardadas neste PC. Antes de enviar, apagar, instalar, comprar ou dar permissão, eu pergunto. Senha, cartão e captcha são sempre com você.';
export const MAOZINHA_NO_CELULAR = 'Uma mãozinha minha aparece na tela, e eu toco, escrevo e rolo nos seus aplicativos. Você vê tudo e para quando quiser: toque em Parar ou aperte um botão de volume.\nEnquanto trabalho, fotos da tela vão para a IA que você estiver usando, e não ficam guardadas neste celular. Antes de enviar, apagar, instalar, comprar ou dar permissão, eu pergunto. Senha, cartão e captcha são sempre com você.';

const POR_ENDERECO = new Map(Object.entries(SITES).map(([nome, url]) => [new URL(url).hostname.replace(/^www\./, ''), nome]));

/** "youtube", "youtube.com", uma pesquisa pronta, outro endereço ou um programa: cada um pela sua ferramenta, com as regras dela. */
async function abrir(oQue: string, chamar: NonNullable<Contexto['chamar']>): Promise<{ texto: string; erro: boolean }> {
  const nome = normalizar(oQue).trim();
  if (Object.hasOwn(SITES, nome)) return chamar('abrir_site', { site: nome });
  const u = /\s/.test(oQue.trim()) || !/^[a-z]+:\/\/|\.[a-z]{2,}(?:[/:?#]|$)/i.test(oQue) || /\.(?:exe|lnk|bat|cmd|ps1|msi)$/i.test(oQue) ? null : enderecoSeguro(oQue.trim());
  if (!u) return chamar('abrir_programa', { nome: oQue.slice(0, 100) });
  const casa = u.hostname.replace(/^www\./, '');
  const so = (campo: string) => ([...u.searchParams.keys()].every((k) => k === campo) ? u.searchParams.get(campo)?.slice(0, 300) : null);
  const termo = casa === 'youtube.com' && u.pathname === '/results' ? so('search_query') : casa === 'google.com' && u.pathname === '/search' ? so('q') : null;
  if (termo) return chamar('pesquisar', { termo, onde: casa === 'youtube.com' ? 'youtube' : 'google' });
  const site = u.pathname === '/' && !u.search && !u.hash ? POR_ENDERECO.get(casa) : undefined;
  return site ? chamar('abrir_site', { site }) : chamar('abrir_endereco', { url: u.href });
}

export function ferramentasDaMaozinha(f: FontesDaMaozinha): Ferramenta[] {
  const conferir = (c: Readonly<Config>, objetivo: string): void => {
    const nao = f.semPoder();
    if (nao) throw new ErroFerramenta(nao);
    if (semOlhos(c) && !interpretarDireto(objetivo)) throw new ErroFerramenta(`Para mexer na tela eu preciso de uma IA que entenda imagens, como ${IA_QUE_VE}. Escolha em Configurações, na aba Cérebro.`);
  };
  return [{
    nome: 'usar_tela', titulo: 'Usar a tela com a mãozinha', grupo: 'tela', nivel: 'confirmar', nivelMinimo: 'confirmar', autonoma: 'sem-externo', sigilosa: true,
    descricao: f.celular ? 'Toca, escreve e rola na tela do celular pela pessoa, com ela vendo, em qualquer aplicativo: manda mensagem para alguém pelo nome, preenche, procura, muda uma opção. Use quando o pedido precisa de algo que nenhuma outra ferramenta faz. Mande o pedido inteiro de uma vez no objetivo, com tudo que a pessoa disse. Para só abrir um aplicativo ou site, use as outras.'
      : 'Mexe no mouse e no teclado pela pessoa, com ela vendo: clica, preenche, navega em sites, usa qualquer programa e joga. Use quando o pedido precisa de algo na tela que nenhuma outra ferramenta faz. Mande o pedido inteiro de uma vez no objetivo, com tudo que a pessoa disse. Para só abrir programa, site ou pesquisa, ou arrumar janelas, use as outras.',
    parametros: esquema({ objetivo: { type: 'string', description: 'O que deve estar feito no fim, com todos os detalhes que a pessoa deu', maxLength: 1500 } }, ['objetivo']),
    liberada: (_a, c, { pedido }) => c.usarTela && pediuMaozinha(pedido),
    // A primeira vez pergunta sempre, até com "Permitir tudo": é o mouse e o teclado da pessoa.
    botao: (_a, c) => (c.usarTela ? undefined : 'Permitir usar'),
    exigeSempre: (a, c, { ia, externo, pedido }) => {
      conferir(c, String(a.objetivo));
      return !c.usarTela ? `É a primeira vez que eu ${f.celular ? 'mexo na sua tela' : 'uso o seu mouse e teclado'}.` : ia && externo && !pediuMaozinha(pedido) ? 'Você não pediu para eu mexer na tela: a ideia foi minha.' : null;
    },
    detalhe: (a, c) => `${String(a.objetivo)}${c.usarTela ? '' : `\n\n${f.celular ? MAOZINHA_NO_CELULAR : MAOZINHA_DETALHE}`}`,
    executar: async (a, ctx) => {
      const { config } = ctx.deposito.ler();
      const objetivo = String(a.objetivo);
      conferir(config, objetivo);
      // O "Acesso total" não vale como o primeiro clique: ao desligar, a primeira vez volta a perguntar.
      if (!config.usarTela && !ctx.total) f.lembrar();
      const fim = await new Operador({
        objetivo, pedido: ctx.pedido, nome: config.nome, tudo: tudoLiberado(config), total: ctx.total === true, mexedor: f.mexedor(), mostrar: f.mostrar(ctx.interromper), ...(f.celular ? { celular: true as const } : {}), sinal: ctx.sinal, naoPode: (janelas) => f.naoPode(janelas),
        ...(ctx.pensar && !semOlhos(config) ? { pensar: ctx.pensar } : {}),
        perguntar: (p) => ctx.perguntar!(p), ...(ctx.regra ? { regra: ctx.regra } : {}), abrir: (o) => abrir(o, ctx.chamar!), contar: (t) => ctx.contar?.(t),
        dormir: (ms) => f.dormir(ms, ctx.sinal), agora: () => ctx.agora().getTime(),
      }).trabalhar();
      return { texto: fim.conseguiu ? fim.texto : `Não terminei. ${fim.texto}`, externo: true, uso: fim.uso, resumo: `${objetivo.slice(0, 90)} (${fim.acoes} ${fim.acoes === 1 ? 'ação' : 'ações'})` };
    },
  }];
}
