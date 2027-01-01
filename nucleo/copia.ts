import { MAIOR_ANTES, proximaVez } from './datas';
import { configPadrao, juntarConfig } from './config';
import type { Deposito } from './deposito';
import { escreverMemoria, lerMemoria, type Lembranca } from './lembrancas';
import { objetivosDoDisco, type Objetivo } from './objetivos';
import { baralhosDoDisco, type Baralho } from './cartoes';
import { pessoasDoDisco, type Pessoa } from './pessoas';
import { MAX_REGRAS, regrasDoDisco, type Regra } from './regras';
import { rondaDoDisco, type Ronda } from './ronda';
import { adiantarDoDisco, extrasDaTarefa, type Adiantar } from './adiantar';
import { cadernosDoDisco, type Caderno } from './cadernos';
import { miniappsDaCopia, type MiniappNaCopia } from './miniapps';
import { paineisDoDisco, type Painel } from './paineis';
import { lerRotinas } from './rotinas';
import type { Compromisso, Config, Dados, Desenho, Lembrete, Nota, Rotina, Tarefa } from './tipos';

/**
 * Backup do que ele aprendeu. Nunca leva chave, medida da voz, pastas liberadas nem permissões: assim o arquivo pode
 * ir para a nuvem da pessoa, e um backup vindo de outro lugar não solta trava nenhuma.
 */
export interface Contagem { lembrancas: number; criados: number; tarefas: number; lembretes: number; compromissos: number; notas: number; rotinas: number; objetivos: number; pessoas: number; baralhos: number; cadernos: number; paineis: number; miniapps: number; formas: number }
export interface Copia {
  menoli: 'backup';
  formato: 1;
  versao: string;
  criadoEm: string;
  contagem: Contagem;
  ajustes: Record<string, unknown>;
  tarefas: Tarefa[]; lembretes: Lembrete[]; compromissos: Compromisso[]; notas: Nota[]; rotinas: Rotina[]; objetivos: Objetivo[]; cadernos: Caderno[]; paineis: Painel[]; desenhos: Desenho[];
  /** Os horários e os assuntos. O que ela achou fica de fora. */
  ronda?: Pick<Ronda, 'ligada' | 'horas' | 'dias' | 'olhar'>;
  pessoas: Pessoa[];
  baralhos: Baralho[];
  /** As regras da pessoa. Uma que solta a pergunta volta desligada quando o arquivo é de fora. */
  regras?: Regra[];
  adiantar?: Pick<Adiantar, 'ligado'>;
  /** Só no PC, que tem as páginas em arquivo. */
  miniapps?: MiniappNaCopia[];
  memoria: string;
}
export type ModoDeVolta = 'juntar' | 'trocar';

const GOSTOS = ['nome', 'tema', 'tamanho', 'brilho', 'citarCriador', 'avisarVersao', 'direto', 'pensar', 'jeito', 'aprender', 'corpo', 'forma', 'qualidade', 'teleprompter', 'jogoSozinho', 'limites'] as const satisfies ReadonlyArray<keyof Config>;
const GOSTOS_DA_VOZ = ['paciencia', 'interromper', 'grafias', 'rigor', 'vozEmbutida', 'vozGoogle', 'velocidade', 'tom', 'volume'] as const satisfies ReadonlyArray<keyof Config['voz']>;
const soEstes = (de: object, chaves: readonly string[]): Record<string, unknown> => Object.fromEntries(Object.entries(de).filter(([k]) => chaves.includes(k)));
const gostos = (de: unknown): Record<string, unknown> => {
  const c = (de && typeof de === 'object' ? de : {}) as Record<string, unknown>;
  // O jeito escrito pela pessoa entra nas instruções da IA, então não viaja em arquivo.
  return { ...soEstes(c.jeito === 'meu' ? { ...c, jeito: undefined } : c, GOSTOS), ...(c.voz && typeof c.voz === 'object' ? { voz: soEstes(c.voz, GOSTOS_DA_VOZ) } : {}) };
};

const contar = (memoria: readonly Lembranca[], d: Pick<Dados, 'tarefas' | 'lembretes' | 'compromissos' | 'notas' | 'rotinas' | 'objetivos' | 'pessoas' | 'baralhos' | 'cadernos' | 'paineis' | 'desenhos'>, miniapps: number): Contagem => {
  const criados = memoria.filter((l) => l.tipo === 'arquivo').length;
  return { lembrancas: memoria.length - criados, criados, tarefas: d.tarefas.length, lembretes: d.lembretes.length, compromissos: d.compromissos.length, notas: d.notas.length, rotinas: d.rotinas.length, objetivos: d.objetivos.length, pessoas: d.pessoas.length, baralhos: d.baralhos.length, cadernos: d.cadernos.length, paineis: d.paineis.length, miniapps, formas: d.desenhos.length };
};

const soOsGostosDa = ({ ligada, horas, dias, olhar }: Ronda): NonNullable<Copia['ronda']> => ({ ligada, horas, dias, olhar });

export function montarCopia(deposito: Deposito, versao: string, agora: Date, miniapps: MiniappNaCopia[] = []): Copia {
  const d = structuredClone(deposito.ler()) as Dados;
  const memoria = deposito.lembrancas.todas();
  return {
    menoli: 'backup', formato: 1, versao, criadoEm: agora.toISOString(), contagem: contar(memoria, d, miniapps.length), ajustes: gostos(d.config),
    tarefas: d.tarefas, lembretes: d.lembretes, compromissos: d.compromissos, notas: d.notas, rotinas: d.rotinas, objetivos: d.objetivos, pessoas: d.pessoas, baralhos: d.baralhos, cadernos: d.cadernos, paineis: d.paineis, desenhos: d.desenhos, ronda: soOsGostosDa(d.ronda), ...(d.regras.length ? { regras: d.regras } : {}), adiantar: { ligado: d.adiantar.ligado }, ...(miniapps.length ? { miniapps } : {}), memoria: escreverMemoria(memoria),
  };
}

export class CopiaInvalida extends Error {}

const MAX_ITENS = 20_000;
const id = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);
const frase = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= max;
const data = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));
const horaDoDia = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 24;
const repeticao = (x: Record<string, unknown>): Partial<Lembrete> => ({
  ...(x.repetir === 'diario' || x.repetir === 'semanal' || x.repetir === 'mensal' ? { repetir: x.repetir } : {}),
  ...(Number.isInteger(x.noDia) && Number(x.noDia) >= 1 && Number(x.noDia) <= 31 ? { noDia: Number(x.noDia) } : {}),
  ...(Number.isInteger(x.cada) && Number(x.cada) >= 1 && Number(x.cada) <= 1440 ? { cada: Number(x.cada) } : {}),
  ...(Array.isArray(x.entre) && x.entre.length === 2 && x.entre.every(horaDoDia) && x.entre[0] !== x.entre[1] ? { entre: [x.entre[0], x.entre[1]] as [number, number] } : {}),
});
const lista = <T>(v: unknown, ler: (x: Record<string, unknown>) => T | null): T[] =>
  (Array.isArray(v) ? v.slice(0, MAX_ITENS) : []).flatMap((x) => { const r = x && typeof x === 'object' ? ler(x as Record<string, unknown>) : null; return r ? [r] : []; });

/** Confere campo por campo. O que não tem a forma certa fica de fora. */
export function lerCopia(texto: string): Copia {
  let j: Record<string, unknown>;
  try { j = JSON.parse(texto.replace(/^\uFEFF/, '')) as Record<string, unknown>; } catch { throw new CopiaInvalida('Esse arquivo não é um backup, ou está estragado.'); }
  if (!j || typeof j !== 'object' || j.menoli !== 'backup') throw new CopiaInvalida('Esse arquivo não é um backup do assistente.');
  if (j.formato !== 1) throw new CopiaInvalida('Esse backup é de uma versão mais nova. Atualize o assistente e tente de novo.');
  const partes = {
    tarefas: lista<Tarefa>(j.tarefas, (x) => (id(x.id) && frase(x.texto, 4000) && data(x.criadaEm) ? { id: x.id, texto: x.texto, criadaEm: x.criadaEm, feita: x.feita === true, ...(data(x.feitaEm) ? { feitaEm: x.feitaEm } : {}), ...extrasDaTarefa(x) } : null)),
    lembretes: lista<Lembrete>(j.lembretes, (x) => (id(x.id) && frase(x.texto, 4000) && data(x.quando) ? { id: x.id, texto: x.texto, quando: x.quando, avisado: x.avisado === true, ...repeticao(x) } : null)),
    compromissos: lista<Compromisso>(j.compromissos, (x) => (id(x.id) && frase(x.titulo, 4000) && data(x.inicio) ? { id: x.id, titulo: x.titulo, inicio: x.inicio, ...(Number.isInteger(x.avisar) && Number(x.avisar) >= 0 && Number(x.avisar) <= MAIOR_ANTES ? { avisar: Number(x.avisar) } : {}), ...(x.avisado === true ? { avisado: true as const } : {}) } : null)),
    notas: lista<Nota>(j.notas, (x) => (id(x.id) && frase(x.texto, 4000) && data(x.criadaEm) ? { id: x.id, texto: x.texto, criadaEm: x.criadaEm } : null)),
    rotinas: lerRotinas(j.rotinas),
    objetivos: objetivosDoDisco(j.objetivos),
    pessoas: pessoasDoDisco(j.pessoas), baralhos: baralhosDoDisco(j.baralhos),
    cadernos: cadernosDoDisco(j.cadernos), paineis: paineisDoDisco(j.paineis),
    ...(j.regras ? { regras: regrasDoDisco(j.regras) } : {}),
    ...(j.ronda ? { ronda: soOsGostosDa(rondaDoDisco(j.ronda)) } : {}), ...(j.adiantar ? { adiantar: { ligado: adiantarDoDisco(j.adiantar).ligado } } : {}),
    desenhos: lista<Desenho>(j.desenhos, (x) => (typeof x.id === 'string' && /^[a-z0-9-]{1,40}$/.test(x.id) && frase(x.nome, 80) && frase(x.pecas, 20_000) ? { id: x.id, nome: x.nome, pecas: x.pecas } : null)),
  };
  const miniapps = miniappsDaCopia(j.miniapps);
  const memoria = lerMemoria(typeof j.memoria === 'string' ? j.memoria : '').slice(0, MAX_ITENS);
  return {
    menoli: 'backup', formato: 1, versao: typeof j.versao === 'string' ? j.versao.slice(0, 20) : '', criadoEm: data(j.criadoEm) ? j.criadoEm : new Date(0).toISOString(),
    contagem: contar(memoria, partes, miniapps.length), ajustes: gostos(j.ajustes), ...partes, ...(miniapps.length ? { miniapps } : {}), memoria: escreverMemoria(memoria),
  };
}

/**
 * `juntar` só acrescenta o que falta. `trocar` deixa tudo como estava no dia do backup.
 * `deFora` é um arquivo que a pessoa escolheu: rotina que roda sozinha volta pausada, porque rodaria sozinha.
 */
export function aplicarCopia(deposito: Deposito, c: Copia, modo: ModoDeVolta, agora: Date, deFora = false): number {
  const lembretes = c.lembretes.map((l) => {
    if (l.avisado || new Date(l.quando) > agora) return l;
    const proxima = proximaVez(l, agora);
    return proxima ? { ...l, quando: proxima.toISOString() } : { ...l, avisado: true };
  });
  const rotinas = deFora ? c.rotinas.map((r) => ({ ...r, daIa: true as const, ...(r.hora || r.gatilho ? { ligada: false } : {}) })) : c.rotinas;
  // O diário dele entra no pedido de uma IA que trabalha sozinha, e alguém pode ter mexido no arquivo.
  const objetivos = deFora ? c.objetivos.map((o) => ({ ...o, deFora: true as const, ...(o.estado === 'andando' ? { estado: 'pausado' as const } : {}) })) : c.objetivos;
  // O pedido de um bloco da IA roda sozinho: de um arquivo de fora, ele espera a pessoa pedir, e o que já tinha achado não conta.
  const paineis = deFora ? c.paineis.map((p) => ({ ...p, blocos: p.blocos.map((b): Painel['blocos'][number] => (b.fonte.de === 'ia' ? { id: b.id, titulo: b.titulo, fonte: { ...b.fonte, horas: [] } } : b)) })) : c.paineis;
  // Nem ele trabalha sozinho em uma tarefa que veio de um arquivo.
  const tarefas = deFora ? c.tarefas.map((t) => ({ ...t, deFora: true as const })) : c.tarefas;
  const memoria = lerMemoria(c.memoria);
  let novos = 0;
  const entrar = <T extends { id: string }>(tem: T[], vem: T[], repetido: (a: T, b: T) => boolean = () => false): T[] => {
    if (modo === 'trocar') { novos += vem.length; return vem; }
    const faltam = vem.filter((x) => !tem.some((y) => y.id === x.id || repetido(x, y)));
    novos += faltam.length;
    return [...tem, ...faltam];
  };
  deposito.mudar((d) => {
    d.tarefas = entrar(d.tarefas, tarefas);
    d.lembretes = entrar(d.lembretes, lembretes);
    d.compromissos = entrar(d.compromissos, c.compromissos);
    d.notas = entrar(d.notas, c.notas).sort((a, b) => b.criadaEm.localeCompare(a.criadaEm));
    d.rotinas = lerRotinas(entrar(d.rotinas, rotinas, (a, b) => a.nome.toLowerCase() === b.nome.toLowerCase()));
    d.objetivos = objetivosDoDisco(entrar(d.objetivos, objetivos, (a, b) => a.titulo.toLowerCase() === b.titulo.toLowerCase()));
    d.pessoas = pessoasDoDisco(entrar(d.pessoas, deFora ? c.pessoas.map((p) => ({ ...p, deFora: true as const })) : c.pessoas, (a, b) => a.nome.toLowerCase() === b.nome.toLowerCase()));
    d.baralhos = baralhosDoDisco(entrar(d.baralhos, deFora ? c.baralhos.map((b) => ({ ...b, fonte: b.fonte ?? 'Backup de fora' })) : c.baralhos, (a, b) => a.nome.toLowerCase() === b.nome.toLowerCase()));
    d.cadernos = cadernosDoDisco(entrar(d.cadernos, c.cadernos, (a, b) => a.nome.toLowerCase() === b.nome.toLowerCase()));
    d.paineis = paineisDoDisco(entrar(d.paineis, paineis, (a, b) => a.nome.toLowerCase() === b.nome.toLowerCase()));
    d.desenhos = entrar(d.desenhos, c.desenhos);
    // Uma restrição da pessoa nunca some por causa de um backup, nem trocando tudo: as de agora ficam, e as do arquivo entram.
    for (const r of c.regras ?? []) {
      if (d.regras.length >= MAX_REGRAS || d.regras.some((x) => x.id === r.id || (x.tipo === r.tipo && JSON.stringify(x.alvo) === JSON.stringify(r.alvo)))) continue;
      d.regras.push(deFora && r.tipo === 'pode' ? { ...r, ligada: false } : r);
      novos++;
    }
    // De um arquivo de fora ela volta desligada: os assuntos entram em um pedido que roda sozinho.
    if (modo === 'trocar' && c.ronda) d.ronda = { ...d.ronda, ...c.ronda, ...(deFora ? { ligada: false } : {}) };
    if (modo === 'trocar' && c.adiantar) d.adiantar = { ...d.adiantar, ligado: c.adiantar.ligado && !deFora };
    if (modo === 'trocar') d.config = juntarConfig(juntarConfig(d.config, gostos(configPadrao())), c.ajustes);
  });
  if (modo === 'trocar') { deposito.lembrancas.substituir(memoria); novos += memoria.length; } else novos += deposito.lembrancas.juntar(memoria);
  return novos;
}

const plural = (n: number, um: string, varios: string): string => (n ? `${n} ${n === 1 ? um : varios}` : '');
export function falarContagem(c: Contagem): string {
  const l = [plural(c.lembrancas, 'lembrança', 'lembranças'), plural(c.criados, 'arquivo criado', 'arquivos criados'), plural(c.notas, 'nota', 'notas'), plural(c.tarefas, 'tarefa', 'tarefas'), plural(c.lembretes, 'lembrete', 'lembretes'), plural(c.compromissos, 'compromisso', 'compromissos'), plural(c.rotinas, 'rotina', 'rotinas'), plural(c.objetivos, 'objetivo', 'objetivos'), plural(c.pessoas, 'pessoa', 'pessoas'), plural(c.baralhos, 'baralho de estudo', 'baralhos de estudo'), plural(c.cadernos, 'caderno', 'cadernos'), plural(c.paineis, 'painel', 'painéis'), plural(c.miniapps, 'miniapp', 'miniapps'), plural(c.formas, 'forma', 'formas')].filter(Boolean);
  return l.length ? l.join(', ').replace(/, ([^,]*)$/, ' e $1') : 'nada guardado ainda';
}
