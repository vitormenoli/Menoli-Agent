import { semControle } from './esquema';
import { ErroDeLigacao, type Ligacao } from './ligacao';

/**
 * Uma extensão pronta (.mcpb, antes .dxt), a mesma que o Claude Desktop instala: um zip com o conector inteiro
 * e um `manifest.json` que diz como abrir e o que perguntar para a pessoa.
 */
export type Sistema = 'win32' | 'darwin' | 'linux';
export interface CampoDaExtensao {
  id: string;
  tipo: 'texto' | 'numero' | 'sim_ou_nao' | 'pasta' | 'arquivo';
  nome: string;
  dica: string;
  precisa: boolean;
  /** Aceita mais de um valor. */
  varios: boolean;
  secreto: boolean;
  minimo?: number;
  maximo?: number;
  padrao: string[];
}
/** O que a pessoa preencheu. Sempre uma lista, porque um campo pode ter vários valores. */
export type Valores = Record<string, string[]>;
export interface Extensao {
  /** O nome que quem fez deu para o pacote. É por ele que uma versão nova encontra a antiga. */
  pacote: string;
  nome: string;
  versao: string;
  descricao: string;
  autor: string;
  tipo: 'node' | 'python' | 'binary' | 'uv';
  comando: string;
  args: string[];
  ambiente: Record<string, string>;
  campos: CampoDaExtensao[];
  acoes: string[];
}
export interface LugaresDaExtensao { pasta: string; casa: string; desktop: string; documentos: string; downloads: string; separador: string }

const NOMES: Record<Sistema, string> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };
const TIPOS: Record<string, CampoDaExtensao['tipo']> = { string: 'texto', number: 'numero', boolean: 'sim_ou_nao', directory: 'pasta', file: 'arquivo' };
const MAX_CAMPOS = 40;
const MAX_VALOR = 8000;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {});
const uma = (v: unknown, max: number): string => (typeof v === 'string' ? semControle(v, max) : '');
const simples = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).flatMap((x) => (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean' ? [String(x).slice(0, MAX_VALOR)] : []));
const ambiente = (v: unknown): Record<string, string> => Object.fromEntries(Object.entries(obj(v)).flatMap(([k, x]) => (/^[A-Za-z_][A-Za-z0-9_]{0,99}$/.test(k) && simples(x).length === 1 ? [[k, simples(x)[0]!]] : [])));

export function lerManifesto(texto: string, sistema: Sistema): Extensao {
  let m: Obj;
  try { m = obj(JSON.parse(texto.replace(/^\ufeff/, ''))); } catch { throw new ErroDeLigacao('O arquivo que explica esta extensão está estragado.'); }
  const s = obj(m.server);
  const pacote = uma(m.name, 100);
  const tipo = s.type;
  if (!pacote || (tipo !== 'node' && tipo !== 'python' && tipo !== 'binary' && tipo !== 'uv')) throw new ErroDeLigacao('Este arquivo não é uma extensão que eu conheço.');
  const feita = simples(obj(m.compatibility).platforms).filter((p): p is Sistema => p in NOMES);
  if (feita.length && !feita.includes(sistema)) throw new ErroDeLigacao(`Esta extensão foi feita só para ${feita.map((p) => NOMES[p]).join(' e ')}. Ela não abre no ${NOMES[sistema]}.`);

  const geral = obj(s.mcp_config);
  const deste = obj(obj(geral.platform_overrides)[sistema]);
  const entrada = uma(s.entry_point, 400);
  // Quem fez pode deixar o jeito de abrir por conta do aplicativo.
  const padrao = tipo === 'uv' ? ['uv', 'run', '--directory', '${__dirname}', entrada] : tipo === 'binary' ? [`\${__dirname}/${entrada}`] : [tipo, `\${__dirname}/${entrada}`];
  const pronto = typeof deste.command === 'string' || typeof geral.command === 'string';
  const comando = pronto ? String(deste.command || geral.command) : padrao[0]!;
  const args = simples(Array.isArray(deste.args) ? deste.args : pronto ? geral.args ?? [] : padrao.slice(1));
  if (!comando || comando.length > 1000 || args.length > 100 || (!pronto && !entrada)) throw new ErroDeLigacao('Esta extensão não diz como abrir o programa dela.');

  const campos = Object.entries(obj(m.user_config)).slice(0, MAX_CAMPOS).flatMap(([id, x]): CampoDaExtensao[] => {
    const c = obj(x);
    const t = TIPOS[String(c.type)];
    if (!t || !/^[\w.-]{1,100}$/.test(id) || id === '__proto__') return [];
    const varios = c.multiple === true;
    const vem = simples(c.default ?? []);
    return [{
      id, tipo: t, nome: uma(c.title, 80) || id, dica: uma(c.description, 400), precisa: c.required === true && t !== 'sim_ou_nao', varios, secreto: c.sensitive === true && t === 'texto',
      ...(typeof c.min === 'number' ? { minimo: c.min } : {}), ...(typeof c.max === 'number' ? { maximo: c.max } : {}),
      padrao: t === 'sim_ou_nao' ? [vem[0] === 'true' ? 'true' : 'false'] : varios ? vem : vem.slice(0, 1),
    }];
  });
  return {
    pacote, tipo, comando, args, campos,
    nome: uma(m.display_name, 40) || uma(pacote, 40), versao: uma(m.version, 30), descricao: uma(m.description, 600), autor: uma(obj(m.author).name ?? m.author, 80),
    ambiente: { ...ambiente(geral.env), ...ambiente(deste.env) },
    acoes: (Array.isArray(m.tools) ? m.tools : []).slice(0, 100).flatMap((a) => uma(obj(a).description, 200) || uma(obj(a).name, 80) || []),
  };
}

/** O que a pessoa vê antes de deixar rodar: o comando como está no arquivo, com o caminho curto. */
export const comandoDaExtensao = (e: Extensao): string => [e.comando, ...e.args].map((a) => a.replaceAll('${__dirname}/', '').replace(/\$\{user_config\.([^}]+)\}/g, (_, id: string) => `[${e.campos.find((c) => c.id === id)?.nome ?? id}]`)).map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ');

const deCostume = (l: LugaresDaExtensao): Array<[string, string]> => [['__dirname', l.pasta], ['HOME', l.casa], ['DESKTOP', l.desktop], ['DOCUMENTS', l.documentos], ['DOWNLOADS', l.downloads], ['pathSeparator', l.separador], ['/', l.separador]];
/** Troca cada `${nome}` uma vez só: o que a pessoa escreveu nunca é lido como variável. Nulo quando falta um valor. */
function trocar(t: string, v: ReadonlyMap<string, string[]>): string | null {
  let falta = false;
  const r = t.replace(/\$\{([^}]+)\}/g, (tudo, nome: string) => {
    const x = v.get(nome);
    if (x?.length) return x.join(',');
    if (nome.startsWith('user_config.')) falta = true;
    return tudo;
  });
  return falta ? null : r;
}

/** Os campos com o valor de costume já por extenso: "${HOME}/Documents" vira a pasta de verdade. */
export function camposCom(e: Extensao, l: LugaresDaExtensao): CampoDaExtensao[] {
  const v = new Map(deCostume(l).map(([n, x]) => [n, [x]]));
  return e.campos.map((c) => ({ ...c, padrao: c.padrao.flatMap((p) => trocar(p, v) ?? []) }));
}

/** Confere o que veio da tela. `guardados`: os segredos que já estão aqui e podem ficar em branco. */
export function conferirValores(campos: readonly CampoDaExtensao[], cru: unknown, guardados: Valores = {}): Valores {
  const r: Valores = {};
  for (const c of campos) {
    let v = simples(obj(cru)[c.id] ?? []).map((x) => x.trim()).filter(Boolean);
    if (!v.length && c.secreto && Object.hasOwn(guardados, c.id)) v = guardados[c.id]!;
    if (!c.varios) v = v.slice(0, 1);
    if (v.some((x) => /[\u0000-\u001f]/.test(x))) throw new ErroDeLigacao(`Tem um símbolo em "${c.nome}" que eu não aceito.`);
    if (c.tipo === 'sim_ou_nao') v = [v[0] === 'true' ? 'true' : 'false'];
    if (c.tipo === 'numero' && v.some((x) => !Number.isFinite(Number(x)) || Number(x) < (c.minimo ?? -Infinity) || Number(x) > (c.maximo ?? Infinity))) {
      throw new ErroDeLigacao(`Em "${c.nome}", ponha um número${c.minimo !== undefined ? ` de ${c.minimo}` : ''}${c.maximo !== undefined ? ` ${c.minimo === undefined ? 'até' : 'a'} ${c.maximo}` : ''}.`);
    }
    if (c.precisa && !v.length) throw new ErroDeLigacao(`Falta preencher "${c.nome}".`);
    if (v.length) r[c.id] = v;
  }
  return r;
}

/** O comando pronto, com o que a pessoa preencheu. Um argumento de um campo vazio nem vai. */
export function ligacaoDaExtensao(e: Extensao, valores: Valores, l: LugaresDaExtensao): Extract<Ligacao, { tipo: 'programa' }> {
  const v = new Map([...deCostume(l).map(([n, x]): [string, string[]] => [n, [x]]), ...e.campos.flatMap((c): Array<[string, string[]]> => (Object.hasOwn(valores, c.id) ? [[`user_config.${c.id}`, valores[c.id]!]] : []))]);
  const comando = trocar(e.comando, v) ?? e.comando;
  return {
    tipo: 'programa',
    // "server/programa" é de dentro da extensão.
    comando: /[\\/]/.test(comando) && !/^(?:[a-z]:)?[\\/]/i.test(comando) ? `${l.pasta}${l.separador}${comando.replace(/^\.[\\/]/, '')}` : comando,
    args: e.args.flatMap((a) => {
      const so = /^\$\{(user_config\.[^}]+)\}$/.exec(a)?.[1];
      return so ? v.get(so) ?? [] : trocar(a, v) ?? [];
    }),
    ambiente: Object.fromEntries(Object.entries(e.ambiente).flatMap(([n, x]) => { const y = trocar(x, v); return y === null ? [] : [[n, y]]; })),
  };
}
