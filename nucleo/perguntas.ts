import { esquema } from './esquema';
import { normalizar } from './texto';

/** A IA para no meio do trabalho e pergunta, com opções para clicar, digitar ou falar. */
export const PERGUNTAR = 'perguntar_com_opcoes';
export const MAX_PERGUNTAS = 4;
const MAX_OPCOES = 6;
const MAX_NOME = 80;
const MAX_DETALHE = 200;
export const MAX_RESPOSTA = 2000;

export interface Opcao { nome: string; detalhe?: string }
export interface Pergunta { pergunta: string; opcoes: Opcao[]; /** Dá para marcar mais de uma. */ varias?: true }
/** `escolhidas` são os nomes das opções. `disse`, o que a pessoa escreveu ou falou além disso. Nulo: ela deixou para a IA decidir. */
export type Escolha = { escolhidas: string[]; disse?: string } | null;

export const PARAMETROS_DA_PERGUNTA = esquema({
  pergunta: { type: 'string', maxLength: 300, description: 'Uma pergunta só, curta' },
  opcoes: { type: 'string', maxLength: 2000, description: 'De 2 a 6, uma por linha, a que você recomenda primeiro. Depois de dois-pontos, o que muda com ela. Sem "outra"' },
  varias: { type: 'boolean', description: 'true se dá para marcar mais de uma' },
}, ['pergunta', 'opcoes']);

const cortar = (t: string, max: number): string => (t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t);
const MARCA = /^(?:[-*•]|\[[ x]?\]|\(?\d{1,2}[.)]|[a-f]\))\s+/i;
/** O app já oferece as duas: a resposta livre e deixar a IA decidir. */
const SOBRA = /^(?:outr[ao]s?|nenhuma(?: das anteriores)?|outra (?:opcao|resposta)|(?:qualquer )?outra coisa(?: que .{1,40})?|voce (?:escolhe|decide))$/;

/** Uma opção por linha. Alguns modelos mandam a lista como JSON, ou tudo na mesma linha. */
export function lerOpcoes(texto: string): Opcao[] {
  let linhas = texto.replace(/\\n/g, '\n').split('\n');
  if (/^\s*\[\s*"/.test(texto)) try { const l: unknown = JSON.parse(texto); if (Array.isArray(l)) linhas = l.filter((x): x is string => typeof x === 'string'); } catch { /* não era JSON */ }
  if (linhas.filter((l) => l.trim()).length === 1) linhas = (linhas.find((l) => l.trim()) ?? '').split(/\s*[;|]\s*/);
  // Uma IA pequena repete a pergunta na primeira linha, e ela virava um botão.
  const cheias = linhas.filter((l) => l.trim());
  if (cheias.length > 2 && /\?\W*$/.test(cheias[0]!) && !cheias.slice(1).some((l) => /\?\W*$/.test(l))) linhas = cheias.slice(1);
  const vistas = new Set<string>();
  const opcoes: Opcao[] = [];
  for (const linha of linhas) {
    const limpa = linha.trim().replace(MARCA, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
    // O endereço "https://..." também tem dois-pontos.
    const corte = /:\s/.exec(limpa)?.index ?? -1;
    const nome = cortar((corte > 0 ? limpa.slice(0, corte) : limpa.replace(/:$/, '')).trim(), MAX_NOME);
    const chave = normalizar(nome);
    if (!chave || SOBRA.test(chave) || vistas.has(chave)) continue;
    vistas.add(chave);
    const detalhe = corte > 0 ? cortar(limpa.slice(corte + 1).trim(), MAX_DETALHE) : '';
    opcoes.push({ nome, ...(detalhe ? { detalhe } : {}) });
  }
  return opcoes.slice(0, MAX_OPCOES);
}

/** O título do cartão já ganha um ponto de interrogação no fim. */
export const semInterrogacao = (t: string): string => t.trim().replace(/\s+/g, ' ').replace(/[?:.\s]+$/, '');

/** Para onde não há botões: a lista com números. */
export const opcoesEmLinhas = (opcoes: readonly Opcao[]): string => opcoes.map((o, i) => `${i + 1}. ${o.nome}${o.detalhe ? `: ${o.detalhe}` : ''}`).join('\n');

/** "Qual cor? Azul, verde ou roxo." */
export function perguntaFalada(titulo: string, opcoes: readonly Opcao[]): string {
  const nomes = opcoes.map((o) => o.nome.replace(/\s*\([^)]*\)/g, '').trim() || o.nome);
  return `${semInterrogacao(titulo)}? ${nomes.slice(0, -1).join(', ')} ou ${nomes.at(-1)}?`;
}

const ORDEM: Record<string, number> = {
  um: 1, uma: 1, primeiro: 1, primeira: 1, dois: 2, duas: 2, segundo: 2, segunda: 2, tres: 3, terceiro: 3, terceira: 3,
  quatro: 4, quarto: 4, quarta: 4, cinco: 5, quinto: 5, quinta: 5, seis: 6, sexto: 6, sexta: 6,
};
const DECIDE_VOCE = /^(?:(?:pode )?(?:escolh[ea]r?|decid(?:[ea]|ir))(?: (?:voce|tu|ai))?|voce (?:que )?(?:escolhe|decide|sabe)|tanto faz|qualquer (?:um|uma)|(?:pode ser )?qualquer (?:um|uma)|(?:o|a) que (?:voce )?(?:achar|quiser)(?: melhor)?|pular?|pula(?: essa)?|nao sei)(?: por favor| pfv?)?$/;
const NEGA = /\b(?:nao|nem|menos|exceto|tirando|sem|nenhum|nenhuma)\b/;
const ENCHE = /\b(?:eu|quero|queria|prefiro|acho|que|vai|vamos|pode|ser|de|da|do|com|na|no|a|o|as|os|e|opcao|opcoes|numero|escolho|escolha|essa|esse|mesmo|por|favor|pfv?|sim|entao|bom|ok|menoli)\b/g;
const semEnchimento = (t: string): string => t.replace(ENCHE, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const contem = (onde: string, oque: string): boolean => oque !== '' && ` ${onde.replace(/[^a-z0-9]+/g, ' ')} `.includes(` ${oque.replace(/[^a-z0-9]+/g, ' ').trim()} `);

/** O que a pessoa digitou ou falou. Na dúvida, vai do jeito que ela disse, e a IA entende. */
export function lerEscolha(texto: string, { opcoes, varias }: Pick<Pergunta, 'opcoes' | 'varias'>): Escolha {
  const disse = texto.trim().slice(0, MAX_RESPOSTA);
  const t = normalizar(disse).replace(/[.!,;]+$/g, '').trim();
  if (!t || DECIDE_VOCE.test(t)) return null;
  const livre = { escolhidas: [], disse };
  const igual = opcoes.find((o) => normalizar(o.nome) === t);
  if (igual) return { escolhidas: [igual.nome] };
  if (varias && /^(?:todas?|todos|as duas|os dois|ambas|ambos|tudo)$/.test(semEnchimento(t))) return { escolhidas: opcoes.map((o) => o.nome) };
  if (/^(?:a |o )?(?:ultim[ao])(?: opcao)?$/.test(t)) return { escolhidas: [opcoes.at(-1)!.nome] };
  // "2", "a segunda", "1 e 3". Com mais palavras no meio, pode ser outra coisa.
  const partes = semEnchimento(t).split(' ').filter(Boolean);
  const numeros = partes.map((p) => (/^\d{1,2}$/.test(p) ? Number(p) : ORDEM[p] ?? 0));
  if (partes.length && numeros.every((n) => n >= 1 && n <= opcoes.length) && (varias || new Set(numeros).size === 1)) return { escolhidas: [...new Set(numeros)].sort((a, b) => a - b).map((n) => opcoes[n - 1]!.nome) };
  if (NEGA.test(t) && !opcoes.some((o) => NEGA.test(normalizar(o.nome)))) return livre;
  // O nome curto, sem o que vem entre parênteses: "azul" serve para "Azul (recomendado)".
  const nomes = opcoes.map((o) => ({ nome: o.nome, curto: normalizar(o.nome.replace(/\s*\([^)]*\)/g, '')).trim() || normalizar(o.nome) }));
  const ditas = nomes.filter((n) => contem(t, n.curto));
  // "Azul claro" também contém "azul": vale a mais comprida.
  const firmes = ditas.filter((n) => !ditas.some((m) => m !== n && contem(m.curto, n.curto)));
  const miolo = semEnchimento(t);
  const pedaco = firmes.length ? [] : nomes.filter((n) => miolo.length >= 3 && contem(n.curto, miolo));
  const achadas = firmes.length ? firmes : pedaco;
  if (!achadas.length || (!varias && achadas.length > 1)) return livre;
  // "Azul, mas com a borda verde": a escolha vale, e o resto também chega.
  const resto = semEnchimento(achadas.reduce((s, n) => s.replace(n.curto, ' '), t));
  return { escolhidas: achadas.map((n) => n.nome), ...(firmes.length && resto ? { disse } : {}) };
}

/** O que a IA lê depois da resposta. */
export function contarEscolha(e: Escolha, motivo: 'pulou' | 'tempo' = 'pulou'): string {
  if (!e) return `${motivo === 'tempo' ? 'A pessoa não respondeu a tempo.' : 'A pessoa deixou você decidir.'} Não pergunte isso de novo: siga pela opção mais fácil de desfazer e diga, no fim, qual foi.`;
  const escolheu = e.escolhidas.length ? `A pessoa escolheu: ${e.escolhidas.join('; ')}.` : '';
  return [escolheu, e.disse ? `${escolheu ? 'Ela disse' : 'A pessoa respondeu'}: "${e.disse}"` : ''].filter(Boolean).join(' ');
}

/** Uma linha só, para o passo na tela e para a memória da conversa. */
export const resumoDaEscolha = (e: Escolha): string => (e ? cortar((e.disse ?? e.escolhidas.join(', ')).replace(/\s+/g, ' '), 120) : '');

/** O que a tela manda: as opções marcadas, pela posição, e o que a pessoa escreveu. */
export interface RespostaDada { marcadas?: number[]; resposta?: string }
/** Confere o que chegou de fora. Nada que preste vira "decide você". */
export function lerRespostaDada(m: { marcadas?: unknown; resposta?: unknown }): RespostaDada {
  const marcadas = Array.isArray(m.marcadas) ? [...new Set(m.marcadas)].filter((n): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < MAX_OPCOES) : [];
  const resposta = typeof m.resposta === 'string' ? m.resposta.trim().slice(0, MAX_RESPOSTA) : '';
  return { ...(marcadas.length ? { marcadas } : {}), ...(resposta ? { resposta } : {}) };
}

export function escolhaDada(p: Pergunta, { marcadas = [], resposta }: RespostaDada): Escolha {
  const nomes = marcadas.slice(0, p.varias ? MAX_OPCOES : 1).sort((a, b) => a - b).flatMap((n) => p.opcoes[n]?.nome ?? []);
  if (nomes.length) return { escolhidas: nomes, ...(resposta ? { disse: resposta } : {}) };
  return resposta ? lerEscolha(resposta, p) : null;
}

/** Para a IA deste PC, que não tem a ferramenta. */
export const TERMINE_COM_OPCOES = 'Se faltar uma escolha da pessoa que muda o resultado, faça uma pergunta só: uma lista numerada com 2 a 4 respostas prontas e curtas, a que você recomenda primeiro, e no fim "Qual você prefere?". Detalhe pequeno você escolhe e conta.';

/** O que uma resposta em texto deixou para a pessoa escolher. */
export interface ParaEscolher { nomes: string[]; /** "Quais você quer?": dá para marcar mais de uma. */ varias?: true }
/** Um item comprido é um parágrafo do texto, e não uma opção. */
const MAX_ITEM = 320;
const ITEM = /^ {0,3}(?:\d{1,2}[.)]|[a-f]\)|[-*•])\s+(\S.*)$/i;
/** Perguntas de escolher. "Entendeu?" depois de uma lista não é uma. */
const ESCOLHER = /\b(?:qual|quais|prefere|preferem|escolh\w+|por onde|(?:o que|como) (?:voce )?(?:quer|prefere|gostaria))\b/;

/** "Me diz qual desses se encaixa, e eu monto." também é uma. */
const PEDE_ESCOLHA = /\b(?:me )?(?:diz|diga|fala|fale|conta|conte|responde|responda)(?: pra mim| para mim| so)? (?:qua(?:l|is)|o que (?:serve|combina|voce prefere))\b|\bescolh[ae] (?:um|uma|o|a|qual|entre)\b/;

/** A IA deste PC não tem a ferramenta de perguntar: ela escreve a lista e termina perguntando. Nulo quando a lista é só parte do texto. */
export function paraEscolher(texto: string): ParaEscolher | null {
  const linhas = texto.replace(/\r/g, '').trimEnd().split('\n');
  const pergunta = normalizar((linhas.pop() ?? '').replace(/[*_`]+/g, '')).trim();
  if (pergunta.length > 240 || ITEM.test(pergunta) || !(/\?$/.test(pergunta) ? ESCOLHER.test(/[^.!?]*\?$/.exec(pergunta)![0]) : PEDE_ESCOLHA.test(pergunta))) return null;
  while (linhas.length && !linhas.at(-1)!.trim()) linhas.pop();
  const itens: string[] = [];
  for (let linha = linhas.pop(); linha !== undefined; linha = linhas.pop()) {
    const item = ITEM.exec(linha)?.[1];
    if (item) itens.unshift(item.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/`+/g, '').replace(/\s+[—–-]\s+/, ': ').trim());
    // Linha vazia entre os itens, ou a continuação de um deles.
    else if (linha.trim() && !/^\s{2,}/.test(linha)) break;
  }
  if (itens.length < 2 || itens.length > MAX_OPCOES || itens.some((x) => x.length > MAX_ITEM || /\?\W*$/.test(x))) return null;
  const nomes = lerOpcoes(itens.join('\n')).map((o) => o.nome);
  // "Outra", no fim, sai. Se saiu uma do meio, o número do botão não seria o da lista.
  if (nomes.length < 2 || lerOpcoes(itens.slice(0, nomes.length).join('\n')).length !== nomes.length) return null;
  return { nomes, ...(/\bquais\b/.test(pergunta) ? { varias: true as const } : {}) };
}

/**
 * O que vai para a conversa quando a pessoa clica. Só o número: o texto da opção foi a IA que escreveu, talvez com algo
 * que leu em uma página, e não pode virar um pedido com as palavras da pessoa.
 */
export function escolhi(quais: readonly number[]): string {
  const n = [...quais].sort((a, b) => a - b).map((x) => x + 1);
  return n.length === 1 ? `Escolhi a opção ${n[0]}.` : `Escolhi as opções ${n.slice(0, -1).join(', ')} e ${n.at(-1)}.`;
}
