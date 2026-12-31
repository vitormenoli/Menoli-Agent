import { numeroNaFrase, type Opcao, OPCOES } from '../../nucleo/ajustes';
import { NO_CELULAR as NO_CELULAR_AUTONOMO, textosDoAutonomo } from '../../nucleo/autonomo';
import type { Esquema } from '../../nucleo/esquema';
import { ferramentasDeAjuste, type Painel } from '../../nucleo/ferramentas/ajustes';
import { MAOZINHA_NO_CELULAR } from '../../nucleo/ferramentas/maozinha';
import { ErroFerramenta, type Ferramenta } from '../../nucleo/ferramentas/registro';
import { normalizar } from '../../nucleo/texto';

/** O que muda por voz no celular. O resto da lista só existe no PC. */
const NO_CELULAR: readonly Opcao[] = ['voz', 'tom', 'volume', 'velocidade', 'nome', 'mutar', 'escuta', 'sem_nome', 'paciencia', 'interromper', 'cor', 'tamanho', 'brilho', 'cerebro', 'modelo', 'segunda_opiniao', 'citar_criador', 'avisar_versao', 'modo_direto', 'pensar', 'ensinar_nome', 'perguntar_antes', 'jeito', 'autonomo', 'internet', 'aprender', 'backup_automatico'];
const COM_A_MAO: readonly Opcao[] = ['ver_tela', 'usar_tela'];

const NO_PC = textosDoAutonomo(false);
const NESTE: Array<[RegExp | string, string]> = [[/\b(n|d)este PC\b/g, '$1este celular'], [/\bo seu mouse e (?:o )?teclado\b/g, 'a sua tela'], [/\bo mouse e o teclado\b/g, 'a tela'], ...(Object.keys(NO_CELULAR_AUTONOMO) as Array<keyof typeof NO_CELULAR_AUTONOMO>).map((k): [string, string] => [NO_PC[k], NO_CELULAR_AUTONOMO[k]])];
/** Os textos dos ajustes foram escritos para o PC. */
export const doCelular = (t: string): string => NESTE.reduce((s, [r, por]) => s.replace(r, por), t);

export interface VozInstalada { id: string; nome: string }

export function ajustesDoCelular(painel: Painel, temMao: boolean, vozes: () => VozInstalada[]): Ferramenta[] {
  const vale = new Set<string>([...NO_CELULAR, ...(temMao ? COM_A_MAO : [])]);
  const achar = (valor: string): VozInstalada | null => {
    const n = normalizar(valor).replace(/\bvoz\b/g, '').trim();
    const lista = vozes();
    const numero = numeroNaFrase(n);
    if (/\b(?:outra|proxima|diferente|muda|troca)\b/.test(n) && lista.length) return lista[(lista.findIndex((v) => v.id === painel.ler().voz.vozNavegador) + 1) % lista.length]!;
    return lista.find((v) => normalizar(v.nome) === n) ?? (numero === null ? undefined : lista.find((v) => new RegExp(`\\b${numero}\\b`).test(v.nome))) ?? (n.length > 2 ? lista.find((v) => normalizar(v.nome).includes(n)) : undefined) ?? null;
  };
  return ferramentasDeAjuste(painel).filter((f) => f.nome === 'ajustar' || f.nome === 'ver_ajustes').map((f): Ferramenta => {
    if (f.nome === 'ver_ajustes') {
      return {
        ...f,
        executar: (a) => {
          if (a.assunto === 'microfones') return { texto: 'No celular eu uso o microfone que o sistema escolher: o do aparelho ou o do fone.' };
          if (a.assunto === 'vozes') { const l = vozes(); return { texto: l.length ? `Tenho estas vozes do celular: ${l.map((v) => v.nome).join(', ')}. Diga "coloca a voz" e o nome.` : 'O celular não me contou quais vozes ele tem.' }; }
          return { texto: 'Posso mudar minha voz, o tom, o volume, a velocidade, meu nome, o microfone mutado, se eu te ouço sempre, com ou sem meu nome, a cor, o brilho e o tamanho do núcleo, a IA que pensa por mim, quanto ela pensa antes de responder, o meu jeito, se eu aprendo sozinho, a internet, o modo autônomo e o backup automático.' };
        },
      };
    }
    return {
      ...f,
      semEste: (a) => { const o = (a as { opcao?: unknown } | null)?.opcao; return (OPCOES as readonly unknown[]).includes(o) && !vale.has(String(o)) ? 'Isso eu só mudo no app do PC.' : null; },
      parametros: soEstas(f.parametros, OPCOES.filter((o) => vale.has(o))),
      ...(f.perguntar ? { perguntar: (a) => { if (!vale.has(String(a.opcao)) || a.opcao === 'voz') return null; const c = f.perguntar!(a); return c && { ...c, titulo: doCelular(c.titulo), detalhe: a.opcao === 'usar_tela' ? MAOZINHA_NO_CELULAR : doCelular(c.detalhe) }; } } : {}),
      executar: async (a, ctx) => {
        if (a.opcao !== 'voz' || /\b(?:fin[oa]|gross[oa]|agud[oa]|grave)\b/.test(normalizar(String(a.valor)))) {
          const r = await f.executar(a, ctx);
          return { ...r, texto: doCelular(r.texto) };
        }
        const v = achar(String(a.valor));
        if (!v) throw new ErroFerramenta('Não achei essa voz neste celular. Diga "quais vozes você tem" para ouvir a lista.');
        const antes = painel.ler().voz;
        await painel.mudar({ voz: { falar: 'navegador', vozNavegador: v.id, tom: 0 } });
        return { texto: `Pronto, agora eu falo com a ${v.nome}.`, desfazer: async () => { await painel.mudar({ voz: { vozNavegador: antes.vozNavegador, tom: antes.tom, falar: antes.falar } }); return 'Pronto, voltei para a voz de antes.'; } };
      },
    };
  });
}

const soEstas = (e: Esquema, opcoes: string[]): Esquema => ({ ...e, properties: { ...e.properties, opcao: { ...e.properties.opcao!, enum: opcoes } } });
