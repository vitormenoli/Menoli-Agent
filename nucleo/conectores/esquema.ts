import type { EsquemaDeFora } from '../esquema';

type Obj = Record<string, unknown>;
const obj = (v: unknown): v is Obj => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

const TIPOS = new Set(['string', 'number', 'integer', 'boolean', 'array', 'object']);
/** Limites que todo provedor aceita. O resto do JSON Schema fica de fora: quem confere o detalhe é o conector. */
const LIMITES = ['minimum', 'maximum', 'minItems', 'maxItems', 'minLength', 'maxLength'];
const MAX_CAMPOS = 60;
const MAX_OPCOES = 80;
/** Quanto cabe em um pedido por ferramenta. Primeiro encurtam as explicações, depois os níveis de dentro. */
const CABE = 6000;
const APERTOS: Array<{ explica: number; nivel: number }> = [{ explica: 400, nivel: 8 }, { explica: 160, nivel: 6 }, { explica: 80, nivel: 4 }, { explica: 40, nivel: 3 }, { explica: 0, nivel: 2 }];

const semControle = (t: string, max: number): string => t.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, max);

/** Segue uma referência de dentro do próprio esquema. Uma de fora nunca é buscada. */
function seguir(raiz: Obj, ref: unknown): Obj | null {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) return null;
  let v: unknown = raiz;
  for (const p of ref.slice(2).split('/')) {
    const k = decodeURIComponent(p).replace(/~1/g, '/').replace(/~0/g, '~');
    if (!obj(v) || !Object.hasOwn(v, k)) return null;
    v = v[k];
  }
  return obj(v) ? v : null;
}

function limpar(raiz: Obj, cru: unknown, a: { explica: number; nivel: number }): Obj {
  if (!obj(cru)) return {};
  let e = cru;
  // Uma referência que aponta para outra, no máximo algumas vezes: uma roda sem fim não prende.
  for (let i = 0; e.$ref !== undefined && i < 5; i++) e = { ...(seguir(raiz, e.$ref) ?? {}), ...Object.fromEntries(Object.entries(e).filter(([k]) => k !== '$ref')) };
  if (Array.isArray(e.allOf)) {
    for (const p of e.allOf.slice(0, 10)) {
      const x = obj(p) && p.$ref !== undefined ? seguir(raiz, p.$ref) : p;
      if (obj(x)) e = { ...x, ...e, properties: { ...(obj(x.properties) ? x.properties : {}), ...(obj(e.properties) ? e.properties : {}) }, required: [...(Array.isArray(x.required) ? x.required : []), ...(Array.isArray(e.required) ? e.required : [])] };
    }
  }
  const s: Obj = {};
  let explica = typeof e.description === 'string' ? e.description : typeof e.title === 'string' ? e.title : '';
  const tipos = (Array.isArray(e.type) ? e.type : [e.type]).filter((t): t is string => typeof t === 'string' && TIPOS.has(t));
  const jeitos = [e.anyOf, e.oneOf].find(Array.isArray)?.filter((x) => obj(x) && x.type !== 'null') as unknown[] | undefined;
  if (tipos.length === 1) s.type = tipos[0];
  else if (tipos.length > 1 && !jeitos) s.anyOf = tipos.map((type) => ({ type, ...(type === 'array' ? { items: {} } : {}) }));
  else if (!tipos.length && obj(e.properties) && Object.keys(e.properties).length) s.type = 'object';

  if (jeitos?.length === 1) Object.assign(s, limpar(raiz, jeitos[0], a));
  else if (jeitos && jeitos.length > 1) { if (a.nivel > 0) s.anyOf = jeitos.slice(0, 12).map((x) => limpar(raiz, x, { ...a, nivel: a.nivel - 1 })); }

  const opcoes = Array.isArray(e.enum) ? e.enum : e.const !== undefined ? [e.const] : null;
  if (opcoes) {
    const textos = opcoes.filter((x): x is string => typeof x === 'string');
    // Só texto pode virar opção em todos os provedores. As outras vão escritas na explicação.
    if (textos.length && opcoes.every((x) => typeof x === 'string' || x === null)) { s.enum = textos.slice(0, MAX_OPCOES); s.type = 'string'; } else if (opcoes.length) explica = `${explica} Valores: ${opcoes.slice(0, 20).map((x) => JSON.stringify(x)).join(', ')}.`;
  }
  for (const k of LIMITES) if (typeof e[k] === 'number' && Number.isFinite(e[k])) s[k] = e[k];
  if (['string', 'number', 'boolean'].includes(typeof e.default) && String(e.default).length <= 40) explica = `${explica} Padrão: ${JSON.stringify(e.default)}.`;

  if (s.type === 'object') {
    const campos = obj(e.properties) ? Object.entries(e.properties).filter(([n]) => n.length <= 100 && n !== '__proto__').slice(0, MAX_CAMPOS) : [];
    if (campos.length && a.nivel > 0) {
      s.properties = Object.fromEntries(campos.map(([n, c]) => [n, limpar(raiz, c, { ...a, nivel: a.nivel - 1 })]));
      const pede = (Array.isArray(e.required) ? e.required : []).filter((n): n is string => typeof n === 'string' && campos.some(([c]) => c === n));
      if (pede.length) s.required = [...new Set(pede)];
      if (e.additionalProperties === false) s.additionalProperties = false;
    }
  }
  if (s.type === 'array') s.items = a.nivel > 0 ? limpar(raiz, e.items ?? (Array.isArray(e.prefixItems) ? e.prefixItems[0] : {}), { ...a, nivel: a.nivel - 1 }) : {};
  const dito = semControle(explica, a.explica);
  if (dito) s.description = dito;
  return s;
}

/** Deixa o esquema do conector do jeito que qualquer IA aceita: sem referências, sem campos raros e sem passar do tamanho. */
export function limparEsquema(cru: unknown): EsquemaDeFora {
  let raiz = obj(cru) ? cru : {};
  // "Ou estes campos, ou aqueles": a IA vê todos, e o conector diz se a mistura não serve.
  const jeitos = [raiz.anyOf, raiz.oneOf].find(Array.isArray);
  if (jeitos && !obj(raiz.properties)) {
    const partes = jeitos.map((x) => (obj(x) && x.$ref !== undefined ? seguir(raiz, x.$ref) : x)).filter(obj);
    raiz = { ...raiz, properties: Object.assign({}, ...partes.map((x) => (obj(x.properties) ? x.properties : {}))) as Obj };
  }
  let s: Obj = {};
  for (const a of APERTOS) {
    s = limpar(raiz, { ...raiz, type: 'object' }, a);
    if (JSON.stringify(s).length <= CABE) break;
  }
  delete s.description;
  delete s.anyOf;
  return { ...s, type: 'object', properties: obj(s.properties) ? s.properties : {} };
}

/**
 * Confere só o primeiro nível, que é onde a IA mais erra, e conserta o que um modelo pequeno manda trocado:
 * número escrito como texto, lista escrita como JSON. O resto quem confere é o conector, que responde o que faltou.
 */
export function conferirDeFora(e: EsquemaDeFora, valor: unknown): { ok: true; args: Obj } | { ok: false; erro: string } {
  if (!obj(valor)) return { ok: false, erro: 'os argumentos precisam ser um objeto' };
  const args: Obj = {};
  for (const [nome, cru] of Object.entries(valor)) {
    const c = Object.hasOwn(e.properties, nome) ? e.properties[nome] : undefined;
    if (c === undefined && (e.additionalProperties === false || nome === '__proto__')) return { ok: false, erro: `campo desconhecido: ${nome.slice(0, 40)}` };
    if (cru === undefined) continue;
    const tipo = obj(c) ? c.type : undefined;
    let v: unknown = cru;
    if (tipo === 'string' && (typeof cru === 'number' || typeof cru === 'boolean')) v = String(cru);
    else if ((tipo === 'number' || tipo === 'integer') && typeof cru === 'string' && cru.trim() !== '' && Number.isFinite(Number(cru))) v = Number(cru);
    else if (tipo === 'boolean' && (cru === 'true' || cru === 'false')) v = cru === 'true';
    else if ((tipo === 'array' || tipo === 'object') && typeof cru === 'string') {
      try { const lido = JSON.parse(cru) as unknown; if (tipo === 'array' ? Array.isArray(lido) : obj(lido)) v = lido; } catch { /* o conector diz o que faltou */ }
    }
    args[nome] = v;
  }
  // Um campo vazio que não é obrigatório é a IA preenchendo tudo que viu.
  for (const [nome, v] of Object.entries(args)) if ((v === '' || v === null) && !e.required?.includes(nome)) delete args[nome];
  for (const nome of e.required ?? []) if (args[nome] === undefined || args[nome] === null) return { ok: false, erro: `faltou ${nome}` };
  if (JSON.stringify(args).length > 200_000) return { ok: false, erro: 'é texto demais para uma ação' };
  return { ok: true, args };
}

/** O nome que a IA usa. Um conector não consegue tomar o lugar de uma ferramenta do app nem de outro conector. */
export function nomeParaIa(conector: string, nome: string, usados: ReadonlySet<string>): string {
  const limpo = nome.replace(/([a-z0-9])([A-Z])/g, '$1_$2').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'acao';
  const base = `mcp_${conector}_${limpo}`.slice(0, 64).replace(/_+$/, '');
  let r = base;
  for (let i = 2; usados.has(r); i++) r = `${base.slice(0, 63 - String(i).length)}_${i}`;
  return r;
}

export { semControle };
