import type { Deposito } from '../deposito';
import { esquema } from '../esquema';
import type { DoCliente, DoServidor, RegraNaTela } from '../protocolo';
import { contarRegra, entenderRegra, MAX_REGRAS, porRegra, type Entendida } from '../regras';
import { limparPontas, normalizar } from '../texto';
import { ErroFerramenta, type Ferramenta } from './registro';

export interface PartesDasRegras {
  deposito: Deposito;
  /** As ferramentas de agora: uma frase pode ser o título de uma, ou o nome de um conector. */
  ferramentas(): readonly Ferramenta[];
  /** "Fotos" ou "D:\x" no caminho de verdade. Sem isto, aqui não há pastas. */
  pasta?(dita: string): Promise<string>;
}

const NAO_ENTENDI = 'Essa eu não consigo garantir: não achei o que conferir nela.';
const NAO_SOLTA = 'Isso não dá para soltar por uma regra. Comandos do terminal, apagar, pagar, instalar e mexer em conta sempre perguntam. Para o resto, diga com o quê, como "pode ler o Gmail sem perguntar".';
const CHEIA = `A lista está cheia, com ${MAX_REGRAS} regras. Apague uma em Configurações, na aba Permissões.`;
const so = (p: PartesDasRegras) => (nome: string): string => p.ferramentas().find((f) => f.nome === nome)?.titulo ?? nome;

/** Da frase ao que o código vai conferir, já com a pasta de verdade. */
async function entender(p: PartesDasRegras, frase: string): Promise<Entendida | null> {
  const e = entenderRegra(frase, { ferramentas: p.ferramentas() });
  if (!e?.alvo.pasta) return e;
  if (!p.pasta) throw new ErroFerramenta('Regra de pasta só existe no app do computador.');
  return { ...e, alvo: { ...e.alvo, pasta: await p.pasta(e.alvo.pasta) } };
}

export const regrasNaTela = (p: PartesDasRegras): RegraNaTela[] => p.deposito.ler().regras.map((r) => ({ id: r.id, frase: r.frase, tipo: r.tipo, ligada: r.ligada, vezes: r.vezes, diz: contarRegra(r, so(p)) }));

function salvar(p: PartesDasRegras, frase: string, e: Entendida, agora: Date): string {
  let r: ReturnType<typeof porRegra> = null;
  p.deposito.mudar((d) => { r = porRegra(d.regras, frase, e, agora); });
  const feita = r as ReturnType<typeof porRegra>;
  if (!feita) throw new ErroFerramenta(CHEIA);
  return feita.nova ? `Regra salva. ${contarRegra(feita.regra, so(p))}` : `Essa regra já existe. ${contarRegra(feita.regra, so(p))}`;
}

/** Os botões de "Suas regras". Só a tela do próprio app chega aqui: afrouxar uma regra é sempre um clique. */
export async function mexerNasRegras(p: PartesDasRegras, m: Extract<DoCliente, { tipo: 'regra' }>, agora: Date): Promise<DoServidor | null> {
  const aviso = (texto: string, tom: 'ok' | 'erro'): DoServidor => ({ tipo: 'aviso', titulo: 'Suas regras', texto, falar: false, tom });
  if (m.fazer === 'entender' || m.fazer === 'salvar') {
    const frase = typeof m.frase === 'string' ? limparPontas(m.frase).slice(0, 200) : '';
    try {
      const e = await entender(p, frase);
      if (m.fazer === 'entender') return { tipo: 'regra_entendida', frase: m.frase, diz: e ? contarRegra(e, so(p)) : '', ...(e ? { regra: e.tipo } : /^(?:voce )?(?:pode|nao precisa)\b/.test(normalizar(frase)) ? { motivo: NAO_SOLTA } : {}) };
      return e ? aviso(salvar(p, frase, e, agora), 'ok') : aviso(NAO_ENTENDI, 'erro');
    } catch (x) {
      if (!(x instanceof ErroFerramenta)) throw x;
      return m.fazer === 'entender' ? { tipo: 'regra_entendida', frase: m.frase, diz: '', motivo: x.message } : aviso(x.message, 'erro');
    }
  }
  const { id, fazer } = m as Extract<typeof m, { id: string }>;
  p.deposito.mudar((d) => {
    if (fazer === 'apagar') d.regras = d.regras.filter((r) => r.id !== id);
    else for (const r of d.regras) if (r.id === id) r.ligada = fazer === 'ligar';
  });
  return null;
}

export function ferramentasDasRegras(p: PartesDasRegras & { mostrar(frase?: string): void }): Ferramenta[] {
  const deixa = (frase: string): boolean => entenderRegra(frase, { ferramentas: p.ferramentas() })?.tipo === 'pode';
  return [{
    nome: 'regras', titulo: 'Suas regras', grupo: 'ajustes', nivel: 'livre',
    descricao: 'Uma ordem que vale para sempre: nunca fazer algo, ou sempre perguntar antes. Não é lembrete nem gosto.',
    parametros: esquema({
      fazer: { type: 'string', description: 'mudar: desligar ou apagar uma', enum: ['criar', 'ver', 'mudar'] },
      regra: { type: 'string', description: 'Curta: "nunca mexa na pasta X", "sempre me pergunte antes de Y"', maxLength: 200 },
    }, ['fazer']),
    botao: () => 'Salvar a regra',
    detalhe: async (a) => { const e = a.fazer === 'criar' ? await entender(p, String(a.regra ?? '')) : null; return e ? `"${String(a.regra)}"\n${contarRegra(e, so(p))}` : String(a.regra ?? ''); },
    exigeSempre: (a, _c, q) => (a.fazer !== 'criar' || deixa(String(a.regra ?? '')) || !entenderRegra(String(a.regra ?? ''), { ferramentas: p.ferramentas() }) ? null
      : q.externo ? 'Esta conversa tem conteúdo de fora. Foi você que pediu esta regra?'
        : q.ia && !/\b(?:nunca|jamais|sempre|n[aã]o|regra|proib\w+|perguntar?|pergunte|antes)\b/i.test(q.pedido) ? 'Você não pediu uma regra agora: a ideia foi minha.' : null),
    executar: async (a, ctx) => {
      const { regras } = p.deposito.ler(), frase = limparPontas(String(a.regra ?? ''));
      const naTela = ctx.deLonge ? 'No PC, abra Configurações, aba Permissões.' : 'Abri as suas regras em Configurações.';
      if (a.fazer === 'ver') {
        if (ctx.origem !== 'ia' && !ctx.deLonge) p.mostrar();
        return regras.length ? { texto: `Você tem ${regras.length === 1 ? 'uma regra' : `${regras.length} regras`}:\n${regras.map((r) => `- ${r.frase}${r.ligada ? '' : ' (desligada)'}. Valeu ${r.vezes} ${r.vezes === 1 ? 'vez' : 'vezes'}.`).join('\n')}`, fala: regras.length === 1 ? `Você tem uma regra: ${regras[0]!.frase}.` : `Você tem ${regras.length} regras. Estão na tela.` }
          : { texto: 'Você ainda não me deu nenhuma regra. Diga, por exemplo: "nunca mexa na pasta Fotos" ou "sempre me pergunte antes de mandar e-mail".' };
      }
      if (a.fazer === 'mudar') { if (!ctx.deLonge) p.mostrar(); return { texto: `Desligar ou apagar uma regra é só com o seu clique. ${naTela}` }; }
      const e = await entender(p, frase);
      if (!e) {
        return { texto: `${NAO_ENTENDI} Nenhuma regra foi criada.`, paraIa: `${NAO_ENTENDI} Nenhuma regra foi criada. Se for um gosto ou um jeito de falar, guarde com lembrar_fato, tipo preferencia, e diga com honestidade que é uma preferência: você vai tentar seguir, mas o app não garante. Se for uma proibição, diga o que faltou e dê um exemplo que dá para garantir.` };
      }
      if (e.tipo === 'pode') {
        if (!ctx.deLonge) p.mostrar(frase);
        return { texto: `Deixar fazer sem perguntar é só com o seu clique. ${naTela}${ctx.deLonge ? '' : ' Confira o que eu entendi e salve.'}` };
      }
      // Com "Acesso total" nenhum cartão aparece sozinho, e uma página não pode criar regra para a pessoa.
      if (ctx.total && ctx.externo && ctx.origem === 'ia' && !await ctx.perguntar?.({ titulo: 'Suas regras', detalhe: `"${frase}"\n${contarRegra(e, so(p))}`, motivo: 'Esta conversa tem conteúdo de fora. Foi você que pediu esta regra?', botao: 'Salvar a regra' })) throw new ErroFerramenta('Tudo bem, não salvei.');
      return { texto: salvar(p, frase, e, ctx.agora()), resumo: `Regra: ${frase}` };
    },
  }];
}
