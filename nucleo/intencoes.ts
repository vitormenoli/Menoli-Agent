import { extrairQuando } from './datas';
import type { Args } from './esquema';
import { interpretarAjuste } from './ajustes';
import { limparPontas, normalizar, semGentileza } from './texto';

export interface Pedido { acao: string; args: Args }

export const SITES: Record<string, string> = {
  youtube: 'https://www.youtube.com/', 'youtube studio': 'https://studio.youtube.com/', google: 'https://www.google.com/',
  gmail: 'https://mail.google.com/', agenda: 'https://calendar.google.com/', github: 'https://github.com/',
  instagram: 'https://www.instagram.com/', tiktok: 'https://www.tiktok.com/', whatsapp: 'https://web.whatsapp.com/',
  claude: 'https://claude.ai/', chatgpt: 'https://chatgpt.com/', netflix: 'https://www.netflix.com/',
  spotify: 'https://open.spotify.com/', twitch: 'https://www.twitch.tv/', reddit: 'https://www.reddit.com/',
};

const PODE = '(?:(?:voce )?(?:pode|consegue) |(?:voce )?poderia |da (?:pra|para) )?';

/** Entende os pedidos comuns por regra, sem IA. É rápido, funciona sem internet e move a demonstração. */
export function interpretar(entrada: string, agora: Date, recente = false): Pedido | null {
  const texto = limparPontas(entrada.normalize('NFC')).replace(/^(?:por favor|pfv)[, ]+/i, '');
  const n = normalizar(texto);
  if (!n) return null;
  const depois = (re: RegExp): string | null => {
    const m = re.exec(n);
    return m ? limparPontas(texto.slice(m.index + m[0].length)) : null;
  };

  if (/^(?:ajuda|me ajuda|o que voce (?:faz|sabe fazer)|quais (?:sao )?(?:os |seus )?comandos)$/.test(n)) return { acao: 'ajuda', args: {} };
  if (/^(?:que horas? (?:sao|e)|que dia (?:e|eh) hoje|me (?:diz|fala) as horas)\b/.test(n)) return { acao: 'que_horas', args: {} };
  if (/\b(?:meu dia|minha agenda|o que (?:eu )?tenho (?:pra|para) (?:hoje|fazer hoje)|resumo do dia)\b/.test(n) && !/^abr/.test(n)) return { acao: 'meu_dia', args: {} };

  if (/^(?:desfaz|desfaca|desfazer|volta atras)(?: isso| a ultima)?$/.test(n)) return { acao: 'desfazer', args: {} };

  const ajuste = interpretarAjuste(texto, recente);
  if (ajuste) return ajuste;

  const agente = /^(?:pede|peca|manda|fala|diz)(?: isso)? (?:pro|para o|ao|pra o) (claude(?: code)?|open ?code)\b[ ,:]*/.exec(n);
  if (agente) {
    const pedido = limparPontas(texto.slice(agente[0].length)).replace(/^(?:para|pra|que) /i, '');
    if (pedido) return { acao: 'mandar_servico', args: { pedido, agente: agente[1]!.startsWith('claude') ? 'claude-code' : 'opencode' } };
  }

  const fato = depois(/^(?:lembra|lembre(?:-se)?|guarda|guarde|memoriza|grava)(?: na memoria)?(?: de)? que\b/);
  if (fato && !extrairQuando(fato, agora)) return { acao: 'lembrar_fato', args: { texto: fato } };
  const esquece = depois(/^(?:esquece|esqueca)(?: que| de que)\b/);
  if (esquece) return { acao: 'esquecer_fato', args: { texto: esquece } };

  const cancelar = /^(?:cancela|cancelar|desmarca|desmarcar|apaga|apagar) (?:o |a |meu |minha )?(lembrete|tarefa|compromisso|reuniao)\b(?: (?:de|do|da|com))?/.exec(n);
  if (cancelar) {
    const alvo = limparPontas(texto.slice(cancelar[0].length));
    if (alvo) {
      if (cancelar[1] === 'lembrete') return { acao: 'cancelar_lembrete', args: { texto: alvo } };
      if (cancelar[1] === 'tarefa') return { acao: 'apagar_tarefa', args: { texto: alvo } };
      return { acao: 'cancelar_compromisso', args: { titulo: alvo } };
    }
  }

  const marcar = depois(/^(?:marca|marque|marcar|agenda|agende|agendar)\b(?: (?:um|uma|o|a))?(?: compromisso(?: de)?)?/);
  if (marcar) {
    const q = extrairQuando(marcar, agora);
    const titulo = q && limparPontas(q.resto.replace(/\s+(?:para|pra|às|as|no|na)$/i, ''));
    if (q && titulo) return { acao: 'criar_compromisso', args: { titulo: titulo[0]!.toUpperCase() + titulo.slice(1), inicio: q.quando.toISOString() } };
  }

  const arquivo = depois(/^(?:acha|ache|encontra|encontre|procura|procure|busca|busque)(?: (?:o|a|os|as|meu|minha|um|uma))? (?:arquivo|documento|pdf|planilha|foto|video)s?\b(?: (?:de|do|da|sobre|chamado|chamada))?/);
  if (arquivo) return { acao: 'buscar_arquivos', args: { termo: arquivo } };

  const lembrar = depois(/^(?:me lembr[ae]|lembra(?:-me| me)?|cri[ae] (?:um )?lembrete|lembrete|me avis[ae])\b/);
  if (lembrar !== null) {
    const q = extrairQuando(lembrar, agora);
    const cru = q?.resto ?? lembrar;
    const o = limparPontas(cru.replace(/^(?:(?:de|para|pra|que|do|da)\s+)+/i, '').replace(/\s+(?:de|para|pra|às|as|no|na)$/i, ''));
    // Sem horário a ferramenta pergunta quando: não adianta chutar.
    return { acao: 'criar_lembrete', args: { texto: o || 'Lembrete', ...(q ? { quando: q.quando.toISOString() } : {}), ...(q?.repetir ? { repetir: q.repetir } : {}) } };
  }
  if (/\b(?:meus|quais|listar?|mostra)\b.*\blembretes\b/.test(n)) return { acao: 'listar_lembretes', args: {} };

  const feita = depois(/^(?:conclui(?:r)?|termin(?:ei|ar)|marca(?:r)?(?: como)? (?:feita|concluida)|risca(?:r)?|ja fiz)\b(?: a)?(?: tarefa)?(?: de)?/);
  if (feita) return { acao: 'concluir_tarefa', args: { texto: feita } };
  const tarefa = depois(/^(?:cri[ae]|adicion[ae]|anot[ae]|coloc[ae]|bot[ae]|nova)(?: (?:uma|a|na lista))?(?: nova)? tarefas?\b(?: (?:de|para|pra))?/);
  if (tarefa) return { acao: 'criar_tarefa', args: { texto: tarefa } };
  if (/\b(?:minhas|quais|listar?|mostra)\b.*\btarefas\b|\bo que falta fazer\b/.test(n)) return { acao: 'listar_tarefas', args: {} };
  if (/\b(?:minhas|quais|listar?|mostra|le)\b.*\bnotas\b/.test(n)) return { acao: 'ler_notas', args: {} };
  const nota = depois(/^(?:anot[ae](?: ai| isso)?|tom[ae] nota|escrev[ae] uma nota)\b(?: (?:pra|para) (?:mim|gente|a gente|nos)\b)?(?: que\b| de\b)?/);
  if (nota) return { acao: 'anotar', args: { texto: nota } };

  if (
    /\b(?:estado|status|saude) (?:do|da|de) (?:pc|computador|maquina|placa)\b|\bcomo (?:esta|ta) (?:o |a |meu |minha )*(?:pc|computador|maquina|placa)\b/.test(n) ||
    /\b(?:quanto|quanta|qual)\b.*\b(?:memoria|ram|placa|gpu|cpu|disco|espaco|vram)\b/.test(n)
    // O reconhecimento de voz troca "está" por "este é" e parecidos.
    || /^como (?:e que )?(?:esta|este e|ta|anda|vai)(?: o)? (?:meu |este )?(?:pc|computador)$/.test(n)
  ) return { acao: 'estado_pc', args: {} };

  const busca = depois(new RegExp(`^${PODE}(?:pesquis(?:[ae]|ar)|busc(?:[ae]|ar)|procur(?:[ae]|ar))\\b`));
  if (busca) {
    // "agora" fica: em "pesquisa o que está passando agora", ele muda a busca.
    const termo = semGentileza(limparPontas(semGentileza(busca, true).replace(/^(?:(?:no google|na internet)(?=\s|$)\s*)?(?:(?:por|sobre)\s+)?/i, '')), true);
    if (termo) return { acao: 'pesquisar', args: { termo } };
  }

  const abrir = depois(new RegExp(`^${PODE}(?:abr(?:[ae]|ir)|inici(?:[ae]|ar)|execut(?:[ae]|ar)|entr(?:[ae]|ar) n[oa])\\b`));
  if (abrir) {
    const resto = semGentileza(abrir);
    // O espaço depois do artigo é obrigatório: sem ele, "OBS" virava "BS" e "aí" virava "í".
    const alvo = limparPontas(resto.replace(/^(?:(?:o|a|os|as|meu|minha)\s+)?(?:(?:site|programa|aplicativo|app)\s+(?:d[oa]\s+)?)?/i, ''));
    const chave = normalizar(alvo);
    if (Object.hasOwn(SITES, chave)) return { acao: 'abrir_site', args: { site: chave } };
    if (alvo) return { acao: 'abrir_programa', args: { nome: alvo } };
  }
  return null;
}

const VERBO = 'abr[ae]|cri[ae]|anot[ae]|pesquis[ae]|busc[ae]|procur[ae]|marca|agenda|me lembr[ae]|lembr[ae]|mand[ae]|ped[ae]|conclui|cancela|desmarca|adicion[ae]|diz|fala|mostra|le|(?:coloca|muda|troca|aumenta|abaixa|diminui|deixa)(?=.*\\b(?:voz|volume|cor|nome)\\b)';

/**
 * "abre o YouTube e me lembra de gravar às 15h" são dois pedidos. Só divide quando TODAS as partes
 * são entendidas por regra; se sobrar alguma, a frase inteira vai para a IA.
 */
export function interpretarVarios(entrada: string, agora: Date, recente = false): Pedido[] | null {
  const frases = entrada.split(/(?<=[.?!;])\s+/).filter((f) => f.trim());
  if (frases.length > 1) {
    const cada = frases.map((f) => juntas(f, agora, recente));
    if (cada.every((c): c is Pedido[] => c !== null)) return cada.flat();
    // O resto só pode ser ignorado se já estiver dentro do pedido, como em uma nota de duas frases.
    const tudo = juntas(entrada, agora, recente);
    const fim = normalizar(frases.at(-1)!).split(' ').at(-1)!;
    return tudo?.some((p) => Object.values(p.args).some((v) => typeof v === 'string' && normalizar(v).endsWith(fim))) ? tudo : null;
  }
  const pedidos = juntas(entrada, agora, recente);
  // Uma consulta simples dentro de uma frase comprida quase sempre é parte de um pedido maior.
  if (pedidos?.length === 1 && !Object.keys(pedidos[0]!.args).length && normalizar(entrada).split(' ').length > 10) return null;
  return pedidos;
}

function juntas(entrada: string, agora: Date, recente: boolean): Pedido[] | null {
  const n = normalizar(entrada.normalize('NFC'));
  const cortes = [...n.matchAll(new RegExp(`(?:,| e|,? depois|,? e depois) (?=(?:${VERBO})\\b)`, 'g'))];
  const partes: string[] = [];
  let inicio = 0;
  for (const c of cortes) {
    partes.push(entrada.normalize('NFC').slice(inicio, c.index));
    inicio = c.index + c[0].length;
  }
  partes.push(entrada.normalize('NFC').slice(inicio));
  const pedidos = partes.map((p) => interpretar(p, agora, recente));
  return pedidos.every((p): p is Pedido => p !== null) ? pedidos : null;
}
