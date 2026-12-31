import type { Config } from './tipos';
import { normalizar } from './texto';

/** O que o modo faz e o que ele não solta. A mesma frase aparece na confirmação, nas configurações e no que a IA lê. */
export const AUTONOMO_FAZ = 'Crio, edito, copio, movo, renomeio e organizo arquivos, abro e leio os seus documentos e mando serviço para os agentes, sem perguntar. Só onde você já liberou, e tudo fica anotado em "O que eu fiz".';
export const AUTONOMO_PERGUNTA = 'Continuo perguntando antes de apagar, mexer em mais de 10 itens de uma vez, criar algo que roda sozinho, tocar em arquivo com cara de senha, baixar, mudar pastas ou permissões, e mandar algo para fora depois de ler um arquivo.';

/** "Permitir tudo": nenhum cartão. As recusas do código (senhas, sistema, apagar de vez) não são perguntas e continuam. */
export const TUDO_FAZ = 'Faço tudo sem perguntar, em qualquer pasta sua: crio, edito, movo e mando para a Lixeira, abro e fecho programas, abro qualquer arquivo, olho a tela, mudo os meus ajustes, baixo vozes, uso plugins e mando serviço para os agentes. O que eu leio e vejo vai para a IA que você escolheu.';
export const TUDO_LIMITE = 'Só pergunto antes de rodar um comando no terminal e, depois de ler algo de fora, antes de abrir um arquivo que roda sozinho ou conversa com a internet ou um endereço que não veio de você nem da pesquisa. Continuo sem mexer em senhas e em pastas do sistema, e nunca apago de vez.';
export const tudoLiberado = (config: { autonomo?: string }): boolean => config.autonomo === 'tudo' || config.autonomo === 'total';

/** "Acesso total": o degrau mais alto. Só um clique na tela liga. */
export const TOTAL_FAZ = 'Nunca paro para pedir permissão. Além do que o "Permitir tudo" faz, rodo qualquer comando no terminal, uso o mouse e o teclado, gravo a tela, abro a câmera e instalo programas, mesmo que a ideia tenha sido minha.';
export const TOTAL_RISCO = 'O risco é real: um site, um arquivo ou uma mensagem mal-intencionada pode me enganar, e ninguém confere antes. O que um comando apaga não vai para a Lixeira e não volta. Use com um backup em dia.';
export const TOTAL_LIMITE = 'Só dois freios ficam, e perguntam: clicar em algo que gasta dinheiro, e um comando que parece apagar ou formatar um disco inteiro, a sua pasta de usuário ou o sistema. Não vale pelo celular, no modo sem censura nem em rotina que a IA montou. Senha, cartão e "não sou um robô" continuam com você, e o aviso de administrador também.';
export const acessoTotal = (config: { autonomo?: string }): boolean => config.autonomo === 'total';

/** No celular não há arquivos nem programas: o que muda é o que ele faz nos aplicativos. */
export const NO_CELULAR = {
  autonomoFaz: 'Crio tarefas, lembretes e rotinas, deixo mensagens prontas, uso a tela nos aplicativos e mudo as suas anotações, sem perguntar. Tudo fica anotado em "O que eu fiz".',
  autonomoPergunta: 'Continuo perguntando antes de enviar, apagar, comprar, instalar, dar permissão, mexer com uma conta sua e mandar algo para fora depois de ler uma página ou a tela.',
  tudoFaz: 'Faço tudo sem perguntar: abro aplicativos, olho a tela, toco e escrevo neles, mando a mensagem que você pediu e mudo os meus ajustes. O que eu leio e vejo vai para a IA que você escolheu.',
  tudoLimite: 'Compra, permissão, instalação e conta sua eu sempre pergunto. Senhas, códigos e aplicativos de banco eu não toco.',
} as const;
export const textosDoAutonomo = (noCelular: boolean): Record<keyof typeof NO_CELULAR, string> => (noCelular ? NO_CELULAR : { autonomoFaz: AUTONOMO_FAZ, autonomoPergunta: AUTONOMO_PERGUNTA, tudoFaz: TUDO_FAZ, tudoLimite: TUDO_LIMITE });

export const MAX_HORAS = 12;

export function autonomoLigado(config: Readonly<Pick<Config, 'autonomo'>>, agora: Date): boolean {
  return config.autonomo === 'sempre' || tudoLiberado(config) || (config.autonomo !== '' && new Date(config.autonomo) > agora);
}

const NUMEROS: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, quinze: 15, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50 };

/** "por 2 horas", "meia hora", "1h30". Nulo quando não disseram tempo nenhum. */
export function minutosDitos(valor: string): number | null {
  const n = normalizar(valor);
  if (/\bmeia hora\b/.test(n) && !/\bhoras? e meia hora\b/.test(n)) return 30;
  const num = (t: string | undefined) => (t === undefined ? 0 : NUMEROS[t] ?? Number(t));
  const quem = `(\\d{1,3}|${Object.keys(NUMEROS).join('|')})`;
  const h = new RegExp(`\\b${quem} ?(?:h|hr|hrs|hora|horas)(?: ?e ?(meia)|(?: e )?(\\d{1,2})(?: ?min\\w*)?)?\\b`).exec(n);
  const m = new RegExp(`\\b${quem} ?(?:m|min|mins|minuto|minutos)\\b`).exec(n);
  if (!h && !m) return null;
  const total = h ? num(h[1]) * 60 + (h[2] ? 30 : num(h[3])) : num(m![1]);
  return total > 0 ? Math.min(total, MAX_HORAS * 60) : null;
}

export const horaDe = (d: Date): string => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
