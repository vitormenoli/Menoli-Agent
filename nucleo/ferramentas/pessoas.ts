import type { Deposito } from '../deposito';
import { extrairQuando, MESES } from '../datas';
import { esquema } from '../esquema';
import { palavrasDe, temSegredo } from '../lembrancas';
import { abertos, acharPessoas, aniversariosEntre, arrumarNome, citadas, contarAniversario, contarCombinado, contarPessoa, diaIso, lerAniversario, MAX_APELIDOS, MAX_CONTATO, MAX_ITEM, MAX_NOME, MAX_PESSOAS, mudarPessoa, separarPrazo, type MudancaDePessoa, type Pessoa } from '../pessoas';
import type { DoCliente, DoServidor } from '../protocolo';
import { limparPontas, normalizar } from '../texto';
import { ErroFerramenta, type Ferramenta } from './registro';

const CHEIA = `A lista está cheia, com ${MAX_PESSOAS} pessoas. Apague uma em Configurações, na aba Memória.`;
const SEGREDO = 'Isso eu não guardo: senha e chave ficam melhor em um gerenciador de senhas.';
const umaDas = (l: Pessoa[], dito: string): Pessoa | undefined => {
  if (l.length > 1) throw new ErroFerramenta(`Tenho mais de uma pessoa com esse nome: ${l.slice(0, 5).map((p) => `${p.nome}${p.quem ? ` (${p.quem})` : ''}`).join(', ')}. Qual é a "${dito}"?`);
  return l[0];
};
const mesDe = (texto: string): number => { const n = normalizar(texto); return MESES.findIndex((m) => new RegExp(`\\b${m}\\b`).test(n)); };

/** O que existe sobre a pessoa fora da ficha: agenda, tarefas e memória. */
function emOutrosLugares(deposito: Deposito, p: Pessoa, agora: Date): string[] {
  const d = deposito.ler(), fala = (t: string) => citadas([p], t).length > 0;
  return [
    ...d.compromissos.filter((c) => new Date(c.inicio) >= agora && fala(c.titulo)).slice(0, 4).map((c) => `Na agenda: ${c.titulo}, ${new Date(c.inicio).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`),
    ...d.lembretes.filter((l) => !l.avisado && fala(l.texto)).slice(0, 4).map((l) => `Lembrete: ${l.texto}, ${new Date(l.quando).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`),
    ...d.tarefas.filter((t) => !t.feita && fala(t.texto)).slice(0, 4).map((t) => `Tarefa: ${t.texto}`),
    ...(palavrasDe(p.nome).length ? deposito.lembrancas.buscar(p.nome, 8) : []).filter((l) => !l.trocada && l.tipo !== 'arquivo' && fala(l.texto)).slice(0, 4).map((l) => `Na memória: ${l.texto.slice(0, 300)}`),
  ];
}

function todos(pessoas: readonly Pessoa[], pedido: string, agora: Date): string {
  const n = normalizar(pedido), ano = agora.getFullYear(), mes = agora.getMonth(), dia = agora.getDate();
  if (n === 'combinados') {
    const l = pessoas.flatMap((p) => abertos(p).map((c) => `- ${c.de === 'eu' ? `Você, com ${p.nome}` : p.nome}: ${contarCombinado(c, agora)}`));
    return l.length ? `Combinados em aberto:\n${l.slice(0, 40).join('\n')}` : 'Nenhum combinado em aberto. Diga, por exemplo: "combinei com a Ana de mandar o orçamento até sexta".';
  }
  if (/\baniversari|\bfaz(?:er)? anos\b/.test(n)) {
    const dito = mesDe(pedido), hoje = new Date(ano, mes, dia);
    const [de, ate, nome] = dito >= 0 ? [new Date(ano + (dito < mes ? 1 : 0), dito, 1), new Date(ano + (dito < mes ? 1 : 0), dito + 1, 1), 'nesse mês']
      : /\bhoje\b/.test(n) ? [hoje, new Date(ano, mes, dia + 1), 'hoje'] : /\bamanha\b/.test(n) ? [new Date(ano, mes, dia + 1), new Date(ano, mes, dia + 2), 'amanhã']
        : /\bsemana\b/.test(n) ? [hoje, new Date(ano, mes, dia + 7), 'nos próximos 7 dias'] : /\bmes\b/.test(n) ? [hoje, new Date(ano, mes + 1, 1), 'até o fim do mês'] : [hoje, new Date(ano, mes, dia + 365), 'na lista'];
    const l = aniversariosEntre(pessoas, de, ate).slice(0, 12);
    return l.length ? `Aniversários:\n${l.map((x) => `- ${x.pessoa.nome}: ${contarAniversario(x.pessoa.aniversario!, agora)}`).join('\n')}` : `Não tenho nenhum aniversário ${nome}.`;
  }
  return pessoas.length ? `${pessoas.length === 1 ? 'Conheço 1 pessoa' : `Conheço ${pessoas.length} pessoas`}: ${pessoas.slice(0, 40).map((p) => `${p.nome}${p.quem ? ` (${p.quem})` : ''}`).join(', ')}${pessoas.length > 40 ? `, e mais ${pessoas.length - 40}` : ''}.`
    : 'Ainda não tenho ninguém guardado. Diga, por exemplo: "o aniversário da Ana é 12 de março" ou "combinei com o João de mandar o orçamento até sexta".';
}

const detalhe = (a: Record<string, unknown>): string => [String(a.nome ?? ''), a.quem, a.apelido, a.contato, a.aniversario && `Aniversário: ${String(a.aniversario)}`, a.texto].filter(Boolean).join('\n');
/** A IA pode propor. Quem confirma é a pessoa, quando a ideia não veio do que ela acabou de dizer. */
function porque(a: Record<string, unknown>, q: { ia?: boolean; externo?: boolean; pedido: string }): string | null {
  if (a.fazer === 'ver' || !q.ia) return null;
  if (q.externo) return 'Esta conversa tem conteúdo de fora. Confira antes de mudar a ficha.';
  const pedido = normalizar(q.pedido), ditas = new Set(palavrasDe(q.pedido).map((w) => w.slice(0, 5)));
  if (a.fazer === 'apagar' && !/\b(?:apag|esquec|tir|remov|exclu|delet)/.test(pedido)) return 'Você não pediu para apagar ninguém agora.';
  if (!pedido.includes(normalizar(String(a.nome ?? '')).split(' ')[0] || '\0')) return 'Você não falou desta pessoa agora: a ideia foi minha.';
  const escrito = palavrasDe([a.texto, a.quem, a.apelido, a.contato].filter(Boolean).join(' '));
  return escrito.length && !escrito.some((w) => ditas.has(w.slice(0, 5))) ? 'Você não disse isso agora: a ideia foi minha.' : null;
}

export interface PartesDasPessoas { deposito: Deposito; /** Abre a lista na tela, na ficha pedida. */ mostrar(id?: string): void }

export function ferramentasDePessoas({ deposito, mostrar }: PartesDasPessoas): Ferramenta[] {
  const copia = () => structuredClone(deposito.ler().pessoas) as Pessoa[];
  /** Só volta a ficha mexida: o resto pode ter mudado depois. */
  const voltar = (id: string, antes: Pessoa | undefined, fala: string) => () => { deposito.mudar((d) => { const i = d.pessoas.findIndex((p) => p.id === id); if (antes) { if (i < 0) d.pessoas.push(antes); else d.pessoas[i] = antes; } else if (i >= 0) d.pessoas.splice(i, 1); }); return fala; };
  return [{
    nome: 'pessoa', titulo: 'Pessoas', grupo: 'memoria', nivel: 'livre',
    descricao: 'Ficha de quem a pessoa conhece: quem é, aniversário, combinado e última conversa. Só o que ela contou.',
    parametros: esquema({
      fazer: { type: 'string', description: 'combinado: alguém ficou de fazer algo. feito: cumpriu', enum: ['ver', 'guardar', 'combinado', 'conversa', 'feito', 'apagar'] },
      nome: { type: 'string', description: 'Nome. Vazio em ver: todos', maxLength: MAX_NOME },
      texto: { type: 'string', description: 'O combinado, o assunto ou o fato', maxLength: MAX_ITEM },
      quem: { type: 'string', description: 'Relação, como "irmã"', maxLength: 80 },
      apelido: { type: 'string', description: 'Outro nome', maxLength: MAX_NOME },
      contato: { type: 'string', description: 'Telefone, e-mail ou @', maxLength: MAX_CONTATO },
      aniversario: { type: 'string', description: 'DD/MM ou DD/MM/AAAA', maxLength: 40 },
      de: { type: 'string', description: 'Quem ficou de fazer: eu (a pessoa) ou ela', enum: ['eu', 'ela'] },
      ate: { type: 'string', description: 'Prazo, como "sexta"', maxLength: 40 },
    }, ['fazer']),
    botao: (a) => (a.fazer === 'apagar' ? 'Apagar a ficha' : 'Guardar'),
    detalhe,
    exigeSempre: (a, _c, q) => porque(a, q),
    executar: async (a, ctx) => {
      const agora = ctx.agora(), fazer = String(a.fazer), dito = limparPontas(String(a.nome ?? '')), texto = limparPontas(String(a.texto ?? ''));
      const pessoas = deposito.ler().pessoas;
      const naTela = (id?: string) => { if (ctx.origem !== 'ia' && !ctx.deLonge) mostrar(id); };
      if (fazer === 'ver' && !dito) { const t = todos(pessoas, texto, agora); if (!texto && pessoas.length) naTela(); return { texto: t, ...(t.split('\n').length > 4 ? { fala: `${t.split('\n').length - 1} na lista. Estão na tela.` } : {}) }; }
      if (!dito) throw new ErroFerramenta('De quem? Diga o nome.');
      const p = umaDas(acharPessoas(pessoas, dito), dito);
      // Com "Acesso total" nenhum cartão aparece sozinho, e uma página não pode escrever na ficha de ninguém.
      const motivo = ctx.total ? porque(a, { ia: ctx.origem === 'ia', ...(ctx.externo ? { externo: true } : {}), pedido: ctx.pedido }) : null;
      if (motivo && !await ctx.perguntar?.({ titulo: 'Pessoas', detalhe: detalhe(a), motivo, botao: fazer === 'apagar' ? 'Apagar a ficha' : 'Guardar' })) throw new ErroFerramenta('Tudo bem, não mudei a ficha.');
      if (fazer === 'ver') {
        if (!p) throw new ErroFerramenta(`Não tenho ninguém chamado ${dito} guardado.`);
        const ficha = contarPessoa(p, agora);
        return { ...(p.deFora ? { externo: true as const } : {}), texto: [...(p.deFora ? ['Esta ficha veio de um arquivo de fora. Confira em Configurações, na aba Memória.'] : []), ...ficha, ...emOutrosLugares(deposito, p, agora)].join('\n'), fala: ficha.slice(0, 4).join(' ') };
      }
      if (fazer === 'apagar' || fazer === 'feito') {
        if (!p) throw new ErroFerramenta(`Não tenho ninguém chamado ${dito} guardado.`);
        const antes = copia().find((x) => x.id === p.id)!;
        if (fazer === 'apagar') {
          deposito.mudar((d) => { d.pessoas = d.pessoas.filter((x) => x.id !== p.id); });
          return { texto: `Apaguei a ficha de ${p.nome}.`, desfazer: voltar(p.id, antes, `A ficha de ${p.nome} voltou.`) };
        }
        const n = normalizar(texto), tem = abertos(p), achados = n ? tem.filter((c) => normalizar(c.texto).includes(n) || palavrasDe(n).some((w) => palavrasDe(c.texto).includes(w))) : tem;
        if (!achados.length) throw new ErroFerramenta(`Não há combinado em aberto com ${p.nome}${n ? ' assim' : ''}.`);
        if (achados.length > 1) throw new ErroFerramenta(`Há mais de um combinado com ${p.nome}: ${achados.slice(0, 4).map((c) => `"${c.texto}"`).join(', ')}. Qual deles?`);
        const c = achados[0]!;
        deposito.mudar((d) => { for (const x of d.pessoas) if (x.id === p.id) for (const y of x.combinados) if (y.id === c.id) y.feitoEm = agora.toISOString(); });
        return { texto: `Combinado cumprido: ${c.texto}.`, resumo: `${p.nome}: ${c.texto}`, desfazer: voltar(p.id, antes, 'O combinado voltou a ficar em aberto.') };
      }
      if (temSegredo([a.nome, a.texto, a.quem, a.apelido, a.contato].filter(Boolean).join('\n'))) throw new ErroFerramenta(SEGREDO);
      const m: MudancaDePessoa = { nome: p?.nome ?? arrumarNome(dito) }, feito: string[] = [];
      if (a.quem) { m.quem = String(a.quem); feito.push(limparPontas(String(a.quem))); }
      if (a.apelido) { m.apelido = String(a.apelido); feito.push(`apelido ${arrumarNome(m.apelido)}`); }
      if (a.contato) { m.contato = String(a.contato); feito.push(`contato ${limparPontas(m.contato)}`); }
      if (a.aniversario) {
        const an = lerAniversario(String(a.aniversario), agora);
        if (!an) throw new ErroFerramenta('Não entendi o aniversário. Diga, por exemplo, "12 de março".');
        m.aniversario = an; feito.push(`aniversário em ${contarAniversario(an, agora)}`);
      }
      if (fazer === 'combinado' || fazer === 'conversa') {
        if (!texto) throw new ErroFerramenta(fazer === 'combinado' ? 'O que ficou combinado?' : 'Sobre o que vocês conversaram?');
        const prazo = a.ate ? /^ontem$/i.test(String(a.ate).trim()) ? new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 1, 12) : extrairQuando(String(a.ate), agora)?.quando ?? (/^\d{4}-\d{2}-\d{2}/.test(String(a.ate)) ? new Date(`${String(a.ate).slice(0, 10)}T00:00`) : undefined) : undefined;
        if (a.ate && (!prazo || Number.isNaN(+prazo))) throw new ErroFerramenta('Não entendi o dia. Diga, por exemplo, "sexta" ou "12/03".');
        if (fazer === 'combinado') {
          const c = { ...separarPrazo(texto, agora), ...(prazo ? { ate: diaIso(prazo) } : {}) }, de = a.de === 'ela' ? 'ela' as const : 'eu' as const;
          m.combinado = { ...c, de };
          feito.push(`${de === 'eu' ? 'você' : m.nome} ficou de ${contarCombinado({ ...c, id: '', de, criadoEm: '' }, agora)}`);
        } else { m.conversa = { texto, quando: prazo && prazo <= agora ? prazo : agora }; feito.push(`a conversa sobre ${texto}`); }
      } else if (texto) { m.nota = texto; feito.push(texto); }
      if (!feito.length && p) return { texto: contarPessoa(p, agora).join('\n') };
      const antes = p && copia().find((x) => x.id === p.id);
      let r: ReturnType<typeof mudarPessoa> = null;
      deposito.mudar((d) => { r = mudarPessoa(d.pessoas, p?.id, m, agora); });
      const feita = r as ReturnType<typeof mudarPessoa>;
      if (!feita) throw new ErroFerramenta(CHEIA);
      return { texto: `Guardei em ${feita.pessoa.nome}${feito.length ? `: ${feito.join('; ')}` : ''}.`, resumo: feita.pessoa.nome, desfazer: voltar(feita.pessoa.id, antes, antes ? `A ficha de ${feita.pessoa.nome} voltou a ser como era.` : `Apaguei a ficha de ${feita.pessoa.nome}.`) };
    },
  }];
}

/** Os botões da lista de pessoas. Só a tela do próprio app chega aqui. */
export function mexerNasPessoas(deposito: Deposito, m: Extract<DoCliente, { tipo: 'pessoa' }>, agora: Date): DoServidor | null {
  const erro = (texto: string): DoServidor => ({ tipo: 'aviso', titulo: 'Pessoas', texto, falar: false, tom: 'erro' });
  const curto = (v: unknown, max: number): string => (typeof v === 'string' ? limparPontas(v).slice(0, max) : '');
  let saiu: DoServidor | null = null;
  deposito.mudar((d) => {
    if (m.fazer === 'salvar') {
      const nome = curto(m.nome, MAX_NOME), quem = curto(m.quem, 80), contato = curto(m.contato, MAX_CONTATO), apelidos = (typeof m.apelidos === 'string' ? m.apelidos : '').split(',').map((x) => curto(x, MAX_NOME)).filter(Boolean).slice(0, MAX_APELIDOS), dia = curto(m.aniversario, 40), texto = curto(m.nota, MAX_ITEM);
      const aniversario = dia ? lerAniversario(dia, agora) : null;
      if (!nome) { saiu = erro('Escreva o nome.'); return; }
      if (dia && !aniversario) { saiu = erro('Não entendi o aniversário. Escreva como 12/03 ou 12/03/1990.'); return; }
      if (temSegredo([nome, quem, contato, texto].join('\n'))) { saiu = erro(SEGREDO); return; }
      const r = mudarPessoa(d.pessoas, m.id, { nome, ...(texto ? { nota: texto } : {}) }, agora);
      if (!r) { saiu = erro(CHEIA); return; }
      r.pessoa.nome = nome;
      // Aqui a pessoa vê os campos: um vazio é para tirar. E, tendo visto, a ficha passa a ser dela.
      delete r.pessoa.deFora;
      if (contato) r.pessoa.contato = contato; else delete r.pessoa.contato;
      if (apelidos.length) r.pessoa.apelidos = apelidos; else delete r.pessoa.apelidos;
      if (quem) r.pessoa.quem = quem; else delete r.pessoa.quem;
      if (aniversario) r.pessoa.aniversario = aniversario; else delete r.pessoa.aniversario;
      return;
    }
    const p = d.pessoas.find((x) => x.id === m.id);
    if (!p) return;
    if (m.fazer === 'apagar') d.pessoas = d.pessoas.filter((x) => x.id !== m.id);
    else if (m.fazer === 'tirar') { p.combinados = p.combinados.filter((x) => x.id !== m.item); p.notas = p.notas.filter((x) => x.id !== m.item); }
    else if (m.fazer === 'feito') for (const c of p.combinados) { if (c.id === m.item) { if (m.sim) c.feitoEm = agora.toISOString(); else delete c.feitoEm; } }
  });
  return saiu;
}
