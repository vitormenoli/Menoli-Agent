import { acharCaderno, anotar, daMeta, diaQuePassou, doTrecho, ehTeto, emPlanilha, falarCaderno, falarValor, grupoDe, mudarCaderno, mudou, nomeDoCaderno, procurarCaderno, somar, trechoDito, ultimaDe, valorDito, type Anotacao, type Caderno } from '../cadernos';
import { MESES } from '../datas';
import type { Deposito } from '../deposito';
import { esquema } from '../esquema';
import { umaLinha } from '../habilidades';
import type { PaginaNaTela } from './paginasVigiadas';
import { acharBloco, acharPainel, contarPainel, dadoCerto, daIa, DE_CONSULTA, falarBloco, lerBlocos, MAX_BLOCOS, MAX_LINHAS_DO_DADO, MAX_PAINEIS, modeloPeloNome, montarPainel, numeroDe, tituloDe, type Bloco, type Dado, type Painel } from '../paineis';
import { normalizar } from '../texto';
import { novoId } from '../tipos';
import { ErroFerramenta, type Contexto, type Ferramenta, type Resultado } from './registro';

const COM_CADERNO = ['ver', 'tirar', 'meta', 'renomear', 'apagar', 'planilha'] as const;
const COM_PAINEL = ['ver', 'criar', 'por', 'tirar', 'subir', 'descer', 'atualizar', 'renomear', 'apagar'] as const;

export interface PartesDosPaineis {
  deposito: Deposito;
  /** Abre na tela: um painel, um caderno ("caderno:id") ou a lista. */
  mostrar(id: string): void;
  /** Busca de novo o que vem de fora. Sem isto, este aparelho não busca. */
  atualizar?(blocos: readonly Bloco[]): number;
  /** O que ele vigia na internet. */
  paginas?(): readonly PaginaNaTela[];
  /** Entrega a planilha. Sem isto, não há onde salvar. */
  salvar?(nome: string, conteudo: string): void;
}

export function ferramentasDePaineis(d: PartesDosPaineis): Ferramenta[] {
  const { deposito } = d;
  const cadernos = (): readonly Caderno[] => deposito.ler().cadernos;
  const paineis = (): readonly Painel[] => deposito.ler().paineis;
  const mostrar = (id: string, ctx: Contexto): void => { if (ctx.origem !== 'ia' && !ctx.deLonge) d.mostrar(id); };
  const trocarPainel = (id: string, fn: (p: Painel) => Painel): void => deposito.mudar((x) => { x.paineis = x.paineis.map((p) => (p.id === id ? fn(p) : p)); });
  const umaAnotacao = (c: Caderno, dito: string): Anotacao => {
    const q = normalizar(dito).trim(), ultima = ultimaDe(c);
    if (!ultima) throw new ErroFerramenta(`O caderno ${c.nome} está vazio.`);
    if (!q || /^(?:a |o )?ultim[oa]$/.test(q)) return ultima;
    const v = valorDito(q.replace(/^r\$ ?/, '').replace(/ (?:reais|real)$/, '')), achadas = c.anotacoes.filter((a) => a.id === dito || (v !== null && a.valor === v) || (v === null && normalizar(a.oQue).includes(q)));
    if (!achadas.length) throw new ErroFerramenta(`Não achei "${dito}" em ${c.nome}.`);
    return achadas.at(-1)!;
  };
  // Blocos que a IA preenche rodam sozinhos depois: quem escolhe é a pessoa, e não uma página que a IA leu.
  const novos = (a: Record<string, unknown>): Bloco[] => {
    if (a.fazer !== 'criar' && a.fazer !== 'por') return [];
    try { return blocosDe(a, new Date()); } catch { return []; }
  };
  const blocosDe = (a: Record<string, unknown>, agora: Date): Bloco[] => {
    const texto = String(a.texto ?? '').trim(), m = a.fazer === 'criar' && !texto ? modeloPeloNome(String(a.painel ?? '')) : undefined;
    const l = lerBlocos(m ? m.blocos.join('\n') : texto, cadernos(), agora);
    if (!l.length) throw new ErroFerramenta('Diga o que mostrar, como "gastos por categoria", "agenda" ou "dólar".');
    return l;
  };
  return [
    {
      nome: 'anotar_valor', titulo: 'Anotar um número', grupo: 'dia', nivel: 'livre', autonoma: 'sem-externo',
      descricao: 'Guarda um número da pessoa para somar depois: gasto, ganho, peso, km, água.',
      parametros: esquema({
        caderno: { type: 'string', description: '"Gastos", "Ganhos", "Peso" ou outro nome', maxLength: 40 },
        valor: { type: 'number', description: 'O número' },
        o_que: { type: 'string', description: 'Com o quê', maxLength: 80 },
        grupo: { type: 'string', description: 'Categoria, como "Mercado"', maxLength: 30 },
        quando: { type: 'string', description: 'O dia. Vazio: hoje', maxLength: 30 },
        unidade: { type: 'string', description: 'Em caderno novo: "R$", "kg", "km"', maxLength: 12 },
      }, ['caderno', 'valor']),
      detalhe: (a) => `${nomeDoCaderno(String(a.caderno))}: ${falarValor(Number(a.valor), String(a.unidade ?? ''))}${a.o_que ? `, ${String(a.o_que)}` : ''}`,
      executar: (a, ctx): Resultado => {
        const nome = nomeDoCaderno(String(a.caderno)), tem = procurarCaderno(cadernos(), String(a.caderno)), agora = ctx.agora(), valor = Math.round(Number(a.valor) * 100) / 100;
        if (normalizar(nome).replace(/[^a-z0-9]/g, '').length < 2) throw new ErroFerramenta('Em qual caderno? Pode ser "Gastos", "Peso" ou outro nome.');
        if (!Number.isFinite(valor) || valor === 0 || Math.abs(valor) > 1e12) throw new ErroFerramenta('Não entendi o valor.');
        const dia = diaQuePassou(String(a.quando ?? ''), agora);
        if (!dia) throw new ErroFerramenta('Não entendi o dia. Diga, por exemplo, "ontem" ou "dia 3".');
        const dinheiro = /^(?:Gastos|Ganhos)$/.test(nome), dita = umaLinha(String(a.unidade ?? ''), 12), oQue = umaLinha(String(a.o_que ?? ''), 80);
        const novo = { unidade: dita ? (/^(?:r\$|brl|reais|real)$/i.test(dita) ? 'R$' : dita) : dinheiro ? 'R$' : nome === 'Peso' ? 'kg' : '', conta: nome === 'Peso' || /^(?:altura|pressao|glicose|nota|seguidores|inscritos|saldo)\b/.test(normalizar(nome)) ? 'medida' as const : 'soma' as const };
        const grupo = umaLinha(String(a.grupo ?? ''), 30) || (tem ?? dinheiro ? grupoDe(tem ?? { anotacoes: [], unidade: novo.unidade }, oQue) : '');
        const antes = tem ? daMeta(tem, agora) : null;
        const { caderno, id, criou } = anotar(deposito, String(a.caderno), { dia, valor, oQue: oQue && oQue[0]!.toUpperCase() + oQue.slice(1), ...(grupo ? { grupo: grupo[0]!.toUpperCase() + grupo.slice(1) } : {}) }, novo);
        const meta = daMeta(caderno, agora), dito = falarValor(valor, caderno.unidade), onde = `${oQue ? `, ${oQue}` : ''}${grupo && normalizar(grupo) !== normalizar(oQue) ? ` (${grupo.toLowerCase()})` : ''}${dia === diaQuePassou('', agora) ? '' : `, em ${dia.slice(8)}/${dia.slice(5, 7)}`}`;
        const passou = meta && ehTeto(caderno) && valor > 0 ? (meta.parte >= 1 && (antes?.parte ?? 0) < 1 ? ` Atenção: passou do limite de ${falarValor(caderno.meta!, caderno.unidade)}.` : meta.parte >= 0.8 ? ` Já foi ${Math.round(meta.parte * 100)}% do limite de ${falarValor(caderno.meta!, caderno.unidade)}.` : '') : meta && !ehTeto(caderno) && meta.parte >= 1 && (antes?.parte ?? 0) < 1 ? ` Você bateu a meta de ${falarValor(caderno.meta!, caderno.unidade)}!` : '';
        const mes = trechoDito(`${MESES[Number(dia.slice(5, 7)) - 1]} de ${dia.slice(0, 4)}`, agora)!, andou = caderno.conta === 'medida' ? mudou(caderno.anotacoes, caderno.unidade) : '';
        const conta = caderno.conta === 'medida' ? (andou && !andou.startsWith('igual') ? ` ${andou[0]!.toUpperCase()}${andou.slice(1)}.` : '') : ` ${caderno.nome} ${mes.nome}: ${falarValor(somar(doTrecho(caderno, mes)), caderno.unidade)}.`;
        return {
          texto: `Anotei em ${caderno.nome}: ${dito}${onde}.${conta}${passou}`, resumo: `${caderno.nome}: ${dito}${onde}`,
          desfazer: () => { deposito.mudar((x) => { x.cadernos = x.cadernos.flatMap((c) => { if (c.id !== caderno.id) return [c]; const resto = c.anotacoes.filter((y) => y.id !== id); return criou && !resto.length ? [] : [{ ...c, anotacoes: resto }]; }); }); return `Tirei ${dito} de ${caderno.nome}.`; },
        };
      },
    },
    {
      nome: 'caderno', titulo: 'Cadernos de números', grupo: 'dia', nivel: 'livre', autonoma: 'sem-externo',
      descricao: 'O que a pessoa anotou em números: total, por categoria, limite do mês.',
      parametros: esquema({
        caderno: { type: 'string', description: 'Nome. Vazio em ver: todos', maxLength: 40 },
        fazer: { type: 'string', description: 'meta: o limite do mês', enum: [...COM_CADERNO] },
        texto: { type: 'string', description: 'ver: só esta categoria; tirar: qual; meta: o valor; renomear: o nome', maxLength: 80 },
        quando: { type: 'string', description: '"semana", "mês passado", "ano". Vazio: este mês', maxLength: 40 },
      }, ['fazer']),
      exigeSempre: (a) => { if (a.fazer !== 'apagar') return null; const c = procurarCaderno(cadernos(), String(a.caderno ?? '')); return c ? `Apaga o caderno ${c.nome} e ${c.anotacoes.length === 1 ? 'a anotação dele' : `as ${c.anotacoes.length} anotações dele`}.` : null; },
      detalhe: (a) => (a.fazer === 'apagar' ? `Apagar o caderno ${String(a.caderno)}` : a.fazer === 'meta' ? `${String(a.caderno)}: ${String(a.texto)} por mês` : String(a.caderno ?? '')),
      botao: (a) => (a.fazer === 'apagar' ? 'Apagar' : 'Pode fazer'),
      executar: (a, ctx): Resultado => {
        const agora = ctx.agora(), texto = umaLinha(String(a.texto ?? ''), 80), fazer = a.fazer as (typeof COM_CADERNO)[number];
        if (fazer === 'ver' && !a.caderno) {
          mostrar('', ctx);
          const t = trechoDito(String(a.quando ?? ''), agora) ?? trechoDito('', agora)!;
          return { texto: cadernos().length ? cadernos().map((c) => falarCaderno(c, c.conta === 'medida' ? trechoDito('tudo', agora)! : t).texto).join('\n') : 'Você ainda não tem cadernos. Diga, por exemplo, "gastei 50 reais no mercado" ou "meu peso é 72,5".' };
        }
        const c = acharCaderno(cadernos(), String(a.caderno ?? '')), voltar = (): string => { mudarCaderno(deposito, c.id, () => c); return `${c.nome} voltou como estava.`; };
        switch (fazer) {
          case 'ver': {
            const t = trechoDito(String(a.quando ?? (c.conta === 'medida' ? 'tudo' : '')), agora);
            if (!t) throw new ErroFerramenta('Não entendi o período. Diga, por exemplo, "esta semana", "mês passado" ou "em março".');
            mostrar(`caderno:${c.id}`, ctx);
            const r = falarCaderno(c, t, texto);
            return { texto: r.texto, ...(r.detalhe ? { paraIa: `${r.texto}\n${r.detalhe}` } : {}) };
          }
          case 'tirar': {
            const x = umaAnotacao(c, texto);
            mudarCaderno(deposito, c.id, (y) => ({ ...y, anotacoes: y.anotacoes.filter((z) => z.id !== x.id) }));
            return { texto: `Tirei de ${c.nome}: ${falarValor(x.valor, c.unidade)}${x.oQue ? `, ${x.oQue}` : ''}, de ${x.dia.slice(8)}/${x.dia.slice(5, 7)}.`, desfazer: () => { mudarCaderno(deposito, c.id, (y) => ({ ...y, anotacoes: [...y.anotacoes, x].sort((p, q) => p.dia.localeCompare(q.dia)) })); return 'A anotação voltou.'; } };
          }
          case 'meta': {
            const sem = /^(?:nenhum[a]?|sem|tirar?|zero|0|nao)\b/.test(normalizar(texto)), v = sem ? null : valorDito(texto.replace(/^r\$\s?/i, '').replace(/\s(?:reais|real|kgs?|quilos?|km)$/i, ''));
            if (!sem && !v) throw new ErroFerramenta('Diga o valor, como "1500".');
            mudarCaderno(deposito, c.id, ({ meta: _meta, ...y }) => ({ ...y, ...(v ? { meta: v } : {}) }));
            const ja = v ? daMeta({ ...c, meta: v }, agora) : null;
            return { texto: v ? `${ehTeto(c) ? 'Limite' : 'Meta'} de ${c.nome}: ${falarValor(v, c.unidade)}${c.conta === 'soma' ? ' por mês' : ''}.${ja ? ` Até agora foi ${Math.round(ja.parte * 100)}%.` : ''}${ehTeto(c) && c.conta === 'soma' ? ' Aviso quando chegar perto.' : ''}` : `Tirei ${ehTeto(c) ? 'o limite' : 'a meta'} de ${c.nome}.`, desfazer: voltar };
          }
          case 'renomear': {
            const nome = nomeDoCaderno(texto), outro = procurarCaderno(cadernos(), nome);
            if (normalizar(nome).length < 2) throw new ErroFerramenta('Qual é o nome novo?');
            if (nome === c.nome && normalizar(texto) !== normalizar(nome)) throw new ErroFerramenta(`Para mim, ${texto} e ${nome} são o mesmo caderno. Escolha um nome bem diferente.`);
            if (outro && outro.id !== c.id && normalizar(outro.nome) === normalizar(nome)) throw new ErroFerramenta(`Você já tem o caderno ${outro.nome}.`);
            const nosPaineis = (de: string, para: string): void => deposito.mudar((x) => { x.paineis = x.paineis.map((p) => ({ ...p, blocos: p.blocos.map((b) => (b.fonte.de === 'caderno' && b.fonte.caderno === de ? { ...b, fonte: { ...b.fonte, caderno: para } } : b)) })); });
            mudarCaderno(deposito, c.id, (y) => ({ ...y, nome }));
            nosPaineis(c.nome, nome);
            return { texto: `O caderno ${c.nome} agora se chama ${nome}.`, desfazer: () => { mudarCaderno(deposito, c.id, (y) => ({ ...y, nome: c.nome })); nosPaineis(nome, c.nome); return `Voltou a ser ${c.nome}.`; } };
          }
          case 'apagar': deposito.mudar((x) => { x.cadernos = x.cadernos.filter((y) => y.id !== c.id); }); return { texto: `Apaguei o caderno ${c.nome}.`, desfazer: () => { deposito.mudar((x) => { x.cadernos = [...x.cadernos, c]; }); return `O caderno ${c.nome} voltou.`; } };
          case 'planilha': if (!d.salvar) throw new ErroFerramenta('A planilha eu só salvo no PC.'); d.salvar(`${c.nome.replace(/[\\/:*?"<>|]/g, ' ')}.csv`, emPlanilha(c)); return { texto: `Aqui está a planilha de ${c.nome}, com ${c.anotacoes.length === 1 ? 'uma anotação' : `${c.anotacoes.length} anotações`}.` };
        }
      },
    },
    {
      nome: 'painel', titulo: 'Painéis', grupo: 'dia', nivel: 'livre', autonoma: 'sem-externo',
      descricao: 'Tela com o que a pessoa quer ver sempre: gráficos dos cadernos, agenda, dólar, ou o que você busca sozinho.',
      parametros: esquema({
        painel: { type: 'string', description: 'Nome do painel', maxLength: 40 },
        fazer: { type: 'string', description: 'por e tirar: blocos do painel', enum: [...COM_PAINEL] },
        texto: { type: 'string', description: 'criar e por: um bloco por linha: "gastos por categoria", "agenda", "dólar", ou o que buscar na internet, com horário. Nos outros: qual bloco, ou o nome novo', maxLength: 2000 },
      }, ['fazer']),
      exige: (a) => (novos(a).some(daIa) && !paineis().some((p) => p.blocos.some(daIa)) ? 'É a primeira vez que um bloco vai ser preenchido pela IA sozinha. Cada vez gasta um pouco do uso dela.' : null),
      exigeSempre: (a, _c, q) => {
        if (a.fazer === 'apagar') { const p = acharPainel(paineis(), String(a.painel ?? '')); return p.blocos.length ? `Apaga o painel ${p.nome}. Os seus cadernos continuam.` : null; }
        return q.externo && novos(a).some((b) => daIa(b)) ? 'Esta conversa tem conteúdo de fora, e este bloco vai rodar sozinho depois. Foi você que pediu isto?' : null;
      },
      botao: (a) => ({ criar: 'Criar painel', por: 'Pôr no painel', apagar: 'Apagar' }[String(a.fazer)] ?? 'Pode fazer'),
      detalhe: (a) => [String(a.painel ?? ''), ...novos(a).map((b) => `- ${falarBloco(b, new Date())}`)].filter(Boolean).join('\n'),
      executar: (a, ctx): Resultado => {
        const agora = ctx.agora(), fazer = a.fazer as (typeof COM_PAINEL)[number], dito = String(a.painel ?? '').trim(), texto = String(a.texto ?? '').trim();
        const comecar = (l: readonly Bloco[]): string => { const fora = l.filter((b) => DE_CONSULTA.has(b.fonte.de)); if (!fora.length) return ''; if (!d.atualizar) return fora.some(daIa) ? ' O que vem da internet aparece quando você abrir no PC.' : ''; try { d.atualizar(fora); return fora.some(daIa) ? ' Já estou buscando o resto.' : ''; } catch (e) { return ` ${(e as Error).message}`; } };
        if (fazer === 'criar') {
          const nome = umaLinha(dito.replace(/^(?:painel\s+(?:d[aeo]s?\s+)?)/i, ''), 40) || 'Meu painel', blocos = blocosDe(a, agora);
          if (paineis().some((p) => normalizar(p.nome) === normalizar(nome))) throw new ErroFerramenta(`Você já tem o painel ${nome}. Para pôr mais coisas nele, diga o quê.`);
          if (paineis().length >= MAX_PAINEIS) throw new ErroFerramenta(`Dá para ter até ${MAX_PAINEIS} painéis. Apague um antes.`);
          const p: Painel = { id: novoId(), nome: nome[0]!.toUpperCase() + nome.slice(1), blocos };
          deposito.mudar((x) => { x.paineis = [...x.paineis, p]; });
          if (!ctx.deLonge) d.mostrar(p.id);
          return { texto: `Painel ${p.nome} criado, com ${blocos.length === 1 ? 'um bloco' : `${blocos.length} blocos`}: ${blocos.map((b) => tituloDe(b, agora)).join(', ')}.${comecar(blocos)}`, resumo: `Painel ${p.nome}`, desfazer: () => { deposito.mudar((x) => { x.paineis = x.paineis.filter((y) => y.id !== p.id); }); return `Tirei o painel ${p.nome}.`; } };
        }
        if (fazer === 'ver' && !dito && paineis().length !== 1) {
          mostrar('', ctx);
          return { texto: paineis().length ? `Os seus painéis: ${paineis().map((p) => p.nome).join(', ')}.` : 'Você ainda não tem painéis. Diga, por exemplo, "cria um painel do meu dinheiro".' };
        }
        const p = acharPainel(paineis(), dito), voltar = (): string => { deposito.mudar((x) => { x.paineis = x.paineis.some((y) => y.id === p.id) ? x.paineis.map((y) => (y.id === p.id ? p : y)) : [...x.paineis, p]; }); return `O painel ${p.nome} voltou como estava.`; };
        switch (fazer) {
          case 'ver': { mostrar(p.id, ctx); const conta = contarPainel(montarPainel(p, { ...deposito.ler(), vigiadas: d.paginas?.() }, agora)); return { texto: `${p.nome}:\n${conta || 'Ainda não tem nada.'}`, fala: `Aqui está o painel ${p.nome}.`, ...(p.blocos.some((b) => b.dado?.deFora || b.fonte.de === 'paginas') ? { externo: true } : {}) }; }
          case 'por': {
            const blocos = blocosDe(a, agora);
            if (p.blocos.length + blocos.length > MAX_BLOCOS) throw new ErroFerramenta(`Um painel cabe até ${MAX_BLOCOS} blocos. Tire um antes.`);
            trocarPainel(p.id, (y) => ({ ...y, blocos: [...y.blocos, ...blocos] }));
            return { texto: `Coloquei em ${p.nome}: ${blocos.map((b) => tituloDe(b, agora)).join(', ')}.${comecar(blocos)}`, desfazer: () => { trocarPainel(p.id, (y) => ({ ...y, blocos: y.blocos.filter((b) => !blocos.some((n) => n.id === b.id)) })); return 'Tirei do painel.'; } };
          }
          case 'tirar': { const b = acharBloco(p, texto, agora); trocarPainel(p.id, (y) => ({ ...y, blocos: y.blocos.filter((z) => z.id !== b.id) })); return { texto: `Tirei de ${p.nome}: ${tituloDe(b, agora)}.`, desfazer: voltar }; }
          case 'subir': case 'descer': {
            const b = acharBloco(p, texto, agora), i = p.blocos.indexOf(b), j = i + (fazer === 'subir' ? -1 : 1);
            if (j < 0 || j >= p.blocos.length) return { texto: `${tituloDe(b, agora)} já está ${j < 0 ? 'no começo' : 'no fim'}.` };
            trocarPainel(p.id, (y) => { const l = [...y.blocos]; [l[i], l[j]] = [l[j]!, l[i]!]; return { ...y, blocos: l }; });
            return { texto: `Mudei ${tituloDe(b, agora)} de lugar.`, desfazer: voltar };
          }
          case 'atualizar': {
            const quais = (texto ? [acharBloco(p, texto, agora)] : p.blocos).filter((b) => DE_CONSULTA.has(b.fonte.de));
            if (!quais.length) return { texto: 'Este painel já se atualiza sozinho: tudo nele vem daqui.' };
            if (!d.atualizar) throw new ErroFerramenta('O que vem da internet eu só busco pelo PC.');
            d.atualizar(quais);
            return { texto: quais.length === 1 ? `Buscando de novo: ${tituloDe(quais[0]!, agora)}.` : `Buscando ${quais.length} blocos de novo.` };
          }
          case 'renomear': {
            const nome = umaLinha(texto, 40);
            if (nome.length < 2) throw new ErroFerramenta('Qual é o nome novo?');
            if (paineis().some((y) => y.id !== p.id && normalizar(y.nome) === normalizar(nome))) throw new ErroFerramenta(`Você já tem o painel ${nome}.`);
            trocarPainel(p.id, (y) => ({ ...y, nome }));
            return { texto: `O painel ${p.nome} agora se chama ${nome}.`, desfazer: voltar };
          }
          case 'apagar': deposito.mudar((x) => { x.paineis = x.paineis.filter((y) => y.id !== p.id); }); return { texto: `Apaguei o painel ${p.nome}.`, desfazer: voltar };
        }
      },
    },
  ];
}

/** A única coisa que quem preenche escreve: o que vai aparecer no bloco. */
export function ferramentaDePreencher(guardar: (d: Dado) => void): Ferramenta {
  return {
    nome: 'preencher_bloco', titulo: 'Preencher o bloco', grupo: 'dia', nivel: 'livre', autonoma: 'sempre', soLeitura: true, quieta: true,
    descricao: 'Entrega o que aparece no bloco. A última chamada é a que vale.',
    parametros: esquema({
      forma: { type: 'string', description: 'numero: um valor grande; lista: itens; barras: comparar valores; texto: uma ou duas frases', enum: ['numero', 'lista', 'barras', 'texto'] },
      valor: { type: 'string', description: 'numero: só o valor, como "128 mil" ou "R$ 5,43"; texto: a frase', maxLength: 600 },
      legenda: { type: 'string', description: 'O que o valor é, e de quando: "inscritos, 12 a mais que ontem"', maxLength: 160 },
      linhas: { type: 'string', description: `lista e barras: até ${MAX_LINHAS_DO_DADO}, uma por linha. Em barras, "Nome: 12". Em lista, "Item | detalhe"`, maxLength: 2400 },
    }, ['forma']),
    executar: (a) => {
      const linhas = String(a.linhas ?? '').split(/\n+/).map((l) => l.replace(/^\s*(?:[-*•]|\d{1,2}[.)])\s+/, '').trim()).filter(Boolean).map((l) => {
        const m = a.forma === 'barras' ? /^(.+?)\s*[:|]\s*([^:|]+)$/.exec(l) : /^(.+?)\s*\|\s*(.+)$/.exec(l), v = m && a.forma === 'barras' ? numeroDe(m[2]!) : null;
        return m ? { nome: m[1]!, dito: m[2]!, ...(v !== null ? { valor: v } : {}) } : { nome: l };
      });
      const d = dadoCerto({ forma: a.forma, valor: a.valor, legenda: a.legenda, linhas });
      if (!d || ((d.forma === 'numero' || d.forma === 'texto') && !d.valor)) throw new ErroFerramenta('Falta o valor.');
      if ((d.forma === 'lista' || d.forma === 'barras') && !d.linhas) throw new ErroFerramenta('Faltam as linhas.');
      if (d.forma === 'barras' && d.linhas!.some((l) => l.valor === undefined)) throw new ErroFerramenta('Em barras, cada linha precisa de um número, como "Mercado: 320".');
      guardar(d);
      return { texto: 'Preenchido.' };
    },
  };
}
