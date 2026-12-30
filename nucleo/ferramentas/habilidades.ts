import type { Deposito } from '../deposito';
import { esquema } from '../esquema';
import { acharHabilidades, guiaParaIa, lerHabilidade, MAX_LIGADAS, MAX_SUAS, MAX_TEXTO, novaSua, todasAsHabilidades, type Habilidade } from '../habilidades';
import type { DoCliente, DoServidor } from '../protocolo';
import { normalizar } from '../texto';
import { ErroFerramenta, type Ferramenta } from './registro';

const sim = (v: unknown): boolean => normalizar(String(v)) === 'sim';
const nomes = (l: readonly Habilidade[]): string => l.map((h) => h.nome).join(', ');

export function ligarHabilidade(deposito: Deposito, id: string, ligar: boolean): void {
  const { ligadas } = deposito.ler().habilidades;
  if (ligar && !ligadas.includes(id) && ligadas.length >= MAX_LIGADAS) throw new ErroFerramenta(`Dá para deixar até ${MAX_LIGADAS} habilidades ligadas. Desligue uma antes.`);
  deposito.mudar((d) => { d.habilidades.ligadas = d.habilidades.ligadas.filter((x) => x !== id).concat(ligar ? [id] : []); });
}

export function ferramentasDeHabilidades(d: { deposito: Deposito; mostrar(): void }): Ferramenta[] {
  const { deposito } = d;
  const todas = () => todasAsHabilidades(deposito.ler().habilidades);
  const achar = (nome: unknown): Habilidade => {
    const achadas = acharHabilidades(todas(), String(nome));
    if (achadas.length === 1) return achadas[0]!;
    if (achadas.length) throw new ErroFerramenta(`Qual delas: ${nomes(achadas.slice(0, 4))}?`);
    throw new ErroFerramenta(`Não tenho a habilidade "${String(nome).slice(0, 40)}". Diga "abre a loja de habilidades" para ver todas.`);
  };
  const comIa = () => { if (deposito.ler().config.cerebro === 'comandos') throw new ErroFerramenta('Uma habilidade ensina a IA a trabalhar de um jeito. Escolha uma IA em Configurações, na aba Cérebro.'); };
  const nome = { type: 'string' as const, description: 'Nome da habilidade', maxLength: 60 };
  return [
    {
      nome: 'usar_habilidade', titulo: 'Usar uma habilidade', grupo: 'memoria', nivel: 'livre', soLeitura: true,
      descricao: 'Carrega o guia de uma habilidade, que ensina como fazer aquele tipo de trabalho, e deixa em uso nesta conversa.',
      parametros: esquema({ nome }, ['nome']),
      executar: (a, ctx) => {
        if (!ctx.habilidade) throw new ErroFerramenta('Aqui não dá para usar habilidades.');
        comIa();
        const h = achar(a.nome);
        ctx.habilidade(h);
        return { texto: `Pronto, estou usando a habilidade ${h.nome} nesta conversa. Pode mandar.`, paraIa: guiaParaIa(h), resumo: h.nome };
      },
    },
    {
      nome: 'parar_habilidade', titulo: 'Parar de usar a habilidade', grupo: 'memoria', nivel: 'livre', soLeitura: true,
      descricao: 'Deixa de usar a habilidade desta conversa.',
      parametros: esquema({}),
      executar: (_a, ctx) => ({ texto: ctx.habilidade?.(null) ? 'Pronto, voltei ao meu jeito de sempre.' : 'Não estou usando nenhuma habilidade agora.' }),
    },
    {
      nome: 'ver_habilidades', titulo: 'Ver as habilidades', grupo: 'memoria', nivel: 'livre', soLeitura: true,
      descricao: 'Mostra as habilidades ligadas e as que dá para ligar.',
      parametros: esquema({}),
      executar: (_a, ctx) => {
        const { ligadas } = deposito.ler().habilidades;
        const suas = todas().filter((h) => ligadas.includes(h.id));
        const outras = todas().filter((h) => !ligadas.includes(h.id));
        if (ctx.origem !== 'ia' && !ctx.deLonge) d.mostrar();
        return {
          texto: [suas.length ? `Ligadas: ${nomes(suas)}.` : 'Nenhuma habilidade está ligada.', outras.length ? `Dá para ligar: ${nomes(outras)}.` : ''].filter(Boolean).join('\n'),
          fala: suas.length ? `Você tem ${suas.length === 1 ? 'uma habilidade ligada' : `${suas.length} habilidades ligadas`}, e ${outras.length} para ligar. Está tudo na tela.` : `Tenho ${outras.length} habilidades na loja. Está tudo na tela.`,
        };
      },
    },
    {
      nome: 'mudar_habilidade', titulo: 'Ligar ou desligar uma habilidade', grupo: 'memoria', nivel: 'livre', semExterno: true,
      descricao: 'Liga ou desliga uma habilidade, só quando a pessoa pedir. Ligada, você pode usar por conta própria quando o pedido combinar.',
      parametros: esquema({ nome, ligar: { type: 'string', description: '"sim" para ligar, "não" para desligar', enum: ['sim', 'não'] } }, ['nome', 'ligar']),
      perguntar: (a) => {
        const h = acharHabilidades(todas(), String(a.nome));
        if (!sim(a.ligar) || h.length !== 1 || !h[0]!.deFora || deposito.ler().habilidades.ligadas.includes(h[0]!.id)) return null;
        return { titulo: 'Ligar uma habilidade', botao: 'Ligar', detalhe: `${h[0]!.nome}, que veio de um arquivo.\n${h[0]!.descricao}\n\nEu vou poder usar por conta própria quando o pedido combinar.` };
      },
      executar: (a, ctx) => {
        const h = achar(a.nome);
        const ligar = sim(a.ligar);
        const antes = deposito.ler().habilidades.ligadas.includes(h.id);
        if (antes === ligar) return { texto: ligar ? `${h.nome} já está ligada.` : `${h.nome} já está desligada.` };
        if (ctx.origem === 'ia' && !/\bhabilidade/.test(normalizar(ctx.pedido))) throw new ErroFerramenta('A pessoa não falou de habilidades.');
        ligarHabilidade(deposito, h.id, ligar);
        return {
          texto: ligar ? `Liguei ${h.nome}. Vou usar quando combinar, ou quando você pedir.` : `Desliguei ${h.nome}.`,
          desfazer: () => { ligarHabilidade(deposito, h.id, antes); return `${h.nome} voltou a ficar ${antes ? 'ligada' : 'desligada'}.`; },
        };
      },
    },
  ];
}

type DaTela = Extract<DoCliente, { tipo: 'habilidade' }>;
/** O que os cliques da aba Habilidades fazem. O app e a demonstração usam o mesmo caminho. */
export function mexerNasHabilidades(deposito: Deposito, m: DaTela, agora: Date): DoServidor | null {
  const aviso = (texto: string, tom: 'ok' | 'erro' = 'ok'): DoServidor => ({ tipo: 'aviso', titulo: 'Habilidades', texto, falar: false, tom });
  try {
    if (m.fazer === 'adicionar') {
      if (typeof m.conteudo !== 'string' || m.conteudo.length > MAX_TEXTO * 2) return aviso('Esse arquivo é grande demais para uma habilidade.', 'erro');
      const lida = lerHabilidade(m.conteudo);
      if (!lida.ok) return aviso(lida.porque, 'erro');
      if (acharHabilidades(todasAsHabilidades(deposito.ler().habilidades), lida.nome).some((h) => normalizar(h.nome) === normalizar(lida.nome))) return aviso(`Já existe uma habilidade chamada "${lida.nome}". Troque o nome no arquivo.`, 'erro');
      if (deposito.ler().habilidades.suas.length >= MAX_SUAS) return aviso(`Dá para guardar até ${MAX_SUAS} habilidades de arquivo. Apague uma antes.`, 'erro');
      const sua = novaSua(lida, agora);
      const cabe = deposito.ler().habilidades.ligadas.length < MAX_LIGADAS;
      deposito.mudar((d) => { d.habilidades.suas = [...d.habilidades.suas, sua]; if (cabe) d.habilidades.ligadas = [...d.habilidades.ligadas, sua.id]; });
      return aviso(cabe ? `${sua.nome} está pronta para usar.` : `${sua.nome} foi guardada, mas desligada: você já tem ${MAX_LIGADAS} ligadas.`);
    }
    if (m.fazer === 'soltar') return null;
    const h = todasAsHabilidades(deposito.ler().habilidades).find((x) => x.id === m.id);
    if (!h) return null;
    if (m.fazer === 'ver') return { tipo: 'habilidade', id: h.id, texto: h.texto };
    if (m.fazer === 'ligar' || m.fazer === 'desligar') ligarHabilidade(deposito, h.id, m.fazer === 'ligar');
    else if (m.fazer === 'apagar' && h.deFora) deposito.mudar((d) => { d.habilidades = { ligadas: d.habilidades.ligadas.filter((x) => x !== h.id), suas: d.habilidades.suas.filter((x) => x.id !== h.id) }; });
    return null;
  } catch (e) {
    if (e instanceof ErroFerramenta) return aviso(e.message, 'erro');
    throw e;
  }
}
