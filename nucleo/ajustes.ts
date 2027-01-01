import { CATALOGO } from './provedores/catalogo';
import { limparPontas, normalizar } from './texto';
import type { Tema } from './tipos';
import { acharVozGoogle } from './vozGoogle';
import { interpretarJeito } from './personalidades';
import { PACOTES, pacoteDaVoz, TOM, VOZES, type PacoteId, type VozEmbutida } from './vozes';

/** Entende pedidos de ajuste sem IA. A mesma leitura serve para o que a IA manda. */
export const OPCOES = ['voz', 'modelo_voz', 'tom', 'voz_pronta', 'volume', 'velocidade', 'nome', 'microfone', 'mutar', 'escuta', 'sem_nome', 'paciencia', 'interromper', 'cor', 'tamanho', 'brilho', 'letra', 'cerebro', 'modelo', 'segunda_opiniao', 'iniciar_com_o_sistema', 'citar_criador', 'avisar_versao', 'notificacoes', 'modo_direto', 'pensar', 'ensinar_nome', 'perguntar_antes', 'jeito', 'autonomo', 'ver_tela', 'tela_sempre', 'ver_camera', 'camera_sempre', 'camera_na_tela', 'usar_tela', 'usar_navegador', 'gravar_tela', 'gravar_som', 'gravar_microfone', 'gravar_monitor', 'gravar_qualidade', 'gravar_minutos', 'internet', 'aprender', 'backup_automatico', 'teleprompter', 'historico_do_copiar', 'guardar_conversas', 'sugerir_rotinas', 'memoria_do_dia', 'celular', 'avisos_no_celular', 'arquivos_no_celular', 'tela_pelo_celular', 'avisos_do_escritorio', 'legenda', 'mao', 'limites', 'gasto_ia', 'reuniao_microfone', 'reuniao_som_do_pc', 'jogo_sozinho', 'ditado', 'janela', 'atalho', 'onde_roda'] as const;
export type Opcao = (typeof OPCOES)[number];

const UNIDADES: Record<string, number> = { zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, quinze: 15, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90, cem: 100 };

export function numeroNaFrase(texto: string): number | null {
  const n = normalizar(texto);
  const d = /\d+(?:[.,]\d+)?/.exec(n);
  if (d) return Number(d[0].replace(',', '.'));
  const composto = /\b(vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa) e (um|dois|tres|quatro|cinco|seis|sete|oito|nove)\b/.exec(n);
  if (composto) return UNIDADES[composto[1]!]! + UNIDADES[composto[2]!]!;
  const semPouco = n.replace(/\bum (?:pouco|pouquinho|tiquinho)\b/g, '');
  for (const p of semPouco.match(/[a-z]+/g) ?? []) if (Object.hasOwn(UNIDADES, p)) return UNIDADES[p]!;
  return null;
}

export interface Faixa { min: number; max: number; passo: number; normal: number }
export const VOLUME: Faixa = { min: 0.05, max: 1.5, passo: 0.2, normal: 1 };
export const VELOCIDADE: Faixa = { min: 0.6, max: 1.8, passo: 0.15, normal: 1.05 };
export const TAMANHO: Faixa = { min: 0.6, max: 1.4, passo: 0.2, normal: 1 };
export const BRILHO: Faixa = { min: 0.2, max: 1.6, passo: 0.25, normal: 1 };

export const LETRA_DO_APP: Faixa = { min: 0.8, max: 1.6, passo: 0.1, normal: 1 };

export const TOM_DA_FALA: Faixa = { min: -4, max: 4, passo: 1.5, normal: 0 };

/** "40%", "no máximo", "mais alto" ou "um pouco menor" viram o novo valor. Nulo quando não deu para entender. */
export function novoNumero(texto: string, atual: number, f: Faixa): number | null {
  const n = normalizar(texto);
  const certo = (v: number) => Math.round(Math.min(f.max, Math.max(f.min, v)) * 100) / 100;
  if (/\b(?:maximo|maxima|talo)\b/.test(n)) return f.max;
  if (/\b(?:minimo|minima)\b/.test(n)) return f.min;
  if (/\b(?:normal|padrao)\b/.test(n)) return f.normal;
  const menos = /\b(?:menos|menor|baix[oa]|abaix\w*|baixa|diminu\w*|reduz\w*|devagar|lent[oa]|pequen[oa])\b/.test(n);
  const mais = /\b(?:mais|maior|alt[oa]|aument\w*|sobe|suba|rapid[oa]|grande|acelera)\b/.test(n);
  const numero = numeroNaFrase(n);
  if (numero !== null) {
    const fracao = numero <= 3 && !/%|por cento/.test(n) ? numero : numero / 100;
    // "aumenta 10%" soma; "aumenta para 60%" define.
    if ((mais || menos) && !/\b(?:para|pra|em|no|ate)\b/.test(n)) return certo(atual + (menos ? -fracao : fracao));
    return certo(fracao);
  }
  if (!mais && !menos) return null;
  const forca = /\b(?:um pouco|pouquinho|tiquinho|leve)\b/.test(n) ? 0.5 : /\b(?:muito|bem|bastante)\b/.test(n) ? 2 : 1;
  return certo(atual + (menos ? -1 : 1) * f.passo * forca);
}

const DO_APP = '(?:d[ao] (?:sua |seu |minha )?(?:tela|app|aplicativo|janela|menoli|assistente)|n[ao] (?:sua |seu )?(?:tela|app|aplicativo|janela|menoli)|aqui(?: n[ao] (?:tela|app|menoli))?)';
const O_TAMANHO = '(?:(?:um pouco|bem|muito|mais) )?(?:mais )?(?:maior(?:es)?|menor(?:es)?|grandes?|pequen[ao]s?|normal|normais)';
const DA_MINHA_LETRA = new RegExp(`^(?:(?:aumenta|aumente|diminui|diminua|reduz|reduza) (?:um pouco |bem )?(?:o tamanho d)?(?:a|as|sua|suas) (?:letras?|fonte) ${DO_APP}(?: um pouco| (?:para|pra|em) \\d{2,3} ?%)?|(?:(?:deixa|deixe|coloca|coloque|poe|bota|quero) )?(?:(?:a|as|sua|suas) )?(?:letras?|fonte) ${DO_APP} (?:${O_TAMANHO}|no (?:maximo|minimo|normal)|em \\d{2,3} ?%)|(?:deixa|deixe|coloca|coloque|poe|bota|quero) (?:a|as) (?:letras?|fonte) ${O_TAMANHO} ${DO_APP})$`);

const CORES: ReadonlyArray<readonly [RegExp, Tema]> = [
  [/\bverde\b/, 'verde'], [/\b(?:ambar|amarel[oa]|laranja|dourad[oa])\b/, 'ambar'], [/\b(?:oceano|azul)\b/, 'oceano'], [/\b(?:violeta|rox[oa]|lilas)\b/, 'violeta'], [/\b(?:clar[oa]|branc[oa])\b/, 'claro'],
];
export const acharCor = (texto: string): Tema | null => CORES.find(([r]) => r.test(normalizar(texto)))?.[1] ?? null;

const MODELOS_DE_VOZ: ReadonlyArray<readonly [RegExp, PacoteId]> = [
  [/\b(?:qwen|quen|kuen)\w*.*\bdescricao\b/, 'qwen'], [/\b(?:qwen|quen|kuen)/, 'imita'], [/\b(?:vox|voxcpm)/, 'vox'], [/\bchatter/, 'chatterbox'], [/\bpocket/, 'pocket'],
];

const GRAVE = /\b(?:gross[oa]|grave|graves|encorpad[oa]|engross\w+)\b/;
const FINA = /\b(?:fin[oa]|fininh[oa]|agud[oa]|afin(?:a|e|ar))\b/;
const HOMEM = /\b(?:homem|masculin[oa])\b/;
const MULHER = /\b(?:mulher|feminin[oa])\b/;
/** Só separam os três homens calmos. Sozinhos descrevem um jeito de falar, então não escolhem voz. */
const JEITO = /^(?:profundo|firme|suave)$/;
const OUTRA = /\b(?:outra|proxima|diferente)\b/;
const ehHomem = (id: number): boolean => TOM[id]! < 160;
const ehMulher = (id: number): boolean => TOM[id]! > 180;

/** Novo tom, em semitons, sobre a voz de agora. Nulo quando a frase não fala de tom. */
export function novoTom(texto: string, atual: number): number | null {
  const n = normalizar(texto);
  const certo = (v: number) => Math.round(Math.min(TOM_DA_FALA.max, Math.max(TOM_DA_FALA.min, v)) * 100) / 100;
  if (/\b(?:normal|padrao|original)\b/.test(n)) return 0;
  const doTom = /\btom\b/.test(n);
  const sobe = FINA.test(n) || (doTom && /\b(?:alt[oa]|sob[ea]|suba|aument\w+)\b/.test(n));
  const desce = GRAVE.test(n) || (doTom && /\b(?:baix[oa]|abaix\w+|diminu\w+)\b/.test(n));
  const exato = /^(?:tom )?(?:para |em )?([+-]?)(\d(?:[.,]\d+)?)$/.exec(n);
  if (exato) return certo(Number(`${exato[1]}${exato[2]!.replace(',', '.')}`));
  if (sobe === desce) return null;
  const lado = (sobe ? 1 : -1) * (/\bmenos\b/.test(n) ? -1 : 1);
  if (/\bmaximo\b/.test(n)) return lado * TOM_DA_FALA.max;
  const forca = /\b(?:um pouco|pouquinho|tiquinho|leve)\b/.test(n) ? 0.5 : /\b(?:muito|bem|bastante)\b/.test(n) ? 2 : 1;
  return certo(atual + lado * TOM_DA_FALA.passo * forca);
}

/** "Mais fino" é só tom. Trocar de voz exige falar em outra voz, homem, mulher ou no nome dela. */
export function pedeOutraVoz(texto: string): boolean {
  const n = normalizar(limparPontas(texto));
  if (OUTRA.test(n) || HOMEM.test(n) || MULHER.test(n) || MODELOS_DE_VOZ.some(([r]) => r.test(n))) return true;
  if (/\bvoz (?:numero )?(?:\d+|[a-z]+)\b/.test(n) && numeroNaFrase(n.replace(/\bum[a]? (?=voz|pouco|pouquinho)/g, '')) !== null) return true;
  const palavras = new Set(n.match(/[a-z]+/g) ?? []);
  return VOZES.some((v) => v.pacote !== 'leve' && normalizar(v.nome).split(' ').some((p) => (palavras.has(p) && !JEITO.test(p)) || (/^calm[oa]$/.test(p) && (palavras.has('calmo') || palavras.has('calma')))));
}
const falaDeTom = (n: string): boolean => GRAVE.test(n) || FINA.test(n) || /\btom\b/.test(n);
export const soTom = (texto: string): boolean => falaDeTom(normalizar(texto)) && !pedeOutraVoz(texto);
/** A IA só troca de voz se a pessoa falou de voz. */
export const pediuVoz = (pedido: string): boolean => !soTom(pedido) && (/\bvoz(?:es)?\b/.test(normalizar(pedido)) || pedeOutraVoz(pedido));

/** Até duas vozes já baixadas, do mesmo gênero, que vão além no mesmo sentido. */
export function vozesParecidas(atual: number, grave: boolean, pronta: (id: number) => boolean): VozEmbutida[] {
  const genero = ehHomem(atual) ? ehHomem : ehMulher;
  return VOZES.filter((v) => v.id !== atual && v.pacote !== 'leve' && !v.nome.startsWith('Robô') && genero(v.id) && pronta(v.id) && (grave ? TOM[v.id]! < TOM[atual]! : TOM[v.id]! > TOM[atual]!))
    .sort((a, b) => (TOM[a.id]! - TOM[b.id]!) * (grave ? 1 : -1)).slice(0, 2);
}
/** A mais grave ou a mais aguda que já está no PC. As leves só entram quando não há outra, porque soam pior. */
function acharPeloTom(n: string, atual: number, pronta: (id: number) => boolean): VozEmbutida {
  const grave = GRAVE.test(n);
  // Sem dizer homem ou mulher, continua no gênero da voz de agora.
  const mulher = MULHER.test(n) || (!HOMEM.test(n) && !ehHomem(atual));
  const doGenero = VOZES.filter((v) => (mulher ? ehMulher(v.id) : ehHomem(v.id)) && !v.nome.startsWith('Robô') && !(OUTRA.test(n) && v.id === atual));
  const boas = doGenero.filter((v) => v.pacote !== 'leve' && v.pacote !== 'pocket' && pronta(v.id));
  return (boas.length ? boas : doGenero.filter((v) => v.pacote === 'leve')).sort((a, b) => (TOM[a.id]! - TOM[b.id]!) * (grave ? 1 : -1))[0]!;
}

/** Acha a voz pelo jeito que a pessoa falou. Entre nomes iguais, prefere o modelo em uso, depois um já baixado. */
export function acharVoz(texto: string, atual: number, pronta: (id: number) => boolean): VozEmbutida | null {
  const n = normalizar(limparPontas(texto));
  if (GRAVE.test(n) || FINA.test(n)) return pedeOutraVoz(n) ? acharPeloTom(n, atual, pronta) : null;
  if (OUTRA.test(n) && !HOMEM.test(n) && !MULHER.test(n)) {
    const prontas = VOZES.filter((v) => pronta(v.id));
    return prontas.length > 1 ? prontas[(prontas.findIndex((v) => v.id === atual) + 1) % prontas.length]! : null;
  }
  const modelo = MODELOS_DE_VOZ.find(([r]) => r.test(n))?.[1];
  const semModelo = n.replace(/\b(?:qwen|quen|voxcpm|vox)\w*/g, '');
  const numero = numeroNaFrase(semModelo.replace(/\bum[a]? (?=voz|homem|mulher)/g, ''));
  if (numero !== null && !modelo) return VOZES.find((v) => v.pacote === 'leve' && v.id === numero) ?? null;
  const pedidas = new Set(semModelo.replace(/\bmasculin[oa]\b/g, 'homem').replace(/\bfeminin[oa]\b/g, 'mulher').replace(/\bcalm[oa]\b/g, 'calm').match(/[a-z]+/g) ?? []);
  const falouDeHomem = pedidas.has('homem') || pedidas.has('calm');
  const pontos = (v: VozEmbutida) => v.pacote === 'leve' ? 0 : normalizar(v.nome).replace(/\bcalm[oa]\b/g, 'calm').split(' ').filter((p) => pedidas.has(p) && (falouDeHomem || !JEITO.test(p))).length;
  const candidatas = VOZES.filter((v) => v.pacote !== 'leve' && (!modelo || v.pacote === modelo));
  const melhor = Math.max(0, ...candidatas.map(pontos));
  if (!melhor && !modelo) return null;
  const ordem = (v: VozEmbutida) => (v.pacote === pacoteDaVoz(atual) ? 0 : 100) + (pronta(v.id) ? 0 : 10) + PACOTES.findIndex((p) => p.id === v.pacote);
  return candidatas.filter((v) => pontos(v) === melhor).sort((a, b) => ordem(a) - ordem(b))[0] ?? null;
}

export const nomeDaVoz = (id: number): string => {
  const v = VOZES.find((x) => x.id === id);
  return !v ? 'Voz' : v.pacote === 'leve' ? v.nome : `${v.nome}, do ${PACOTES.find((p) => p.id === v.pacote)!.nome}`;
};

const APELIDOS: Record<string, string[]> = {
  anthropic: ['claude api', 'api do claude'], openai: ['openai', 'gpt', 'api do chatgpt'], gemini: ['gemini'], xai: ['grok', 'xai'], '9router': ['9router', 'nove router'],
  'claude-code': ['claude code', 'claude'], opencode: ['opencode', 'open code'], codex: ['chatgpt', 'chat gpt', 'codex'], lmstudio: ['lm studio', 'lmstudio'], comandos: ['so comandos', 'sem ia', 'nenhuma'],
};
/** Id do cérebro citado na frase. O nome mais comprido ganha, para "claude api" não virar "claude". */
export const acharCerebro = (texto: string): string | null => citarCerebro(texto)?.id ?? null;
/** O mesmo, com o que sobrou da frase. */
export function citarCerebro(texto: string): { id: string; resto: string } | null {
  const n = ` ${normalizar(texto).replace(/[^a-z0-9]+/g, ' ')} `;
  const todos = ['comandos', ...CATALOGO.map((p) => p.id)].flatMap((id) => (APELIDOS[id] ?? [id]).map((a) => ({ id, a })));
  const x = todos.filter((t) => n.includes(` ${t.a} `)).sort((p, q) => q.a.length - p.a.length)[0];
  return x ? { id: x.id, resto: n.replace(` ${x.a} `, ' ').trim() } : null;
}
/** A mesma empresa, pelo aplicativo ou pela chave. */
export const MESMA_CASA: Readonly<Record<string, string>> = { 'claude-code': 'anthropic', anthropic: 'claude-code', codex: 'openai', openai: 'codex' };

type PedidoAjuste = { acao: string; args: Record<string, string> };
const ajuste = (opcao: Opcao, valor: string): PedidoAjuste => ({ acao: 'ajustar', args: { opcao, valor } });
const MUDA = '(?:coloca|coloque|bota|bote|poe|ponha|muda|mude|mudar|troca|troque|trocar|usa|use|usar|quero|deixa|deixe|ajusta|ajuste|ajustar|configura|escolhe|seleciona)';
const SO_DE_TOM = new RegExp(`^(?:(?:${MUDA}|volta|volte|fala|fale|falar|falando|voce|sua|seu|a|o|as|com|uma|um|de|da|do|no|na|para|pra|pro|voz|tom|mais|menos|ainda|so|agora|pouco|pouquinho|tiquinho|bem|muito|bastante|maximo|normal|padrao|original|alto|alta|baixo|baixa|sobe|suba|aumenta|aumente|abaixa|abaixe|diminui|gross[oa]|grave|encorpad[oa]|fin[oa]|fininh[oa]|agud[oa]|engross[ae]|afina|afine)(?: |$))+$`);
const DE_FORA = /\b(?:d[oe]|n[oa]) (?:meu |minha )?(?:pc|computador|windows|mac|sistema|youtube|spotify|video|musica|jogo|navegador|chrome|obs|tv|fone|microfone|arquivo|projeto)\b/;

const OUVE = '(?:pode )?(?:me )?(?:ouve|ouca|ouvir|escuta|escute|escutar|responde|responda|responder|atende|atenda|atender)';
const CHAMAR = '(?:te )?(?:chamar|chame|falar|fale|dizer|diga)(?: (?:o |pelo )?(?:seu |teu )?nome| voce| por voce)?';
/** "me escuta mesmo sem eu falar seu nome", "não preciso mais te chamar", "responde tudo que eu falar". */
const SEM_CHAMAR = new RegExp(`^(?:${OUVE}(?: sempre| direto| tudo)?(?: mesmo)?(?: sem| que eu nao| se eu nao)(?: eu| precisar| ter que| de)* ${CHAMAR}|(?:eu )?nao (?:preciso|precisar|quero|precisa)(?: mais)?(?: ter que| de)* ${CHAMAR}|${OUVE} tudo (?:o )?que eu (?:falar|disser))$`);

/** Só devolve algo quando entendeu mesmo. O resto segue para a IA. `recente`: ele acabou de falar ou de mudar um ajuste. */
export function interpretarAjuste(original: string, recente = false): PedidoAjuste | null {
  const texto = limparPontas(original.normalize('NFC')).replace(/^(?:(?:voc[eê] )?pode |d[aá] (?:pra|para) |(?:eu )?quero que voc[eê] )/i, '').replace(/[, ]+(?:por favor|pfv|por gentileza)$/i, '');
  const n = normalizar(texto);
  const depois = (re: RegExp): string | null => { const m = re.exec(n); return m ? limparPontas(texto.slice(m.index + m[0].length)) : null; };
  const jeito = interpretarJeito(texto);
  if (jeito) return { acao: 'ajustar', args: { opcao: 'jeito', valor: jeito.slice(0, 120) } };
  const curta = n.split(' ').length <= 10;
  if (!curta) return null;

  // "Cria um backup na nuvem" é outra coisa: aqui a frase inteira é sobre onde ele roda.
  const AQUI = '(?:n?este (?:pc|computador)|(?:n?o|para o|pro) meu (?:pc|computador)|localmente)';
  if (new RegExp(`^(?:(?:volta|volte|voltar) (?:a (?:rodar|usar) )?(?:para |pra |a )?|(?:rod(?:a|e|ar)|fi(?:ca|que|car)) (?:so )?|us(?:a|e|ar) (?:voce |o menoli )?(?:so )?)${AQUI}$|^(?:desliga|desligue|para de usar|pare de usar) (?:a nuvem|o (?:menoli|assistente) da nuvem)$`).test(n)) return ajuste('onde_roda', 'neste PC');
  if (/^(?:(?:quero |como )?(?:te )?(?:us(?:a|e|ar|o)|rod(?:a|e|ar|o)|coloc(?:a|ar|o)|hosped(?:a|ar|o)) (?:voce |o menoli )?na nuvem|(?:como )?(?:eu )?(?:te )?hosped(?:ar|o)(?: (?:voce|o menoli))?(?: (?:de graca|na nuvem))*|(?:abre|abra|abrir) o (?:menoli|assistente) da nuvem)$/.test(n)) return ajuste('onde_roda', 'nuvem');

  // "Usa o seu navegador e compra pão" é um pedido; "pode usar o seu navegador" é uma permissão.
  const NAVEGADOR = '(?:n?o )?(?:seu (?:proprio )?navegador|navegador d(?:o|a) (?:menoli|assistente))';
  if (new RegExp(`^(?:usar|(?:liga|ligue|ativa|ative|libera|libere)(?: o uso d)?) ?${NAVEGADOR}(?: sem perguntar| quando (?:eu pedir|precisar|quiser))?$`).test(n)) return ajuste('usar_navegador', 'sim');
  if (new RegExp(`^(?:nao (?:usa|use)|(?:para|pare|deixa|deixe) de usar|nao (?:quero|pode|deixo)(?: que)?(?: voce| vc)? (?:usar|use)|(?:desliga|desligue|desativa|desative|bloqueia|bloqueie)(?: o uso d)?)(?: mais)? ?${NAVEGADOR}(?: mais)?$`).test(n)) return ajuste('usar_navegador', 'não');

  // "Mexe na minha tela" é um pedido; "pode mexer na minha tela" é uma permissão.
  const MEXER = '(?:usar|mexer|controlar|use|mexa|controle)(?: (?:com|em|n?[oa]s?|minha|meu))* (?:tela|mouse|cursor|teclado|mouse e (?:o )?teclado|teclado e (?:o )?mouse|maozinha|setinha|sua mao)(?: agora| por favor)?';
  // O "pode" e o "quero que você" já saíram do começo.
  if (new RegExp(`^${MEXER}$`).test(n)) return ajuste('usar_tela', 'sim');
  if (new RegExp(`^(?:para|pare|parar|deixa|deixe) de ${MEXER}$|^nao (?:usa|mexe|controla|${MEXER.slice(3, MEXER.indexOf(')'))})(?: mais)?(?: (?:com|em|n?[oa]s?|minha|meu))* (?:tela|mouse|cursor|teclado|mouse e (?:o )?teclado|maozinha)(?: mais)?$|^(?:desliga|desativa) o uso d[oa] (?:mouse|teclado|tela)$`).test(n)) return ajuste('usar_tela', 'não');
  const usarTela = new RegExp(`^(?:nao )?(\\p{L}+)(?: (?:a opcao de|a funcao de|o|a|que|voce|vc|pra|para|poder))*(?: ${MEXER}| (?:a )?(?:sua )?(?:maozinha|setinha))$`, 'u').exec(n);
  if (usarTela) {
    if (/^nao /.test(n) ? /^(?:deixo|quero|pode|podes)$/.test(usarTela[1]!) : /^(?:desliga|desligue|desligar|desativa|desative|desativar|bloqueia|bloqueie|proibe|tira|tire)$/.test(usarTela[1]!)) return ajuste('usar_tela', 'não');
    if (!/^nao /.test(n) && /^(?:liga|ligue|ligar|ativa|ative|ativar|libera|libere|liberar|deixa|deixo|permite|permito|autorizo)$/.test(usarTela[1]!)) return ajuste('usar_tela', 'sim');
  }

  if (/\bsegunda opiniao\b/.test(n)) {
    const quem = new RegExp(`^${MUDA} (?:o |a )?(.{2,24}?) (?:pra|para|como|na|de|para dar|pra dar) (?:a |uma |minha |sua )?segunda opiniao$`).exec(n)?.[1]
      ?? new RegExp(`^(?:${MUDA} )?(?:a |sua |minha )?segunda opiniao (?:agora |sempre )*(?:e|vem|vai ser|fica|para|pra|pro|vira)(?: sempre)? (?:com )?(?:d[oae] |[oa] )?(.{2,24})$`).exec(n)?.[1];
    if (quem && acharCerebro(quem)) return ajuste('segunda_opiniao', quem);
    return /^(?:tira|remove|desliga|limpa) a (?:ia da )?segunda opiniao$/.test(n) ? ajuste('segunda_opiniao', 'nenhuma') : null;
  }

  if (/\bteleprompter\b/.test(n) && /\b(?:espelh\w*|desespelh\w*|velocidade|rapido|devagar|lento|letra|fonte|maior|menor|voz|acelera|desacelera)\b/.test(n) && !/^(?:como|o que|qual|por ?que)\b/.test(n)) return { acao: 'ajustar', args: { opcao: 'teleprompter', valor: texto.slice(0, 120) } };

  if (/^(?:(?:des|re)?lig(?:a|ue|ar)|desativ(?:a|e|ar)|ativ(?:a|e|ar)|(?:nao )?(?:pode |deixo voce |deixa de |para de )?us(?:a|e|ar)|fica sem|(?:nao )?pode (?:acessar|entrar n)) ?(?:a |o )?(?:sua |seu )?(?:acesso (?:a |à )?)?(?:a )?(?:internet|web)(?: agora| de novo)?$/.test(n)) return { acao: 'ajustar', args: { opcao: 'internet', valor: /^(?:deslig|desativ|nao|para|deixa de|fica sem)/.test(n) ? 'não' : 'sim' } };

  if (/^(?:pode |escuta |ouve |ouvir |escutar |deixa )(?:ouvir |escutar )?(?:o |a |um |uma |meu |minha )?(?:convidad[oa]|outra pessoa|visita|amig[oa])(?: falar| tambem| por (?:10|dez) minutos)*$/.test(n)) return { acao: 'ouvir_convidado', args: { quem: 'qualquer' } };
  if (/^(?:para de (?:ouvir|escutar) (?:o |a )?(?:convidad[oa]|visita)|volta a (?:me )?(?:ouvir|escutar)(?: so)? (?:so )?(?:eu|a mim|a minha voz)|(?:ouve|escuta) so (?:eu|a mim|a minha voz))$/.test(n)) return { acao: 'ouvir_convidado', args: { quem: 'dono' } };
  if (/^(?:(?:so )?(?:obedec[ea]|respond[ea]|atend[ea]) (?:so )?(?:a mim|eu|a minha voz)|(?:liga |ligue |ativa |ative )?(?:o )?so a minha voz)$/.test(n) && /\bso\b/.test(n)) return { acao: 'ouvir_convidado', args: { quem: 'so_dono' } };
  // A frase inteira precisa ser o pedido: "usa uma lista sem filtro repetido" é outra coisa.
  const doModo = /^(\p{L}+)(?: (?:o|a|do|da|no|na|esse|este|um|uma))?(?: (?:modo|modelo|ia|conversa) (?:sem (?:censura|filtro)|liberad[oa])| sem censura)(?: agora| por favor)?$/u.exec(n);
  if (doModo && /^(?:desliga|desligue|desligar|desativa|desative|sai|saia|sair|para|pare|tira|tire|encerra|fecha)$/.test(doModo[1]!) || /^(?:volta|volte)(?: (?:para|pra|pro|ao|a))? (?:o |a )?(?:modo|ia|conversa) normal$/.test(n)) return { acao: 'desligar_sem_censura', args: {} };
  if (doModo && /^(?:liga|ligue|ligar|ativa|ative|entra|entre|usa|use|abre|coloca|quero)$/.test(doModo[1]!)) return { acao: 'so_com_clique', args: { assunto: 'sem_censura' } };
  const aoVivo = /^(\p{L}+) (?:a |o )?(?:(?:conversa|modo|voz) ao vivo|(?:conversa|modo) do google)(?: agora| por favor)?$/u.exec(n)?.[1];
  if (aoVivo && /^(?:desliga|desligue|desligar|desativa|desative|tira|tire|encerra|encerre)$/.test(aoVivo)) return { acao: 'desligar_ao_vivo', args: {} };
  if (aoVivo && /^(?:liga|ligue|ligar|ativa|ative|usa|use|coloca|quero)$/.test(aoVivo)) return { acao: 'so_com_clique', args: { assunto: 'ao_vivo' } };
  if (/^(?:desliga|desligue|desativa|desative|tira|tire|(?:para|pare) (?:de usar|com)) (?:a )?(?:sua )?voz do google$/.test(n) || new RegExp(`^(?:${MUDA}|volta|volte|fala|fale)(?: (?:a|as|com|para|pra|sua))* voz (?:d[oe]|n[oe]ste|deste|d[oa]qui do) (?:meu )?(?:pc|computador)$`).test(n)) return ajuste('voz', 'do pc');
  if (/^(?:liga|ligue|ativa|ative) (?:a )?(?:sua )?voz do google$/.test(n)) return ajuste('voz', 'google');
  const modeloDeVoz = depois(new RegExp(`^${MUDA}\\b(?: (?:o|de|seu|para|pra)\\b)* modelo (?:de|da)(?: sua)? voz\\b(?: (?:do google|para|pra|por|o)\\b)*`));
  if (modeloDeVoz) return ajuste('modelo_voz', modeloDeVoz);
  // Pode querer dizer ligar ou desligar: não mexe em nada e mostra onde fica.
  if (/^(?:des)?(?:lig|ativ)\p{L}+ (?:a |essa )?censura$/u.test(n) || /^(?:tira|tire|remove|remova) (?:a |essa )?censura$/.test(n)) return { acao: 'so_com_clique', args: { assunto: 'sem_censura' } };
  if (/^(?:o que|quais coisas|quais ajustes|quais configuracoes)\b.*\b(?:mudar|ajustar|configurar)\b(?: (?:em voce|sozinho|por voz))?$/.test(n) && /\b(?:voce|da)\b/.test(n)) return { acao: 'ver_ajustes', args: {} };
  const comoEstava = /^(?:volta|deixa|volte) (a voz |tudo )?como (?:estava|tava|era)(?: antes)?$/.exec(n);
  if (comoEstava) return { acao: 'desfazer', args: comoEstava[1] === 'tudo ' ? { tudo: 'sim' } : {} };
  if (/^quem (?:e que |foi que )?(?:te |foi que te )?(?:criou|fez|programou|desenvolveu)(?: (?:voce|vc))?$/.test(n) && /\b(?:te|voce|vc)\b/.test(n) || /^quem (?:e|foi) (?:o )?seu (?:criador|dono|desenvolvedor|programador)$/.test(n)) return { acao: 'quem_me_criou', args: {} };
  // O "Acesso total" nunca liga por voz: a frase só mostra onde fica.
  if (/^(?:(?:eu )?quero |(?:me )?da |(?:liga|ligue|ligar|ativa|ative|ativar|libera|libere|liberar|usa|entra (?:no|em)|coloca|coloque|bota|muda para|muda pra) )?(?:o |a |no |em |ter )?(?:modo )?(?:de )?(?:acesso|controle|permissao|permissoes) (?:total|totais)$/.test(n)) return { acao: 'so_com_clique', args: { assunto: 'acesso_total' } };
  if (/^(?:desliga|desligue|desligar|desativa|desative|desativar|sai|saia|sair|tira|tire|encerra|remove|remova) (?:(?:o|a|do|no|seu) )*(?:modo )?(?:de )?(?:acesso|controle|permissao) total$/.test(n)) return ajuste('autonomo', 'não');
  // "Permitir tudo" abre o cartão que explica. Vem antes do autônomo, que é o degrau abaixo.
  const TUDO = '(?:permitir|permite|permita|liberar|libera|libere|autorizar|autoriza|autorize|aprovar|aprova|aprove) tudo|bypass|liberar geral|libera geral|sem (?:bloqueio|bloqueios|limite|limites|trava|travas)';
  const semDar = n.replace(/^(?:voce )?pode /, '');
  if (new RegExp(`^(?:(?:liga|ligue|ligar|ativa|ative|ativar|entra|entre|usa|use|coloca|coloque|bota|quero|muda|mude) )?(?:(?:o|a|no|em|pro|para o) )*(?:modo )?(?:de )?(?:${TUDO})$`).test(semDar)) return ajuste('autonomo', 'permitir tudo');
  if (new RegExp(`^(?:desliga|desligue|desligar|desativa|desative|desativar|sai|saia|sair|tira|tire|encerra) (?:(?:o|a|do|no) )*(?:modo )?(?:de )?(?:${TUDO})$`).test(n)) return ajuste('autonomo', 'não');
  if (/^(?:libera|libere|desbloqueia|desbloqueie)\b.*\b(?:pastas|permiss\w*|plugin|ferramenta|acesso|tudo)\b/.test(n) || new RegExp(`^${MUDA}\\b.*\\b(?:chave de api|chave da api|endereco do servidor|servidor de voz)\\b`).test(n)) return { acao: 'so_com_clique', args: {} };
  if (/^(?:pergunta|pergunte|pede|peca)(?: (?:confirmacao|permissao))? (?:antes de|para|pra) (?:fazer )?(?:tudo|qualquer coisa)$/.test(n)) return ajuste('perguntar_antes', 'sim');
  const semFavor = semDar.replace(/^(?:eu )?quero que (?:voce )?/, '').replace(/^voce /, '').replace(/ por favor$/, '');
  const SEMPRE = '(?:sempre|o tempo (?:todo|inteiro)|toda hora|direto|em tempo real|ao vivo)';
  const DA_TELA = '(?:(?:a|na|da|pra|para a|minha|a minha|na minha|da minha) )*tela';
  if (new RegExp(`^(?:(?:liga|ligue|ativa|ative|quero|deixa|libera|pode|ter) )?(?:o |a |voce )?(?:(?:ve|veja|ver|vendo|olha|olhe|olhar|olhando|acompanha|acompanhe|acompanhar|enxerga|enxergar|fica (?:vendo|olhando)|fique (?:vendo|olhando)|acesso|visao) )?${DA_TELA} ${SEMPRE}$|^(?:sempre )(?:ve|veja|ver|olha|olhe|olhar|acompanha|acompanhar) ${DA_TELA}$`).test(semFavor)) return ajuste('tela_sempre', 'sim');
  if (new RegExp(`^(?:(?:para|pare|deixa|deixe) de|desliga|desligue|desativa|desative|nao) (?:o |a )?(?:(?:ver|olhar|acompanhar|ve|veja|olha|olhe|acompanha) )?${DA_TELA} ${SEMPRE}$`).test(n)) return ajuste('tela_sempre', 'não');
  // Sem dizer mais nada, "liga a câmera" é deixar ligada. Para mexer com a mão, a pessoa diz que é com a mão.
  const A_CAMERA = '(?:(?:a|na|da|pela|com a|minha|a minha|na minha|da minha|pela minha) )*(?:camera|webcam)';
  const ME_VER = '(?:me (?:ve|veja|ver|vendo|olha|olhe|olhar|olhando|acompanha|acompanhe|acompanhar|enxerga|enxergar)|fi(?:ca|que) me (?:vendo|olhando|acompanhando))';
  const VER = '(?:ve|veja|ver|vendo|olha|olhe|olhar|olhando|acompanha|acompanhe|acompanhar|enxerga|enxergar|fi(?:ca|que) (?:vendo|olhando)|acesso|visao)';
  if (new RegExp(`^(?:liga|ligue|ligar|ativa|ative|ativar|abre|abra|abrir) ${A_CAMERA}(?: ${SEMPRE})?$|^(?:deixa|deixe|deixar|mantem|mantenha|manter|quero|fica|fique) ${A_CAMERA} (?:sempre )?(?:ligada|aberta|ativa|ativada)(?: ${SEMPRE})?$|^${A_CAMERA} sempre(?: (?:ligada|aberta|ativa))?$`
    + `|^(?:(?:quero|deixa|libera|pode|ter) )?(?:o |a |voce )?(?:${ME_VER}(?: ${A_CAMERA})?|${VER} ${A_CAMERA}) ${SEMPRE}$|^sempre (?:${ME_VER}(?: ${A_CAMERA})?|${VER} ${A_CAMERA})$`).test(semFavor)) return ajuste('camera_sempre', 'sim');
  // A imagem dela no canto da tela, como um espelho. "Tira a câmera" desliga; "tira a câmera da tela" só esconde.
  const IMAGEM = '(?:(?:a|minha|a minha|da|da minha|na|na minha|a imagem da|a imagem da minha|imagem da|minha imagem da|minha imagem na|a previa da|previa da|a janelinha da|janelinha da) )*(?:camera|webcam)|(?:a )?minha imagem|(?:o )?espelho';
  const NO_CANTO = '(?: (?:(?:n[oa]|em(?: algum| um| outro)?) )?(?:canto|cantinho|tela)(?: da tela)?)';
  const semPode = semFavor.replace(/^(?:voce )?pode /, '');
  if (new RegExp(`^(?:(?:me )?(?:mostra|mostre|mostrar|exibe|exiba|exibir)|(?:quero|deixa eu|deixe eu|posso) ver) (?:${IMAGEM})${NO_CANTO}?$|^(?:coloca|coloque|colocar|bota|bote|botar|poe|ponha|por|deixa|deixe|deixar) (?:${IMAGEM})${NO_CANTO}$|^(?:quero|deixa eu|deixe eu) me ver(?: (?:na|pela) (?:camera|webcam))?${NO_CANTO}?$`).test(semPode)) return ajuste('camera_na_tela', 'sim');
  if (new RegExp(`^(?:esconde|esconda|esconder|oculta|oculte|ocultar) (?:${IMAGEM})${NO_CANTO}?$|^(?:tira|tire|tirar|remove|remova|some com|suma com) (?:${IMAGEM})(?: d[oa] (?:canto|cantinho|tela)(?: da tela)?)$|^(?:tira|tire|tirar|fecha|feche|fechar|some com|suma com) (?:(?:a )?minha imagem|(?:o )?espelho|(?:a )?(?:previa|janelinha) da (?:minha )?(?:camera|webcam))$|^nao (?:quero|precisa) (?:mais )?(?:me ver|ver (?:a )?minha imagem|mostrar (?:a )?minha imagem)(?: mais)?$`).test(n.replace(/^(?:voce )?pode /, '').replace(/ por favor$/, ''))) return ajuste('camera_na_tela', 'não');
  const PARE = '(?:desliga|desligue|desligar|desativa|desative|desativar|fecha|feche|fechar|encerra|encerre|tira|tire|apaga|apague)';
  if (new RegExp(`^${PARE} ${A_CAMERA}(?: ${SEMPRE})?$|^(?:para|pare|parar|deixa|deixe) (?:de |com )(?:${ME_VER}(?: ${A_CAMERA})?|(?:${VER} |usar )?${A_CAMERA})(?: ${SEMPRE})?$|^nao (?:precisa |quero )?(?:mais )?${ME_VER}(?: mais)?(?: ${A_CAMERA})?(?: mais| ${SEMPRE})?$`).test(n.replace(/^(?:voce )?pode /, '').replace(/ por favor$/, ''))) return ajuste('camera_sempre', 'não');
  const verCamera = /^(?:nao )?(\p{L}+)(?: (?:a opcao de|o|a|voce|vc|pra|para|poder|me))*(?: (?:ver|olhar|enxergar)(?: (?:pela|a|na|com a|minha|a minha|pela minha))* (?:camera|webcam)| (?:visao|acesso) (?:da|a)(?: minha)? (?:camera|webcam))(?: agora| por favor)?$/u.exec(n);
  if (verCamera) {
    if (/^nao /.test(n) ? /^(?:deixo|quero|pode|podes)$/.test(verCamera[1]!) : /^(?:desliga|desligue|desligar|desativa|desative|desativar|bloqueia|bloqueie|proibe|tira|tire)$/.test(verCamera[1]!)) return ajuste('ver_camera', 'não');
    if (!/^nao /.test(n) && /^(?:liga|ligue|ligar|ativa|ative|ativar|libera|libere|liberar|deixa|deixo|permite|permito|autorizo)$/.test(verCamera[1]!)) return ajuste('ver_camera', 'sim');
  }
  const verTela = /^(?:nao )?(\p{L}+)(?: (?:a opcao de|a funcao de|o|a|voce|vc|pra|para|poder))*(?: (?:ver|veja|enxergar|olhar)(?: (?:a|minha))* tela| (?:visao|acesso) (?:da|a)(?: minha)? tela)(?: agora| por favor)?$/u.exec(n);
  if (verTela) {
    if (/^nao /.test(n) ? /^(?:deixo|quero|pode|podes)$/.test(verTela[1]!) : /^(?:desliga|desligue|desligar|desativa|desative|desativar|bloqueia|bloqueie|proibe|tira|tire)$/.test(verTela[1]!)) return ajuste('ver_tela', 'não');
    if (!/^nao /.test(n) && /^(?:liga|ligue|ligar|ativa|ative|ativar|libera|libere|liberar|deixa|deixo|permite|permito|autorizo)$/.test(verTela[1]!)) return ajuste('ver_tela', 'sim');
  }
  const tempo = '((?: (?:por|durante|pelas proximas|pela proxima|nas proximas|na proxima)(?: [a-z0-9]+){1,6})?)(?: agora| por favor)?';
  const auto = new RegExp(`^(\\p{L}+)(?: (?:o|a|do|no|em|seu|esse|este))*(?: modo)? (?:autonom[oa]|automatico|sozinho)${tempo}$`, 'u').exec(n);
  if (auto && /\bmodo\b|\bautonom/.test(n)) {
    if (/^(?:desliga|desligue|desligar|desativa|desative|desativar|sai|saia|sair|para|pare|tira|tire|encerra|fecha)$/.test(auto[1]!)) return ajuste('autonomo', 'não');
    if (/^(?:liga|ligue|ligar|ativa|ative|ativar|entra|entre|usa|use|coloca|coloque|bota|fica|fique|quero|deixa)$/.test(auto[1]!)) return ajuste('autonomo', `sim${auto[2]!}`);
  }
  if (new RegExp(`^(?:(?:para|pare) de (?:ficar )?(?:me )?(?:pedi(?:r|ndo)|pergunta(?:r|ndo))|nao (?:precisa|fica|fique) (?:mais )?(?:ficar )?(?:me )?(?:pedi(?:r|ndo)|pergunta(?:r|ndo)|confirma(?:r|ndo))|(?:faz|faca|fazer|executa|execute|executar|mexe|mexa|mexer|age|agir|trabalha|trabalhe|trabalhar)(?: [a-z]+){0,5}? sem (?:ficar )?(?:me )?(?:pedi(?:r|ndo)|pergunta(?:r|ndo)|confirma(?:r|ndo)))(?: (?:confirmacao|permissao|autorizacao|licenca|nada|tudo|toda hora|o tempo todo|sempre))*${tempo}$`).test(n)) return ajuste('autonomo', `sim ${n}`);
  if (/^(?:volta|volte) a (?:me )?(?:pedir|perguntar)(?: (?:confirmacao|permissao|autorizacao|antes|tudo))*$/.test(n)) return ajuste('autonomo', 'não');

  const copiaSozinha = /^(\p{L}+)(?: (?:o|de))? backup (?:automatico|sozinho|todo dia|diario)$/u.exec(n)?.[1];
  if (copiaSozinha && /^(?:desliga|desligue|desativa|desative|para|pare|tira|tire)$/.test(copiaSozinha)) return ajuste('backup_automatico', 'não');
  if (copiaSozinha && /^(?:liga|ligue|ativa|ative|faz|faca|quero)$/.test(copiaSozinha)) return ajuste('backup_automatico', 'sim');
  if (/^(?:(?:para|pare) de|nao) (?:guardar?|guarde|salvar?|salve|gravar?|grave) (?:as |nossas |minhas )*conversas?$|^(?:desliga|desligue|desativa|desative) (?:o )?historico (?:de|das) conversas$/.test(n)) return ajuste('guardar_conversas', 'não');
  if (/^(?:volta a |volte a |pode )?(?:guardar?|guarde|salvar?|salve) (?:as |nossas |minhas )*conversas$|^(?:liga|ligue|ativa|ative) (?:o )?historico (?:de|das) conversas$/.test(n)) return ajuste('guardar_conversas', 'sim');
  if (/^(?:(?:para|pare) de|nao) (?:me )?(?:sugerir|sugira|oferecer|ofereca) (?:mais )?rotinas?$|^(?:desliga|desligue|desativa|desative) (?:as )?sugestoes de rotinas?$/.test(n)) return ajuste('sugerir_rotinas', 'não');
  if (/^(?:(?:volta|volte|pode) (?:a )?)?(?:me )?(?:sugerir|sugira|oferecer|ofereca) rotinas?$|^(?:liga|ligue|ativa|ative) (?:as )?sugestoes de rotinas?$/.test(n)) return ajuste('sugerir_rotinas', 'sim');
  if (/^(?:(?:para|pare) de|nao) (?:aprender?|aprenda|guardar?|guarde) (?:nada |as coisas |coisas )?(?:sobre mim |de mim )?(?:sozinho|por conta propria|sem eu pedir)$/.test(n)) return ajuste('aprender', 'não');
  if (/^(?:(?:volta|volte|pode) (?:a )?)?(?:aprender?|aprenda) (?:as coisas |coisas )?(?:sobre mim )?(?:sozinho|por conta propria)$/.test(n)) return ajuste('aprender', 'sim');

  if (/\b(?:versao nova|versoes novas|nova versao|novas versoes|atualizac(?:ao|oes))\b/.test(n)) {
    if (/^(?:nao (?:me )?avis(?:a|e|ar)|(?:para|pare|deixa|deixe) de (?:me )?avisar)(?: mais)? (?:de|da|sobre|quando (?:sair|tiver|houver)) (?:uma |a |as )?(?:versao nova|versoes novas|nova versao|novas versoes|atualizac(?:ao|oes))$/.test(n)) return ajuste('avisar_versao', 'não');
    if (/^(?:(?:volta|volte) a )?(?:me )?avis(?:a|e|ar)(?: de novo)? (?:de|da|sobre|quando (?:sair|tiver|houver)) (?:uma |a |as )?(?:versao nova|versoes novas|nova versao|novas versoes|atualizac(?:ao|oes))$/.test(n)) return ajuste('avisar_versao', 'sim');
  }
  // "Não me manda notificação", "liga as notificações", "para de notificar".
  const notifica = /^(?:(nao(?: quero(?: mais)?)?|(?:para|pare|deixa|deixe) de|desliga|desligue|desativa|desative|tira|tire)|(?:(?:volta|volte) a|pode|liga|ligue|ativa|ative|quero))? ?(?:(?:me )?(?:mandar?|mande|enviar?|envie|mostrar?|mostre|receber) )?(?:mais )?(?:(?:as |suas |minhas |essas )*notificac(?:ao|oes)(?: suas?| do (?:sistema|windows|pc))?|(?:me )?notificar)(?: mais)?$/.exec(n);
  if (notifica && /^(?:nao|para|pare|deix|desl|desa|tir|volt|pode|lig|ativ|quer|(?:me )?(?:mand|envi|mostr))/.test(n)) return ajuste('notificacoes', notifica[1] ? 'não' : 'sim');
  if (/\bcriador\b|^\S+(?: de)? \S+ (?:o )?vitor(?: menoli)?$/.test(n)) {
    if (/^(?:para|pare|deixa|deixe) de (?:citar|falar|recomendar|indicar|mencionar)\b|^nao (?:cita|cite|recomenda|recomende|indica|indique|fala|fale)\b/.test(n)) return ajuste('citar_criador', 'não');
    if (/^(?:(?:volta|volte) a )?(?:citar|cita|cite|recomendar|recomenda|indicar|indica)\b/.test(n)) return ajuste('citar_criador', 'sim');
  }

  const mudo = /^(\p{L}+)(?: o| meu| seu| esse)* (?:microfone|mic|mike)(?: ai| agora| de novo)*$/u.exec(n)?.[1] ?? (/^(?:me (?:muta|mute|silencia)|(?:muta|mute) eu|(?:para|pare|deixa) de (?:me )?(?:ouvir|escutar)(?: (?:um pouco|um pouquinho|um minuto|um tempo|por enquanto|agora))?)$/.test(n) ? 'muta' : /^(?:me (?:desmuta|desmute)|(?:desmuta|desmute) eu)$/.test(n) ? 'desmuta' : '');
  if (/^(?:coloca|coloque|bota|bote|poe|deixa) (?:o )?(?:seu |meu )?(?:microfone|mic|mike) no mudo$/.test(n)) return ajuste('mutar', 'sim');
  if (/^(?:tira|tire) (?:o )?(?:seu |meu )?(?:microfone|mic|mike) do mudo$/.test(n)) return ajuste('mutar', 'não');
  if (/^(?:mut(?:a|e|ar)|silenci(?:a|e|ar)|deslig(?:a|ue|ar)|fech(?:a|e|ar)|cort(?:a|e|ar)|paus(?:a|e|ar))$/.test(mudo)) return ajuste('mutar', 'sim');
  if (/^(?:desmut(?:a|e|ar)|lig(?:a|ue|ar)|religa|religue|abr(?:e|a|ir)|reabre|ativ(?:a|e|ar))$/.test(mudo)) return ajuste('mutar', 'não');

  if (SEM_CHAMAR.test(n) && /\b(?:nome|voce|tudo|te chamar|eu chamar)\b/.test(n)) return ajuste('sem_nome', 'sim');
  if (/^(?:so (?:me )?(?:responde|responda|atende|atenda|ouve|ouca|escuta|escute)|(?:me )?(?:responde|responda|atende|atenda|ouve|ouca|escuta|escute) (?:so|somente|apenas)) (?:quando|se) eu (?:(?:te )?chamar|(?:falar|disser) (?:o )?(?:seu |teu )?nome)(?: voce)?$/.test(n)) return ajuste('sem_nome', 'não');
  if (/^(?:espera|espere) (?:eu )?(?:terminar|acabar)(?: de falar)?(?: (?:primeiro|antes(?: de responder)?))?$|^(?:nao me corta|nao me corte|(?:para|pare) de me cortar|voce me cortou|voce (?:ta|esta) me cortando)(?: no meio)?$|^(?:espera|espere) mais(?: tempo)?(?: (?:antes de|para|pra) responder)?$/.test(n)) return ajuste('paciencia', 'esperar mais');
  if (/^(?:responde|responda) (?:mais rapido|na hora)$|^(?:espera|espere) menos(?: tempo)?(?: (?:antes de|para|pra) responder)?$|^(?:voce )?(?:demora|ta demorando) (?:muito )?(?:para|pra) responder$/.test(n)) return ajuste('paciencia', 'esperar menos');
  if (/^(?:so )?(?:me )?(?:ouve|ouca|escuta|escute)(?: so)? quando eu (?:apertar|clicar|usar)\b/.test(n)) return ajuste('escuta', 'só no atalho');
  if (/^(?:me )?(?:ouve|ouca|escuta|escute) (?:sempre|direto|o tempo todo|o tempo inteiro)$|^(?:fica|fique)(?: me)? (?:ouvindo|escutando)(?: sempre| direto| o tempo todo)?$|^(?:tira|tire|remove) (?:o |esse )?(?:apertar|botao)(?: (?:para|pra) (?:eu )?falar)?$|^(?:volta|volte) a (?:me )?(?:ouvir|escutar)$|^nao (?:precisa|precisar|quero)(?: mais)? (?:ter que |de )?(?:apertar|clicar)(?: (?:em )?(?:nada|no botao|o botao|botao))?(?: (?:para|pra) (?:eu )?falar)?$/.test(n)) return ajuste('escuta', 'sempre');

  if (/^(?:so )?(?:para|pare|parar)(?: de falar)? (?:so )?(?:quando|se) eu (?:falar|disser|chamar)(?: o)?(?: seu)? nome$|^so (?:o )?(?:seu )?nome (?:te )?interrompe$/.test(n)) return ajuste('interromper', 'só com o nome');
  if (/^(?:para|pare|parar)(?: de falar)? (?:quando|se|com) (?:eu (?:falar|disser) )?qualquer (?:coisa|fala)$|^(?:para|pare) (?:de falar )?quando eu falar$/.test(n)) return ajuste('interromper', 'com qualquer fala');

  if (/^(?:aprende|aprenda|vou te ensinar|quero te ensinar|ensinar)\b.*\bseu nome$/.test(n)) return ajuste('ensinar_nome', 'sim');
  const nome = depois(/^(?:muda|mude|troca|troque) (?:o )?seu nome (?:para|pra|por)\b|^(?:agora |a partir de agora )?(?:voce (?:se chama|vai se chamar)|seu nome (?:agora )?(?:e|vai ser))\b|^(?:quero|vou|posso)(?: te)? chamar(?: voce)? de\b|^(?:quero|vou|posso) te chamar de\b/);
  if (nome && !/^(?:qual|que|como|o que)\b/.test(normalizar(nome)) && nome.split(' ').length <= 3) return ajuste('nome', nome);

  if (/\bvolume\b/.test(n) && !DE_FORA.test(n)) {
    if (/^(?:qual|quanto)\b/.test(n)) return { acao: 'ver_ajustes', args: {} };
    if (/^(?:o )?(?:seu )?volume\b/.test(n) || new RegExp(`^(?:${MUDA}|aumenta|aumente|sobe|suba|abaixa|abaixe|baixa|baixe|diminui|diminua|reduz)\\b`).test(n)) return novoNumero(n, 1, VOLUME) === null ? null : ajuste('volume', n);
  }
  if (/^(?:(?:fala|fale|falar) )?(?:(?:um pouco|um pouquinho|bem|muito) )?mais (?:alto|baixo)$/.test(n)) return ajuste('volume', n);
  if (/^(?:(?:fala|fale|falar) )?(?:(?:um pouco|um pouquinho|bem|muito) )?mais (?:rapido|devagar|lento)$/.test(n)) return ajuste('velocidade', n);
  if (/^(?:abaixa|abaixe|baixa|baixe|aumenta|aumente|sobe|suba)(?: so)? um (?:pouco|pouquinho|tiquinho)(?: mais)?$/.test(n)) return ajuste('volume', n);
  if (/^(?:fala|fale|falar) (?:bem )?(?:devagar|rapido)$/.test(n)) return ajuste('velocidade', n);
  if (/^(?:deixa|deixe|mantem|mantenha|fica com|quero) (?:a |sua )*voz (?:sempre )?(?:pronta|carregada|ligada)(?: sempre| o tempo todo)?$/.test(n)) return ajuste('voz_pronta', 'sim');
  if (/^(?:nao (?:deixa|deixe|precisa|mantem|mantenha)|(?:para|pare) de|desliga|desligue|tira|tire)(?: (?:de )?(?:deixar|manter|ficar com))? (?:a |sua )*voz (?:sempre )?(?:pronta|carregada)(?: sempre| o tempo todo)?$/.test(n) || /^(?:libera|libere|solta|solte) a (?:placa(?: de video)?|gpu)$/.test(n)) return ajuste('voz_pronta', 'não');
  // A frase inteira precisa ser sobre a fala: "deixa a linha mais fina" é outra coisa.
  if (falaDeTom(n) && !pedeOutraVoz(n) && SO_DE_TOM.test(n) && /\b(?:mais|menos|voz|tom|fala|fale|falar|falando|engross\w+|afin\w+)\b/.test(n) && novoTom(n, 0) !== null) return ajuste('tom', n);
  // "Tá muito alto" pode ser sobre o vídeo, então só vale logo depois de ele falar.
  const queixa = recente ? /^(?:(?:ta|esta|ficou)(?: falando)? )?(?:muito )?(alto|baixo|rapido|acelerado|lento|devagar)(?: demais)?$/.exec(n) : null;
  if (queixa && / /.test(n)) return ({ alto: ajuste('volume', 'mais baixo'), baixo: ajuste('volume', 'mais alto'), lento: ajuste('velocidade', 'mais rápido'), devagar: ajuste('velocidade', 'mais rápido') } as Record<string, PedidoAjuste>)[queixa[1]!] ?? ajuste('velocidade', 'mais devagar');
  if (/\bvelocidade (?:da (?:sua )?(?:voz|fala)|que voce fala)\b/.test(n) && novoNumero(n, 1, VELOCIDADE) !== null) return ajuste('velocidade', n);

  if (/\bprevias?\b|\bamostras?\b/.test(n) && /\bvoz(?:es)?\b/.test(n) && /^(?:toca|toque|mostra|mostre|quero|deixa|me)\b/.test(n)) return { acao: 'ouvir_previa', args: { voz: limparPontas(texto.replace(/^.*?\bvoz(?:es)?\b/i, '')) } };
  if (/^(?:quais|que|lista|liste|listar|mostra|me mostra)\b.*\bvozes\b/.test(n)) return { acao: 'ver_ajustes', args: { assunto: 'vozes' } };
  if (/^(?:ajusta|ajuste|ajustar|muda|mude|mudar|troca|troque|trocar|configura) (?:(?:a|de) )?(?:sua )?voz$/.test(n)) return { acao: 'ver_ajustes', args: { assunto: 'vozes' } };
  const voz = depois(new RegExp(`^(?:${MUDA}|fala|fale)\\b(?: (?:a|as|sua|para|pra|de|com|uma|na|outra)\\b)*? (?:voz)\\b(?: (?:para|pra|por|de|do|da|a)\\b)*|^voz (?=\\d|${Object.keys(UNIDADES).join('|')}\\b)`));
  if (voz !== null && !DE_FORA.test(n)) {
    const outra = /\boutra voz\b/.test(n) ? `outra ${voz}`.trim() : voz;
    if (outra && (OUTRA.test(normalizar(outra)) || acharVozGoogle(outra, '', false) !== null || acharVoz(outra, 1, () => true))) return ajuste('voz', outra);
  }

  const microfone = depois(new RegExp(`^${MUDA}\\b(?: (?:o|de|seu|para|pra|pro)\\b)* microfone\\b(?: (?:para|pra|pro|por|o|do|da)\\b)*`));
  if (microfone !== null) return microfone ? ajuste('microfone', microfone) : { acao: 'ver_ajustes', args: { assunto: 'microfones' } };

  // "Muda a cor do fundo dessa página" é sobre um arquivo.
  const cor = /\b(?:paginas?|sites?|html|css|slides?|documento|planilha|titulos?|texto|botao|botoes|imagem|foto|logo)\b|\w\.[a-z]{2,4}\b/.test(n) ? null : acharCor(n);
  if (cor && (new RegExp(`^${MUDA}\\b(?: (?:a|sua|para|pra|de|do|o|seu|nucleo)\\b)* cor\\b`).test(n) || new RegExp(`^(?:fica|fique|${MUDA} (?:o |seu )*(?:nucleo|tema))\\b(?: (?:para|pra|na cor|em|de))* \\p{L}+$`, 'u').test(n))) return ajuste('cor', cor);
  if (/^(?:fica|fique) (?:(?:um pouco|bem|muito) )?(?:maior|menor)$|^(?:aumenta|aumente|diminui|diminua|deixa|deixe) (?:o )?(?:seu )?(?:nucleo|tamanho)(?: do (?:seu )?nucleo)?(?: (?:maior|menor|no maximo|no minimo|normal))?$/.test(n) && novoNumero(n, 1, TAMANHO) !== null) return ajuste('tamanho', n);

  // "Aumenta a letra", sozinho, pode ser da página que ele acabou de fazer.
  if (DA_MINHA_LETRA.test(n)) return ajuste('letra', n.replace(/\bn[ao]\b/g, '').replace(/\b(maior|menor|grande|pequena)e?s\b/g, '$1'));

  // O brilho do monitor é outra coisa.
  if (n.split(' ').length <= 10 && /\b(?:brilho|brilhando|brilha|brilhe)\b/.test(n) && !/\b(?:tela|monitor|windows|pc|computador|notebook|celular|video|foto|imagem)\b/.test(n)) {
    if (new RegExp(`^(?:${MUDA}|aumenta|aumente|diminui|diminua|abaixa|abaixe|baixa|baixe|reduz|reduza|sobe|suba|fica|fique|brilha|brilhe|menos|mais|brilho)\\b`).test(n) && novoNumero(n, 1, BRILHO) !== null) return ajuste('brilho', n);
    if (/\b(?:ta|esta)\b.*\b(?:forte|alto|exagerado|ofuscando)\b/.test(n)) return ajuste('brilho', 'menos');
    if (/\b(?:ta|esta)\b.*\b(?:fraco|baixo|apagado)\b/.test(n)) return ajuste('brilho', 'mais');
  }

  if (/\b(?:windows|computador|pc|sistema|mac)\b/.test(n)) {
    if (/^(?:nao (?:abre|abra|inicia|inicie|liga|ligue)|(?:para|pare) de (?:abrir|iniciar|ligar))(?: mais)?(?: sozinho| junto)?(?: com| quando) (?:o |eu ligar o )?(?:windows|computador|pc|sistema|mac)(?: ligar| iniciar)?$/.test(n)) return ajuste('iniciar_com_o_sistema', 'não');
    if (/^(?:abre|abra|inicia|inicie|liga|ligue|comeca)(?: sozinho| junto| voce)*(?: com| quando) (?:o |eu ligar o )?(?:windows|computador|pc|sistema|mac)(?: ligar| iniciar)?$/.test(n)) return ajuste('iniciar_com_o_sistema', 'sim');
  }

  // Sem "sempre", "pensa mais" é só para aquele pedido.
  if (/^(?:por favor )?(?:sempre (?:pens[ae]|raciocin[ae])|(?:pens[ae]|raciocin[ae]) sempre) (?:muito |mais |bem )?(?:bem|bastante|muito|mais|melhor|com (?:mais )?calma)(?: antes(?: de (?:me )?responder)?)?$|^(?:pens[ae]|raciocin[ae]) (?:muito |mais |bem )?(?:bem|bastante|muito|mais|melhor|com (?:mais )?calma)(?: antes de (?:me )?responder)? (?:sempre|daqui (?:para|pra) frente|a partir de agora)$/.test(n)) return ajuste('pensar', 'muito');
  if (/^(?:pens[ae]|raciocin[ae]) (?:menos|mais rapido|pouco)(?: antes de (?:me )?responder)?(?: sempre)?$|^nao (?:precisa |precisar )?(?:pens[ae]r?|raciocin[ae]r?) tanto(?: (?:para|pra|antes de) (?:me )?responder)?$/.test(n)) return ajuste('pensar', 'rápido');
  if (/^(?:volta|volte) a (?:pensar|raciocinar) (?:no )?normal(?:mente)?$|^(?:pens[ae]|raciocin[ae]) (?:no )?normal(?:mente)?$/.test(n)) return ajuste('pensar', 'normal');

  const direto = /^(\p{L}+)(?: (?:o|no|do|em))? modo direto$/u.exec(n)?.[1];
  if (direto && /^(?:liga|ligue|ativa|ative|entra|entre|usa|use|quero|coloca)$/.test(direto)) return ajuste('modo_direto', 'sim');
  if (direto && /^(?:desliga|desligue|desativa|desative|sai|saia|tira|tire|para|pare)$/.test(direto)) return ajuste('modo_direto', 'não');

  const doClaude = depois(new RegExp(`^${MUDA}\\b(?: (?:o|para|pra|pro|claude)\\b)*(?= (?:fable|opus|sonnet|haiku)$)`));
  if (doClaude) return ajuste('modelo', doClaude);
  const modelo = depois(new RegExp(`^${MUDA}\\b(?: (?:o|de|seu|para|pra)\\b)* modelo\\b(?: (?:para|pra|por|o|da ia)\\b)*`));
  if (modelo && !/\bvoz\b/.test(n)) return ajuste('modelo', modelo);
  const cerebro = depois(new RegExp(`^${MUDA}\\b(?: (?:o|a|de|seu|sua|para|pra|pro)\\b)*(?: (?:ia|cerebro|inteligencia(?: artificial)?)\\b(?: (?:para|pra|pro|por|o|a|do|da)\\b)*)?`));
  if (cerebro) {
    const id = acharCerebro(cerebro);
    // "usa o claude" troca; "usa o claude para revisar o código" é outro pedido.
    if (id && cerebro.split(' ').length <= 3) return ajuste('cerebro', cerebro);
  }
  return null;
}
