import type { Deposito } from '../deposito';
import { esquema } from '../esquema';
import { umaLinha } from '../habilidades';
import { acharObjetivo, acharPasso, comAPessoa, comNota, feitos, lerPassos, lerPrazo, lerRitmo, MAX_ANDANDO, MAX_OBJETIVOS, MAX_PASSOS_DO_OBJETIVO, mudarObjetivo, novoPasso, passoPorExtenso, quandoAvanca, resumoDoObjetivo, RITMO_PADRAO, type Objetivo } from '../objetivos';
import { normalizar } from '../texto';
import { novoId } from '../tipos';
import { ErroFerramenta, type Ferramenta, type Resultado } from './registro';

const MUDANCAS = ['passo_feito', 'passo_aberto', 'novo_passo', 'tirar_passo', 'contar', 'avancar', 'parar', 'pausar', 'retomar', 'concluir', 'prazo', 'quando', 'apagar'] as const;

export interface PartesDosObjetivos {
  deposito: Deposito;
  /** Há uma IA ligada. Sem ela, os passos são só uma lista com lembrete. */
  comIa(): boolean;
  /** Começa a trabalhar agora. Lança com o motivo quando não dá. Sem isto, este aparelho não trabalha sozinho. */
  avancar?(id: string, novidade: string, externo: boolean): void;
  parar?(id: string): boolean;
  mostrar(): void;
}

const ficha = (o: Objetivo, agora: Date): string => [
  resumoDoObjetivo(o, agora), ...o.passos.map((p, i) => passoPorExtenso(p, i + 1)),
  o.estado === 'andando' ? (o.quando ? `Ele avança sozinho ${quandoAvanca(o)}.` : 'Só avança quando a pessoa pedir.') : '',
  ...o.diario.slice(-4).map((n) => `${n.por === 'pessoa' ? 'A pessoa contou' : 'Você anotou'} em ${new Date(n.quando).toLocaleDateString('pt-BR')}: ${n.texto}`),
].filter(Boolean).join('\n');

export function ferramentasDeObjetivos(d: PartesDosObjetivos): Ferramenta[] {
  const { deposito } = d;
  const todos = (): readonly Objetivo[] => deposito.ler().objetivos;
  const achar = (dito: unknown): Objetivo => acharObjetivo(todos(), String(dito));
  const voltar = (antes: Objetivo) => () => { mudarObjetivo(deposito, antes.id, () => antes); return `"${antes.titulo}" voltou como estava.`; };
  const montar = (a: Record<string, unknown>, pedido: string, agora: Date): Objetivo => {
    let titulo = umaLinha(String(a.titulo), 120), ate = a.ate === undefined ? '' : lerPrazo(String(a.ate), agora);
    // "Vender o carro até o fim do mês": o prazo veio no nome.
    const m = a.ate === undefined ? /^(.{3,}?),?\s+at[ée]\s+(.+)$/i.exec(titulo) : null;
    if (m) try { ate = lerPrazo(m[2]!, agora); titulo = m[1]!; } catch { /* "ler até a página 200" não é prazo */ }
    titulo = umaLinha(titulo, 80);
    if (normalizar(titulo).replace(/[^a-z0-9]/g, '').length < 3) throw new ErroFerramenta('Diga qual é o objetivo.');
    const vivos = todos().filter((o) => o.estado !== 'concluido');
    if (vivos.some((o) => normalizar(o.titulo) === normalizar(titulo))) throw new ErroFerramenta(`Você já tem o objetivo "${titulo}".`);
    if (vivos.filter((o) => o.estado === 'andando').length >= MAX_ANDANDO) throw new ErroFerramenta(`Já estou cuidando de ${MAX_ANDANDO} objetivos. Pause ou conclua um antes.`);
    if (todos().length >= MAX_OBJETIVOS && vivos.length >= MAX_OBJETIVOS) throw new ErroFerramenta(`Dá para guardar até ${MAX_OBJETIVOS}. Apague um antes.`);
    return {
      id: novoId(), titulo: titulo[0]!.toUpperCase() + titulo.slice(1), pedido: umaLinha(pedido, 600), ate, estado: 'andando',
      passos: lerPassos(String(a.passos ?? '')).slice(0, MAX_PASSOS_DO_OBJETIVO).map(novoPasso), diario: [],
      quando: a.quando === undefined ? (d.avancar ? RITMO_PADRAO : null) : lerRitmo(String(a.quando), agora), criadoEm: agora.toISOString(),
    };
  };
  const nome = { type: 'string' as const, description: 'Nome do objetivo, ou parte dele', maxLength: 120 };
  return [
    {
      nome: 'criar_objetivo', titulo: 'Criar um objetivo', grupo: 'dia', nivel: 'confirmar', semExterno: true, autonoma: 'sem-externo',
      descricao: 'Para o que leva dias ou semanas, como "quero vender meu carro até o fim do mês": divide em passos e continua sozinho. Não é para o que se resolve agora.',
      parametros: esquema({
        titulo: { type: 'string', description: 'Curto, com o verbo: "Vender o carro"', maxLength: 120 },
        ate: { type: 'string', description: 'O dia limite, como 2027-01-31. Só se a pessoa disser', maxLength: 40 },
        passos: { type: 'string', description: 'De 3 a 8 passos pequenos, um por linha. Comece com "você:" os que só a pessoa pode fazer', maxLength: 3000 },
        quando: { type: 'string', description: 'Quando avançar sozinho, como "toda segunda às 9", ou "nunca". Só se a pessoa disser: o normal é todo dia às 9h', maxLength: 80 },
      }, ['titulo']),
      frases: ['cria um objetivo de {titulo}', 'crie um objetivo de {titulo}', 'novo objetivo {titulo}', 'cria o objetivo {titulo}', 'adiciona o objetivo {titulo}'],
      botao: () => 'Criar objetivo',
      detalhe: (a, _c, quando) => {
        const o = montar(a, quando?.pedido ?? '', new Date());
        return [resumoDoObjetivo(o, new Date()), ...o.passos.map((p, i) => `${i + 1}. ${p.de === 'pessoa' ? 'Você: ' : ''}${p.texto}`), '', o.quando ? `Eu avanço sozinho ${quandoAvanca(o)}. Isso gasta um pouco do uso da sua IA.` : 'Eu só avanço quando você pedir.'].join('\n');
      },
      executar: (a, ctx) => {
        const agora = ctx.agora(), o = { ...montar(a, ctx.pedido, agora), ...(ctx.externo ? { deFora: true as const } : {}) };
        deposito.mudar((x) => {
          const velhos = x.objetivos.filter((y) => y.estado === 'concluido');
          // O espaço acaba pelos concluídos mais antigos.
          const sai = x.objetivos.length >= MAX_OBJETIVOS ? velhos[0]?.id : undefined;
          x.objetivos = [...x.objetivos.filter((y) => y.id !== sai), o];
        });
        const dela = comAPessoa(o)[0];
        // Criado na tela só com o nome: ele já começa, dividindo em passos.
        if (ctx.origem === 'painel' && !o.passos.length && d.avancar && d.comIa()) d.avancar(o.id, '', false);
        return {
          texto: `Anotei o objetivo "${o.titulo}"${o.passos.length ? `, com ${o.passos.length} ${o.passos.length === 1 ? 'passo' : 'passos'}` : ''}.${o.quando ? ` Eu avanço nele ${quandoAvanca(o)} e te chamo quando precisar.` : ''}${dela ? ` A sua primeira parte: ${dela.texto}.` : ''}`, resumo: o.titulo,
          desfazer: () => { d.parar?.(o.id); deposito.mudar((x) => { x.objetivos = x.objetivos.filter((y) => y.id !== o.id); }); return `Tirei o objetivo "${o.titulo}".`; },
        };
      },
    },
    {
      nome: 'ver_objetivos', titulo: 'Ver os objetivos', grupo: 'dia', nivel: 'livre', soLeitura: true,
      descricao: 'Os objetivos da pessoa, com os passos e o que espera por ela.',
      parametros: esquema({ objetivo: { ...nome, description: 'Só para ver um' } }),
      frases: ['meus objetivos', 'quais são meus objetivos', 'quais são os meus objetivos', 'como estão meus objetivos', 'como estão os meus objetivos', 'como vão meus objetivos', 'como andam meus objetivos', 'mostra meus objetivos', 'abre meus objetivos', 'abre os objetivos', 'ver objetivos', 'como está o objetivo {objetivo}', 'como vai o objetivo {objetivo}'],
      executar: (a, ctx): Resultado => {
        const agora = ctx.agora();
        if (ctx.origem !== 'ia' && !ctx.deLonge) d.mostrar();
        if (a.objetivo) { const o = achar(a.objetivo); return { texto: `${resumoDoObjetivo(o, agora)}.`, paraIa: ficha(o, agora), ...(o.deFora ? { externo: true } : {}) }; }
        const vivos = todos().filter((o) => o.estado !== 'concluido'), prontos = todos().length - vivos.length;
        if (!vivos.length) return { texto: prontos ? `Nenhum em andamento. Você já concluiu ${prontos}.` : 'Você ainda não tem objetivos. Diga, por exemplo, "quero vender meu carro até o fim do mês".' };
        return {
          texto: vivos.map((o) => `${resumoDoObjetivo(o, agora)}.`).join('\n'), paraIa: vivos.map((o) => ficha(o, agora)).join('\n\n'), ...(vivos.some((o) => o.deFora) ? { externo: true } : {}),
          fala: vivos.length > 2 ? `Você tem ${vivos.length} objetivos. ${(() => { const e = vivos.filter((o) => comAPessoa(o).length); return e.length ? `${e.length === 1 ? 'Um espera' : `${e.length} esperam`} por você.` : 'Nenhum espera por você.'; })()} A lista está na tela.` : vivos.map((o) => `${resumoDoObjetivo(o, agora)}.`).join(' '),
        };
      },
    },
    {
      nome: 'mudar_objetivo', titulo: 'Mudar um objetivo', grupo: 'dia', nivel: 'livre', autonoma: 'sempre',
      descricao: 'Muda um objetivo que já existe: os passos, o prazo, uma novidade, uma pausa ou o fim. Use quando a pessoa contar que algo dele andou.',
      parametros: esquema({
        objetivo: nome,
        fazer: { type: 'string', description: 'contar guarda uma novidade que a pessoa disse; avancar começa a trabalhar agora', enum: [...MUDANCAS] },
        passo: { type: 'string', description: 'O número do passo, para passo_feito, passo_aberto e tirar_passo', maxLength: 120 },
        texto: { type: 'string', description: 'O passo novo (comece com "você:" se for da pessoa), a novidade, o prazo ou quando avançar', maxLength: 800 },
      }, ['objetivo', 'fazer']),
      perguntar: (a) => (a.fazer === 'apagar' ? { titulo: 'Apagar o objetivo', detalhe: resumoDoObjetivo(achar(a.objetivo), new Date()), botao: 'Apagar' } : null),
      executar: (a, ctx): Resultado => {
        const agora = ctx.agora(), antes = achar(a.objetivo), texto = umaLinha(String(a.texto ?? ''), 800);
        const fazer = a.fazer as (typeof MUDANCAS)[number];
        const por = (fn: (o: Objetivo) => Objetivo): void => mudarObjetivo(deposito, antes.id, (o) => ({ ...fn(o), ...(ctx.externo ? { deFora: true as const } : {}) }));
        const preciso = (oque: string): void => { if (!texto) throw new ErroFerramenta(`Diga ${oque}.`); };
        const feito = (frase: string, volta = true): Resultado => ({ texto: frase, resumo: antes.titulo, ...(volta ? { desfazer: voltar(antes) } : {}) });
        const comecar = (novidade: string): void => {
          if (!d.avancar) throw new ErroFerramenta('Aqui eu só guardo os passos. Quem trabalha neles é o Menoli do computador ou do servidor.');
          if (antes.estado !== 'andando') throw new ErroFerramenta(`"${antes.titulo}" está ${antes.estado === 'pausado' ? 'pausado' : 'concluído'}. Retome antes.`);
          d.avancar(antes.id, novidade, ctx.externo === true);
        };
        switch (fazer) {
          case 'passo_feito': case 'passo_aberto': {
            const p = acharPasso(antes, String(a.passo ?? a.texto ?? '')), situacao = fazer === 'passo_feito' ? 'feito' as const : 'aberto' as const;
            por((o) => { const { emVao: _e, ...resto } = o; return { ...resto, passos: o.passos.map((x) => { if (x.id !== p.id) return x; const { nota: _n, ...limpo } = x; return { ...limpo, situacao }; }), ...(situacao === 'feito' && p.situacao !== 'feito' ? { diario: comNota(o, 'pessoa', `Passo feito: ${p.texto}`, agora).diario } : {}) }; });
            const o = achar(antes.id), n = feitos(o);
            return feito(situacao === 'feito' ? (n === o.passos.length ? `Esse era o último passo de "${o.titulo}". Se acabou mesmo, diga "conclui o objetivo ${o.titulo}".` : `Marquei: ${p.texto}. ${n} de ${o.passos.length} em "${o.titulo}".`) : `Reabri o passo: ${p.texto}.`);
          }
          case 'novo_passo': {
            preciso('qual é o passo');
            const novos = lerPassos(String(a.texto));
            if (antes.passos.length + novos.length > MAX_PASSOS_DO_OBJETIVO) throw new ErroFerramenta(`Um objetivo vai até ${MAX_PASSOS_DO_OBJETIVO} passos.`);
            por((o) => ({ ...o, passos: [...o.passos, ...novos.map(novoPasso)] }));
            return feito(`Coloquei em "${antes.titulo}": ${novos.map((p) => p.texto).join('; ')}.`);
          }
          case 'tirar_passo': { const p = acharPasso(antes, String(a.passo ?? a.texto ?? '')); por((o) => ({ ...o, passos: o.passos.filter((x) => x.id !== p.id) })); return feito(`Tirei o passo: ${p.texto}.`); }
          case 'contar': {
            preciso('o que aconteceu');
            por((o) => { const { emVao: _e, ...resto } = comNota(o, 'pessoa', texto, agora); return resto; });
            const vai = d.avancar !== undefined && d.comIa() && antes.estado === 'andando' && ctx.origem === 'painel';
            if (vai) comecar(texto);
            return feito(vai ? `Anotei em "${antes.titulo}" e já estou vendo o que muda.` : `Anotei em "${antes.titulo}".`, !vai);
          }
          case 'avancar': comecar(texto); return feito(`Estou trabalhando em "${antes.titulo}". Te conto quando terminar esta parte.`, false);
          case 'parar': return feito(d.parar?.(antes.id) ? `Parei de trabalhar em "${antes.titulo}" por agora.` : `Eu não estava trabalhando em "${antes.titulo}" agora.`, false);
          case 'pausar': d.parar?.(antes.id); por((o) => ({ ...o, estado: 'pausado' })); return feito(`Pausei "${antes.titulo}".`);
          case 'retomar': {
            if (antes.estado !== 'andando' && todos().filter((o) => o.estado === 'andando').length >= MAX_ANDANDO) throw new ErroFerramenta(`Já estou cuidando de ${MAX_ANDANDO} objetivos. Pause um antes.`);
            por((o) => { const { fim: _f, emVao: _e, ...resto } = o; return { ...resto, estado: 'andando' }; });
            return feito(`Voltei a cuidar de "${antes.titulo}".`);
          }
          case 'concluir': d.parar?.(antes.id); por((o) => ({ ...o, estado: 'concluido', fim: agora.toISOString() })); return feito(`Objetivo concluído: ${antes.titulo}. Parabéns!`);
          case 'prazo': { const ate = lerPrazo(texto, agora); por((o) => ({ ...o, ate })); return feito(`${resumoDoObjetivo(achar(antes.id), agora)}.`); }
          case 'quando': { const quando = lerRitmo(texto, agora); por((o) => ({ ...o, quando })); return feito(quando ? `Vou avançar em "${antes.titulo}" ${quandoAvanca({ quando })}.` : `Só vou mexer em "${antes.titulo}" quando você pedir.`); }
          case 'apagar': {
            d.parar?.(antes.id);
            deposito.mudar((x) => { x.objetivos = x.objetivos.filter((y) => y.id !== antes.id); });
            return { texto: `Apaguei o objetivo "${antes.titulo}".`, resumo: antes.titulo, desfazer: () => { if (!todos().some((y) => y.id === antes.id)) deposito.mudar((x) => { x.objetivos = [...x.objetivos, antes]; }); return `O objetivo "${antes.titulo}" voltou.`; } };
          }
        }
      },
    },
  ];
}

/** A única ação que só existe para quem trabalha no objetivo. Ela não alcança outro objetivo. */
export function ferramentaDeRegistrarAvanco(deposito: Deposito, id: string, mexeu: () => void): Ferramenta {
  return {
    nome: 'registrar_avanco', titulo: 'Registrar o avanço', grupo: 'dia', nivel: 'livre', autonoma: 'sempre', quieta: true,
    descricao: 'Guarda o que mudou neste objetivo: um passo feito, um passo novo, ou um passo que agora depende da pessoa.',
    parametros: esquema({
      situacao: { type: 'string', description: 'feito: você terminou o passo; esperando: falta a pessoa; novo: um passo que não estava na lista', enum: ['feito', 'esperando', 'novo'] },
      passo: { type: 'string', description: 'O número do passo, para feito e esperando', maxLength: 120 },
      texto: { type: 'string', description: 'feito: o resultado em uma frase; esperando: o que você precisa dela; novo: o passo, começando com "você:" se for dela', maxLength: 300 },
    }, ['situacao']),
    executar: (a, ctx) => {
      const o = deposito.ler().objetivos.find((x) => x.id === id);
      if (!o) throw new ErroFerramenta('A pessoa apagou este objetivo. Pare.');
      const texto = umaLinha(String(a.texto ?? ''), 300);
      const por = (fn: (o: Objetivo) => Objetivo): void => { mudarObjetivo(deposito, id, (x) => ({ ...fn(x), ...(ctx.externo ? { deFora: true as const } : {}) })); mexeu(); };
      if (a.situacao === 'novo') {
        const novos = lerPassos(String(a.texto ?? ''));
        if (!novos.length) throw new ErroFerramenta('Diga qual é o passo.');
        if (o.passos.length + novos.length > MAX_PASSOS_DO_OBJETIVO) throw new ErroFerramenta(`Um objetivo vai até ${MAX_PASSOS_DO_OBJETIVO} passos.`);
        por((x) => ({ ...x, passos: [...x.passos, ...novos.map(novoPasso)] }));
        return { texto: `Passo ${o.passos.length + 1} criado.` };
      }
      const p = acharPasso(o, String(a.passo ?? ''));
      if (a.situacao === 'esperando' && !texto) throw new ErroFerramenta('Diga em "texto" o que você precisa da pessoa.');
      const situacao = a.situacao === 'feito' ? 'feito' as const : 'esperando' as const;
      por((x) => ({ ...x, passos: x.passos.map((y) => { if (y.id !== p.id) return y; const { nota: _n, ...limpo } = y; return { ...limpo, situacao, ...(texto ? { nota: texto } : {}) }; }) }));
      return { texto: situacao === 'feito' ? 'Passo marcado como feito.' : 'Ficou com a pessoa. Ela vai ver isso.' };
    },
  };
}
