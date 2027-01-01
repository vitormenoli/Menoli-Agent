import { extrairQuando } from './datas';
import { falarGatilho, gatilhoDoDisco, lerGatilho, oQueAconteceu, type Gatilho } from './gatilhos';
import { interpretar, type Pedido } from './intencoes';
import { limparPontas, normalizar, semGentileza } from './texto';
import type { Rotina } from './tipos';

export const MAX_ROTINAS = 40;
export const MAX_PASSOS = 15;
const MAX_ESPERA = 5 * 60_000;

export interface Agenda { /** "08:00" */ hora: string; /** 0 é domingo. */ dias: number[] }

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const UM_DIA = '(?:domingo|segunda|terca|quarta|quinta|sexta|sabado)s?(?:[- ]feiras?)?';
const REPETE: Array<[RegExp, (achado: string) => number[]]> = [
  [/\b(?:de |toda )?segunda(?:[- ]feira)? (?:a|ate) (?:a )?sexta(?:[- ]feira)?\b|\b(?:em |nos |todos? (?:os )?)?dias? (?:uteis|util|de semana)\b|\bdurante a semana\b/, () => [1, 2, 3, 4, 5]],
  [/\b(?:todo|todos os|nos|aos) (?:fim|fins|final|finais) de semana\b/, () => [0, 6]],
  [/\b(?:todo santo dia|todo dia|todos os dias|diariamente)\b(?! \d{1,2}\b(?! ?(?:h\b|horas?\b|:)))/, () => [0, 1, 2, 3, 4, 5, 6]],
  [new RegExp(`\\b(?:toda|todo|todas as|todos os|nas|aos) ${UM_DIA}(?:(?:,| e|, e) (?:(?:toda|todo|nas|aos) )?${UM_DIA})*\\b`), (t) => DIAS.flatMap((d, i) => (t.includes(normalizar(d)) ? [i] : []))],
];

/** "todo dia às 8", "de segunda a sexta às 9h30": o que se repete, a hora e o resto da frase. Sem dia repetido ou sem hora, devolve null. */
export function extrairAgenda(original: string, agora: Date): (Agenda & { resto: string }) | null {
  const texto = original.normalize('NFC');
  const n = normalizar(texto);
  for (const [re, dias] of REPETE) {
    const m = re.exec(n);
    if (!m) continue;
    const semDias = `${texto.slice(0, m.index)} ${texto.slice(m.index + m[0].length)}`;
    const q = /\b(?:hoje|amanha|daqui)\b/.test(normalizar(semDias)) ? null : extrairQuando(semDias, agora);
    if (!q) return null;
    const dois = (x: number) => String(x).padStart(2, '0');
    return { hora: `${dois(q.quando.getHours())}:${dois(q.quando.getMinutes())}`, dias: dias(m[0]), resto: q.resto };
  }
  return null;
}

const falarHora = (hora: string): string => {
  const [h, m] = hora.split(':').map(Number) as [number, number];
  return h === 0 && !m ? 'à meia-noite' : `${h === 1 ? 'à' : 'às'} ${h}h${m ? String(m).padStart(2, '0') : ''}`;
};

/** "todo dia às 8h", "de segunda a sexta às 9h30", "toda segunda e quarta às 7h" */
export function falarAgenda({ hora, dias }: Agenda): string {
  const chave = dias.join('');
  const nomes = dias.map((d) => DIAS[d]!);
  const quais = dias.length === 7 ? 'todo dia' : chave === '12345' ? 'de segunda a sexta' : chave === '06' ? 'sábado e domingo'
    : `${dias[0] === 0 || dias[0] === 6 ? 'todo' : 'toda'} ${nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}` : nomes[0]}`;
  return `${quais} ${falarHora(hora)}`;
}

/** Quando ela roda sozinha, para falar e para mostrar. Vazio se só roda a pedido. */
export const quandoRoda = (r: Rotina): string => { const a = agendaDe(r); return a ? falarAgenda(a) : r.gatilho ? falarGatilho(r.gatilho) : ''; };

export const agendaDe = (r: Rotina): Agenda | null => (r.hora && r.dias?.length ? { hora: r.hora, dias: r.dias } : null);

/** O dia no horário local, para saber se a rotina já rodou hoje. */
export const diaLocal = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Quantos milissegundos se passaram do horário de hoje. Negativo se ainda não chegou, null se não é hoje ou já rodou. */
export function atrasoDeHoje(r: Pick<Rotina, 'ligada' | 'hora' | 'dias' | 'ultima'>, agora: Date): number | null {
  if (!r.ligada || !r.hora || !r.dias?.includes(agora.getDay()) || r.ultima === diaLocal(agora)) return null;
  const [h, m] = r.hora.split(':').map(Number) as [number, number];
  const marcada = new Date(agora);
  marcada.setHours(h, m, 0, 0);
  return agora.getTime() - marcada.getTime();
}

/** Começo de um passo que ele não repete: só mostra e espera. */
export const SO_A_PESSOA = 'faça você:';
const DA_PESSOA = /^\s*fa(?:ça|ca|z) voc[êe]\s*:\s*(\S.*)$/iu;

export type PassoLido = { tipo: 'manual'; texto: string } | { tipo: 'pedido'; pedido: Pedido } | { tipo: 'dizer'; texto: string } | { tipo: 'esperar'; ms: number };

/** Um passo que as regras já entendem. "ajuda" e "desfaz" não servem: dependem do que veio antes. */
export const passoPronto = (pedidos: Pedido[] | null): Pedido[] | null => (pedidos?.length && !pedidos.some((p) => ['ajuda', 'desfazer'].includes(p.acao)) ? pedidos : null);

/** Entende um passo sem IA. Devolve null quando só uma IA daria conta. */
export function lerPasso(passo: string, agora: Date): PassoLido | null {
  const daPessoa = DA_PESSOA.exec(passo.normalize('NFC'));
  if (daPessoa) return { tipo: 'manual', texto: daPessoa[1]!.trim() };
  const t = semGentileza(passo, true);
  const n = normalizar(t);
  const espera = /^(?:esper[ae]|aguard[ae]) (.+)$/.exec(n);
  if (espera) {
    const q = extrairQuando(`daqui a ${espera[1]!}`, agora);
    const ms = q && !q.resto ? q.quando.getTime() - agora.getTime() : 0;
    return ms > 0 && ms <= MAX_ESPERA ? { tipo: 'esperar', ms } : null;
  }
  const pedido = interpretar(t, agora);
  if (pedido && passoPronto([pedido])) {
    const nome = pedido.acao === 'abrir_programa' ? String(pedido.args.nome) : '';
    // "OBS e faz um café" não é nome de programa.
    return /[,;]| e /i.test(nome) || nome.split(' ').length > 5 ? null : { tipo: 'pedido', pedido };
  }
  const dizer = /^(?:me )?(?:diz|diga|fala|fale)\b[\s,:]*/.exec(n);
  if (dizer && t.length > dizer[0].length) {
    const resto = limparPontas(t.slice(dizer[0].length));
    const consulta = interpretar(resto, agora);
    if (consulta && ['que_horas', 'meu_dia', 'estado_pc', 'listar_tarefas', 'listar_lembretes'].includes(consulta.acao)) return { tipo: 'pedido', pedido: consulta };
    return { tipo: 'dizer', texto: t.slice(dizer[0].length).replace(/^que\s+/i, '').trim() + (/[!?.]+(?=\s*$)/.exec(passo)?.[0] ?? '') };
  }
  return null;
}

/** "abre o OBS, o Discord e volume 30%" vira três passos. Se sobrar algo sem sentido, devolve null e a IA separa. */
export function separarPassos(original: string, agora: Date): string[] | null {
  const t = limparPontas(original.normalize('NFC'));
  if (!t) return null;
  const pedacos: Array<[number, number]> = [];
  let inicio = 0;
  for (const m of t.matchAll(/(?:\s*[,;.!?]+\s+(?:e\s+)?|\s+e\s+|\s+(?=depois\s|em seguida\s|por fim\s))(?:(?:depois|em seguida|por fim|aí)\s+)?/gi)) {
    if (m.index > inicio) pedacos.push([inicio, m.index]);
    inicio = m.index + m[0].length;
  }
  pedacos.push([inicio, t.length]);
  if (pedacos.length > 2 * MAX_PASSOS) return null;
  // O melhor jeito de cortar até cada ponto: o que dá mais passos, todos com sentido.
  const melhor: Array<string[] | null> = [[]];
  for (let fim = 1; fim <= pedacos.length; fim++) {
    melhor[fim] = null;
    for (let ini = 0; ini < fim; ini++) {
      const antes = melhor[ini];
      if (!antes || (melhor[fim] && antes.length + 1 <= melhor[fim]!.length)) continue;
      let parte = t.slice(pedacos[ini]![0], pedacos[fim - 1]![1]);
      // "abre o OBS e o Discord": o segundo herda o verbo.
      if (/^(?:o|a)\s/i.test(parte) && /^abr/i.test(antes.at(-1) ?? '')) parte = `abre ${parte}`;
      if (lerPasso(parte, agora)) melhor[fim] = [...antes, parte];
    }
  }
  const passos = melhor[pedacos.length]!;
  return passos?.length && passos.length <= MAX_PASSOS ? passos : null;
}

const aspas = (t: string): string => limparPontas(t.replace(/["“”'‘’«»]/g, ''));

/** "modo live, abre o OBS e o Discord": o menor nome que deixa o resto fazer sentido. */
function nomeEPassos(texto: string, agora: Date): { nome: string; passos: string[] } | null {
  const todos = [...texto.matchAll(/\s+/g)].slice(0, 6);
  // "Bom dia que me diz o clima": o nome vai até o "que", a vírgula ou os dois-pontos, e não até a primeira palavra.
  const marcados = todos.filter((e) => /[,:;]$/.test(texto.slice(0, e.index)) || /^\s+que\s/i.test(texto.slice(e.index)));
  const espacos = marcados.length ? marcados : todos;
  for (const e of espacos) {
    const nome = aspas(texto.slice(0, e.index));
    const resto = texto.slice(e.index).replace(/^[\s,:;.-]*(?:(?:e|que|com|para|pra|você|vc|eu quero que você|faz|faça|faz isso|é pra|é para)[\s,:]+)*/i, '');
    const passos = nome.length >= 2 ? separarPassos(resto, agora) : null;
    if (passos) return { nome, passos };
  }
  return null;
}

const ME_AVISA = /^(?:me )?(?:avis[ae]|notifi(?:ca|que))(?: disso| por favor)?$/i;
/** "quando eu abrir o OBS, fecha o Discord": o acontecimento vai até o primeiro lugar em que os dois lados fazem sentido. */
function gatilhoEPassos(t: string, agora: Date): { gatilho: Gatilho; passos: string[] } | null {
  const cortes = [...t.matchAll(/\s*[,:;]\s*|\s+/g)].slice(1, 14);
  for (const c of [...cortes.filter((x) => x[0].trim()), ...cortes.filter((x) => !x[0].trim())]) {
    const gatilho = lerGatilho(t.slice(0, c.index));
    const passos = gatilho && separarPassos(t.slice(c.index + c[0].length).replace(/^(?:(?:você|vc|entao|então|já|ja|aí|eu quero que você)[\s,]+)+/i, ''), agora);
    if (passos) return { gatilho, passos: passos.map((p) => (ME_AVISA.test(p) ? `diz ${oQueAconteceu(gatilho)}` : p)) };
  }
  return null;
}
const nomeDoGatilho = ({ tipo, alvo }: Gatilho): string => (tipo === 'abriu' ? `${alvo} aberto` : tipo === 'fechou' ? `${alvo} fechado` : tipo === 'chegou' ? `arquivo em ${alvo}` : tipo === 'ligou' ? 'ao ligar' : 'de volta ao PC').slice(0, 40);

const ROTINA = '(?:(?:a|o|minha|essa|esta) )*rotina (?:chamada |com o nome (?:de )?)?';

/** Entende os pedidos sobre rotinas na frase inteira, antes de ela ser dividida em partes. */
export function pedidoDeRotina(entrada: string, agora: Date): Pedido | null {
  const t = semGentileza(entrada.normalize('NFC'), true);
  const n = normalizar(t);
  if (/^(?:(?:me )?(?:diz|fala|mostra|lista|le) |quais (?:sao )?|que )?(?:(?:as|minhas) )*rotinas(?: (?:que )?(?:eu )?(?:tenho|existem|salvei))?$/.test(n)) return { acao: 'listar_rotinas', args: {} };

  const agenda = extrairAgenda(t, agora);
  const base = agenda ? agenda.resto : t;
  const nb = normalizar(base);
  const quando = agenda ? falarAgenda(agenda) : '';
  const depois = (re: string): string | null => {
    const m = new RegExp(`^${re}`).exec(nb);
    const resto = m && aspas(base.slice(m[0].length)).replace(/\s+(?:agora|pra|para)$/i, '');
    return resto || null;
  };
  const rodar = depois(`(?:rod|execut|ativ|inici|comec|faz|faca|dispar)\\w* ${ROTINA}`);
  if (rodar) return agenda ? { acao: 'agendar_rotina', args: { nome: rodar, quando } } : { acao: 'rodar_rotina', args: { nome: rodar } };
  const agendar = agenda && depois(`(?:agend|marc|program|mud|troc|coloc|pass)\\w* ${ROTINA}`);
  if (agendar) return { acao: 'agendar_rotina', args: { nome: agendar, quando } };
  if (!agenda) {
    const pausar = depois(`(?:paus|suspend|desativ|deslig)\\w* ${ROTINA}`);
    if (pausar) return { acao: 'agendar_rotina', args: { nome: pausar, quando: 'nunca' } };
    const voltar = depois(`(?:retom|volt|reativ|relig)\\w* (?:com )?${ROTINA}`);
    if (voltar) return { acao: 'agendar_rotina', args: { nome: voltar, quando: 'voltar' } };
    const apagar = depois(`(?:apag|exclu|remov|delet|cancel|tir)\\w* ${ROTINA}`);
    if (apagar) return { acao: 'apagar_rotina', args: { nome: apagar } };
  }

  const nova = depois('(?:cri|faz|faca|mont|salv|adicion)\\w* (?:(?:uma|a|outra) )?(?:nova )?rotina(?: nova)?\\b[ ,:]*(?:(?:chamada|com o nome(?: de)?|de nome|que se chama|(?:pra|para) quando eu (?:disser|falar))\\b ?)?')
    ?? depois('(?:quando|sempre que|toda vez que) (?:eu )?(?:te )?(?:disser|falar|pedir|chamar|mandar)\\b[ ,:]*');
  const salvar = (nome: string, passos: string[]): Pedido => ({ acao: 'salvar_rotina', args: { nome, passos: passos.join('\n'), ...(quando ? { quando } : {}) } });
  if (nova) {
    const r = nomeEPassos(nova, agora);
    return r && salvar(r.nome, r.passos);
  }
  if (!agenda) {
    const g = gatilhoEPassos(t, agora);
    // Só um aviso, e só desta vez: isso o vigia já faz, e ele confere se o programa está aberto.
    if (g?.gatilho.umaVez && g.gatilho.tipo === 'fechou' && g.passos.length === 1 && g.passos[0] === `diz ${oQueAconteceu(g.gatilho)}`) return { acao: 'vigiar', args: { tipo: 'programa', alvo: g.gatilho.alvo } };
    return g && { acao: 'salvar_rotina', args: { nome: nomeDoGatilho(g.gatilho), passos: g.passos.join('\n'), quando: falarGatilho(g.gatilho) } };
  }
  // "Todo dia às 8, abre o Discord e me dá o resumo do dia", sem dizer um nome.
  const passos = separarPassos(base, agora);
  if (!passos || passos.some((p) => { const l = lerPasso(p, agora); return l?.tipo === 'pedido' && /^criar_(?:lembrete|compromisso|tarefa)$/.test(l.pedido.acao); })) return null;
  return salvar(`${falarHora(agenda.hora).replace(/^às /, 'das ').replace(/^à /, 'da ')}`, passos);
}

/** Acha pelo nome inteiro ou por palavras inteiras dele, para "8h" não achar "18h". */
export function acharRotinas(lista: Rotina[], pedido: string): Rotina[] {
  const chave = (x: string) => limparPontas(normalizar(aspas(x))).replace(/^d[aeo]s? /, '');
  const alvo = chave(pedido);
  const iguais = lista.filter((r) => chave(r.nome) === alvo);
  return iguais.length || alvo.length < 2 ? iguais : lista.filter((r) => ` ${chave(r.nome)} `.includes(` ${alvo} `));
}

/** "Modo live" não é o modo jogo nem o modo gravação: a IA pequena troca um pelo outro. Vazio quando pode seguir. */
export function outroModo(pedido: string, este: RegExp): string {
  const m = /\bmodo (?:de )?([a-z0-9]+)/.exec(normalizar(pedido));
  return m && !este.test(m[1]!) ? `A pessoa disse "modo ${m[1]}", que não é este. Veja em listar_rotinas se há uma rotina com esse nome e, se não houver, diga que ainda não existe e como criar.` : '';
}

/** "modo live" ou "ativa o modo live", sem precisar dizer a palavra rotina. */
export function rotinaPeloNome(lista: Rotina[], fala: string): Rotina | null {
  const n = normalizar(semGentileza(fala, true));
  const sem = n.replace(/^(?:(?:ativ|rod|lig|inici|comec|dispar|execut|coloc)\w*|entra n[oa]|bota|poe|faz|abre(?= (?:o )?modo )) (?:(?:o|a|no|na|em) )?/, '');
  return lista.find((r) => { const nome = limparPontas(normalizar(r.nome)); return nome === n || nome === sem; }) ?? null;
}

/** Aceita só rotinas inteiras e no formato certo, porque o arquivo pode ter sido mexido à mão. */
export function lerRotinas(v: unknown): Rotina[] {
  if (!Array.isArray(v)) return [];
  const frase = (x: unknown, max: number) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');
  return v.flatMap((x: unknown): Rotina[] => {
    if (!x || typeof x !== 'object') return [];
    const r = x as Partial<Rotina>;
    const nome = frase(r.nome, 40);
    const passos = Array.isArray(r.passos) ? r.passos.map((p) => frase(p, 300)).filter(Boolean).slice(0, MAX_PASSOS) : [];
    const id = frase(r.id, 40);
    if (!nome || !passos.length || !id) return [];
    const dias = Array.isArray(r.dias) ? [...new Set(r.dias.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [];
    const comHora = typeof r.hora === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(r.hora) && dias.length > 0;
    const gatilho = comHora ? null : gatilhoDoDisco(r.gatilho);
    return [{ id, nome, passos, criadaEm: frase(r.criadaEm, 40), ligada: (comHora || gatilho !== null) && r.ligada !== false, ...(comHora ? { hora: r.hora!, dias } : {}), ...(gatilho ? { gatilho, ...(typeof r.disparou === 'string' ? { disparou: r.disparou.slice(0, 40) } : {}) } : {}), ...(typeof r.ultima === 'string' ? { ultima: r.ultima.slice(0, 10) } : {}), ...(r.daIa === true ? { daIa: true as const } : {}) }];
  }).slice(0, MAX_ROTINAS);
}
