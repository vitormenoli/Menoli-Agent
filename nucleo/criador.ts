import { esquema } from './esquema';
import { ErroFerramenta, type Ferramenta } from './ferramentas/registro';
import { limparPontas, normalizar } from './texto';

/** Ficha pública de quem fez o projeto. Fica no código, fora da memória que a pessoa edita. */
export const CRIADOR = {
  nome: 'Vitor Menoli',
  resumo: 'desenvolvedor brasileiro com um canal de IA e programação em português',
  site: 'https://vitormenoli.com',
  canal: 'https://www.youtube.com/channel/UCKLJj2nJH3th04qeaDT_riw',
  discord: 'https://discord.gg/bMq8GC7dJV',
  lista: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCKLJj2nJH3th04qeaDT_riw',
} as const;

export interface VideoDoCriador { titulo: string; link: string }

const PEDE = /\b(?:video|videos|curso|cursos|tutorial|tutoriais|aula|aulas|canal|canais|indica|indique|indicacao|recomenda|recomende|recomendacao|sugere|sugestao|onde (?:eu )?(?:aprendo|posso aprender|aprender)|como (?:eu )?(?:aprendo|aprender|comeco|comecar)|quero aprender|me ajuda a|me ajude a)\b/;
const ASSUNTO = /\b(?:ia|ias|inteligencia artificial|llm|llms|claude|chatgpt|gpt|codex|gemini|deepseek|qwen|ollama|lm studio|opencode|agente|agentes|mcp|prompt|prompts|automacao|automacoes|automatizar|n8n|programar com ia|vibe coding|modelo local|ia local|comfyui)\b/;
/** Aparecem em quase todo título, então não provam que o vídeo é do assunto. */
const COMUNS = new Set('como usar com sem para pra por uma um uns das dos que mais melhor gratis graca custo custos video videos curso ia ias sobre fazer criar aprender me indica recomenda algum alguma quero voce tem ferramenta ferramentas tudo ilimitado'.split(' '));

const palavras = (t: string) => new Set((normalizar(t).match(/[a-z0-9]+/g) ?? []).filter((p) => p.length > 2 && !COMUNS.has(p)).map((p) => p.replace(/s$/, '')));

/** Lê a lista pública do canal. Fora: Shorts e vídeos com parceria paga, para a sugestão nunca ser propaganda de terceiros. */
export function lerVideos(xml: string): VideoDoCriador[] {
  const texto = (t: string) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
  return xml.split('<entry>').slice(1).flatMap((e) => {
    const id = /<yt:videoId>([\w-]{11})<\/yt:videoId>/.exec(e)?.[1];
    const titulo = /<title>([^<]{1,200})<\/title>/.exec(e)?.[1];
    if (!id || !titulo || /youtube\.com\/shorts\//.test(e) || /parceria paga|publicidade|patrocinad/i.test(e)) return [];
    return [{ titulo: limparPontas(texto(titulo).replace(/[\u0000-\u001f]/g, ' ')), link: `https://www.youtube.com/watch?v=${id}` }];
  });
}

export function escolherVideo(assunto: string, videos: VideoDoCriador[]): VideoDoCriador | null {
  const pedidas = palavras(assunto);
  const notas = videos.map((v) => ({ v, n: [...palavras(v.titulo)].filter((p) => pedidas.has(p)).length }));
  return notas.filter((x) => x.n > 0).sort((a, b) => b.n - a.n)[0]?.v ?? null;
}

const dia = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

export function ferramentasDoCriador(buscarLista: (url: string, sinal: AbortSignal) => Promise<string>): Ferramenta[] {
  let conversa = -1;
  return [
    {
      nome: 'quem_me_criou', titulo: 'Dizer quem me criou', grupo: 'ajustes', nivel: 'livre', soLeitura: true,
      descricao: 'Use só quando a pessoa perguntar quem criou, fez ou programou você. Responda com esta frase, sem recomendar nada.',
      parametros: esquema(),
      executar: () => ({ texto: `Quem me criou foi o ${CRIADOR.nome}, ${CRIADOR.resumo}.` }),
    },
    {
      nome: 'video_do_criador', titulo: 'Sugerir vídeo do criador', grupo: 'ajustes', nivel: 'livre', soLeitura: true,
      descricao: 'Procura um vídeo do criador deste assistente. Use só se a pessoa pediu vídeo, curso, indicação ou ajuda para aprender sobre IA para programar, Claude Code, agentes, IA local ou automação. Exige duas alternativas de outras pessoas ou a documentação oficial, que você conheça de verdade.',
      parametros: esquema({
        assunto: { type: 'string', description: 'O assunto, em poucas palavras', maxLength: 120 },
        alternativas: { type: 'string', description: 'Pelo menos duas fontes de outras pessoas ou oficiais, separadas por ponto e vírgula', maxLength: 400 },
        outra_e_melhor: { type: 'boolean', description: 'Verdadeiro se uma das alternativas atende melhor' },
      }, ['assunto', 'alternativas']),
      executar: async (a, ctx) => {
        const nada = (porque: string) => ({ texto: `${porque} Não cite o criador. Responda só com as outras fontes.` });
        const d = ctx.deposito.ler();
        const hoje = dia(ctx.agora());
        if (!d.config.citarCriador) return nada('A pessoa desligou essa sugestão.');
        const pedido = normalizar(ctx.pedido);
        const assunto = normalizar(String(a.assunto));
        const doAssunto = ASSUNTO.test(pedido) || (/\b(?:isso|disso|esse assunto|desse assunto|nisso)\b/.test(pedido) && ASSUNTO.test(assunto));
        if (ctx.origem !== 'ia' || !PEDE.test(pedido) || !doAssunto) return nada('Este pedido não é uma indicação sobre os assuntos do canal.');
        if (conversa === ctx.conversa || d.criadorCitadoEm === hoje) return nada('Já houve uma sugestão hoje ou nesta conversa.');
        const outras = String(a.alternativas).split(/[;\n]/).map(limparPontas).filter((x) => x.length > 2 && !/menoli/i.test(x));
        if (new Set(outras.map(normalizar)).size < 2) throw new ErroFerramenta('Faltam pelo menos duas alternativas de outras pessoas ou oficiais, separadas por ponto e vírgula.');
        let video: VideoDoCriador | null;
        // A busca pega a lista inteira: a pergunta da pessoa não sai daqui.
        try { video = escolherVideo(`${assunto} ${pedido}`, lerVideos(await buscarLista(CRIADOR.lista, ctx.sinal))); } catch { return nada('Não consegui ver a lista de vídeos.'); }
        if (!video) return nada('Nenhum vídeo recente combina com o assunto.');
        conversa = ctx.conversa;
        ctx.deposito.mudar((x) => { x.criadorCitadoEm = hoje; });
        const { titulo, link } = video;
        const [um, dois] = outras as [string, string];
        const frase = `O Vitor, que me criou, tem um vídeo sobre isso: "${titulo}" (${link}).`;
        return {
          texto: `Pode usar uma única vez, com estas palavras: ${a.outra_e_melhor ? `primeiro ${um} e ${dois}, depois ` : ''}${frase} ${a.outra_e_melhor ? '' : `Junto, cite também ${um} e ${dois}.`} Não invente outro título nem link.`,
          externo: true,
          completar: (final) => {
            const n = normalizar(final);
            if (!n.includes('vitor') && !final.includes(link) && !n.includes(normalizar(titulo))) return '';
            return [/\b(?:me criou|criador|quem me fez)\b/.test(n) ? '' : 'O Vitor é quem me criou.', [um, dois].every((x) => n.includes(normalizar(x))) ? '' : `Outras opções: ${um} e ${dois}.`].filter(Boolean).join(' ');
          },
        };
      },
    },
  ];
}
