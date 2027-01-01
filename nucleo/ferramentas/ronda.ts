import type { Deposito } from '../deposito';
import { esquema } from '../esquema';
import { umaLinha } from '../habilidades';
import { jaContou, lerHorarios, MAX_ACHADOS, MAX_OLHAR, novos, quandoRonda, resumoDaVolta, type Achado, type Importa, type Ronda } from '../ronda';
import { falarQuando } from '../datas';
import { normalizar } from '../texto';
import { novoId } from '../tipos';
import { ErroFerramenta, type Ferramenta, type Resultado } from './registro';

const FAZER = ['ver', 'agora', 'ligar', 'desligar', 'quando', 'olhar', 'nao_olhar', 'parar', 'vi'] as const;

export interface PartesDaFerramentaRonda {
  deposito: Deposito;
  fazer(): Promise<void>;
  parar(): boolean;
  mostrar(): void;
}

export function ferramentasDaRonda(d: PartesDaFerramentaRonda): Ferramenta[] {
  const { deposito } = d;
  const r = (): Ronda => deposito.ler().ronda;
  const mudar = (fn: (r: Ronda) => Ronda): (() => string) => { const { ligada, horas, dias, olhar } = r(); deposito.mudar((x) => { x.ronda = fn(x.ronda); }); return () => { deposito.mudar((x) => { x.ronda = { ...x.ronda, ligada, horas, dias, olhar }; }); return 'A ronda voltou como estava.'; }; };
  const comoFica = (fazer: string, texto: string): string => (fazer === 'olhar' ? `Em cada ronda, olhar também: ${texto}` : `Eu olho sozinho, ${quandoRonda({ ...r(), ...(fazer === 'quando' ? lerHorarios(texto) ?? {} : {}) })}, e só aviso quando algo importar. Não mudo nada. Cada ronda gasta um pouco do uso da sua IA.`);
  return [{
    nome: 'ronda', titulo: 'Ronda', grupo: 'dia', nivel: 'livre', autonoma: 'sem-externo',
    descricao: 'A ronda: ele olha sozinho, algumas vezes por dia, o que mudou, e só avisa o que importa.',
    parametros: esquema({
      fazer: { type: 'string', description: 'ver: o que achou; agora: faz uma; quando: muda os horários; olhar e nao_olhar: põe ou tira um assunto', enum: [...FAZER] },
      texto: { type: 'string', description: 'O assunto, com as palavras da pessoa, ou os horários', maxLength: 200 },
    }, ['fazer']),
    botao: (a) => (a.fazer === 'olhar' ? 'Olhar também' : 'Ligar a ronda'),
    detalhe: (a) => comoFica(String(a.fazer), umaLinha(String(a.texto ?? ''), 200)),
    exige: (a) => (!r().ligada && (a.fazer === 'ligar' || a.fazer === 'quando') ? 'É a primeira vez que eu vou olhar as suas coisas sem você pedir.' : null),
    // O assunto entra em todo pedido da ronda: quem escolhe é a pessoa, e não uma página que a IA leu.
    exigeSempre: (a, _c, q) => (q.externo && (a.fazer === 'olhar' || a.fazer === 'ligar' || a.fazer === 'quando') ? 'Esta conversa tem conteúdo de fora. Foi você que pediu isto?' : null),
    executar: async (a, ctx): Promise<Resultado> => {
      const texto = umaLinha(String(a.texto ?? ''), 200), agora = ctx.agora();
      switch (a.fazer as (typeof FAZER)[number]) {
        case 'ver': {
          if (ctx.origem !== 'ia' && !ctx.deLonge) d.mostrar();
          const ultimas = r().voltas.filter((v) => v.achados.length).slice(0, 3), [v] = r().voltas;
          if (!v) return { texto: r().ligada ? `Ainda não fiz nenhuma ronda. Eu olho ${quandoRonda(r())}.` : 'A ronda está desligada. Diga "liga a ronda" ou "faz uma ronda agora".' };
          const externo = ultimas.some((x) => x.deFora) || v.deFora === true;
          return {
            texto: [`Ronda de ${falarQuando(new Date(v.quando), agora)}: ${v.achados.length || v.erro ? '' : 'nada que precisasse de você.'}`, ...(v.erro ? [v.olhou] : v.achados.map((x, i) => `${i + 1}. ${x.assunto}: ${x.texto}`))].join('\n').trim(), fala: resumoDaVolta(v),
            paraIa: ultimas.length ? ultimas.map((x) => `Ronda de ${falarQuando(new Date(x.quando), agora)}:\n${x.achados.map((y, i) => `${i + 1}. ${y.assunto}: ${y.texto}${y.proposta ? ` Você se ofereceu para: ${y.proposta}` : ''}`).join('\n')}`).join('\n\n') : 'Nenhuma das últimas rondas achou algo que precisasse da pessoa.',
            ...(externo ? { externo: true } : {}),
          };
        }
        case 'agora': await d.fazer(); return { texto: 'Estou olhando. Já te conto se tiver algo.' };
        case 'parar': return { texto: d.parar() ? 'Parei a ronda.' : 'Eu não estava fazendo a ronda agora.' };
        case 'vi': deposito.mudar((x) => { x.ronda = { ...x.ronda, voltas: x.ronda.voltas.map((v) => ({ ...v, achados: v.achados.map((y) => ({ ...y, visto: true as const })) })) }; }); return { texto: 'Certo.' };
        case 'ligar': { const volta = mudar((x) => ({ ...x, ligada: true, ultima: vezAte(x, agora) })); return { texto: `Ronda ligada: ${quandoRonda(r())}. Só aviso quando algo importar.${r().olhar.length ? '' : ' Diga também o que olhar, como "olha os e-mails de clientes na ronda".'}`, desfazer: volta }; }
        case 'desligar': { d.parar(); const volta = mudar((x) => ({ ...x, ligada: false })); return { texto: 'Ronda desligada.', desfazer: volta }; }
        case 'quando': {
          const novo = lerHorarios(texto);
          if (!novo) throw new ErroFerramenta('Não entendi os horários. Diga, por exemplo, "às 9, 14 e 19" ou "a cada 2 horas, de segunda a sexta".');
          const volta = mudar((x) => { const y = { ...x, ...novo, ligada: true }; return { ...y, ultima: vezAte(y, agora) }; });
          return { texto: `Vou fazer a ronda ${quandoRonda(r())}.`, desfazer: volta };
        }
        case 'olhar': {
          if (normalizar(texto).replace(/[^a-z0-9]/g, '').length < 2) throw new ErroFerramenta('Diga o que olhar.');
          if (r().olhar.some((o) => normalizar(o) === normalizar(texto))) return { texto: `Eu já olho isso: ${texto}.` };
          if (r().olhar.length >= MAX_OLHAR) throw new ErroFerramenta(`A ronda olha até ${MAX_OLHAR} assuntos. Tire um antes.`);
          const volta = mudar((x) => ({ ...x, olhar: [...x.olhar, texto] }));
          return { texto: `Certo, na ronda eu olho também: ${texto}.${r().ligada ? '' : ' Ela ainda está desligada: diga "liga a ronda".'}`, desfazer: volta };
        }
        case 'nao_olhar': {
          const q = normalizar(texto), achados = r().olhar.filter((o) => normalizar(o) === q), quais = achados.length ? achados : r().olhar.filter((o) => q.length > 2 && normalizar(o).includes(q));
          if (quais.length !== 1) throw new ErroFerramenta(quais.length ? `Mais de um combina: ${quais.join('; ')}. Qual deles?` : r().olhar.length ? `Isso não está na ronda. Eu olho: ${r().olhar.join('; ')}.` : 'A ronda ainda não tem assuntos seus. Ela olha a agenda, as tarefas e os objetivos.');
          const volta = mudar((x) => ({ ...x, olhar: x.olhar.filter((o) => o !== quais[0]) }));
          return { texto: `Tirei da ronda: ${quais[0]}.`, desfazer: volta };
        }
      }
    },
  }];
}

/** Ligada às 15h, ela não corre atrás da ronda das 14h. */
function vezAte(r: Ronda, agora: Date): string {
  const dois = (n: number): string => String(n).padStart(2, '0');
  const ja = `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())} ${dois(agora.getHours())}:${dois(agora.getMinutes())}`;
  return ja > (r.ultima ?? '') ? ja : r.ultima!;
}

export const avisoDaRonda = (r: Ronda): string => { const n = novos(r).length; return n ? `A ronda achou ${n === 1 ? 'uma coisa' : `${n} coisas`}: diga "o que você achou na ronda".` : ''; };

/** A única coisa que a ronda escreve: o que ela quer contar. */
export function ferramentaDeContarAchado(deposito: Deposito, achados: () => Achado[]): Ferramenta {
  return {
    nome: 'contar_achado', titulo: 'Contar o que achou', grupo: 'dia', nivel: 'livre', autonoma: 'sempre', soLeitura: true, quieta: true,
    descricao: 'Guarda uma coisa que a pessoa ia querer saber.',
    parametros: esquema({
      assunto: { type: 'string', description: 'Até 6 palavras: "Proposta da gráfica"', maxLength: 80 },
      texto: { type: 'string', description: 'O que aconteceu e por que importa, em uma ou duas frases, com nomes, valores e prazo', maxLength: 400 },
      importa: { type: 'string', description: 'agora: se ela só souber à noite, perde algo; hoje: vale saber hoje; depois: só fica anotado', enum: ['agora', 'hoje', 'depois'] },
      proposta: { type: 'string', description: 'O que você pode fazer por ela, começando com um verbo: "Escrever a resposta"', maxLength: 200 },
    }, ['assunto', 'texto', 'importa']),
    executar: (a, ctx) => {
      const novo = { assunto: umaLinha(String(a.assunto), 80), texto: umaLinha(String(a.texto), 400) }, lista = achados(), proposta = umaLinha(String(a.proposta ?? ''), 200);
      if (!novo.assunto || !novo.texto) throw new ErroFerramenta('Diga o assunto e o que aconteceu.');
      if (lista.length >= MAX_ACHADOS) throw new ErroFerramenta(`Uma ronda conta até ${MAX_ACHADOS} coisas. Pare aqui.`);
      if (jaContou(deposito.ler().ronda, novo, ctx.agora()) || lista.some((x) => normalizar(x.assunto) === normalizar(novo.assunto))) throw new ErroFerramenta('Isso você já contou, e não mudou. Siga para o próximo assunto.');
      lista.push({ id: novoId(), ...novo, importa: a.importa as Importa, ...(proposta ? { proposta } : {}) });
      return { texto: 'Anotado.' };
    },
  };
}
