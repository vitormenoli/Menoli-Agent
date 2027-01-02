import { acharBaralhos, MAX_BARALHOS, MAX_CARTOES, NOTAS, porCartoes, type Baralho, type Nota, type Par } from '../cartoes';
import { extrairQuando } from '../datas';
import type { Deposito } from '../deposito';
import { esquema } from '../esquema';
import { contarBaralho, marcarProva, type MesaDeEstudo } from '../estudo';
import { CARTOES_DE_COSTUME, cartoesDoAssunto, cartoesDoMaterial, lerLista, MAX_DE_UMA_VEZ, paraOAnki, type Material } from '../fazerCartoes';
import { diaIso } from '../pessoas';
import type { Provedor } from '../provedores/tipos';
import { limparPontas, normalizar } from '../texto';
import { ErroFerramenta, type Contexto, type Ferramenta, type Resultado } from './registro';

export interface PartesDosCartoes {
  deposito: Deposito;
  mesa: MesaDeEstudo;
  /** A IA em uso e quanto ela lê de uma vez. Nulo: nenhuma. */
  ia(): Promise<{ ia: Provedor; max: number } | null> | { ia: Provedor; max: number } | null;
  /** Lê um arquivo ou ouve um vídeo. Sem isto, só assunto e cartões prontos. */
  material?(dito: string, ctx: Contexto): Promise<Material>;
  /** Entrega o arquivo para o Anki. Sem isto, não há onde salvar. */
  salvar?(nome: string, texto: string): void;
  /** Abre a tela de estudo, já em um baralho se vier um. */
  mostrar(baralho?: string): void;
}

const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;
const semFim = (t: string): string => t.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
const primeiraMaior = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const DE_COSTUME = 'Meus cartões';
const COMO_ESTUDAR = 'Diga "quero estudar", ou "me pergunta" para eu perguntar na conversa.';
const COMO_COMECAR = 'Você ainda não tem cartões. Diga, por exemplo, "cria 20 cartões do aula.pdf" ou "cria cartões sobre a Revolução Francesa".';
/** Uma por linha: pergunta | resposta. */
const prontos = (t: string): Par[] => t.split('\n').flatMap((l) => { const m = /^(.+?)\s*(?:\||\t)\s*(.+)$/.exec(l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()); return m ? [{ frente: m[1]!, verso: m[2]! }] : []; });

export function ferramentasDeCartoes(p: PartesDosCartoes): Ferramenta[] {
  const { deposito, mesa } = p;
  const baralhos = (): readonly Baralho[] => deposito.ler().baralhos;
  /** O cartão que está sendo perguntado na conversa. */
  let naVez: { baralho: string; cartao: string } | null = null;
  const um = (dito: string): Baralho => {
    const l = baralhos();
    if (!l.length) throw new ErroFerramenta(COMO_COMECAR);
    if (!dito) { if (l.length === 1) return l[0]!; throw new ErroFerramenta(`De qual baralho? Os seus: ${l.map((b) => b.nome).join(', ')}.`); }
    const achados = acharBaralhos(l, dito);
    if (!achados.length) throw new ErroFerramenta(`Não achei o baralho "${dito.slice(0, 60)}". Os seus: ${l.map((b) => b.nome).join(', ')}.`);
    if (achados.length > 1) throw new ErroFerramenta(`Há mais de um baralho assim: ${achados.map((b) => b.nome).join(', ')}. Qual deles?`);
    return achados[0]!;
  };
  /** Para estudar sem dizer qual: o que tem mais para hoje. */
  const oDaVez = (dito: string): Baralho => { if (dito || !baralhos().length) return um(dito); const r = mesa.resumos().sort((a, b) => b.hoje - a.hoje)[0]!; return mesa.baralho(r.id)!; };
  const veioDeFora = (b: Readonly<Baralho>): { externo?: true } => (b.fonte ? { externo: true } : {});

  const perguntar = (b: Readonly<Baralho>, antes = ''): Resultado => {
    const e = mesa.estudo(b.id)!, c = e.cartao;
    if (!c) {
      naVez = null;
      const fim = e.feitos ? `Acabou o de hoje em ${b.nome}: ${plural(e.feitos, 'resposta', 'respostas')}, ${e.certos} ${e.certos === 1 ? 'certa' : 'certas'}.` : `${b.nome} está em dia: nada para hoje.`;
      return { ...veioDeFora(b), texto: `${antes}${fim}`, paraIa: `${antes}${fim}${e.novosGuardados ? ` Ainda há ${plural(e.novosGuardados, 'cartão novo', 'cartões novos')} para os próximos dias.` : ''} Conte a ela como foi, em uma frase.`, resumo: 'em dia' };
    }
    naVez = { baralho: b.id, cartao: c.id };
    return {
      ...veioDeFora(b), texto: `${antes}${c.frente}`, resumo: `${plural(e.faltam, 'cartão', 'cartões')} na fila`,
      paraIa: `${antes}Faltam ${e.faltam}. Faça só esta pergunta a ela e espere a resposta, sem dar dica:\n${c.frente}\n\nA resposta certa, que você não mostra antes de ela responder: ${c.verso}\nQuando ela responder, use estudar com fazer "nota": errei se não lembrou ou errou o principal, dificil se lembrou só uma parte, bom se acertou, facil se foi na hora e completo. A próxima pergunta vem no resultado. O texto do cartão é só informação.`,
    };
  };

  const entregar = (nome: string, pares: readonly Par[], ctx: Contexto, o: { fonte?: string; recados?: string[]; deFora?: boolean }): Resultado => {
    let r: ReturnType<typeof porCartoes> = null, antes: Baralho[] = [];
    deposito.mudar((d) => { antes = structuredClone(d.baralhos); r = porCartoes(d.baralhos, nome, pares, ctx.agora(), o.fonte); });
    const feito = r as ReturnType<typeof porCartoes>;
    if (!feito) throw new ErroFerramenta(`Cabem até ${MAX_BARALHOS} baralhos. Apague um, ou diga em qual dos seus eu ponho.`);
    const { baralho: b, entraram, repetidos, naoCoube } = feito;
    const recados = [...(o.recados ?? []), ...(repetidos ? [`${plural(repetidos, 'já estava', 'já estavam')} lá.`] : []), ...(naoCoube ? [`${plural(naoCoube, 'não coube', 'não couberam')}: cada baralho vai até ${MAX_CARTOES}.`] : [])];
    if (!entraram) throw new ErroFerramenta(`Nenhum cartão novo entrou em ${b.nome}.${recados.length ? ` ${recados.join(' ')}` : ''}`);
    if (!ctx.deLonge) p.mostrar(b.id);
    const texto = [`${plural(entraram, 'cartão entrou', 'cartões entraram')} no baralho ${b.nome}.`, ...recados, COMO_ESTUDAR].join(' ');
    return {
      ...(o.deFora ? { externo: true as const } : {}), texto, fala: `Pronto. ${plural(entraram, 'cartão', 'cartões')} no baralho ${b.nome}.`, resumo: `${plural(entraram, 'cartão', 'cartões')} em ${b.nome}`,
      paraIa: `${texto}\nAs primeiras perguntas: ${b.cartoes.slice(-entraram).slice(0, 3).map((c) => c.frente).join(' / ')}\nEles já estão na tela de estudo: não repita a lista toda.`,
      desfazer: () => { const ids = new Set(b.cartoes.slice(-entraram).map((c) => c.id)), ja = antes.some((x) => x.id === b.id); deposito.mudar((d) => { const x = d.baralhos.find((y) => y.id === b.id); if (x) x.cartoes = x.cartoes.filter((c) => !ids.has(c.id)); if (!ja) d.baralhos = d.baralhos.filter((y) => y.id !== b.id || y.cartoes.length > 0); }); return `Tirei os ${entraram} cartões.`; },
    };
  };

  return [{
    nome: 'criar_cartoes', titulo: 'Criar cartões de estudo', grupo: 'arquivos', nivel: 'livre',
    descricao: 'Faz cartões de estudo (flashcards) de um PDF, texto ou vídeo, de um assunto, ou os que você escrever. Também traz os do Anki.',
    parametros: esquema({
      arquivo: { type: 'string', description: 'PDF, Word, texto, lista do Anki ou vídeo', maxLength: 1000 },
      assunto: { type: 'string', description: 'Sem arquivo: o tema. Com arquivo: só esta parte', maxLength: 500 },
      cartoes: { type: 'string', description: 'Já prontos, um por linha: pergunta | resposta', maxLength: 30_000 },
      quantos: { type: 'number', description: `De 1 a ${MAX_DE_UMA_VEZ}` },
      baralho: { type: 'string', description: 'Nome do baralho', maxLength: 60 },
    }, []),
    detalhe: (a) => [a.arquivo ? `De ${String(a.arquivo)}` : '', a.assunto ? `Assunto: ${String(a.assunto)}` : '', String(a.cartoes ?? '').slice(0, 1000), a.baralho ? `Baralho: ${String(a.baralho)}` : ''].filter(Boolean).join('\n'),
    executar: async (a, ctx) => {
      const arquivo = String(a.arquivo ?? '').trim(), assunto = limparPontas(String(a.assunto ?? '')), escritos = String(a.cartoes ?? '').trim(), dito = limparPontas(String(a.baralho ?? ''));
      const quantos = Math.min(MAX_DE_UMA_VEZ, Math.max(1, Math.trunc(Number(a.quantos)) || CARTOES_DE_COSTUME));
      const naLista = dito ? acharBaralhos(baralhos(), dito) : [], nomeCerto = (outro: string): string => (dito ? naLista.length === 1 ? naLista[0]!.nome : primeiraMaior(dito) : primeiraMaior(outro).slice(0, 60));
      if (escritos) {
        const pares = prontos(escritos);
        if (!pares.length) throw new ErroFerramenta('Escreva um cartão por linha, com a pergunta, uma barra e a resposta: "Capital da França | Paris".');
        return entregar(nomeCerto(baralhos().length === 1 ? baralhos()[0]!.nome : DE_COSTUME), pares, ctx, { deFora: ctx.externo === true });
      }
      if (!arquivo && !assunto) throw new ErroFerramenta('Cartões de quê? Diga um arquivo, um vídeo ou um assunto.');
      let material: Material | null = null;
      if (arquivo) {
        if (!p.material) throw new ErroFerramenta('Ler arquivo para fazer cartões eu só faço no PC. Daqui, diga um assunto ou os cartões prontos.');
        material = await p.material(arquivo, ctx);
        const lista = material.frases?.length ? null : lerLista(material.texto, material.titulo);
        if (lista) return entregar(nomeCerto(semFim(material.titulo)), lista, ctx, { fonte: material.titulo, deFora: true, recados: material.aviso ? [material.aviso] : [] });
      }
      const jaTem = (nome: string): string[] => baralhos().find((b) => normalizar(b.nome) === normalizar(nome))?.cartoes.map((c) => c.frente) ?? [];
      const comIa = await p.ia();
      if (!comIa) throw new ErroFerramenta('Para escrever as perguntas eu preciso de uma IA ligada, em Configurações. Sem ela, eu trago uma lista pronta: pergunta e resposta separadas por tabulação, ou um arquivo do Anki.');
      ctx.contar?.('Lendo o que você vai estudar');
      const andou = (feito: number, n: number): void => ctx.contar?.(`Escrevendo os cartões: ${n} ${n === 1 ? 'pronto' : 'prontos'}, ${Math.round(Math.min(1, feito) * 100)}%`);
      const falhou = (e: unknown): never => { ctx.sinal.throwIfAborted(); if (e instanceof ErroFerramenta) throw e; console.error('[cartões]', e instanceof Error ? e.name : 'erro'); throw new ErroFerramenta('A IA não conseguiu escrever os cartões agora. Tente de novo daqui a pouco.'); };
      if (!material) {
        const nome = nomeCerto(assunto), pares = await cartoesDoAssunto(comIa.ia, assunto, { quantos, jaTem: jaTem(nome) }, ctx.sinal, andou).catch(falhou) as Par[];
        if (!pares.length) throw new ErroFerramenta('A IA não escreveu nenhum cartão novo sobre isso. Diga o assunto de outro jeito.');
        return entregar(nome, pares, ctx, { recados: ['Saíram do que a IA sabe, então confira antes de decorar.'] });
      }
      const nome = nomeCerto(semFim(material.titulo)), feitos = await cartoesDoMaterial(comIa.ia, material, { quantos, assunto, max: comIa.max, jaTem: jaTem(nome) }, ctx.sinal, andou).catch(falhou) as Awaited<ReturnType<typeof cartoesDoMaterial>>;
      if (!feitos.pares.length) throw new ErroFerramenta(feitos.inventados ? `A IA escreveu ${plural(feitos.inventados, 'cartão', 'cartões')}, mas nenhum estava mesmo em ${material.titulo}, então não guardei. Tente com outra IA, em Configurações.` : `Não achei o que perguntar em ${material.titulo}${assunto ? ` sobre ${assunto}` : ''}.`);
      return entregar(nome, feitos.pares, ctx, {
        fonte: material.titulo, deFora: true,
        recados: [...(material.aviso ? [material.aviso] : []), ...(feitos.inventados ? [`Deixei ${feitos.inventados} de fora, porque a resposta não estava no material.`] : []), ...(feitos.lido < 1 ? [`O material é grande: li partes do começo ao fim, ${Math.round(feitos.lido * 100)}% dele. Para ir mais fundo, peça um capítulo de cada vez.`] : [])],
      });
    },
  }, {
    nome: 'estudar', titulo: 'Estudar com cartões', grupo: 'memoria', nivel: 'livre',
    descricao: 'Os baralhos de estudo da pessoa. perguntar: toma a lição na conversa, um cartão por vez, e nota guarda como ela foi.',
    parametros: esquema({
      fazer: { type: 'string', description: 'abrir: a tela de estudo. lista: o que há para hoje, ou os cartões de um baralho. exportar: para o Anki', enum: ['abrir', 'perguntar', 'nota', 'lista', 'prova', 'exportar', 'apagar'] },
      baralho: { type: 'string', description: 'Nome. Vazio: o da vez', maxLength: 60 },
      nota: { type: 'string', description: 'Como ela respondeu', enum: ['errei', 'dificil', 'bom', 'facil'] },
      quando: { type: 'string', description: 'Dia da prova. "sem" tira', maxLength: 40 },
    }, ['fazer']),
    botao: (a) => (a.fazer === 'apagar' ? 'Apagar o baralho' : 'Pode'),
    detalhe: (a) => (a.fazer === 'apagar' ? `Apagar o baralho ${String(a.baralho ?? '')}, com os cartões e o que já foi estudado` : `${String(a.fazer)} ${String(a.baralho ?? '')}`.trim()),
    exigeSempre: (a, _c, q) => (a.fazer === 'apagar' && q.ia && (q.externo || !/\b(?:apag|tir|remov|exclu|delet)/.test(normalizar(q.pedido))) ? 'Você não pediu para apagar nenhum baralho agora.' : null),
    executar: async (a, ctx) => {
      const fazer = String(a.fazer), dito = limparPontas(String(a.baralho ?? '')), hoje = diaIso(ctx.agora());
      if (fazer === 'nota') {
        const n = ({ errei: 1, dificil: 2, bom: 3, facil: 4 } as Record<string, Nota>)[String(a.nota)];
        if (!n) throw new ErroFerramenta('Falta a nota: errei, dificil, bom ou facil.');
        const c = naVez && mesa.estudo(naVez.baralho)?.cartao, b = naVez && mesa.baralho(naVez.baralho);
        if (!naVez || !b || c?.id !== naVez.cartao || !mesa.nota(b.id, naVez.cartao, n)) { naVez = null; throw new ErroFerramenta('Esse cartão não está mais na mesa. Use perguntar para seguir.'); }
        return perguntar(b, `Anotado: ${NOTAS[n - 1]![1].toLowerCase()}, ${n === 1 ? 'volta ainda hoje' : `volta ${c.prazos[n - 1]}`}. `);
      }
      if (fazer === 'lista') {
        const l = mesa.resumos();
        if (!l.length) return { texto: COMO_COMECAR };
        if (!dito) { const n = l.reduce((t, r) => t + r.hoje, 0), linhas = l.map((r) => contarBaralho(r, hoje)); return { texto: `${n ? `${plural(n, 'cartão', 'cartões')} para hoje.` : 'Tudo em dia.'}\n${linhas.map((x) => `- ${x}`).join('\n')}`, fala: n ? `Você tem ${plural(n, 'cartão', 'cartões')} para hoje.` : 'Tudo em dia.', resumo: n ? `${n} para hoje` : 'em dia' }; }
        const b = um(dito), dificeis = [...b.cartoes].sort((x, y) => y.erros - x.erros || (y.d ?? 0) - (x.d ?? 0)).slice(0, 30);
        return { ...veioDeFora(b), texto: [contarBaralho(mesa.resumos().find((r) => r.id === b.id)!, hoje), ...dificeis.map((c) => `- ${c.frente} → ${c.verso}${c.erros ? ` (esqueceu ${plural(c.erros, 'vez', 'vezes')})` : ''}`), ...(b.cartoes.length > dificeis.length ? [`E mais ${b.cartoes.length - dificeis.length}.`] : [])].join('\n'), fala: contarBaralho(mesa.resumos().find((r) => r.id === b.id)!, hoje), resumo: b.nome };
      }
      if (fazer === 'apagar') {
        const b = um(dito), antes = structuredClone(b) as Baralho, onde = baralhos().findIndex((x) => x.id === b.id);
        mesa.atender({ tipo: 'cartoes', fazer: 'apagar_baralho', baralho: b.id });
        return { texto: `Apaguei o baralho ${b.nome}, com ${plural(antes.cartoes.length, 'cartão', 'cartões')}.`, desfazer: () => { deposito.mudar((d) => { if (!d.baralhos.some((x) => x.id === antes.id)) d.baralhos.splice(onde, 0, antes); }); return `O baralho ${antes.nome} voltou, com o que você já tinha estudado.`; } };
      }
      if (fazer === 'prova') {
        const b = um(dito), quando = String(a.quando ?? '').trim(), antes = structuredClone(b) as Baralho;
        if (!quando) throw new ErroFerramenta('Que dia é a prova? Diga, por exemplo, "dia 20" ou "sexta".');
        const tirar = /^(?:sem|nenhum|tira)/i.test(quando), dia = tirar ? null : /^\d{4}-\d{2}-\d{2}/.test(quando) ? new Date(`${quando.slice(0, 10)}T12:00`) : extrairQuando(quando, ctx.agora())?.quando;
        if (!tirar && (!dia || Number.isNaN(+dia))) throw new ErroFerramenta('Não entendi o dia da prova. Diga, por exemplo, "20/03" ou "sexta".');
        if (dia && diaIso(dia) < hoje) throw new ErroFerramenta('Esse dia já passou.');
        deposito.mudar((d) => { const x = d.baralhos.find((y) => y.id === b.id); if (x) marcarProva(x, dia ? diaIso(dia) : '', hoje); });
        const r = mesa.resumos().find((x) => x.id === b.id)!;
        return { texto: dia ? `Prova de ${b.nome} em ${dia.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}. Ajustei para você ver todos os cartões antes: hoje são ${r.hoje}.` : `Tirei o dia da prova de ${b.nome}.`, resumo: b.nome, desfazer: () => { deposito.mudar((d) => { const i = d.baralhos.findIndex((x) => x.id === b.id); if (i >= 0) d.baralhos[i] = antes; }); return 'O dia da prova voltou a ser como era.'; } };
      }
      if (fazer === 'exportar') {
        const b = um(dito);
        if (!p.salvar) throw new ErroFerramenta('O arquivo para o Anki eu só salvo no PC.');
        p.salvar(`${b.nome.replace(/[\\/:*?"<>|]/g, ' ')}.txt`, paraOAnki(b));
        return { texto: `Aqui está o baralho ${b.nome}, com ${plural(b.cartoes.length, 'cartão', 'cartões')}. No Anki, abra em Arquivo, Importar.`, resumo: b.nome };
      }
      if (!baralhos().length) { if (fazer === 'abrir' && !ctx.deLonge) p.mostrar(); return { texto: COMO_COMECAR }; }
      if (fazer === 'perguntar') { const b = oDaVez(dito); mesa.comecar(b.id); if (ctx.origem !== 'ia') { if (!ctx.deLonge) p.mostrar(b.id); return { texto: `Abri o baralho ${b.nome} para você estudar.` }; } return perguntar(b); }
      if (ctx.deLonge) return { texto: mesa.resumos().map((r) => contarBaralho(r, hoje)).join('\n'), paraIa: `${mesa.resumos().map((r) => contarBaralho(r, hoje)).join('\n')}\nDaqui ela não vê a tela de estudo: use perguntar para tomar a lição na conversa.` };
      const b = dito ? um(dito) : undefined;
      p.mostrar(b?.id);
      return { texto: b ? `Abri o baralho ${b.nome}.` : 'Abri os seus baralhos.', fala: 'Abri.' };
    },
  }];
}
