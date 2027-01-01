import { esquema } from '../esquema';
import type { Retrato } from '../protocolo';
import { pacoteDaVoz } from '../vozes';
import type { Ferramenta } from './registro';

/** `certo` nulo: está desligado ou não faz falta, e tudo bem. */
export interface Ponto { nome: string; certo: boolean | null; diz: string }

/** O que só dá para saber olhando na hora. */
export interface Olhado {
  /** Os modelos que a IA em uso contou que tem, ou por que ela não respondeu. Nulo quando eu não perguntei. */
  ia: string[] | { porque: string; /** Nem chegou a responder. */ fora?: boolean } | null;
  /** Quanto do modelo local está na placa de vídeo, de 0 a 1. Nulo quando ele não está aberto. */
  naPlaca: number | null;
  /** As pastas liberadas que não existem mais. */
  sumidas: string[];
  git: boolean;
  github: boolean;
  /** Em bytes, no disco em que os dados ficam. Nulo quando não dá para saber. */
  livre: number | null;
}

const GB = 1024 ** 3, DIA = 86_400_000;
const NA_IA = 'Configurações > Cérebro';
/** No Ollama, "qwen3" e "qwen3:latest" são o mesmo modelo. */
const existe = (modelos: readonly string[], m: string): boolean => modelos.includes(m) || modelos.includes(`${m}:latest`);

function daIa(r: Retrato, o: Olhado): Ponto {
  const nome = 'IA';
  const p = r.provedores.find((x) => x.id === r.config.cerebro);
  if (!p) return { nome, certo: null, diz: `Estou sem IA, só com os comandos prontos. Para conversar de verdade, escolha uma em ${NA_IA}.` };
  if (p.grupo === 'agente') return p.instalado ? { nome, certo: true, diz: `${p.nome} instalado. Não pedi uma resposta de teste, para não gastar o seu plano.` } : { nome, certo: false, diz: `Não achei o ${p.nome} neste computador. Instale ele ou escolha outra IA em ${NA_IA}.` };
  if (p.chave === 'obrigatoria' && !p.temChave) return { nome, certo: false, diz: `Falta a chave do ${p.nome}. Cole em ${NA_IA}.` };
  if (!p.modelo) return { nome, certo: false, diz: `Falta escolher um modelo do ${p.nome}, em ${NA_IA}.` };
  if (!o.ia) return { nome, certo: null, diz: `${p.nome} (${p.modelo}) está configurado. Não falei com ele agora, porque o modo sem censura está ligado.` };
  if ('porque' in o.ia) return { nome, certo: false, diz: p.grupo === 'nuvem' || !o.ia.fora ? `${p.nome}: ${o.ia.porque}` : `${p.nome} não respondeu em ${p.url.replace(/\/v1$/, '')}. Abra ele e me peça de novo.` };
  if (p.grupo === 'local' && !existe(o.ia, p.modelo)) return { nome, certo: false, diz: `O modelo ${p.modelo} não está no ${p.nome}. Baixe ele${p.id === 'ollama' ? `, no terminal, com: ollama pull ${p.modelo}` : ''}, ou escolha outro em ${NA_IA}.` };
  // Uma parte pequena fora da placa quase não se nota.
  if (o.naPlaca !== null && o.naPlaca < 0.9) return { nome, certo: false, diz: `${p.nome} (${p.modelo}) responde, mas só ${Math.round(o.naPlaca * 100)}% do modelo coube na placa de vídeo, e por isso ele fica lento. Feche jogos e editores, ou use um modelo menor.` };
  // O OpenRouter mostra os modelos para qualquer um.
  if (p.id === 'openrouter') return { nome, certo: true, diz: `${p.nome} (${p.modelo}) está no ar. A chave ele só confere em um pedido de verdade: o botão de teste fica em ${NA_IA}.` };
  return { nome, certo: true, diz: `${p.nome} (${p.modelo}) respondeu${o.naPlaca === null ? '' : ', com o modelo inteiro na placa de vídeo'}.` };
}

function daVoz(r: Retrato): Ponto[] {
  const v = r.config.voz, baixar = 'Baixe em Configurações > Voz.';
  const pacote = pacoteDaVoz(v.vozEmbutida);
  const falta = !r.vozes.instaladas || (v.falar === 'embutido' && pacote !== null && !r.estudio[pacote]?.instaladas);
  const google = v.falar === 'google' && !r.provedores.some((p) => p.id === 'gemini' && p.temChave) && !r.provedores.some((p) => p.id === 'voz-google' && p.temChave);
  return [
    v.falar === 'desligado' ? { nome: 'Minha voz', certo: null, diz: 'Desligada: respondo só por escrito.' }
      : v.falar === 'embutido' && falta ? { nome: 'Minha voz', certo: false, diz: `A voz que você escolheu ainda não está neste computador. ${baixar}` }
        : google ? { nome: 'Minha voz', certo: null, diz: 'É a do Google. Se eu não falar, confira a chave em Configurações > Voz.' }
          : { nome: 'Minha voz', certo: true, diz: 'Pronta.' },
    v.ouvir === 'desligado' ? { nome: 'Microfone', certo: null, diz: 'Desligado nas configurações.' }
      : v.mutado ? { nome: 'Microfone', certo: null, diz: 'Mutado por você. Diga isso escrevendo: "liga o microfone".' }
        : v.ouvir === 'embutido' && !r.vozes.instaladas ? { nome: 'Microfone', certo: false, diz: `Falta o modelo que entende o que você fala. ${baixar}` }
          : { nome: 'Microfone', certo: true, diz: 'Ligado. Se eu não te ouvir, confira qual está escolhido em Configurações > Voz.' },
  ];
}

const CELULAR: Partial<Record<Retrato['celular']['situacao'], string>> = { sem_rede: 'Não estou conseguindo falar com o Telegram. Confira a internet.', recusado: 'O Telegram recusou o código do bot. Cole de novo em Configurações > Celular.', ocupado: 'O mesmo bot está aberto em outro lugar. Feche o outro Menoli.' };

export function pontos(r: Retrato, o: Olhado, agora: Date): Ponto[] {
  const c = r.config;
  const ligados = c.conectores.filter((x) => x.ligado);
  const ruins = ligados.flatMap((x): Ponto[] => {
    const e = r.conectores[x.id];
    return e?.situacao === 'erro' ? [{ nome: `Conector ${x.nome}`, certo: false, diz: e.erro || 'Não abriu.' }] : e?.situacao === 'entrar' ? [{ nome: `Conector ${x.nome}`, certo: false, diz: 'Espera você entrar na conta, em Configurações > Conectores.' }] : [];
  });
  const copia = r.copias.map((x) => Date.parse(x.criadoEm)).filter(Number.isFinite).sort((a, b) => b - a)[0];
  const cel = CELULAR[r.celular.situacao];
  return [
    daIa(r, o), ...daVoz(r),
    o.sumidas.length ? { nome: 'Arquivos', certo: false, diz: `Não achei mais ${o.sumidas.length > 1 ? 'estas pastas' : 'esta pasta'}: ${o.sumidas.join(', ')}. Corrija em Configurações > Arquivos e agentes.` }
      : c.acessoArquivos === 'pc' ? { nome: 'Arquivos', certo: true, diz: 'Posso mexer no computador inteiro, menos no sistema e nas senhas.' }
        : c.pastasBusca.length ? { nome: 'Arquivos', certo: true, diz: `${c.pastasBusca.length === 1 ? '1 pasta liberada' : `${c.pastasBusca.length} pastas liberadas`}.` }
          : { nome: 'Arquivos', certo: null, diz: 'Nenhuma pasta liberada. Para eu mexer em arquivos, diga "libera a pasta Documentos".' },
    ...ruins, ...(ligados.length > ruins.length ? [{ nome: 'Conectores', certo: true, diz: `${ligados.length - ruins.length} sem erro.` }] : []),
    ...(cel ? [{ nome: 'Telegram', certo: false, diz: cel }] : r.celular.situacao === 'ligado' ? [{ nome: 'Telegram', certo: true, diz: 'Conectado.' }] : []),
    ...(r.elo.situacao === 'ocupada' ? [{ nome: 'Celular', certo: false, diz: 'Outro programa usa a porta que o celular procura. Feche ele e abra o Menoli de novo.' }] : r.elo.situacao === 'ligado' ? [{ nome: 'Celular', certo: true, diz: 'Posso ser chamado pelo aplicativo do celular.' }] : []),
    ...(r.comandoMenoli.existe ? [r.comandoMenoli.falta ? { nome: 'Terminal', certo: false, diz: `O terminal ainda não acha o comando menoli. Cole isto nele: ${r.comandoMenoli.falta}` } : r.comandoMenoli.ligado ? { nome: 'Terminal', certo: true, diz: 'O comando menoli está pronto.' } : { nome: 'Terminal', certo: null, diz: 'O comando menoli está desligado. Ele liga em Configurações > Arquivos e agentes.' }] : []),
    { nome: 'Git', certo: o.git || null, diz: o.git ? 'Instalado.' : 'Não achei. Só faz falta para /commit, /pr, revisar código e agentes em cópias.' },
    { nome: 'GitHub CLI', certo: o.github || null, diz: o.github ? 'Instalado.' : 'Não achei. Só faz falta para o /pr. É gratuito, em cli.github.com.' },
    !c.copias.automatica ? { nome: 'Backup', certo: null, diz: 'O backup de todo dia está desligado.' } : copia === undefined ? { nome: 'Backup', certo: null, diz: 'Ainda não fiz o primeiro. Ele é automático, uma vez por dia.' } : agora.getTime() - copia > 3 * DIA ? { nome: 'Backup', certo: false, diz: 'O último tem mais de 3 dias. Diga "faz um backup agora".' } : { nome: 'Backup', certo: true, diz: 'Em dia.' },
    ...(o.livre !== null ? [o.livre < 5 * GB ? { nome: 'Disco', certo: false, diz: `Só ${(o.livre / GB).toFixed(1).replace('.', ',')} GB livres onde eu guardo as coisas. Diga "o que está ocupando espaço?".` } : { nome: 'Disco', certo: true, diz: `${Math.round(o.livre / GB)} GB livres.` }] : []),
    { nome: 'Versão', certo: r.versaoNova ? null : true, diz: r.versaoNova ? `Estou na ${r.versao}, e já saiu a ${r.versaoNova.versao}. O botão está no alto da tela.` : `${r.versao}.` },
  ];
}

export function laudo(lista: readonly Ponto[]): { texto: string; fala: string } {
  const de = (certo: boolean | null, titulo: string): string => { const l = lista.filter((p) => p.certo === certo); return l.length ? `**${titulo}**\n${l.map((p) => `- ${p.nome}: ${p.diz}`).join('\n')}` : ''; };
  const ruins = lista.filter((p) => p.certo === false);
  const fala = !ruins.length ? 'Conferi tudo aqui e está funcionando.' : ruins.length === 1 ? `Achei uma coisa para arrumar. ${ruins[0]!.nome}: ${ruins[0]!.diz}` : `Achei ${ruins.length} coisas para arrumar: ${ruins.map((p) => p.nome).join(', ')}. Como resolver cada uma está na tela.`;
  return { fala, texto: [ruins.length ? '' : fala, de(false, 'Para arrumar'), de(true, 'Funcionando'), de(null, 'Desligado ou sem fazer falta')].filter(Boolean).join('\n\n') };
}

export function ferramentasDeDiagnostico(conferir: () => Promise<Ponto[]>): Ferramenta[] {
  return [{
    nome: 'diagnostico_menoli', titulo: 'Conferir o Menoli', grupo: 'ajustes', nivel: 'livre', soLeitura: true,
    descricao: 'Confere se você mesmo está funcionando: IA, voz, microfone, pastas, conectores, celular e backup, e diz como arrumar cada um. Não é sobre o PC nem sobre um projeto.',
    parametros: esquema(), executar: async () => laudo(await conferir()),
  }];
}
