import { acharModeloDeSom, cabe, cabeDito, duracaoDita, escolherModelo, escolherModeloDeSom, FORMAS_DE_IMAGEM, MAX_DESCRICAO, MAX_LETRA, MODELOS_DE_IMAGEM, MODELOS_DE_SOM, recomendado, recomendadoDeSom, recusaDoEstudio, segundosDoSom, type ModeloDeSom, type PedidoDoEstudio } from '../atelie';
import { pedeCenas } from '../cenas';
import { esquema, type Args } from '../esquema';
import { MAX_FILME_S } from '../filmagem';
import { caberNaNarracao, escolherVozes, lerRoteiro, lerVozes, MAX_NARRACAO } from '../narracao';
import { quantoDura } from '../leitura';
import { avisoDaNuvem, ESPERA_MS, naoCabe, SEM_PROGRAMA, tamanhoDoModelo, tempoDito, type Atelie } from './atelie';
import { ErroFerramenta, type Contexto, type Ferramenta, type Resultado } from './registro';

/** O que a IA escreve para ser dito. Mais do que isto, ela manda em um arquivo. */
const MAX_FALADO = 12_000;
/** Desenhar uma história leva minutos. Só dá tempo de saber se começou bem. */
const COMECOU_MS = 20_000;
type NaFila = ReturnType<Atelie['pedir']>;

/** Música, efeito sonoro e narração, na mesma fila e com a mesma tela do Estúdio. */
export function ferramentaDeSom(f: Atelie): Ferramenta {
  const fazDe = (a: Args): ModeloDeSom['faz'] => (a.tipo === 'efeito' ? 'efeito' : 'musica');
  const desenha = (a: Args): boolean => Boolean(a.video) && pedeCenas(String(a.fundo ?? '')) !== null;
  const letraDe = (a: Args): string => (fazDe(a) === 'musica' ? String(a.letra ?? '').trim() : '');
  const modeloPara = (a: Args): ModeloDeSom | null => { const faz = fazDe(a); return escolherModeloDeSom(String(a.modelo ?? ''), f.preferido()[faz], f.instalados(), faz, letraDe(a) !== ''); };
  /** Conta o andamento enquanto espera. Falso: ainda não acabou, e a conversa segue. */
  const esperar = async (w: NaFila, ctx: Contexto, ate = ESPERA_MS): Promise<boolean> => {
    let dito = '';
    const relogio = setInterval(() => { const agora = `${w.t.agora}${w.t.feito > 0 ? `, ${Math.round(w.t.feito * 100)}%` : ''}`; if (w.t.agora && agora !== dito) ctx.contar?.(dito = agora); }, 700);
    const acabou = await w.esperar(ctx.sinal, ate).finally(() => clearInterval(relogio));
    if (w.t.estado === 'parado') throw new ErroFerramenta('Cancelado.');
    if (w.t.estado === 'erro') throw new ErroFerramenta(`${w.t.agora}${f.nuvem && w.t.modelo !== 'vozes' ? ' Aqui na nuvem o hardware é fraco para isso.' : ''}`);
    return acabou;
  };
  const entregar = async (w: NaFila, oque: string): Promise<Pick<Resultado, 'resumo' | 'rastro' | 'fotos' | 'desfazer'>> => {
    const fotos = (await Promise.all(w.caminhos.map((c) => f.foto(c).catch(() => null)))).filter((x) => x !== null);
    return {
      resumo: w.t.imagens.map((i) => i.nome).join(', '), rastro: [...w.caminhos, ...w.cenas ?? []].map((caminho) => ({ fez: 'criou' as const, caminho })), ...(fotos.length ? { fotos } : {}),
      desfazer: async () => { await f.lixeira([...w.caminhos, ...w.cenas ?? []]); return `Mandei ${oque} ${w.cenas?.length ? 'e as imagens ' : ''}para a Lixeira.`; },
    };
  };
  /** Quem desenha as cenas de uma história, ou por que ainda não dá. */
  const paraAsCenas = async (ctx: Contexto): Promise<{ modelo: NonNullable<PedidoDoEstudio['cenas']>['modelo'] } | Resultado> => {
    if (!f.existe) throw new ErroFerramenta(SEM_PROGRAMA);
    if (f.semIa()) throw new ErroFerramenta('Para desenhar as cenas eu preciso de uma IA ligada: é ela que lê o texto e diz o que aparece em cada parte. Ligue uma em Configurações, ou escolha você as imagens.');
    const maquina = await f.medir(), m = escolherModelo('', f.preferido().imagem, f.instalados(), false), bom = m ?? MODELOS_DE_IMAGEM.find((x) => x.id === recomendado(maquina)) ?? MODELOS_DE_IMAGEM[0]!;
    if (cabe(bom, maquina) === 'nao') throw new ErroFerramenta(naoCabe(bom, maquina, f.nuvem));
    if (m) return { modelo: m.id };
    if (!ctx.deLonge) f.mostrar('modelos');
    return { texto: `Para desenhar as cenas eu preciso de um modelo de imagem, e nenhum foi baixado ainda. ${ctx.deLonge ? 'No computador, abra o Estúdio' : 'Abri o Estúdio com a lista'}: para esta máquina eu indico o ${bom.nome}, que tem ${tamanhoDoModelo(bom)}. Baixar é só com o seu clique.`, paraIa: `Nada foi criado: falta baixar um modelo de imagem, e isso só a pessoa pode fazer, com um clique na tela do Estúdio. Indicado: ${bom.nome}, ${tamanhoDoModelo(bom)}. Se ela não quiser esperar, faça o mesmo vídeo sem fundo.` };
  };
  const narrar = async (a: Args, ctx: Contexto): Promise<Resultado> => {
    const prontas = f.narrar?.prontas() ?? [], escrito = String(a.texto ?? '').trim(), doArquivo = String(a.arquivo ?? '').trim();
    if (!f.narrar || !prontas.length) return { texto: 'Para narrar eu uso as minhas vozes, e elas ainda não foram baixadas. Baixe em Configurações, na aba Voz, e peça de novo.', paraIa: 'Nada foi gravado: faltam as vozes, e baixar é só com um clique da pessoa em Configurações, na aba Voz. Não tente de novo agora.' };
    if (!escrito && !doArquivo) throw new ErroFerramenta('O que eu narro? Diga o nome do arquivo ou mande o texto.');
    const lido: { titulo: string; texto: string; aviso?: string } = escrito ? { titulo: '', texto: escrito } : await f.narrar.ler(a, ctx), { texto, cortou } = caberNaNarracao(lido.texto);
    const { pessoas, trechos } = lerRoteiro(texto), letras = trechos.reduce((n, t) => n + t.texto.length, 0);
    if (!letras) throw new ErroFerramenta('Não achei nada para dizer nesse texto.');
    const ditas = lerVozes(String(a.vozes ?? ''), pessoas, prontas), vozes = escolherVozes(pessoas, ditas.vozes, f.narrar.deSempre(), prontas);
    const forma = FORMAS_DE_IMAGEM.find((x) => x.id === a.video)?.id, dito = String(a.fundo ?? '').trim(), novas = forma ? pedeCenas(dito) : null, quemDesenha = novas ? await paraAsCenas(ctx) : null;
    if (quemDesenha && !('modelo' in quemDesenha)) return quemDesenha;
    const cenas = quemDesenha ? { ...novas, ...quemDesenha, estilo: String(a.descricao ?? '').trim() } : undefined, fundos = forma && dito && !cenas ? await f.fundos?.(dito, ctx) : undefined, pediu = String(a.trilha ?? '').trim(), trilha = pediu ? await f.trilha?.(pediu) : undefined;
    const w = f.pedir({ fazer: 'narracao', modelo: 'vozes', titulo: lido.titulo ? `Narração de ${lido.titulo}` : ctx.pedido || trechos[0]!.texto, descricao: texto, forma: forma ?? 'quadrada', quantas: 1, vozes: vozes.map((v) => v.id), ...(trilha ? { trilha } : {}), ...(forma ? { filme: true as const, ...(cenas ? { cenas } : fundos?.length ? { fundos } : {}) } : {}) });
    const comVoz = (v: { nome: string } | undefined): string => `com a ${/^voz /i.test(v!.nome) ? '' : 'voz '}${v!.nome}`;
    const atras = trilha ? `, e ${trilha.nome} tocando atrás` : '', quem = (pessoas.length ? pessoas.map((p, i) => `${p} ${comVoz(vozes[i])}`).join(', ').replace(/, ([^,]*)$/, ' e $1') : comVoz(vozes[0])) + atras;
    const aviso = [ditas.naoAchei.length ? `Não achei a voz ${ditas.naoAchei.join(' nem ')}.` : '', cortou ? `O texto é comprido demais, então vai só o começo, até ${MAX_NARRACAO.toLocaleString('pt-BR')} letras.` : '', lido.aviso ?? ''].filter(Boolean).map((x) => ` ${x}`).join('');
    if (!await esperar(w, ctx, cenas ? COMECOU_MS : ESPERA_MS)) {
      const leva = f.quantoLeva('vozes', w.t.vezes);
      if (cenas) return { texto: `${w.t.estado === 'esperando' ? `${w.t.agora}. Começo sozinho depois.` : `Comecei. Desenho ${w.t.cenas === 1 ? 'uma cena' : w.t.cenas ? `${w.t.cenas} cenas` : 'as cenas'}, gravo a narração, ${quem}, e monto o vídeo. ${w.t.leva ? `Costuma levar ${tempoDito(w.t.leva)}.` : 'Leva alguns minutos por cena.'}`} Aviso quando ficar pronto.${aviso}`, paraIa: `Ainda criando o vídeo: cenas, narração e montagem. Ele aparece sozinho na conversa quando ficar pronto, e as imagens ficam na pasta Menoli, dentro de Imagens. Não peça de novo, não crie as imagens por fora nem espere.${aviso}` };
      return { texto: `${w.t.estado === 'esperando' ? `${w.t.agora}. Começo sozinho depois` : `Ainda estou gravando, ${quem}. São cerca de ${quantoDura(letras)} de áudio${leva ? `, e costuma levar ${tempoDito(leva)}` : ''}`}. Aviso quando ${forma ? 'o vídeo ficar pronto' : 'ficar pronta'}.${aviso}`, paraIa: `Ainda gravando. ${forma ? 'O vídeo aparece sozinho na conversa quando ficar pronto' : 'A narração aparece sozinha na conversa quando ficar pronta'}: não peça de novo nem espere.${aviso}` };
    }
    const dura = duracaoDita(w.t.segundos ?? 1), fim = w.t.agora ? ` ${w.t.agora}` : '';
    // Sem janela aberta, ou comprido demais, o vídeo que ela pediu sai só em áudio.
    const filme = w.t.filme === true, oque = filme ? 'o vídeo' : 'a narração', n = w.cenas?.length ?? 0, semMusica = trilha !== undefined && !w.t.trilha, com = semMusica ? quem.slice(0, -atras.length) : quem, desenhei = n ? ` ${n === 1 ? 'A cena que eu desenhei também ficou' : `As ${n} cenas que eu desenhei também ficaram`} em Imagens.` : '';
    return {
      texto: `Pronto, ${oque} tem ${dura}, ${com}. Está na pasta Menoli, dentro de ${filme ? 'Vídeos' : 'Músicas'}, com a legenda em SRT do lado.${desenhei}${fim}${aviso}`, fala: `Pronto, ${oque} tem ${dura}.`,
      paraIa: `${filme ? 'Vídeo narrado pronto' : 'Narração gravada'}: ${dura}, ${com}.${fim}${aviso} ${filme ? 'O vídeo' : 'O áudio'} já aparece na conversa, com os botões de abrir. Você não ${filme ? 'assistiu' : 'ouviu'}: não descreva como ficou. A legenda .srt está ao lado, com o mesmo nome. Arquivo:\n${w.caminhos.join('\n')}${n ? `\nAs cenas, na ordem:\n${w.cenas!.join('\n')}\nPara trocar uma, crie outra com estudio e chame criar_som de novo com o mesmo texto e, em fundo, os nomes na ordem.` : ''}`,
      ...await entregar(w, oque),
    };
  };
  return {
    nome: 'criar_som', titulo: 'Criar um som', grupo: 'arquivos', nivel: 'livre', autonoma: 'sempre',
    descricao: 'Compõe uma música nova, com ou sem letra cantada, cria um efeito sonoro ou grava uma narração ou podcast. Tocar ou pausar uma música que já existe: controlar_musica. Só se pedirem.',
    parametros: esquema({
      tipo: { type: 'string', description: 'Padrão: musica. narracao: um texto dito por você, com uma voz ou uma para cada pessoa da conversa', enum: ['musica', 'efeito', 'narracao'] },
      descricao: { type: 'string', description: 'O que o modelo lê, em inglês. Música: estilo, clima, instrumentos, ritmo e, se for cantada, o tipo de voz. Sem nome de artista nem de música que já existe. Efeito: o som, o material e o lugar. Cenas: o estilo e cada personagem', maxLength: MAX_DESCRICAO },
      letra: { type: 'string', description: 'Só se for para cantar: a letra que a pessoa deu ou uma original sua, no idioma dela, com [verse] e [chorus]. Nunca a letra de uma música que já existe', maxLength: MAX_LETRA },
      texto: { type: 'string', description: 'Narração: o que é dito, palavra por palavra, sem título nem rubrica. Podcast ou conversa: uma fala por linha, "Ana: ...", "Beto: ..."', maxLength: MAX_FALADO },
      arquivo: { type: 'string', description: 'Narração de um arquivo inteiro, do jeito que está: o nome dele, no lugar do texto. Você não recebe o conteúdo', maxLength: 1000 },
      vozes: { type: 'string', description: 'Narração: só se ela disser quais, na ordem de quem fala, como "mulher calma, voz 8"', maxLength: 200 },
      video: { type: 'string', description: `Narração que sai em vídeo de até ${MAX_FILME_S / 60} minutos, com as palavras na tela. em_pe: Shorts, Reels e TikTok`, enum: ['em_pe', 'deitada', 'quadrada'] },
      fundo: { type: 'string', description: 'Com video. História: "criar" desenha uma cena para cada parte ("criar 6", se ela disser quantas). Ou imagens prontas, na ordem, com os nomes separados por ";", ou "últimas 4". Vazio: um fundo que se mexe com a voz', maxLength: 2000 },
      trilha: { type: 'string', description: 'Narração: música para tocar atrás. Nome do arquivo ou "última", a que você criou. Depois, "baixa" ou "alta", se ela disser', maxLength: 1000 },
      segundos: { type: 'number', description: 'Música: até 180, padrão 60. Efeito: até 30, padrão 5' },
      modelo: { type: 'string', description: 'Só se ela disser qual, como "ACE-Step"', maxLength: 60 },
    }),
    frases: ['cria uma {tipo:musica} de {descricao}', 'crie uma {tipo:musica} de {descricao}', 'compõe uma {tipo:musica} de {descricao}', 'cria um {tipo:efeito} sonoro de {descricao}', 'crie um {tipo:efeito} sonoro de {descricao}'],
    // Com uma IA, é ela que escreve a descrição e a letra. Narrar um arquivo já diz tudo.
    pronta: (a) => a.tipo === 'narracao' || f.semIa(),
    exigeSempre: async (a) => (f.nuvem && (a.tipo === 'narracao' ? desenha(a) : modeloPara(a)) ? 'Neste servidor isso demora.' : null),
    detalhe: async (a) => {
      if (a.tipo === 'narracao') return `Gravar uma narração${a.video ? ' em vídeo' : ''}${desenha(a) ? `, com ${pedeCenas(String(a.fundo))?.quantas ?? 'as'} cenas desenhadas agora` : ''}${a.trilha ? `, com música: ${String(a.trilha).slice(0, 200)}` : ''}${a.arquivo && !a.texto ? ` de ${String(a.arquivo)}` : a.texto ? `:\n${String(a.texto).slice(0, 600)}` : ''}${f.nuvem && desenha(a) ? `\n\n${avisoDaNuvem(await f.medir(), undefined, 'imagem')}` : ''}`;
      const m = modeloPara(a), letra = letraDe(a);
      return `${fazDe(a) === 'musica' ? 'Criar a música' : 'Criar o efeito sonoro'}${m ? ` com o ${m.nome}` : ''}${a.descricao ? `: ${String(a.descricao).slice(0, 400)}` : ''}${letra ? `\n\nLetra:\n${letra.slice(0, 600)}` : ''}${f.nuvem && m ? `\n\n${avisoDaNuvem(await f.medir(), undefined, 'som')}` : ''}`;
    },
    executar: async (a, ctx) => {
      if (a.tipo === 'narracao') return narrar(a, ctx);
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
      const acabou = await esperar(w, ctx);
      const pronto = musica ? 'pronta' : 'pronto';
      const aviso = [
        quer && quer.id !== m.id ? `Usei o ${m.nome}, porque o ${quer.nome} ${quer.faz !== faz ? `não faz ${musica ? 'música' : 'efeito'}` : f.instalados().includes(quer.id) ? 'não canta' : 'ainda não foi baixado'}.` : '',
        Number(a.segundos) > m.maximo ? `O ${m.nome} vai até ${duracaoDita(m.maximo)}.` : '',
      ].filter(Boolean).map((x) => ` ${x}`).join('');
      if (!acabou) {
        const leva = f.quantoLeva(m.id, w.t.vezes), espera = w.t.estado === 'esperando';
        return { texto: `${espera ? `${w.t.agora}. Começo sozinho depois` : `Ainda estou criando, com o ${m.nome}. ${leva ? `Costuma levar ${tempoDito(leva)}` : como !== 'bem' ? cabeDito(m, maquina) : 'A primeira vez é a mais demorada'}`}. Aviso quando ficar ${pronto}.${aviso}`, paraIa: `${espera ? w.t.agora : 'Ainda criando'}. ${musica ? 'A música aparece sozinha' : 'O efeito aparece sozinho'} na conversa quando ficar ${pronto}: não peça de novo nem espere.${aviso}` };
      }
      const oque = `${musica ? `criei uma música${letra ? ' cantada' : ''}` : 'criei um efeito sonoro'} de ${duracaoDita(segundos)}`;
      return {
        texto: `Pronto, ${oque} com o ${m.nome}. Está na pasta Menoli, dentro de Músicas.${aviso}`, fala: `Pronto, ${oque}.`,
        paraIa: `Feito com o ${m.nome}. O som já aparece na conversa, com os botões de abrir. Você não ouviu: não descreva como ficou.${aviso} Arquivo:\n${w.caminhos.join('\n')}`,
        ...await entregar(w, musica ? 'a música' : 'o efeito'),
      };
    },
  };
}
