import { acharModeloDeSom, cabe, cabeDito, duracaoDita, escolherModeloDeSom, MAX_DESCRICAO, MAX_LETRA, MODELOS_DE_SOM, recomendadoDeSom, recusaDoEstudio, segundosDoSom, type ModeloDeSom, type PedidoDoEstudio } from '../atelie';
import { esquema, type Args } from '../esquema';
import { avisoDaNuvem, ESPERA_MS, naoCabe, SEM_PROGRAMA, tamanhoDoModelo, tempoDito, type Atelie } from './atelie';
import { ErroFerramenta, type Ferramenta } from './registro';

/** Música e efeito sonoro, na mesma fila e com a mesma tela do Estúdio. */
export function ferramentaDeSom(f: Atelie): Ferramenta {
  const fazDe = (a: Args): ModeloDeSom['faz'] => (a.tipo === 'efeito' ? 'efeito' : 'musica');
  const letraDe = (a: Args): string => (fazDe(a) === 'musica' ? String(a.letra ?? '').trim() : '');
  const modeloPara = (a: Args): ModeloDeSom | null => { const faz = fazDe(a); return escolherModeloDeSom(String(a.modelo ?? ''), f.preferido()[faz], f.instalados(), faz, letraDe(a) !== ''); };
  return {
    nome: 'criar_som', titulo: 'Criar um som', grupo: 'arquivos', nivel: 'livre', autonoma: 'sempre',
    descricao: 'Compõe uma música nova, com ou sem letra cantada, ou cria um efeito sonoro, e salva em WAV. Tocar, pausar ou pular uma música que já existe: controlar_musica. Só se pedirem.',
    parametros: esquema({
      tipo: { type: 'string', description: 'Padrão: musica', enum: ['musica', 'efeito'] },
      descricao: { type: 'string', description: 'O que o modelo lê, em inglês. Música: estilo, clima, instrumentos, ritmo e, se for cantada, o tipo de voz. Sem nome de artista nem de música que já existe. Efeito: o som, o material e o lugar', maxLength: MAX_DESCRICAO },
      letra: { type: 'string', description: 'Só se for para cantar: a letra que a pessoa deu ou uma original sua, no idioma dela, com [verse] e [chorus]. Nunca a letra de uma música que já existe', maxLength: MAX_LETRA },
      segundos: { type: 'number', description: 'Música: até 180, padrão 60. Efeito: até 30, padrão 5' },
      modelo: { type: 'string', description: 'Só se ela disser qual, como "ACE-Step"', maxLength: 60 },
    }),
    frases: ['cria uma {tipo:musica} de {descricao}', 'crie uma {tipo:musica} de {descricao}', 'compõe uma {tipo:musica} de {descricao}', 'cria um {tipo:efeito} sonoro de {descricao}', 'crie um {tipo:efeito} sonoro de {descricao}'],
    // Com uma IA, é ela que escreve a descrição e a letra.
    pronta: () => f.semIa(),
    exigeSempre: async (a) => (f.nuvem && modeloPara(a) ? 'Neste servidor isso demora.' : null),
    detalhe: async (a) => {
      const m = modeloPara(a), letra = letraDe(a);
      return `${fazDe(a) === 'musica' ? 'Criar a música' : 'Criar o efeito sonoro'}${m ? ` com o ${m.nome}` : ''}${a.descricao ? `: ${String(a.descricao).slice(0, 400)}` : ''}${letra ? `\n\nLetra:\n${letra.slice(0, 600)}` : ''}${f.nuvem && m ? `\n\n${avisoDaNuvem(await f.medir(), undefined, 'som')}` : ''}`;
    },
    executar: async (a, ctx) => {
      if (!f.existe) throw new ErroFerramenta(SEM_PROGRAMA);
      const faz = fazDe(a), musica = faz === 'musica', descricao = String(a.descricao ?? '').trim(), letra = letraDe(a);
      if (!descricao) throw new ErroFerramenta(musica ? 'Como você quer a música?' : 'Que som você quer?');
      const recusa = recusaDoEstudio(faz, ctx.pedido, descricao, letra);
      if (recusa) throw new ErroFerramenta(recusa);
      const maquina = await f.medir(), m = modeloPara(a);
      if (!m) {
        const serve = MODELOS_DE_SOM.filter((x) => x.faz === faz && (!letra || x.canta)), indicado = recomendadoDeSom(maquina, faz);
        const bom = serve.find((x) => x.id === indicado) ?? serve.find((x) => cabe(x, maquina) !== 'nao');
        if (!bom) throw new ErroFerramenta(naoCabe(serve[0]!, maquina, f.nuvem));
        if (!ctx.deLonge) f.mostrar('modelos');
        const tem = f.instalados().length > 0;
        return { texto: `${tem ? `Nenhum dos modelos que você já baixou ${letra ? 'canta' : musica ? 'faz música' : 'faz efeito sonoro'}` : `Para criar ${musica ? 'músicas' : 'efeitos sonoros'} eu preciso de um modelo, e nenhum foi baixado ainda`}. ${ctx.deLonge ? 'No computador, abra o Estúdio' : 'Abri o Estúdio com a lista'}: para esta máquina eu indico o ${bom.nome}, que tem ${tamanhoDoModelo(bom)}. Baixar é só com o seu clique.`, paraIa: `Nada foi criado: falta baixar um modelo, e isso só a pessoa pode fazer, com um clique na tela do Estúdio. Indicado: ${bom.nome}, ${tamanhoDoModelo(bom)}. Não tente de novo agora.` };
      }
      const como = cabe(m, maquina);
      if (como === 'nao') throw new ErroFerramenta(naoCabe(m, maquina, f.nuvem));
      const quer = a.modelo ? acharModeloDeSom(String(a.modelo), faz) : undefined, segundos = segundosDoSom(m, a.segundos);
      const p: PedidoDoEstudio = { fazer: faz, modelo: m.id, titulo: ctx.pedido || descricao, descricao, forma: 'quadrada', quantas: 1, segundos, ...(letra ? { letra } : {}) };
      const w = f.pedir(p);
      let dito = '';
      const relogio = setInterval(() => { const agora = `${w.t.agora}${w.t.feito > 0 ? `, ${Math.round(w.t.feito * 100)}%` : ''}`; if (w.t.agora && agora !== dito) ctx.contar?.(dito = agora); }, 700);
      const acabou = await w.esperar(ctx.sinal, ESPERA_MS).finally(() => clearInterval(relogio));
      const pronto = musica ? 'pronta' : 'pronto';
      const aviso = [
        quer && quer.id !== m.id ? `Usei o ${m.nome}, porque o ${quer.nome} ${quer.faz !== faz ? `não faz ${musica ? 'música' : 'efeito'}` : f.instalados().includes(quer.id) ? 'não canta' : 'ainda não foi baixado'}.` : '',
        Number(a.segundos) > m.maximo ? `O ${m.nome} vai até ${duracaoDita(m.maximo)}.` : '',
      ].filter(Boolean).map((x) => ` ${x}`).join('');
      if (!acabou) {
        const leva = f.quantoLeva(m.id), espera = w.t.estado === 'esperando';
        return { texto: `${espera ? `${w.t.agora}. Começo sozinho depois` : `Ainda estou criando, com o ${m.nome}. ${leva ? `Costuma levar ${tempoDito(leva * w.t.vezes)}` : como !== 'bem' ? cabeDito(m, maquina) : 'A primeira vez é a mais demorada'}`}. Aviso quando ficar ${pronto}.${aviso}`, paraIa: `${espera ? w.t.agora : 'Ainda criando'}. ${musica ? 'A música aparece sozinha' : 'O efeito aparece sozinho'} na conversa quando ficar ${pronto}: não peça de novo nem espere.${aviso}` };
      }
      if (w.t.estado === 'parado') throw new ErroFerramenta('Cancelado.');
      if (w.t.estado === 'erro') throw new ErroFerramenta(`${w.t.agora}${f.nuvem ? ' Aqui na nuvem o hardware é fraco para isso.' : ''}`);
      const fotos = (await Promise.all(w.caminhos.map((c) => f.foto(c).catch(() => null)))).filter((x) => x !== null);
      const oque = `${musica ? `criei uma música${letra ? ' cantada' : ''}` : 'criei um efeito sonoro'} de ${duracaoDita(segundos)}`;
      return {
        texto: `Pronto, ${oque} com o ${m.nome}. Está na pasta Menoli, dentro de Músicas.${aviso}`, fala: `Pronto, ${oque}.`,
        paraIa: `Feito com o ${m.nome}. O som já aparece na conversa, com os botões de abrir. Você não ouviu: não descreva como ficou.${aviso} Arquivo:\n${w.caminhos.join('\n')}`,
        resumo: w.t.imagens.map((i) => i.nome).join(', '), rastro: w.caminhos.map((caminho) => ({ fez: 'criou' as const, caminho })), ...(fotos.length ? { fotos } : {}),
        desfazer: async () => { await f.lixeira([...w.caminhos]); return `Mandei ${musica ? 'a música' : 'o efeito'} para a Lixeira.`; },
      };
    },
  };
}
