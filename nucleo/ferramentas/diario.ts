import { gravando } from '../gravacao';
import { DIAS_GUARDADOS, falarDia, horaCurta, intervalo, lerDia, nomeDaParte, PARTES, tempoCurto, tempoFalado, type Diario, type Parte, type Trecho } from '../diario';
import { esquema } from '../esquema';
import { avisoDaRonda } from './ronda';
import { avisoDaFolga } from '../sozinho';
import { horaLocal, type Lembranca } from '../lembrancas';
import { normalizar } from '../texto';
import type { Dados } from '../tipos';
import { resumoDeHoje, saudacao } from './dia';
import { ErroFerramenta, type Ferramenta, type Resultado } from './registro';

const COMO_LIGAR = 'A memória do dia está desligada, então não sei quais programas você usou. Para ligar, diga "liga a memória do dia".';

const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const enumerar = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l.at(-1)}`);

export function ferramentasDeDiario(o: { diario: Diario; existe: boolean; ligado(): boolean; /** Algo do PC que vale avisar cedo, como disco cheio. */ alerta(): Promise<string>; /** Falso se o arquivo não mudou. */ salvar(): Promise<boolean>; /** O que aconteceu sem ela por perto, em uma linha. */ fora?(agora: Date): string }): Ferramenta[] {
  const { diario } = o;
  /** Dizer "bom dia" duas vezes não repete tudo. */
  let saudou = '';
  const semDiario = (): string => (o.existe ? (o.ligado() ? '' : COMO_LIGAR) : 'Por enquanto, só no Windows eu anoto quais programas você usou.');
  const parou = (l: Trecho[], agora: Date) => {
    const fim = l[0]!;
    const quando = `${falarDia(new Date(fim.ate), agora)} às ${horaCurta(fim.ate)}`;
    return { quando, tela: l.map((t) => (t.janela ? `${t.janela}, no ${t.programa}` : t.programa)), soProgramas: enumerar([...new Set(l.map((t) => t.programa))]) };
  };
  /** Vale mesmo com a memória do dia desligada: é o que ele já guarda. */
  const feitos = (d: Readonly<Dados>, criados: readonly Lembranca[], de: number, ate: number): string[] => {
    const dentro = (iso: string | undefined) => { const t = iso ? new Date(iso).getTime() : NaN; return t >= de && t < ate; };
    const tarefas = d.tarefas.filter((t) => t.feita && dentro(t.feitaEm)).map((t) => t.texto);
    const [a, b] = [horaLocal(new Date(de)), horaLocal(new Date(ate))];
    const arquivos = criados.filter((l) => l.tipo === 'arquivo' && l.trocada === null && l.quando >= a && l.quando <= b).map((l) => l.titulo);
    return [
      ...(tarefas.length ? [`Tarefas concluídas: ${enumerar(tarefas.slice(0, 8))}${tarefas.length > 8 ? ` e mais ${tarefas.length - 8}` : ''}.`] : []),
      ...(arquivos.length ? [`Criei para você: ${enumerar(arquivos.slice(0, 8))}${arquivos.length > 8 ? ` e mais ${arquivos.length - 8}` : ''}.`] : []),
    ];
  };
  const base = { grupo: 'memoria' as const, nivel: 'livre' as const, soLeitura: true };
  return [
    {
      ...base, nome: 'o_que_eu_fiz', titulo: 'Lembrar o que você fez',
      descricao: 'Diz o que a pessoa fez no PC em um dia: programas e quanto tempo em cada um. Os títulos das janelas não vêm: ela vê perguntando direto "o que eu fiz hoje?".',
      parametros: esquema({
        dia: { type: 'string', description: '"hoje", "ontem", um dia da semana que passou ou dd/mm. Vazio é hoje', maxLength: 40 },
        parte: { type: 'string', description: 'Só uma parte do dia', enum: [...PARTES] },
        programa: { type: 'string', description: 'Só o tempo neste programa', maxLength: 60 },
      }),
      executar: (a, { deposito, agora }): Resultado => {
        const h = agora();
        const dia = lerDia(String(a.dia ?? ''), h);
        if (!dia) throw new ErroFerramenta('Não entendi o dia. Diga "hoje", "ontem", "segunda" ou "28/12".');
        const parte = a.parte as Parte | undefined;
        const { de, ate } = intervalo(dia, parte, h);
        const quando = `${falarDia(dia, h)}${nomeDaParte(parte)}`;
        const falta = semDiario();
        const programas = diario.programas(de, ate);
        if (a.programa) {
          const pedido = normalizar(String(a.programa)).trim();
          const achados = programas.filter((p) => { const n = normalizar(p.programa); return n.includes(pedido) || pedido.includes(n); });
          // "Quanto tempo fiquei no YouTube": é uma janela do navegador, e não um programa.
          const janelas = achados.length ? [] : programas.flatMap((p) => p.janelas.filter((j) => normalizar(j.janela).includes(pedido)));
          const ms = [...achados, ...janelas].reduce((s, x) => s + x.ms, 0);
          if (!ms) throw new ErroFerramenta(falta || `Não achei ${String(a.programa)} no que anotei ${quando}.`);
          const nome = achados.length === 1 ? achados[0]!.programa : String(a.programa);
          return { texto: `${maiuscula(quando)} você ficou ${tempoCurto(ms)} em ${nome}.`, fala: `${maiuscula(quando)} você ficou ${tempoFalado(ms)} em ${nome}.` };
        }
        const outros = feitos(deposito.ler(), deposito.lembrancas.todas(), de, ate);
        if (!programas.length) {
          if (!outros.length) throw new ErroFerramenta(falta || `Não tenho nada anotado ${quando}. Guardo os últimos ${DIAS_GUARDADOS} dias.`);
          return { texto: [maiuscula(quando) + ':', ...outros, falta].filter(Boolean).join('\n') };
        }
        const total = programas.reduce((s, p) => s + p.ms, 0);
        const trechos = diario.entre(de, ate);
        const cabeca = `${maiuscula(quando)} você usou o PC por ${tempoCurto(total)}, das ${horaCurta(trechos[0]!.de)} às ${horaCurta(trechos.at(-1)!.ate)}.`;
        const resto = programas.length > 8 ? [`E mais ${programas.length - 8} programas por pouco tempo.`] : [];
        const linha = (com: boolean) => programas.slice(0, 8).map((p) => `- ${p.programa}: ${tempoCurto(p.ms)}${com && p.janelas.length ? ` (${p.janelas.slice(0, 3).map((j) => j.janela).join('; ')})` : ''}`);
        // No vídeo, um título de janela pode mostrar o que não devia.
        const mostra = !gravando(deposito.ler());
        return {
          resumo: maiuscula(quando), texto: [cabeca, ...linha(mostra), ...resto, ...outros].join('\n'),
          paraIa: [cabeca, ...linha(false), ...resto, ...outros].join('\n'),
          fala: `${maiuscula(quando)} você usou o PC por ${tempoFalado(total)}. Mais tempo em ${enumerar(programas.slice(0, 3).map((p) => `${p.programa}, ${tempoFalado(p.ms)}`))}. O resto está na tela.`,
        };
      },
    },
    {
      ...base, nome: 'onde_parei', titulo: 'Lembrar onde você parou',
      descricao: 'Diz em quais programas a pessoa estava antes da última pausa grande.', parametros: esquema(),
      executar: (_a, { deposito, agora }): Resultado => {
        const l = diario.onde(agora().getTime());
        if (!l.length) throw new ErroFerramenta(semDiario() || 'Não achei nenhuma pausa grande: você está no PC desde que comecei a anotar.');
        const p = parou(l, agora());
        const fala = `Você parou ${p.quando}, usando ${p.soProgramas}.`;
        if (gravando(deposito.ler())) return { texto: fala };
        return { resumo: p.quando, texto: `Você parou ${p.quando}. As últimas coisas na tela:\n${p.tela.map((x) => `- ${x}`).join('\n')}`, paraIa: `A pessoa parou ${p.quando}, usando ${p.soProgramas}.`, fala: `${fala} Os detalhes estão na tela.` };
      },
    },
    {
      ...base, nome: 'bom_dia', titulo: 'Bom dia', grupo: 'dia',
      descricao: 'Começo do dia: agenda, lembretes, tarefas, onde a pessoa parou ontem e algum alerta do PC.', parametros: esquema(),
      executar: async (_a, { deposito, agora }): Promise<Resultado> => {
        const h = agora();
        const data = `Hoje é ${h.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}.`;
        const hoje = resumoDeHoje(deposito.ler(), h);
        const deNovo = saudou === h.toDateString();
        saudou = h.toDateString();
        if (deNovo) return { texto: `${saudacao(h)} de novo! ${hoje || 'Nada novo na agenda.'}` };
        const l = o.ligado() ? diario.onde(h.getTime(), true) : [];
        const p = l.length ? parou(l, h) : null;
        const alerta = await o.alerta().catch(() => '');
        const monta = (meio: string) => [`${saudacao(h)}! ${data}`, hoje || 'Nada na agenda, nenhum lembrete e nenhuma tarefa.', meio, o.fora?.(h) || avisoDaRonda(deposito.ler().ronda), avisoDaFolga(deposito.ler().sozinho, h), alerta].filter(Boolean).join('\n');
        const curto = p ? `Da última vez você parou ${p.quando}, usando ${p.soProgramas}.` : '';
        return { resumo: 'Bom dia', texto: monta(p && !gravando(deposito.ler()) ? `Da última vez você parou ${p.quando}, em ${p.tela[0]!}.` : curto), paraIa: monta(curto), fala: monta(curto) };
      },
    },
    {
      nome: 'apagar_memoria_do_dia', titulo: 'Apagar a memória do dia', grupo: 'memoria', nivel: 'confirmar',
      descricao: 'Apaga de vez o que foi anotado sobre os programas que a pessoa usou.',
      parametros: esquema({ quanto: { type: 'string', description: 'O que apagar', enum: ['ultima_hora', 'hoje', 'ontem', 'tudo'] } }, ['quanto']),
      detalhe: (a) => `${{ ultima_hora: 'A última hora', hoje: 'O dia de hoje', ontem: 'O dia de ontem', tudo: 'Todos os dias guardados' }[String(a.quanto)] ?? ''}. Não dá para desfazer.`,
      executar: async (a, { agora }) => {
        const h = agora();
        const fim = h.getTime();
        const dia = (n: number) => new Date(h.getFullYear(), h.getMonth(), h.getDate() - n).getTime();
        const [de, ate] = a.quanto === 'ultima_hora' ? [fim - 3_600_000, fim + 1] : a.quanto === 'hoje' ? [dia(0), fim + 1] : a.quanto === 'ontem' ? [dia(1), dia(0)] : [0, fim + 86_400_000];
        if (!diario.apagar(de, ate)) return { texto: 'Não tinha nada guardado desse período.' };
        if (!await o.salvar()) throw new ErroFerramenta('Esqueci aqui, mas não consegui mudar o arquivo no disco. Tente de novo daqui a pouco.');
        return { texto: 'Pronto, apaguei.' };
      },
    },
  ];
}
