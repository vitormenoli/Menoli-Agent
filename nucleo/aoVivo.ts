import type { Esquema, EsquemaDeFora } from './esquema';
import type { DescricaoFerramenta } from './provedores/tipos';
import type { ConfigVoz, Dados } from './tipos';

/** Conversa por voz com o Gemini Live: o áudio vai para o Google e a resposta volta falada. Opcional e desligada por padrão. */
export const ENDERECO_AO_VIVO = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
export const PROVEDOR_AO_VIVO = 'gemini';
const MODELO = 'models/gemini-live-1';
export const TAXA_ENTRA = 16_000;
export const TAXA_SAI = 24_000;
export const MINUTOS_POR_CONVERSA = 10;
export const ENCERRAR = 'encerrar_conversa';

/** O que o servidor conta para a tela durante a conversa. O som vai à parte, em blocos binários. */
export type DoAoVivo =
  | { tipo: 'pronto'; /** Segundos já usados hoje. */ hoje: number; /** Limite do dia, em segundos. */ limite: number }
  /** É um comando que este PC resolve sozinho: nada foi para o Google. */
  | { tipo: 'local' }
  | { tipo: 'ouviu' | 'falou'; texto: string }
  /** 'agindo': ele começou a fazer algo, então repetir o pedido por outro caminho faria duas vezes. */
  | { tipo: 'interrompeu' | 'turno' | 'agindo' }
  | { tipo: 'fim'; texto?: string; /** Não deu certo: a tela continua com a escuta deste PC. */ falhou: boolean };

export const podeAoVivo = (v: Readonly<ConfigVoz>): boolean => v.aoVivo && v.ouvir === 'embutido' && !v.mutado;

const diaDe = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
export const usadoHoje = (d: Readonly<Dados>, agora: Date): number => (d.aoVivo?.dia === diaDe(agora) ? d.aoVivo.segundos : 0);
export function somarUso(d: Dados, segundos: number, agora: Date): void {
  d.aoVivo = { dia: diaDe(agora), segundos: usadoHoje(d, agora) + segundos };
}

/** O Google não aceita todos os campos do nosso esquema. O que falta aqui é conferido de novo antes de executar. */
function parametros(e: Esquema | EsquemaDeFora): object | undefined {
  // Uma ação de conector não vem para cá, então todo campo é simples.
  const campos = Object.entries((e as Esquema).properties);
  if (!campos.length) return undefined;
  return {
    type: 'OBJECT', ...(e.required?.length ? { required: e.required } : {}),
    properties: Object.fromEntries(campos.map(([n, c]) => [n, { type: c.type.toUpperCase(), description: c.description, ...(c.enum ? { enum: c.enum } : {}) }])),
  };
}

export function montarInicio(o: { sistema: string; ferramentas: DescricaoFerramenta[]; interromper: ConfigVoz['interromper'] }): object {
  const funcoes = [...o.ferramentas, { nome: ENCERRAR, descricao: 'Encerra esta conversa por voz. Use quando a pessoa se despedir ou mandar parar.', parametros: { type: 'object', properties: {}, additionalProperties: false } satisfies Esquema }];
  return { setup: {
    model: MODELO,
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { languageCode: 'pt-BR', voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } } },
    systemInstruction: { parts: [{ text: o.sistema }] },
    // Esperando o resultado, ele não conta que fez algo antes de ter feito.
    tools: [{ functionDeclarations: funcoes.map((f) => { const p = parametros(f.parametros); return { name: f.nome, description: f.descricao, behavior: 'BLOCKING', ...(p ? { parameters: p } : {}) }; }) }],
    realtimeInputConfig: { automaticActivityDetection: { silenceDurationMs: 600 }, activityHandling: o.interromper === 'fala' ? 'START_OF_ACTIVITY_INTERRUPTS' : 'NO_INTERRUPTION' },
    inputAudioTranscription: {}, outputAudioTranscription: {},
  } };
}

export interface DoGoogle {
  setupComplete?: object;
  serverContent?: {
    modelTurn?: { parts?: Array<{ inlineData?: { data?: string } }> };
    inputTranscription?: { text?: string }; outputTranscription?: { text?: string };
    interrupted?: boolean; turnComplete?: boolean;
  };
  toolCall?: { functionCalls?: Array<{ id?: string; name?: string; args?: unknown }> };
  toolCallCancellation?: { ids?: string[] };
  voiceActivity?: { type?: string };
  goAway?: object;
}

/** O texto do Google não vai para a tela nem para o log: só uma explicação nossa. */
export function porqueCaiu(razao: string): string {
  if (/api.?key|unauthenticated|permission|\b40[13]\b/i.test(razao)) return 'O Google não aceitou a sua chave do Gemini.';
  if (/quota|exhausted|billing|\b429\b/i.test(razao)) return 'O limite da sua conta do Gemini acabou por agora.';
  if (/not.?found|not supported|\b404\b/i.test(razao)) return 'A sua conta do Gemini ainda não tem este modelo.';
  return 'A conversa com o Google caiu.';
}
